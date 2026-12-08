const { Op } = require('sequelize');
const { z } = require('zod');
const env = require('../config/env');
const {
  AiAgentLog,
  QuoteRequest,
  RequestAttachment,
  Supply,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { calculateQuoteTotals } = require('./quoteFormula');

const DEFAULT_POLYMER_RATES = {
  PLA: 14,
  'PLA+': 14,
  PETG: 18,
  ABS: 22,
  ASA: 24,
  TPU: 28,
};

const AGENT_CODE = 'AG-03';
const PROVIDER_TIMEOUT_MS = 18000;
const ALLOWED_POLYMERS = ['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'];

const estimatorOutputSchema = z.object({
  suggestedPolymer: z.enum(['PLA+', 'PETG', 'ASA', 'ABS', 'TPU']),
  weightGrams: z.coerce.number().min(5).max(3000),
  printHours: z.coerce.number().min(0.2).max(96),
  wastePct: z.coerce.number().min(3).max(30).default(8),
  cadFixedCrc: z.coerce.number().min(0).max(50000).default(0),
  marginPct: z.coerce.number().min(20).max(150).default(55),
  validityDays: z.coerce.number().int().min(3).max(21).default(7),
  rationale: z.string().trim().min(10).max(420),
  clientNoteDraft: z.string().trim().max(400).default(''),
});

const SYSTEM_PROMPT = `Sos Tomás (AG-03), calculador de cotizaciones FDM del taller Vértice CR (Desamparados, San José, Costa Rica).
Tu tarea es sugerir parámetros técnicos realistas de impresión 3D para que el operador humano los revise antes de cotizar.
Reglas obligatorias:
1. Usá español cotidiano de Costa Rica en voseo (sin emojis ni jerga de software).
2. Elegí el polímero técnico correcto:
   - PETG: mecanismos, tapas a presión, piezas con calor hasta 78 °C, humedad, soportes con peso o uso diario.
   - ASA: exterior, sol directo, carro, moto o bicicleta en Costa Rica.
   - ABS: calor industrial (>80 °C) en interior.
   - TPU: piezas flexibles, empaques, fundas o topes.
   - PLA+: decoración interior, figuras, organizadores livianos sin calor.
3. Si hay archivo 3D (.STL o .3MF), cadFixedCrc debe ser 0 (salvo que la descripción pida rediseño). Si solo hay fotos o texto, sugerí entre 3000 y 6500 colones de CAD por lote.
4. Devolvé EXCLUSIVAMENTE un JSON válido sin markdown:
{
  "suggestedPolymer": "PLA+ | PETG | ASA | ABS | TPU",
  "weightGrams": 58,
  "printHours": 2.4,
  "wastePct": 8,
  "cadFixedCrc": 4500,
  "marginPct": 55,
  "validityDays": 7,
  "rationale": "Explicación técnica corta de por qué sugerís ese polímero, peso, horas y CAD.",
  "clientNoteDraft": "Nota breve y clara para el cliente en Mis pedidos (sin prometer fechas imposibles)."
}`;

function normalizeText(raw) {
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

async function isMonthlyBudgetAvailable() {
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);
  const spent = await AiAgentLog.sum('cost_usd', {
    where: { created_at: { [Op.gte]: startOfMonth }, status: 'OK' },
  });
  const cap = Number.isFinite(env.aiAdvisorMonthlyBudgetUsd) ? env.aiAdvisorMonthlyBudgetUsd : 15;
  return Number(spent || 0) < cap;
}

function pickPolymerDeterministic(description, desiredPolymer) {
  if (desiredPolymer && ALLOWED_POLYMERS.includes(desiredPolymer)) {
    return desiredPolymer;
  }
  const lower = normalizeText(description);
  if (/sol|carro|auto|moto|bici|exterior|porton|patio|jardin/.test(lower)) return 'ASA';
  if (/flexible|goma|hule|tope|funda|empaque|amortiguador/.test(lower)) return 'TPU';
  if (/motor|cautin|soldadura|horno|alta temperatura/.test(lower)) return 'ABS';
  if (
    /tapa|presion|encaj|broche|bisagra|soporte|gancho|repuesto|engranaje|rosca|portavasos|cafe|caliente|mecanismo|articulad|audifono|estuche/.test(
      lower
    )
  ) {
    return 'PETG';
  }
  return 'PLA+';
}

function buildDeterministicEstimate(quoteRequest, settings) {
  const attachments = quoteRequest.attachments || [];
  const model3d = attachments.find((a) => a.file_kind === 'MODEL_3D');
  const hasModel3d = Boolean(model3d);
  const polymer = pickPolymerDeterministic(
    quoteRequest.description,
    quoteRequest.desired_polymer
  );

  let weightGrams = 55;
  let printHours = 2.2;
  let sourceDetail = 'referencias visuales y descripción';

  const meta = model3d?.parsed_meta || {};
  const volumeCm3 = Number(meta.volumeCm3 || 0);
  const bbox = meta.boundingBoxMm || meta.dimensionsMm || null;

  if (volumeCm3 > 0.5) {
    // Effective FDM infill (~35% solid + walls) * ~1.25 g/cm3 + 12% supports
    const effectiveGrams = Math.round(volumeCm3 * 0.48);
    weightGrams = Math.max(12, Math.min(1800, effectiveGrams));
    const gramsPerHour = polymer === 'TPU' ? 12 : polymer === 'ASA' ? 16 : 22;
    printHours = Number(Math.max(0.5, weightGrams / gramsPerHour).toFixed(1));
    sourceDetail = `volumen 3D (${volumeCm3.toFixed(1)} cm³)`;
  } else if (bbox && Number(bbox.x) > 0 && Number(bbox.y) > 0 && Number(bbox.z) > 0) {
    const boxCm3 = (Number(bbox.x) * Number(bbox.y) * Number(bbox.z)) / 1000;
    weightGrams = Math.max(15, Math.min(1500, Math.round(boxCm3 * 0.14)));
    printHours = Number(Math.max(0.6, weightGrams / 20).toFixed(1));
    sourceDetail = `caja 3D (${Math.round(bbox.x)}×${Math.round(bbox.y)}×${Math.round(bbox.z)} mm)`;
  } else {
    const dims = quoteRequest.dimensions_cm || {};
    const w = Number(dims.ancho || dims.width || 0);
    const h = Number(dims.alto || dims.height || 0);
    const d = Number(dims.fondo || dims.depth || 0);
    const nonZero = [w, h, d].filter((n) => Number.isFinite(n) && n > 0);
    if (nonZero.length >= 2) {
      const approxBox =
        nonZero.length === 3
          ? nonZero[0] * nonZero[1] * nonZero[2]
          : nonZero[0] * nonZero[1] * Math.min(nonZero[0], nonZero[1]) * 0.6;
      weightGrams = Math.max(18, Math.min(1200, Math.round(approxBox * 0.16)));
      printHours = Number(Math.max(0.8, weightGrams / 20).toFixed(1));
      sourceDetail = `medidas indicadas (${nonZero.join('×')} cm)`;
    }
  }

  const wastePct = Number(settings?.default_waste_pct ?? 8);
  const marginPct = Number(settings?.default_margin_pct ?? 55);
  const validityDays = Number(settings?.quote_validity_days ?? 7);
  const cadFixedCrc = hasModel3d ? 0 : 4500;

  const polymerReason =
    polymer === 'PETG'
      ? 'PETG da mejor tenacidad y aguanta calor moderado sin deformarse'
      : polymer === 'ASA'
      ? 'ASA soporta sol directo y exteriores en Costa Rica'
      : polymer === 'TPU'
      ? 'TPU 95A absorbe impactos y permite flexión controlada'
      : polymer === 'ABS'
      ? 'ABS tolera temperaturas internas más altas'
      : 'PLA+ ofrece excelente detalle estético mate para uso en interior';

  return {
    suggestedPolymer: polymer,
    weightGrams,
    printHours,
    wastePct,
    cadFixedCrc,
    marginPct,
    validityDays,
    rationale: `Se sugiere ${polymer} (${polymerReason}). Estimación base con ${sourceDetail}: ${weightGrams} g · ${printHours} h · ${wastePct} % merma${
      cadFixedCrc > 0 ? ' + ajuste CAD por lote' : ' (sin cargo CAD, trae archivo 3D)'
    }.`,
    clientNoteDraft: `Incluye impresión en ${polymer}${
      cadFixedCrc > 0 ? ' y modelado CAD a medida' : ' sobre tu archivo 3D'
    }. Producción estimada de 2 a 3 días hábiles tras aprobar.`,
  };
}

async function callDeepseek(userPrompt) {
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
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  const tokensIn = Number(data?.usage?.prompt_tokens || 0);
  const tokensOut = Number(data?.usage?.completion_tokens || 0);
  return {
    providerModel: env.deepseekModel,
    raw: content,
    tokensIn,
    tokensOut,
    costUsd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
  };
}

async function callGemini(userPrompt) {
  const modelName = env.geminiModel || 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }] }],
        generationConfig: { temperature: 0.2 },
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const content = parts.map((p) => p.text || '').join('\n').trim();
  const tokensIn = Number(data?.usageMetadata?.promptTokenCount || 0);
  const tokensOut = Number(data?.usageMetadata?.candidatesTokenCount || 0);
  return {
    providerModel: modelName,
    raw: content,
    tokensIn,
    tokensOut,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

async function estimateQuoteForWorkshop({
  quoteRequestId,
  operatorNote = '',
  history = [],
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const quoteRequest = await QuoteRequest.findByPk(quoteRequestId, {
    include: [{ model: RequestAttachment, as: 'attachments' }],
  });
  if (!quoteRequest) {
    throw new AppError(404, 'QUOTE_NOT_FOUND', 'Solicitud de cotización no encontrada');
  }

  const [settings, supplies] = await Promise.all([
    WorkshopSetting.findByPk(1),
    Supply.findAll({
      where: { is_active: true, supply_type: 'FILAMENTO' },
      order: [['stock_qty', 'DESC']],
    }),
  ]);

  const cleanNote = String(operatorNote || '').trim();
  const fallback = buildDeterministicEstimate(quoteRequest, settings);
  if (cleanNote) {
    const lowerNote = normalizeText(cleanNote);
    if (/\basa\b/.test(lowerNote)) fallback.suggestedPolymer = 'ASA';
    else if (/\babs\b/.test(lowerNote)) fallback.suggestedPolymer = 'ABS';
    else if (/\btpu\b/.test(lowerNote)) fallback.suggestedPolymer = 'TPU';
    else if (/\bpetg\b/.test(lowerNote)) fallback.suggestedPolymer = 'PETG';
    else if (/\bpla\b/.test(lowerNote)) fallback.suggestedPolymer = 'PLA+';

    if (/0\.6|boquilla 0\.6|mas rapido/.test(lowerNote)) {
      fallback.printHours = Number(Math.max(0.4, fallback.printHours * 0.72).toFixed(1));
    }
    if (/relleno|solido|reforz|torque|fuerza|engranaje/.test(lowerNote)) {
      fallback.weightGrams = Math.round(fallback.weightGrams * 1.25);
      fallback.printHours = Number((fallback.printHours * 1.2).toFixed(1));
    }
    fallback.rationale = `Sobre tu consulta ("${cleanNote}"): ajusté la sugerencia a ${fallback.suggestedPolymer} (${fallback.weightGrams} g · ${fallback.printHours} h · ${fallback.wastePct} % merma). Revisá los valores en la calculadora antes de enviar al cliente.`;
  }

  let estimate = fallback;
  let providerModel = 'deterministic-fdm-estimator';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usedLlm = false;

  const canUseLlm =
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey)) &&
    (await isMonthlyBudgetAvailable());

  if (canUseLlm) {
    const attachmentsSummary = (quoteRequest.attachments || []).map((a) => ({
      kind: a.file_kind,
      filename: a.original_filename,
      parsedMeta: a.parsed_meta || {},
    }));
    const historyLines = Array.isArray(history)
      ? history
          .slice(-6)
          .map((h) => `${h.role === 'user' ? 'Operador' : 'Tomás'}: ${String(h.text || '').slice(0, 220)}`)
          .join('\n')
      : '';
    const userPrompt = [
      `Código: ${quoteRequest.code}`,
      `Cantidad solicitada: ${quoteRequest.quantity || 1}`,
      `Material deseado por cliente: ${quoteRequest.desired_polymer || 'No especificado'}`,
      `Medidas reportadas (cm): ${JSON.stringify(quoteRequest.dimensions_cm || {})}`,
      `Descripción del cliente: "${quoteRequest.description}"`,
      `Adjuntos: ${JSON.stringify(attachmentsSummary)}`,
      `Estimación base de referencia: ${JSON.stringify(fallback)}`,
      historyLines ? `Historial del debate técnico:\n${historyLines}` : '',
      cleanNote
        ? `Pregunta o criterio del operador del taller para debatir: "${cleanNote}". Respondé directamente a su duda en "rationale" (en voseo tico, práctico y técnico) y ajustá los parámetros si corresponde.`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(userPrompt)
        : await callGemini(userPrompt);
      const parsed = tryParseJson(llmRes.raw);
      const checked = estimatorOutputSchema.safeParse(parsed);
      if (checked.success) {
        estimate = checked.data;
        providerModel = llmRes.providerModel;
        tokensIn = llmRes.tokensIn;
        tokensOut = llmRes.tokensOut;
        costUsd = llmRes.costUsd;
        usedLlm = true;
      }
    } catch {
      // Fallback determinístico ya calculado arriba; no frena al taller.
    }
  }

  const matchingSupply =
    supplies.find(
      (s) =>
        String(s.polymer || '').toUpperCase() === estimate.suggestedPolymer.toUpperCase() &&
        Number(s.stock_qty) > 0
    ) ||
    supplies.find((s) => Number(s.stock_qty) > 0) ||
    null;

  const polymerRates =
    (settings?.polymer_rates && typeof settings.polymer_rates === 'object'
      ? settings.polymer_rates
      : null) || DEFAULT_POLYMER_RATES;
  const polymerRateCrcG = Number(
    polymerRates[estimate.suggestedPolymer] || DEFAULT_POLYMER_RATES[estimate.suggestedPolymer] || 18
  );
  const machineRateCrcHour = Number(settings?.machine_rate_crc_hour || 1150);

  const previewTotals = calculateQuoteTotals({
    polymer: estimate.suggestedPolymer,
    quantity: quoteRequest.quantity || 1,
    weightGrams: estimate.weightGrams,
    polymerRateCrcG,
    wastePct: estimate.wastePct,
    printHours: estimate.printHours,
    machineRateCrcHour,
    cadFixedCrc: estimate.cadFixedCrc,
    marginPct: estimate.marginPct,
    validityDays: estimate.validityDays,
  });

  await AiAgentLog.create({
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: quoteRequest.code,
    input_summary: `Estimar ${quoteRequest.code} (${quoteRequest.description.slice(0, 120)})`,
    output_summary: `${estimate.suggestedPolymer} · ${estimate.weightGrams}g · ${estimate.printHours}h · Total sugerido ₡${previewTotals.totalClientCrc}`,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      quoteRequestId: quoteRequest.id,
      usedLlm,
      suggestedSupplyId: matchingSupply?.id || null,
    },
  });

  return {
    agentCode: AGENT_CODE,
    agentName: 'Tomás · Calculador de Cotizaciones',
    humanReviewRequired: true,
    usedLlm,
    suggestion: {
      ...estimate,
      suggestedSupplyId: matchingSupply?.id || null,
      suggestedSupplyName: matchingSupply
        ? `${matchingSupply.name} (${matchingSupply.stock_qty} en stock)`
        : null,
      polymerRateCrcG,
      machineRateCrcHour,
      previewTotals,
    },
  };
}

module.exports = {
  estimateQuoteForWorkshop,
  buildDeterministicEstimate,
};
