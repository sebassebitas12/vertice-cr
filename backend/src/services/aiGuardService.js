const { Op } = require('sequelize');
const env = require('../config/env');
const { AiAgentLog, WorkshopSetting } = require('../models');

async function getWorkshopAiFlags() {
  try {
    const ws = await WorkshopSetting.findByPk(1, {
      attributes: [
        'ai_commercial_paused',
        'ai_monthly_budget_usd',
        'notify_security_alerts',
        'notify_low_stock',
      ],
    });
    return {
      commercialPaused: Boolean(ws?.ai_commercial_paused ?? false),
      monthlyBudgetUsd: Number(
        ws?.ai_monthly_budget_usd || env.aiAdvisorMonthlyBudgetUsd || 15
      ),
      notifySecurityAlerts: ws ? ws.notify_security_alerts !== false : true,
      notifyLowStock: ws ? ws.notify_low_stock !== false : true,
    };
  } catch {
    return {
      commercialPaused: false,
      monthlyBudgetUsd: Number(env.aiAdvisorMonthlyBudgetUsd || 15),
      notifySecurityAlerts: true,
      notifyLowStock: true,
    };
  }
}

async function isMonthlyAiBudgetAvailable() {
  try {
    const flags = await getWorkshopAiFlags();
    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const spent = await AiAgentLog.sum('cost_usd', {
      where: {
        created_at: { [Op.gte]: startOfMonth },
        status: 'OK',
      },
    });
    return Number(spent || 0) < flags.monthlyBudgetUsd;
  } catch {
    return true;
  }
}

async function assertCommercialAiActive() {
  const flags = await getWorkshopAiFlags();
  return !flags.commercialPaused;
}

function dispatchDanteSecurityAlertAsync({
  eventName,
  detail,
  actorEmail = null,
  ip = null,
  route = null,
  extra = {},
}) {
  (async () => {
    const flags = await getWorkshopAiFlags();
    if (!flags.notifySecurityAlerts) return;
    const n8nWebhookService = require('./n8nWebhookService');
    n8nWebhookService.dispatchN8nEventAsync({
      workflowCode: 'WF-03',
      eventName,
      payload: {
        actorEmail: actorEmail || 'Anónimo',
        ip: ip || null,
        route: route || null,
        detail: String(detail || 'Actividad bloqueada por Dante').slice(0, 300),
        ...extra,
      },
    });
  })().catch(() => {
    // No frena la respuesta al cliente
  });
}

module.exports = {
  getWorkshopAiFlags,
  isMonthlyAiBudgetAvailable,
  assertCommercialAiActive,
  dispatchDanteSecurityAlertAsync,
};
