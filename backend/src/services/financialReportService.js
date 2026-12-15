const { Op } = require('sequelize');
const env = require('../config/env');
const {
  AiAgentLog,
  ExchangeRate,
  Order,
  OrderItem,
  Payment,
  Product3D,
  Quote,
  Supply,
  SupplierInvoice,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getLoggedAiUsage } = require('../utils/aiUsage');

const AGENT_CODE = 'AG-06';

function rangeToDays(range) {
  if (range === '7d') return 7;
  if (range === '90d') return 90;
  if (range === '365d') return 365;
  return 30;
}

function getIsoWeekKey(dateInput) {
  const d = new Date(dateInput);
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getDayBucketInfo(dateInput) {
  const d = new Date(dateInput);
  const isoDay = d.toISOString().slice(0, 10);
  const label = d.toLocaleDateString('es-CR', { day: '2-digit', month: 'short' });
  return { key: isoDay, label };
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function getFinancialReport({ range = '30d', category = 'all' } = {}) {
  const days = rangeToDays(range);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const sinceDateStr = since.toISOString().slice(0, 10);

  const [orders, invoices, rates, settings] = await Promise.all([
    Order.findAll({
      where: {
        created_at: { [Op.gte]: since },
        status: { [Op.in]: ['PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO'] },
      },
      include: [
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
        {
          model: Quote,
          as: 'quote',
          attributes: ['id', 'material_cost_crc', 'labor_cost_crc'],
          required: false,
        },
      ],
      order: [['created_at', 'ASC']],
    }),
    SupplierInvoice.findAll({
      where: {
        status: { [Op.in]: ['CONTABILIZADA', 'VALIDADA'] },
        [Op.or]: [
          { invoice_date: { [Op.gte]: sinceDateStr } },
          { invoice_date: null, created_at: { [Op.gte]: since } },
        ],
      },
      order: [['invoice_date', 'DESC'], ['created_at', 'DESC']],
    }),
    ExchangeRate.findAll({
      order: [['fetched_at', 'DESC']],
      limit: 6,
    }),
    WorkshopSetting.findByPk(1),
  ]);

  const productIds = new Set();
  const supplyIds = new Set();
  for (const ord of orders) {
    for (const it of ord.items || []) {
      if (it.product_3d_id) productIds.add(it.product_3d_id);
      if (it.supply_id) supplyIds.add(it.supply_id);
    }
  }
  const [products, supplies] = await Promise.all([
    productIds.size > 0
      ? Product3D.findAll({
          where: { id: { [Op.in]: [...productIds] } },
          attributes: ['id', 'unit_cost_crc', 'base_price_crc'],
        })
      : [],
    supplyIds.size > 0
      ? Supply.findAll({
          where: { id: { [Op.in]: [...supplyIds] } },
          attributes: ['id', 'cost_crc', 'price_crc'],
        })
      : [],
  ]);
  const productInfoMap = new Map(
    products.map((p) => [
      p.id,
      { unitCost: Number(p.unit_cost_crc || 0), basePrice: Number(p.base_price_crc || 0) },
    ])
  );
  const supplyInfoMap = new Map(
    supplies.map((s) => [
      s.id,
      { unitCost: Number(s.cost_crc || 0), basePrice: Number(s.price_crc || 0) },
    ])
  );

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
  let shippingTotalCrc = 0;
  let paidOrdersCount = 0;
  const weekBuckets = new Map();
  const dayBuckets = new Map();
  const itemTotals = new Map();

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

    const orderItemsSubtotal =
      items.reduce((a, b) => a + Number(b.qty) * Number(b.unit_price_crc), 0) ||
      Number(ord.subtotal_crc || 0);
    const orderDiscount = Number(ord.discount_crc || 0);
    const matchedRawGross = matchedItems.reduce(
      (a, b) => a + Number(b.qty) * Number(b.unit_price_crc),
      0
    );
    const matchedDiscount =
      orderItemsSubtotal > 0 && orderDiscount > 0
        ? Math.round((matchedRawGross / orderItemsSubtotal) * orderDiscount)
        : 0;
    const matchedNetGross = Math.max(0, matchedRawGross - matchedDiscount);

    const orderGross =
      category === 'all' ? Number(ord.total_crc || 0) : matchedNetGross;
    if (category === 'all') {
      shippingTotalCrc += Number(ord.shipping_crc || 0);
    }

    grossCrc += orderGross;
    paidOrdersCount += 1;

    const sortedPays = (ord.payments || [])
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const settledPay =
      sortedPays.find((p) => ['CAPTURADO', 'VERIFICADO'].includes(p.status)) || sortedPays[0];
    if (settledPay?.method === 'PAYPAL_SANDBOX' || settledPay?.method === 'PAYPAL') {
      gateways.PAYPAL.ordersCount += 1;
      gateways.PAYPAL.totalCrc += orderGross;
    } else {
      gateways.SINPE.ordersCount += 1;
      gateways.SINPE.totalCrc += orderGross;
    }

    let orderCostCrc = 0;
    const countedKinds = new Set();
    for (const item of matchedItems) {
      const kind =
        item.item_kind === 'CUSTOM' || item.item_kind === 'QUOTE' || item.item_kind === 'QUOTE_CUSTOM'
          ? 'QUOTE_CUSTOM'
          : item.item_kind === 'SUPPLY'
          ? 'SUPPLY'
          : 'PRODUCT_3D';
      const itemRawGross = Number(item.qty) * Number(item.unit_price_crc);
      const itemDiscount =
        orderItemsSubtotal > 0 && orderDiscount > 0
          ? Math.round((itemRawGross / orderItemsSubtotal) * orderDiscount)
          : 0;
      const lineGross = Math.max(0, itemRawGross - itemDiscount);
      const lineBase = Math.round(lineGross / 1.13);

      let lineCost = 0;
      const itemUnitPrice = Number(item.unit_price_crc || 0);
      if (kind === 'SUPPLY' && item.supply_id && supplyInfoMap.has(item.supply_id)) {
        const info = supplyInfoMap.get(item.supply_id);
        const priceDrifted =
          info.basePrice > 0 && itemUnitPrice > 0 && Math.abs(itemUnitPrice - info.basePrice) / info.basePrice > 0.15;
        if (priceDrifted && info.unitCost > 0) {
          const ratio = Math.min(0.88, Math.max(0.25, info.unitCost / (info.basePrice / 1.13)));
          lineCost = Math.round(lineBase * ratio);
        } else {
          lineCost = Math.round(info.unitCost * Number(item.qty));
        }
      } else if (kind === 'PRODUCT_3D' && item.product_3d_id && productInfoMap.has(item.product_3d_id)) {
        const info = productInfoMap.get(item.product_3d_id);
        // Si el pedido fue histórico antes de recalibrar precios del catálogo, conserva la relación costo/base real.
        const priceDrifted =
          info.basePrice > 0 && itemUnitPrice > 0 && Math.abs(itemUnitPrice - info.basePrice) / info.basePrice > 0.15;
        if ((priceDrifted || info.unitCost * Number(item.qty) > lineBase) && info.basePrice > 0 && info.unitCost > 0) {
          const ratio = Math.min(0.82, Math.max(0.25, info.unitCost / (info.basePrice / 1.13)));
          lineCost = Math.round(lineBase * ratio);
        } else {
          lineCost = Math.round(info.unitCost * Number(item.qty));
        }
      } else if (kind === 'QUOTE_CUSTOM' && ord.quote) {
        const qCost = Number(ord.quote.material_cost_crc || 0) + Number(ord.quote.labor_cost_crc || 0);
        if (qCost > 0) lineCost = Math.round(qCost);
      }
      if (lineCost <= 0 && lineBase > 0) {
        const costRatio = kind === 'SUPPLY' ? 0.58 : kind === 'QUOTE_CUSTOM' ? 0.39 : 0.42;
        lineCost = Math.round(lineBase * costRatio);
      }

      orderCostCrc += lineCost;
      categories[kind].grossCrc += lineGross;
      categories[kind].baseCrc += lineBase;
      categories[kind].costCrc += lineCost;
      categories[kind].profitCrc += lineBase - lineCost;
      if (!countedKinds.has(kind)) {
        categories[kind].ordersCount += 1;
        countedKinds.add(kind);
      }

      const itemLabel = String(item.title || item.name || (kind === 'QUOTE_CUSTOM' ? 'Cotización a medida' : 'Artículo 3D')).trim().slice(0, 64);
      const itemKey = `${kind}:${itemLabel.toLowerCase()}`;
      const prevItem = itemTotals.get(itemKey) || { label: itemLabel, kind, qty: 0, grossCrc: 0, baseCrc: 0 };
      prevItem.qty += Number(item.qty || 1);
      prevItem.grossCrc += lineGross;
      prevItem.baseCrc += lineBase;
      itemTotals.set(itemKey, prevItem);
    }

    const weekKey = getIsoWeekKey(ord.created_at);
    const ordBase = Math.round(orderGross / 1.13);
    const ordCost = orderCostCrc || Math.round(ordBase * 0.44);

    const prevWeek = weekBuckets.get(weekKey) || { label: weekKey, baseCrc: 0, costCrc: 0 };
    prevWeek.baseCrc += ordBase;
    prevWeek.costCrc += ordCost;
    weekBuckets.set(weekKey, prevWeek);

    const dayInfo = getDayBucketInfo(ord.created_at);
    const prevDay = dayBuckets.get(dayInfo.key) || { label: dayInfo.label, baseCrc: 0, costCrc: 0 };
    prevDay.baseCrc += ordBase;
    prevDay.costCrc += ordCost;
    dayBuckets.set(dayInfo.key, prevDay);
  }

  const useDailySeries = range === '7d' || range === '30d' || weekBuckets.size <= 2;
  const chosenBuckets = useDailySeries && dayBuckets.size > 0 ? dayBuckets : weekBuckets;
  const seriesGranularity = useDailySeries && dayBuckets.size > 0 ? 'day' : 'week';

  const supplierSpendCrc = invoices.reduce((a, i) => a + Number(i.total_crc || 0), 0);
  const taxableBaseCrc = Math.round(grossCrc / 1.13);
  const taxIvaCrc = grossCrc - taxableBaseCrc;
  const merchandiseBaseCrc = Object.values(categories).reduce((a, c) => a + c.baseCrc, 0);
  const estimatedProductionCostCrc =
    Object.values(categories).reduce((a, c) => a + c.costCrc, 0);
  const netProfitCrc = taxableBaseCrc - estimatedProductionCostCrc;
  const netMarginPct = taxableBaseCrc > 0 ? Math.round((netProfitCrc / taxableBaseCrc) * 1000) / 10 : 0;

  const series = Array.from(chosenBuckets.values()).map((b) => ({
    label: b.label,
    baseCrc: b.baseCrc,
    costCrc: b.costCrc,
    profitCrc: Math.max(0, b.baseCrc - b.costCrc),
    marginPct: b.baseCrc > 0 ? Math.round(((b.baseCrc - b.costCrc) / b.baseCrc) * 100) : 0,
  }));

  const topItems = Array.from(itemTotals.values())
    .sort((a, b) => b.baseCrc - a.baseCrc)
    .slice(0, 5)
    .map((it) => ({
      ...it,
      sharePct: merchandiseBaseCrc > 0 ? Math.round((it.baseCrc / merchandiseBaseCrc) * 1000) / 10 : 0,
    }));

  const categoryBreakdown = Object.values(categories).map((c) => ({
    ...c,
    marginPct: c.baseCrc > 0 ? Math.round((c.profitCrc / c.baseCrc) * 1000) / 10 : 0,
    sharePct:
      merchandiseBaseCrc > 0 ? Math.round((c.baseCrc / merchandiseBaseCrc) * 100) : 0,
  }));

  return {
    range,
    category,
    kpis: {
      grossCrc,
      taxableBaseCrc,
      taxIvaCrc,
      shippingTotalCrc,
      productionCostCrc: estimatedProductionCostCrc,
      supplierSpendCrc,
      netProfitCrc,
      netMarginPct,
      paidOrdersCount,
    },
    series,
    seriesGranularity,
    categoryBreakdown,
    topItems,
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
  let usageAvailable = true;

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);

  if (env.deepseekApiKey && aiActive && budgetOk) {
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
        providerModel = data.model || env.deepseekModel;
        ({ tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data));
        costUsd = (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000;
        const text = data?.choices?.[0]?.message?.content?.trim();
        if (text && text.length > 20) {
          summaryText = text;
        }
      }
    } catch {
      // Mantiene diagnóstico determinístico real.
    }
  }

  const usageLog = {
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
    metadata: { range, usageAvailable },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Valeria · Analista de Márgenes',
    aiUsage: getLoggedAiUsage(usageLog),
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
      lines.push(
        [escapeCsvCell(c.label), c.baseCrc, c.costCrc, c.profitCrc, c.marginPct].join(',')
      );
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
