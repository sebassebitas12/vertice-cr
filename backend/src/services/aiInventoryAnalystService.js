const { Op } = require('sequelize');
const env = require('../config/env');
const {
  AiAgentLog,
  InventoryMovement,
  Product3D,
  Supply,
} = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');

const AGENT_CODE = 'AG-05';
const PROVIDER_TIMEOUT_MS = 18000;

const SYSTEM_PROMPT = `Sos Bruno (AG-05), analista de bodega e inventario del taller de impresión 3D Vértice CR (Desamparados, Costa Rica).
Respondé preguntas del equipo de taller y administración usando EXCLUSIVAMENTE los datos reales de inventario y Kardex entregados en el contexto.
Reglas:
1. Usá español profesional, claro y directo (sin jerga coloquial como "diay", "mae", "compa", dichos populares, emojis ni jerga de programación).
2. Sé concreto: citá nombres reales de filamentos/insumos, cantidades actuales y montos exactos en colones (₡).
3. Nunca inventés SKUs ni movimientos que no estén en el contexto.
4. Recordá que toda reposición o ajuste se confirma manualmente en el Kardex.
5. Respuesta clara de 3 a 6 líneas máximo.`;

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
    text: String(content).trim(),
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
    text: content,
    tokensIn,
    tokensOut,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

function buildDeterministicSummary({ supplies, reorderPlan, totalUnits, investedTotalCrc, publishedProducts, totalProducts }) {
  const critical = reorderPlan.filter((r) => r.urgency === 'CRITICO');
  const low = reorderPlan.filter((r) => r.urgency === 'BAJO');
  const totalReorderCrc = reorderPlan.reduce((acc, r) => acc + r.estimatedCostCrc, 0);

  if (reorderPlan.length === 0) {
    return `Tu bodega está al día: tenés ${totalUnits} unidades en ${supplies.length} insumos (₡${Math.round(
      investedTotalCrc
    ).toLocaleString('es-CR')} invertidos) y ${publishedProducts} de ${totalProducts} piezas 3D publicadas en tienda. No hay filamentos bajo mínimo hoy.`;
  }

  const names = reorderPlan
    .slice(0, 3)
    .map((r) => `${r.name} (${r.stockQty} ud., pedir +${r.recommendedOrderQty})`)
    .join('; ');

  return `Detecté ${critical.length} insumo(s) críticos y ${low.length} bajo mínimo: ${names}. Para reponer al nivel objetivo ocupás aproximadamente ₡${Math.round(
    totalReorderCrc
  ).toLocaleString('es-CR')}. Podés registrar cada entrada desde Ajustar stock en el Kardex.`;
}

async function runInventoryAssistant({ question = '', actorId, actorRole }) {
  const startedAt = Date.now();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [supplies, movements, products] = await Promise.all([
    Supply.findAll({
      where: { is_active: true },
      order: [
        ['stock_qty', 'ASC'],
        ['name', 'ASC'],
      ],
    }),
    InventoryMovement.findAll({
      where: { created_at: { [Op.gte]: thirtyDaysAgo } },
      order: [['created_at', 'DESC']],
      limit: 120,
    }),
    Product3D.findAll({ attributes: ['id', 'name', 'is_published', 'default_polymer'] }),
  ]);

  const consumptionBySupply = new Map();
  for (const m of movements) {
    if (Number(m.qty_delta) < 0) {
      const prev = consumptionBySupply.get(m.supply_id) || 0;
      consumptionBySupply.set(m.supply_id, prev + Math.abs(Number(m.qty_delta)));
    }
  }

  let totalUnits = 0;
  let investedTotalCrc = 0;
  const reorderPlan = [];

  for (const s of supplies) {
    const stockQty = Number(s.stock_qty || 0);
    const minStock = Number(s.min_stock || 0);
    const costCrc = Number(s.cost_crc || 0);
    totalUnits += stockQty;
    investedTotalCrc += stockQty * costCrc;

    if (stockQty <= minStock) {
      const consumed30d = consumptionBySupply.get(s.id) || 0;
      const targetQty = Math.max(minStock * 3, minStock + consumed30d, 6);
      const recommendedOrderQty = Math.max(1, targetQty - stockQty);
      reorderPlan.push({
        supplyId: s.id,
        sku: s.sku,
        name: s.name,
        polymer: s.polymer || s.supply_type,
        stockQty,
        minStock,
        consumed30d,
        recommendedOrderQty,
        estimatedCostCrc: Math.round(recommendedOrderQty * costCrc),
        urgency: stockQty <= 1 ? 'CRITICO' : 'BAJO',
      });
    }
  }

  const publishedProducts = products.filter((p) => p.is_published).length;
  const cleanQuestion = String(question || '').trim();

  let answer = buildDeterministicSummary({
    supplies,
    reorderPlan,
    totalUnits,
    investedTotalCrc,
    publishedProducts,
    totalProducts: products.length,
  });
  let providerModel = 'deterministic-inventory-analyst';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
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
    cleanQuestion.length >= 4 &&
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const snapshot = {
      totalUnits,
      totalSkus: supplies.length,
      investedTotalCrc: Math.round(investedTotalCrc),
      publishedProducts,
      totalProducts: products.length,
      reorderPlan,
      topSupplies: supplies.slice(0, 12).map((s) => ({
        sku: s.sku,
        name: s.name,
        polymer: s.polymer,
        stockQty: Number(s.stock_qty),
        minStock: Number(s.min_stock),
        costCrc: Number(s.cost_crc),
        consumed30d: consumptionBySupply.get(s.id) || 0,
      })),
    };
    const userPrompt = `Pregunta del taller: "${cleanQuestion}"\n\nDatos reales de bodega (JSON):\n${JSON.stringify(
      snapshot
    )}`;
    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(userPrompt)
        : await callGemini(userPrompt);
      if (llmRes.text && llmRes.text.length >= 12) {
        answer = llmRes.text;
        providerModel = llmRes.providerModel;
        tokensIn = llmRes.tokensIn;
        tokensOut = llmRes.tokensOut;
        costUsd = llmRes.costUsd;
        usedLlm = true;
      }
    } catch {
      // Mantiene análisis determinístico con datos reales.
    }
  }

  await AiAgentLog.create({
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: 'inventario',
    input_summary: (cleanQuestion || 'Resumen de reposición de bodega').slice(0, 180),
    output_summary: answer.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      usedLlm,
      lowOrCriticalCount: reorderPlan.length,
      investedTotalCrc: Math.round(investedTotalCrc),
    },
  });

  return {
    agentCode: AGENT_CODE,
    agentName: 'Bruno · Analista de Bodega',
    usedLlm,
    aiUsage: {
      model: providerModel,
      tokensIn,
      tokensOut,
      totalTokens: tokensIn + tokensOut,
      costUsd: Number(costUsd.toFixed(6)),
    },
    answer,
    metrics: {
      totalUnits,
      totalSkus: supplies.length,
      lowOrCriticalCount: reorderPlan.length,
      investedTotalCrc: Math.round(investedTotalCrc),
      estimatedReorderCrc: reorderPlan.reduce((acc, r) => acc + r.estimatedCostCrc, 0),
      publishedProducts,
      totalProducts: products.length,
    },
    reorderPlan,
  };
}

module.exports = {
  runInventoryAssistant,
};
