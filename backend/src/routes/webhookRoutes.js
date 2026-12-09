const crypto = require('crypto');
const express = require('express');
const { Op } = require('sequelize');
const env = require('../config/env');
const { AiAgentLog, Supply, WorkshopSetting } = require('../models');
const orderService = require('../services/orderService');

const router = express.Router();

function verifyDigestSecret(req, res, next) {
  const header = String(req.headers['x-vertice-secret'] || '');
  const expected = String(env.n8nWebhookSecret || '');
  if (!expected || !header) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Encabezado X-Vertice-Secret requerido',
    });
  }
  const a = Buffer.from(header, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Firma de resumen inválida',
    });
  }
  return next();
}

router.get('/n8n/digest', verifyDigestSecret, async (req, res, next) => {
  try {
    const range = req.query.range === '7d' ? '7d' : req.query.range === '30d' ? '30d' : '1d';
    const startOfMonth = new Date();
    startOfMonth.setUTCDate(1);
    startOfMonth.setUTCHours(0, 0, 0, 0);

    const [summary, supplies, aiSpentUsd, danteBlocks, settings] = await Promise.all([
      orderService.getDashboardSummary({ range }),
      Supply.findAll({
        where: { is_active: true },
        order: [['stock_qty', 'ASC']],
      }),
      AiAgentLog.sum('cost_usd', {
        where: { created_at: { [Op.gte]: startOfMonth }, status: 'OK' },
      }),
      AiAgentLog.count({
        where: { created_at: { [Op.gte]: startOfMonth }, status: 'BLOCKED' },
      }),
      WorkshopSetting.findByPk(1, {
        attributes: ['notify_weekly_report', 'ai_monthly_budget_usd'],
      }).catch(() => null),
    ]);

    const salesCrc = Number(summary.kpis.salesCrc || 0);
    const paidOrdersCount = Number(summary.kpis.paidOrdersCount || 0);
    const taxableBaseCrc = Math.round(salesCrc / 1.13);
    const taxIvaCrc = salesCrc - taxableBaseCrc;
    const avgTicketCrc = paidOrdersCount > 0 ? Math.round(salesCrc / paidOrdersCount) : 0;

    let investedTotalCrc = 0;
    const lowStockItems = [];
    for (const s of supplies) {
      const qty = Number(s.stock_qty || 0);
      const min = Number(s.min_stock || 0);
      const cost = Number(s.cost_crc || 0);
      investedTotalCrc += qty * cost;
      if (qty <= min) {
        const recommendedQty = Math.max(1, Math.max(min * 3, 6) - qty);
        lowStockItems.push({
          sku: s.sku,
          name: s.name,
          stockQty: qty,
          minStock: min,
          recommendedQty,
          estimatedReorderCrc: Math.round(recommendedQty * cost),
          urgency: qty <= 1 ? 'CRITICO' : 'BAJO',
        });
      }
    }

    res.status(200).json({
      range,
      generatedAt: new Date().toISOString(),
      notifyWeeklyReport: settings ? settings.notify_weekly_report !== false : true,
      sales: {
        salesCrc,
        taxableBaseCrc,
        taxIvaCrc,
        paidOrdersCount,
        avgTicketCrc,
      },
      pending: {
        sinpePendingCount: Number(summary.kpis.sinpePendingCount || 0),
        quotesPendingCount: Number(summary.kpis.quotesPendingCount || 0),
      },
      workshop: {
        printingCount: Number(summary.productionBreakdown.printing || 0),
        readyCount: Number(summary.readyDeliveriesCount || 0),
        pickupToday: Number(summary.todayDeliveries.pickup || 0),
        correosToday: Number(summary.todayDeliveries.correos || 0),
      },
      inventory: {
        investedTotalCrc: Math.round(investedTotalCrc),
        lowStockCount: lowStockItems.length,
        estimatedReorderTotalCrc: lowStockItems.reduce((a, b) => a + b.estimatedReorderCrc, 0),
        lowStockItems,
      },
      aiAndSecurity: {
        monthlySpentUsd: Number(Number(aiSpentUsd || 0).toFixed(4)),
        monthlyBudgetUsd: Number(
          settings?.ai_monthly_budget_usd || env.aiAdvisorMonthlyBudgetUsd || 15
        ),
        blockedThreatsMonth: Number(danteBlocks || 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
