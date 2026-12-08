const { Op } = require('sequelize');
const env = require('../config/env');
const {
  AiAgentLog,
  ExchangeRate,
  Order,
  OrderItem,
  Payment,
  SupplierInvoice,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const { safeExternalFetch } = require('../utils/ssrfGuard');

const AGENT_CODE = 'AG-06';

function rangeToDays(range) {
  if (range === '7d') return 7;
  if (range === '90d') return 90;
  if (range === '365d') return 365;
  return 30;
}

async function getFinancialReport({ range = '30d', category = 'all' } = {}) {
  const days = rangeToDays(range);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [orders, invoices, rates, settings] = await Promise.all([
    Order.findAll({
      where: {
        created_at: { [Op.gte]: since },
        status: { [Op.in]: ['PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO'] },
      },
      include: [
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
      order: [['created_at', 'ASC']],
    }),
    SupplierInvoice.findAll({
      where: {
        created_at: { [Op.gte]: since },
        status: 'CONTABILIZADA',
      },
      order: [['created_at', 'DESC']],
    }),
    ExchangeRate.findAll({
      order: [['fetched_at', 'DESC']],
      limit: 6,
    }),
    WorkshopSetting.findByPk(1),
  ]);

  const categories = {
    PRODUCT_3D: { key: 'PRODUCT_3D', label: 'Piezas 3D catálogo', grossCrc: 0, baseCrc: 0, costCrc: 0, profitCrc: 0, ordersCount: 0 },
    QUOTE_CUSTOM: { key: 'QUOTE_CUSTOM', label: 'Cotizaciones a medida', grossCrc: 0, baseCrc: 0, costCrc: 0, profitCrc: 0, ordersCount: 0 },
    SUPPLY: { key: 'SUPPLY', label: 'Filamentos e insumos', grossCrc: 0, baseCrc: 0, costCrc: 0, profitCrc: 0, ordersCount: 0 },
  };

  const gateways = {
    SINPE: { method: 'SINPE', ordersCount: 0, totalCrc: 0 },
    PAYPAL: { method: 'PAYPAL', ordersCount: 0, totalCrc: 0 },
  };

  let grossCrc = 0;
  let paidOrdersCount = 0;
  const buckets = new Map();

  for (const ord of orders) {
    const items = ord.items || [];
    const matchedItems =
      category === 'all'
        ? items
        : items.filter((i) => {
            const k = String(i.item_kind || '').toUpperCase();
            const c = category.toUpperCase();
            if (c === 'QUOTE_CUSTOM') return k === 'CUSTOM' || k === 'QUOTE' || k === 'QUOTE_CUSTOM';
            return k === c;
          });

    if (category !== 'all' && matchedItems.length === 0) continue;

    const orderGross =
      category === 'all'
        ? Number(ord.total_crc || 0)
        : matchedItems.reduce((a, b) => a + Number(b.qty) * Number(b.unit_price_crc), 0);

    grossCrc += orderGross;
    paidOrdersCount += 1;

    const pay = (ord.payments || [])[0];
    if (pay?.method === 'PAYPAL_SANDBOX' || pay?.method === 'PAYPAL') {
      gateways.PAYPAL.ordersCount += 1;
      gateways.PAYPAL.totalCrc += orderGross;
    } else {
      gateways.SINPE.ordersCount += 1;
      gateways.SINPE.totalCrc += orderGross;
    }

    for (const item of items) {
      const kind =
        item.item_kind === 'CUSTOM' || item.item_kind === 'QUOTE' || item.item_kind === 'QUOTE_CUSTOM'
          ? 'QUOTE_CUSTOM'
          : item.item_kind === 'SUPPLY'
          ? 'SUPPLY'
          : 'PRODUCT_3D';
      const lineGross = Number(item.qty) * Number(item.unit_price_crc);
      const lineBase = Math.round(lineGross / 1.13);
      const costRatio = kind === 'SUPPLY' ? 0.58 : kind === 'QUOTE_CUSTOM' ? 0.39 : 0.42;
      const lineCost = Math.round(lineBase * costRatio);
      categories[kind].grossCrc += lineGross;
      categories[kind].baseCrc += lineBase;
      categories[kind].costCrc += lineCost;
      categories[kind].profitCrc += lineBase - lineCost;
      categories[kind].ordersCount += 1;
    }

    const d = new Date(ord.created_at);
    const weekKey = `${d.getUTCFullYear()}-W${String(Math.ceil((d.getUTCDate() + 6) / 7)).padStart(2, '0')}`;
    const prev = buckets.get(weekKey) || { label: weekKey, baseCrc: 0, costCrc: 0 };
    const ordBase = Math.round(orderGross / 1.13);
    prev.baseCrc += ordBase;
    prev.costCrc += Math.round(ordBase * 0.44);
    buckets.set(weekKey, prev);
  }

  const supplierSpendCrc = invoices.reduce((a, i) => a + Number(i.total_crc || 0), 0);
  const taxableBaseCrc = Math.round(grossCrc / 1.13);
  const taxIvaCrc = grossCrc - taxableBaseCrc;
  const estimatedProductionCostCrc =
    Object.values(categories).reduce((a, c) => a + c.costCrc, 0) ||
    Math.round(taxableBaseCrc * 0.44);
  const netProfitCrc = taxableBaseCrc - estimatedProductionCostCrc;
  const netMarginPct = taxableBaseCrc > 0 ? Math.round((netProfitCrc / taxableBaseCrc) * 1000) / 10 : 0;

  const series = Array.from(buckets.values()).map((b) => ({
    label: b.label,
    baseCrc: b.baseCrc,
    costCrc: b.costCrc,
    marginPct: b.baseCrc > 0 ? Math.round(((b.baseCrc - b.costCrc) / b.baseCrc) * 100) : 0,
  }));

  const categoryBreakdown = Object.values(categories).map((c) => ({
    ...c,
    marginPct: c.baseCrc > 0 ? Math.round((c.profitCrc / c.baseCrc) * 1000) / 10 : 0,
    sharePct: taxableBaseCrc > 0 ? Math.round((c.baseCrc / taxableBaseCrc) * 100) : 0,
  }));

  return {
    range,
    category,
    kpis: {
      grossCrc,
      taxableBaseCrc,
      taxIvaCrc,
      productionCostCrc: estimatedProductionCostCrc,
      supplierSpendCrc,
      netProfitCrc,
      netMarginPct,
      paidOrdersCount,
    },
    series,
    categoryBreakdown,
    gateways: Object.values(gateways),
    exchangeHistory: rates.map((r) => ({
      id: r.id,
      buyRate: Number(r.buy_rate),
      sellRate: Number(r.sell_rate),
      source: r.source,
      fetchedAt: r.fetched_at,
    })),
    polymerRatesCrc: settings?.polymer_rates_crc || { PLA: 18, 'PLA+': 20, PETG: 22, ASA: 26, TPU: 30 },
    notifyWeeklyReport: Boolean(settings?.notify_weekly_report ?? true),
  };
}

async function runValeriaBrief({ range = '30d', actorId, actorRole }) {
  const startedAt = Date.now();
  const report = await getFinancialReport({ range });

  const bestCat = [...report.categoryBreakdown].sort((a, b) => b.marginPct - a.marginPct)[0];
  const currentAsa = Number(report.polymerRatesCrc?.ASA || 26);
  const suggestedAsa = currentAsa < 28 ? currentAsa + 2 : currentAsa;

  let summaryText = `En los últimos ${range}, generaste ₡${report.kpis.grossCrc.toLocaleString(
    'es-CR'
  )} brutos (IVA 13 %: ₡${report.kpis.taxIvaCrc.toLocaleString('es-CR')}) con un margen neto estimado de ${
    report.kpis.netMarginPct
  } %. La línea más rentable es ${bestCat?.label || 'Cotizaciones a medida'} (${
    bestCat?.marginPct || 0
  } %).`;

  let providerModel = 'deterministic-financial-analyst';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;

  if (env.deepseekApiKey) {
    try {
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
              {
                role: 'system',
                content:
                  'Sos Valeria (AG-06), analista financiera del taller Vértice CR (Costa Rica). Dá un diagnóstico ejecutivo breve de 3 líneas en español profesional y claro (sin jerga coloquial como "diay", "compa", "arroz con pollo" ni dichos populares, sin emojis), usando solo los datos reales recibidos.',
              },
              {
                role: 'user',
                content: JSON.stringify({
                  kpis: report.kpis,
                  categories: report.categoryBreakdown,
                  polymerRatesCrc: report.polymerRatesCrc,
                }),
              },
            ],
          }),
        },
        15000
      );
      if (res.ok) {
        const data = await res.json();
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text && text.length > 20) {
          summaryText = text;
          providerModel = env.deepseekModel;
          tokensIn = Number(data?.usage?.prompt_tokens || 0);
          tokensOut = Number(data?.usage?.completion_tokens || 0);
          costUsd = (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000;
        }
      }
    } catch {
      // Mantiene diagnóstico determinístico real.
    }
  }

  await AiAgentLog.create({
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    session_id: `reportes-${range}`,
    input_summary: `Diagnóstico financiero ${range}`,
    output_summary: summaryText.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: { range },
  });

  return {
    agentCode: AGENT_CODE,
    agentName: 'Valeria · Analista de Márgenes',
    summary: summaryText,
    bestCategory: bestCat || null,
    suggestedRateChange: {
      polymer: 'ASA',
      currentCrcG: currentAsa,
      suggestedCrcG: suggestedAsa,
      reason: 'Ajuste preventivo para proteger margen neto ante variación de compra de bobinas ASA.',
    },
  };
}

async function applyPolymerRate({ polymer, newRateCrcG, actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (!settings) {
    throw new AppError('Configuración del taller no encontrada', 404, 'SETTINGS_NOT_FOUND');
  }
  const prevRates = { ...(settings.polymer_rates_crc || {}) };
  const nextRates = { ...prevRates, [polymer]: Number(newRateCrcG) };
  await settings.update({ polymer_rates_crc: nextRates });

  await recordAudit({
    eventCode: 'POLYMER_RATE_UPDATED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    beforeData: { [polymer]: prevRates[polymer] },
    afterData: { [polymer]: Number(newRateCrcG) },
  });

  return { polymerRatesCrc: nextRates };
}

async function toggleWeeklyReport({ enabled, actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (!settings) {
    throw new AppError('Configuración del taller no encontrada', 404, 'SETTINGS_NOT_FOUND');
  }
  await settings.update({ notify_weekly_report: Boolean(enabled) });
  await recordAudit({
    eventCode: 'WEEKLY_REPORT_TOGGLED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    afterData: { notify_weekly_report: Boolean(enabled) },
  });
  return { notifyWeeklyReport: Boolean(enabled) };
}

async function exportFinancialCsv({ range = '30d', mode = 'summary' } = {}) {
  const report = await getFinancialReport({ range });
  const lines = [];
  if (mode === 'iva') {
    lines.push('Periodo,Pedidos_Pagados,Ingresos_Brutos_CRC,Base_Imponible_CRC,IVA_13_Hacienda_CRC');
    lines.push(
      `${range},${report.kpis.paidOrdersCount},${report.kpis.grossCrc},${report.kpis.taxableBaseCrc},${report.kpis.taxIvaCrc}`
    );
  } else {
    lines.push('Categoria,Base_CRC,Costo_Estimado_CRC,Ganancia_Neta_CRC,Margen_Pct');
    for (const c of report.categoryBreakdown) {
      lines.push(`"${c.label}",${c.baseCrc},${c.costCrc},${c.profitCrc},${c.marginPct}`);
    }
  }
  return lines.join('\n');
}

module.exports = {
  getFinancialReport,
  runValeriaBrief,
  applyPolymerRate,
  toggleWeeklyReport,
  exportFinancialCsv,
};
