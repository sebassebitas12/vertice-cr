const { Op } = require('sequelize');
const { z } = require('zod');
const env = require('../config/env');
const {
  AiAgentLog,
  Campaign,
  Order,
  Payment,
  QuoteRequest,
  SupplierInvoice,
  Supply,
  User,
} = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');

const AGENT_CODE = 'AG-06';
const PROVIDER_TIMEOUT_MS = 16000;

const copilotLlmSchema = z.object({
  reply: z.string().trim().min(8).max(900),
  stageFilter: z.enum(['sinpe', 'production', 'ready', 'all']).optional().nullable(),
  openOrderId: z.string().uuid().optional().nullable(),
  navigateTo: z.string().trim().max(160).optional().nullable(),
});

function normText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function tryParseJson(rawText) {
  if (!rawText) return null;
  const cleaned = String(rawText)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

function hoursSince(dateVal) {
  const ts = new Date(dateVal).getTime();
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.round((Date.now() - ts) / 3600000));
}

function buildPriorityActions({
  sinpeOrders,
  waitingQuotes,
  activeOrders,
  draftInvoices,
  lowSupplies,
}) {
  const actions = [];

  if (sinpeOrders.length > 0) {
    const oldest = sinpeOrders[0];
    const totalSinpeCrc = sinpeOrders.reduce((s, o) => s + o.totalCrc, 0);
    actions.push({
      id: `sinpe-${oldest.id}`,
      urgency: 'alta',
      badge: 'Cobro pendiente',
      title:
        sinpeOrders.length === 1
          ? `Validar SINPE de ${oldest.orderCode} (₡${oldest.totalCrc.toLocaleString('es-CR')})`
          : `Validar ${sinpeOrders.length} pagos SINPE (₡${totalSinpeCrc.toLocaleString('es-CR')})`,
      detail: `${oldest.customerName} espera confirmación (${oldest.ageHours} h).`,
      ctaLabel: 'Abrir comprobante',
      actionType: 'OPEN_ORDER',
      orderId: oldest.id,
      stage: 'sinpe',
    });
  }

  if (waitingQuotes.length > 0) {
    const oldestQ = waitingQuotes[0];
    actions.push({
      id: `quote-${oldestQ.id}`,
      urgency: waitingQuotes.length >= 3 || oldestQ.ageHours >= 12 ? 'alta' : 'media',
      badge: `${waitingQuotes.length} por cotizar`,
      title: `Cotizar solicitud ${oldestQ.code}`,
      detail: `${oldestQ.customerName}: "${oldestQ.description.slice(0, 68)}${oldestQ.description.length > 68 ? '…' : ''}"`,
      ctaLabel: 'Calcular con Tomás',
      actionType: 'NAVIGATE',
      href: `/panel/cotizaciones?quote=${encodeURIComponent(oldestQ.code)}`,
    });
  }

  const paidNotStarted = activeOrders.filter((o) => o.status === 'PAGADO');
  const readyPendingShip = activeOrders.filter((o) => o.status === 'LISTO');

  if (paidNotStarted.length > 0) {
    const first = paidNotStarted[0];
    actions.push({
      id: `prod-${first.id}`,
      urgency: 'media',
      badge: 'Cola impresión',
      title: `Pasar a impresión ${paidNotStarted.length} pedido(s) pagado(s)`,
      detail: `Siguiente en fila: ${first.orderCode} (${first.customerName}).`,
      ctaLabel: 'Ver en producción',
      actionType: 'FILTER_STAGE',
      stage: 'production',
      orderId: first.id,
    });
  } else if (readyPendingShip.length > 0) {
    const correos = readyPendingShip.filter((o) => o.deliveryMethod === 'CORREOS_CR').length;
    actions.push({
      id: `ready-${readyPendingShip[0].id}`,
      urgency: 'media',
      badge: 'Despacho',
      title: `Entregar o registrar guía de ${readyPendingShip.length} pedido(s) listo(s)`,
      detail: correos > 0 ? `${correos} requieren guía de Correos de Costa Rica.` : 'Listos para retiro en Desamparados.',
      ctaLabel: 'Filtrar listos',
      actionType: 'FILTER_STAGE',
      stage: 'ready',
    });
  }

  if (draftInvoices.length > 0) {
    const totalDraftCrc = draftInvoices.reduce((s, i) => s + i.totalCrc, 0);
    actions.push({
      id: `inv-${draftInvoices[0].id}`,
      urgency: 'media',
      badge: 'Bodega y compras',
      title: `Revisar ${draftInvoices.length} factura(s) de proveedor en borrador`,
      detail: `${draftInvoices[0].supplierName} #${draftInvoices[0].invoiceNumber || 'S/N'} · Total acumulado ₡${totalDraftCrc.toLocaleString('es-CR')}.`,
      ctaLabel: 'Revisar con Elena',
      actionType: 'NAVIGATE',
      href: '/panel/proveedores',
    });
  }

  if (lowSupplies.length > 0) {
    const firstSup = lowSupplies[0];
    actions.push({
      id: `stock-${firstSup.id}`,
      urgency: firstSup.stockQty <= 1 ? 'alta' : 'baja',
      badge: firstSup.stockQty <= 1 ? 'Stock crítico' : 'Bajo mínimo',
      title: `Reponer ${firstSup.name} (${firstSup.stockQty} ud.)`,
      detail: `${lowSupplies.length} insumo(s) activo(s) están en o debajo del mínimo (${firstSup.minStock} uds.).`,
      ctaLabel: 'Ir a bodega',
      actionType: 'NAVIGATE',
      href: `/panel/catalogo?stock=low&q=${encodeURIComponent(firstSup.sku)}`,
    });
  }

  return actions.slice(0, 4);
}

function buildDeterministicBrief({
  question,
  sinpeOrders,
  waitingQuotes,
  activeOrders,
  draftInvoices,
  lowSupplies,
  activeCampaignsCount,
}) {
  const nq = normText(question);
  let uiAction = null;

  if (nq) {
    if (/\bsinpe|comprobante|pago\s+pendiente|validar\s+pago\b/.test(nq)) {
      if (sinpeOrders.length > 0 && /\b(abri|revisa|primero|viejo|antiguo)\b/.test(nq)) {
        uiAction = { type: 'OPEN_ORDER', orderId: sinpeOrders[0].id, stage: 'sinpe' };
      } else {
        uiAction = { type: 'FILTER_STAGE', stage: 'sinpe' };
      }
    } else if (/\bcorreos|listo|despacho|entrega|guia\b/.test(nq)) {
      uiAction = { type: 'FILTER_STAGE', stage: 'ready' };
    } else if (/\bproduccion|imprimiendo|impresion|cola\b/.test(nq)) {
      uiAction = { type: 'FILTER_STAGE', stage: 'production' };
    } else if (/\bcotizacion|cotizar\b/.test(nq) && /\b(abri|llevame|ir|ver)\b/.test(nq)) {
      const target = waitingQuotes[0];
      uiAction = {
        type: 'NAVIGATE',
        href: target ? `/panel/cotizaciones?quote=${encodeURIComponent(target.code)}` : '/panel/cotizaciones',
      };
    } else if (/\bfactura|pritonic|proveedor\b/.test(nq) && /\b(abri|llevame|ir|ver|revisar)\b/.test(nq)) {
      uiAction = { type: 'NAVIGATE', href: '/panel/proveedores' };
    }
  }

  const parts = [];
  if (sinpeOrders.length > 0) {
    const sum = sinpeOrders.reduce((s, o) => s + o.totalCrc, 0);
    parts.push(
      `Tenés **${sinpeOrders.length} pago(s) SINPE por validar** (₡${sum.toLocaleString('es-CR')}, empezando por **${sinpeOrders[0].orderCode}**)`
    );
  }
  if (waitingQuotes.length > 0) {
    parts.push(
      `**${waitingQuotes.length} solicitud(es) esperando cotización** (la más antigua es **${waitingQuotes[0].code}** de ${waitingQuotes[0].customerName})`
    );
  }
  const printing = activeOrders.filter((o) => o.status === 'PAGADO' || o.status === 'EN_PRODUCCION').length;
  const ready = activeOrders.filter((o) => o.status === 'LISTO').length;
  if (printing > 0 || ready > 0) {
    parts.push(`**${printing}** pedido(s) en cola de taller y **${ready}** listo(s) para entregar`);
  }
  if (draftInvoices.length > 0) {
    const invSum = draftInvoices.reduce((s, i) => s + i.totalCrc, 0);
    parts.push(
      `**${draftInvoices.length} factura(s) de proveedor en borrador** por ₡${invSum.toLocaleString('es-CR')} pendientes de sumar a bodega`
    );
  }
  if (lowSupplies.length > 0) {
    parts.push(`**${lowSupplies.length} insumo(s) activo(s)** bajo stock mínimo (${lowSupplies[0].name})`);
  }

  const reply =
    parts.length > 0
      ? `Prioridad operativa actual: ${parts.join('; ')}. Campañas activas: **${activeCampaignsCount}**. Usá las tarjetas de abajo para resolver cada pendiente en un clic.`
      : `Operación al día: no tenés pagos SINPE retenidos, cotizaciones sin responder ni alertas críticas de filamento. Campañas activas: **${activeCampaignsCount}**.`;

  return { reply, uiAction };
}

async function callDeepseek(systemPrompt, userPrompt) {
  const res = await safeExternalFetch(
    'https://api.deepseek.com/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.deepseekApiKey}`,
      },
      body: JSON.stringify({
        model: env.deepseekModel,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}`);
  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  const { tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data);
  return {
    providerModel: data.model || env.deepseekModel,
    text,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
  };
}

async function callGemini(systemPrompt, userPrompt) {
  const modelName = env.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n').trim();
  const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
  return {
    providerModel: data.modelVersion || modelName,
    text,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

async function runDashboardCopilot({ question = '', actorId, actorRole }) {
  const startedAt = Date.now();
  const cleanQuestion = String(question || '').trim();

  const [
    pendingSinpeRows,
    waitingQuoteRows,
    activeOrderRows,
    draftInvoiceRows,
    activeSupplyRows,
    activeCampaignsCount,
  ] = await Promise.all([
    Payment.findAll({
      where: { method: 'SINPE', status: 'PENDIENTE' },
      include: [
        {
          model: Order,
          as: 'order',
          where: { status: 'PENDIENTE_PAGO' },
          include: [{ model: User, as: 'user', attributes: ['full_name', 'email'] }],
        },
      ],
      order: [['created_at', 'ASC']],
      limit: 10,
    }),
    QuoteRequest.findAll({
      where: { status: { [Op.in]: ['RECIBIDA', 'EN_REVISION'] } },
      include: [{ model: User, as: 'user', attributes: ['full_name', 'email'] }],
      order: [['created_at', 'ASC']],
      limit: 8,
    }),
    Order.findAll({
      where: { status: { [Op.in]: ['PAGADO', 'EN_PRODUCCION', 'LISTO'] } },
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      order: [['created_at', 'ASC']],
      limit: 20,
    }),
    SupplierInvoice.findAll({
      where: { status: 'BORRADOR' },
      order: [['created_at', 'DESC']],
      limit: 8,
    }),
    Supply.findAll({
      where: { is_active: true },
      order: [['stock_qty', 'ASC']],
    }),
    Campaign.count({ where: { status: 'APPROVED' } }),
  ]);

  const sinpeOrders = pendingSinpeRows
    .filter((p) => p.order)
    .map((p) => ({
      id: p.order.id,
      orderCode: p.order.order_code,
      totalCrc: Math.round(Number(p.order.total_crc || p.amount_crc || 0)),
      customerName: p.order.user?.full_name || 'Cliente',
      ageHours: hoursSince(p.created_at),
    }));

  const waitingQuotes = waitingQuoteRows.map((q) => ({
    id: q.id,
    code: q.code,
    description: String(q.description || 'Solicitud 3D'),
    customerName: q.user?.full_name || 'Cliente',
    ageHours: hoursSince(q.created_at),
  }));

  const activeOrders = activeOrderRows.map((o) => ({
    id: o.id,
    orderCode: o.order_code,
    status: o.status,
    deliveryMethod: o.delivery_method,
    totalCrc: Math.round(Number(o.total_crc || 0)),
    customerName: o.user?.full_name || 'Cliente',
    ageHours: hoursSince(o.created_at),
  }));

  const draftInvoices = draftInvoiceRows.map((inv) => ({
    id: inv.id,
    supplierName: inv.supplier_name,
    invoiceNumber: inv.invoice_number,
    totalCrc: Math.round(Number(inv.total_crc || 0)),
    linesCount: Array.isArray(inv.extracted_items) ? inv.extracted_items.length : 0,
  }));

  const lowSupplies = activeSupplyRows
    .filter((s) => Number(s.stock_qty) <= Number(s.min_stock))
    .map((s) => ({
      id: s.id,
      sku: s.sku,
      name: s.name,
      stockQty: Number(s.stock_qty),
      minStock: Number(s.min_stock),
    }));

  const priorityActions = buildPriorityActions({
    sinpeOrders,
    waitingQuotes,
    activeOrders,
    draftInvoices,
    lowSupplies,
  });

  const det = buildDeterministicBrief({
    question: cleanQuestion,
    sinpeOrders,
    waitingQuotes,
    activeOrders,
    draftInvoices,
    lowSupplies,
    activeCampaignsCount,
  });

  let reply = det.reply;
  let uiAction = det.uiAction;
  let providerModel = 'deterministic-operations-copilot';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;
  let usedLlm = false;

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);

  const canUseLlm =
    aiActive &&
    budgetOk &&
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const systemPrompt = [
      'Sos el Centro de Mando Operativo (AG-06) del panel principal de Vértice CR (taller de impresión 3D en Desamparados, Costa Rica).',
      'Analizá el estado real en vivo del taller y respondé con foco ejecutivo y accionable: qué destraba ingresos hoy, qué clientes esperan respuesta y qué riesgo hay en producción o bodega.',
      'Reglas:',
      '1. Español costarricense claro, directo y profesional (sin emojis ni rellenos genéricos).',
      '2. Citá códigos reales (VCR-..., COT-..., facturas #...) y montos exactos en colones (₡) tomados únicamente del JSON.',
      '3. Si el operador pide filtrar la lista de pedidos de Inicio, llená "stageFilter" con "sinpe" | "production" | "ready" | "all".',
      '4. Si pide abrir un pedido específico de la lista, poné su UUID en "openOrderId".',
      '5. Si pide ir a otra pantalla (/panel/cotizaciones, /panel/proveedores, /panel/catalogo, /panel/campanas), ponela en "navigateTo" solo cuando lo solicite expresamente; en consultas generales dejá stageFilter, openOrderId y navigateTo en null.',
      '6. Máximo 4 líneas concisas.',
      'Devolvé EXCLUSIVAMENTE JSON válido: {"reply":"...","stageFilter":null,"openOrderId":null,"navigateTo":null}',
    ].join('\n');

    const snapshot = {
      sinpePending: sinpeOrders,
      quotesWaiting: waitingQuotes,
      productionAndReadyOrders: activeOrders.slice(0, 10),
      supplierInvoicesDraft: draftInvoices,
      lowStockActiveSupplies: lowSupplies.slice(0, 8),
      activeCampaignsCount,
    };

    const userPrompt = [
      cleanQuestion
        ? `Consulta o instrucción del operador: "${cleanQuestion}"`
        : 'Generá el diagnóstico prioritario del turno actual con los pendientes más urgentes.',
      `Estado operativo en vivo (JSON):\n${JSON.stringify(snapshot)}`,
    ].join('\n\n');

    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(systemPrompt, userPrompt)
        : await callGemini(systemPrompt, userPrompt);
      ({ providerModel, tokensIn, tokensOut, costUsd, usageAvailable } = llmRes);
      const parsed = tryParseJson(llmRes.text);
      const checked = copilotLlmSchema.safeParse(parsed);
      if (checked.success) {
        reply = checked.data.reply;
        if (checked.data.openOrderId && sinpeOrders.concat(activeOrders).some((o) => o.id === checked.data.openOrderId)) {
          uiAction = { type: 'OPEN_ORDER', orderId: checked.data.openOrderId };
        } else if (checked.data.stageFilter) {
          uiAction = { type: 'FILTER_STAGE', stage: checked.data.stageFilter };
        } else if (
          checked.data.navigateTo &&
          /^\/panel(\/[a-z0-9/?=&_%-]*)?$/i.test(checked.data.navigateTo) &&
          cleanQuestion.length > 0
        ) {
          uiAction = { type: 'NAVIGATE', href: checked.data.navigateTo };
        }
        usedLlm = true;
      }
    } catch {
      // Mantiene diagnóstico determinístico exacto.
    }
  }

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: 'inicio-centro-mando',
    input_summary: (cleanQuestion || 'Diagnóstico operativo de Inicio').slice(0, 180),
    output_summary: reply.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      usedLlm,
      usageAvailable,
      priorityActionsCount: priorityActions.length,
    },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Centro de Mando IA · Operaciones',
    usedLlm,
    reply,
    priorityActions,
    uiAction,
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

module.exports = {
  runDashboardCopilot,
  buildPriorityActions,
};
