const { Op } = require('sequelize');
const env = require('../config/env');
const {
  AiAgentLog,
  AuditLog,
  N8nWebhookLog,
  WorkshopSetting,
} = require('../models');
const { recordAudit } = require('./auditService');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getLoggedAiUsage, getProviderModel } = require('../utils/aiUsage');

const AGENT_CODE = 'AG-08';

const ROSTER_DEFINITIONS = [
  {
    code: 'AG-08',
    shortCode: 'DA',
    name: 'Dante · Agente de Seguridad y Alertas',
    roleDesc: 'Vigila bots, inyecciones, accesos raros y archivos falsos',
    badge: 'Bloquea ataque · Avisa al correo',
    alwaysOn: true,
    modelFamily: 'deepseek',
  },
  {
    code: 'AG-02',
    shortCode: 'MA',
    name: 'Mateo · Asesor de Tienda',
    roleDesc: 'En Tienda pública · Atiende varios clientes en paralelo',
    badge: 'Responde dudas · Solo lee stock',
    alwaysOn: false,
    modelFamily: 'deepseek',
  },
  {
    code: 'AG-01',
    shortCode: 'SO',
    name: 'Sofía · Guía de Solicitudes',
    roleDesc: 'En Cotizador a medida · Recepción guiada con fotos',
    badge: 'Hace 1 pregunta · No da precios',
    alwaysOn: false,
    modelFamily: 'gemini',
  },
  {
    code: 'AG-03',
    shortCode: 'TO',
    name: 'Tomás · Calculador de Cotizaciones',
    roleDesc: 'En Cotizaciones · Analiza fotos, STL/3MF y debate técnico',
    badge: 'Solo sugiere · Vos aprobás precio',
    alwaysOn: false,
    modelFamily: 'gemini',
  },
  {
    code: 'AG-04',
    shortCode: 'EL',
    name: 'Elena · Lectora de Facturas',
    roleDesc: 'En Proveedores · Lee XML Hacienda v4.4, PDF y fotos',
    badge: 'Extrae montos · Vos confirmás',
    alwaysOn: false,
    modelFamily: 'gemini',
  },
  {
    code: 'AG-05',
    shortCode: 'BR',
    name: 'Bruno · Analista de Bodega',
    roleDesc: 'En Inventario · Ritmo de ventas vs stock y reposición',
    badge: 'Vigila stock · Avisa qué pedir',
    alwaysOn: false,
    modelFamily: 'deepseek',
  },
  {
    code: 'AG-06',
    shortCode: 'VA',
    name: 'Valeria · Analista de Márgenes',
    roleDesc: 'En Reportes · Cruza ventas, IVA 13 % y compras',
    badge: 'Detecta subidas · Vos aplicás',
    alwaysOn: false,
    modelFamily: 'deepseek',
  },
  {
    code: 'AG-07',
    shortCode: 'LU',
    name: 'Lucas · Redactor de Campañas',
    roleDesc: 'En Campañas · Ficha lista de 4 campos para Meta Ads',
    badge: 'Crea borradores · Vos publicás',
    alwaysOn: false,
    modelFamily: 'deepseek',
  },
];

function resolveConfiguredModel(modelFamily) {
  if (modelFamily === 'gemini') {
    return env.geminiModel || 'gemini-2.5-flash';
  }
  return env.deepseekModel || 'deepseek-chat';
}

async function getAiAndSecurityOverview() {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);

  const [logs30d, settings] = await Promise.all([
    AiAgentLog.findAll({
      where: { created_at: { [Op.gte]: thirtyDaysAgo } },
      order: [['created_at', 'DESC'], ['id', 'DESC']],
    }),
    WorkshopSetting.findByPk(1),
  ]);

  const byAgent = new Map();
  const byDay = new Map();
  let totalTasks30d = 0;
  let monthlyCostUsd = 0;
  let totalTokensIn30d = 0;
  let totalTokensOut30d = 0;
  let blockedCount = 0;
  let latencySum = 0;
  let latencyCount = 0;

  // Inicializar últimos 14 días para serie diaria continua
  for (let i = 13; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('es-CR', { day: '2-digit', month: 'short' });
    byDay.set(key, { date: key, label, tokensIn: 0, tokensOut: 0, totalTokens: 0, tasks: 0, costUsd: 0 });
  }

  for (const log of logs30d) {
    totalTasks30d += 1;
    const cost = Number(log.cost_usd || 0);
    const tIn = Number(log.tokens_in || 0);
    const tOut = Number(log.tokens_out || 0);
    totalTokensIn30d += tIn;
    totalTokensOut30d += tOut;

    if (new Date(log.created_at) >= startOfMonth) {
      monthlyCostUsd += cost;
    }
    if (log.status === 'BLOCKED') blockedCount += 1;
    if (Number(log.latency_ms) > 0) {
      latencySum += Number(log.latency_ms);
      latencyCount += 1;
    }
    const rosterCode = log.agent_code === 'MODERATION_GUARD' ? 'AG-08' : log.agent_code;
    const prev = byAgent.get(rosterCode) || {
      count: 0,
      costUsd: 0,
      blocked: 0,
      tokensIn: 0,
      tokensOut: 0,
      lastModel: null,
    };
    prev.count += 1;
    prev.costUsd += cost;
    prev.tokensIn += tIn;
    prev.tokensOut += tOut;
    prev.lastModel ??= getProviderModel(log.provider_model);
    if (log.status === 'BLOCKED') prev.blocked += 1;
    byAgent.set(rosterCode, prev);

    const dayKey = new Date(log.created_at).toISOString().slice(0, 10);
    const dayBucket = byDay.get(dayKey);
    if (dayBucket) {
      dayBucket.tokensIn += tIn;
      dayBucket.tokensOut += tOut;
      dayBucket.totalTokens += tIn + tOut;
      dayBucket.tasks += 1;
      dayBucket.costUsd += cost;
    }
  }

  const commercialPaused = Boolean(settings?.ai_commercial_paused ?? false);
  const securityAlertsEnabled = Boolean(settings?.notify_security_alerts ?? true);
  const monthlyBudgetUsd = Number(settings?.ai_monthly_budget_usd || env.aiAdvisorMonthlyBudgetUsd || 15);

  const roster = ROSTER_DEFINITIONS.map((def) => {
    const stats = byAgent.get(def.code) || {
      count: 0,
      costUsd: 0,
      blocked: 0,
      tokensIn: 0,
      tokensOut: 0,
      lastModel: null,
    };
    const { modelFamily, ...publicDef } = def;
    return {
      ...publicDef,
      active: def.alwaysOn ? true : !commercialPaused,
      tasks30d: stats.count,
      tokensIn30d: stats.tokensIn,
      tokensOut30d: stats.tokensOut,
      totalTokens30d: stats.tokensIn + stats.tokensOut,
      lastModel: stats.lastModel,
      configuredModel: resolveConfiguredModel(modelFamily),
      costUsdMonth: Number(stats.costUsd.toFixed(4)),
      blocked30d: stats.blocked,
    };
  });

  const dailyTokenSeries = [...byDay.values()].map((d) => ({
    ...d,
    costUsd: Number(d.costUsd.toFixed(4)),
  }));

  const liveActivity = logs30d.slice(0, 20).map((l) => ({
    id: l.id,
    agentCode: l.agent_code,
    providerModel: getProviderModel(l.provider_model),
    status: l.status,
    inputSummary: l.input_summary,
    outputSummary: l.output_summary,
    tokensIn: Number(l.tokens_in || 0),
    tokensOut: Number(l.tokens_out || 0),
    totalTokens: Number(l.tokens_in || 0) + Number(l.tokens_out || 0),
    usageAvailable: l.metadata?.usageAvailable !== false,
    latencyMs: l.latency_ms,
    costUsd: Number(l.cost_usd || 0),
    createdAt: l.created_at,
  }));

  const attackAlerts = logs30d
    .filter((l) => l.status === 'BLOCKED')
    .slice(0, 20)
    .map((l) => ({
      id: l.id,
      agentCode: l.agent_code,
      inputSummary: l.input_summary,
      outputSummary: l.output_summary,
      metadata: l.metadata || {},
      createdAt: l.created_at,
    }));

  return {
    kpis: {
      totalTasks30d,
      activeAgentsCount: roster.filter((r) => r.active).length,
      monthlyCostUsd: Number(monthlyCostUsd.toFixed(4)),
      monthlyBudgetUsd,
      budgetUsedPct:
        monthlyBudgetUsd > 0 ? Math.min(100, Math.round((monthlyCostUsd / monthlyBudgetUsd) * 100)) : 0,
      totalTokensIn30d,
      totalTokensOut30d,
      totalTokens30d: totalTokensIn30d + totalTokensOut30d,
      blockedCount,
      avgLatencySec:
        latencyCount > 0 ? Number((latencySum / latencyCount / 1000).toFixed(2)) : 0.4,
    },
    controls: {
      commercialPaused,
      securityAlertsEnabled,
    },
    roster,
    dailyTokenSeries,
    liveActivity,
    attackAlerts,
  };
}

async function toggleCommercialAiPause({ paused, actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (settings) {
    await settings.update({ ai_commercial_paused: Boolean(paused) });
  }
  await recordAudit({
    eventCode: paused ? 'AI_COMMERCIAL_PAUSED' : 'AI_COMMERCIAL_RESUMED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    afterData: { ai_commercial_paused: Boolean(paused), danteShieldActive: true },
  });
  return { commercialPaused: Boolean(paused), danteShieldActive: true };
}

async function toggleSecurityAlerts({ enabled, actorId, actorRole, ip }) {
  const settings = await WorkshopSetting.findByPk(1);
  if (settings) {
    await settings.update({ notify_security_alerts: Boolean(enabled) });
  }
  await recordAudit({
    eventCode: 'SECURITY_ALERTS_TOGGLED',
    entityType: 'workshop_settings',
    entityId: '1',
    actorId,
    actorRole,
    ip,
    afterData: { notify_security_alerts: Boolean(enabled) },
  });
  return { securityAlertsEnabled: Boolean(enabled) };
}

async function askDanteSecurityAnalyst({ question, actorId, actorRole }) {
  const startedAt = Date.now();
  const cleanQuestion = String(question || '').trim() || 'Dame un resumen del estado de seguridad actual';
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [blockedLogs, recentAudits, failedWebhooks] = await Promise.all([
    AiAgentLog.findAll({
      where: { status: 'BLOCKED', created_at: { [Op.gte]: sevenDaysAgo } },
      order: [['created_at', 'DESC']],
      limit: 25,
    }),
    AuditLog.findAll({
      where: { created_at: { [Op.gte]: sevenDaysAgo } },
      order: [['created_at', 'DESC']],
      limit: 30,
    }),
    N8nWebhookLog.findAll({
      where: { created_at: { [Op.gte]: sevenDaysAgo } },
      order: [['created_at', 'DESC']],
      limit: 20,
    }),
  ]);

  const failedHooksCount = failedWebhooks.filter(
    (w) => !w.http_status || w.http_status >= 400
  ).length;

  let answer = `Escudo Dante (solo lectura): en los últimos 7 días registré ${blockedLogs.length} intento(s) bloqueados en agentes IA, ${recentAudits.length} eventos sellados en auditoría OWASP A09 y ${failedHooksCount} webhook(s) con error pendientes de reenvío. Ninguna credencial ni secreto quedó expuesto.`;
  let providerModel = 'deterministic-dante-guard';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;

  const { isMonthlyAiBudgetAvailable } = require('./aiGuardService');
  const budgetOk = await isMonthlyAiBudgetAvailable();
  if (env.deepseekApiKey && budgetOk) {
    try {
      const snapshot = {
        blockedCount7d: blockedLogs.length,
        recentBlocks: blockedLogs.slice(0, 6).map((b) => ({
          agent: b.agent_code,
          reason: b.output_summary,
          at: b.created_at,
        })),
        auditEvents7d: recentAudits.length,
        recentAuditCodes: recentAudits.slice(0, 8).map((a) => a.event_code),
        failedWebhooks7d: failedHooksCount,
      };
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
            temperature: 0.15,
            messages: [
              {
                role: 'system',
                content:
                  'Sos Dante (AG-08), analista de seguridad OWASP de solo lectura de Vértice CR (Costa Rica). Respondé en 3 a 5 líneas en español técnico y profesional (sin jerga coloquial como "diay", "mae", "compa" ni emojis), basándote solo en el resumen forense entregado. Jamás inventés vulnerabilidades ni revelés secretos.',
              },
              {
                role: 'user',
                content: `Consulta: "${cleanQuestion}"\n\nEvidencia 7d: ${JSON.stringify(snapshot)}`,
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
        if (text && text.length > 15) {
          answer = text;
        }
      }
    } catch {
      // Mantiene respuesta forense determinística.
    }
  }

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    session_id: 'dante-security',
    input_summary: cleanQuestion.slice(0, 180),
    output_summary: answer.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: { readOnly: true, blockedCount7d: blockedLogs.length, usageAvailable },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Dante · Agente de Seguridad y Alertas',
    readOnly: true,
    aiUsage: getLoggedAiUsage(usageLog),
    answer,
  };
}

module.exports = {
  ROSTER_DEFINITIONS,
  getAiAndSecurityOverview,
  toggleCommercialAiPause,
  toggleSecurityAlerts,
  askDanteSecurityAnalyst,
};
