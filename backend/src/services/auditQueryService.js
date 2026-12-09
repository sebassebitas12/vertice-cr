const { Op } = require('sequelize');
const {
  AiAgentLog,
  AuditLog,
  N8nWebhookLog,
  User,
} = require('../models');
const { recordAudit } = require('./auditService');

function maskIp(ip) {
  const raw = String(ip || '').trim();
  if (!raw) return 'IP-protegida';
  if (raw.includes('•••')) return raw;
  const parts = raw.replace(/^::ffff:/, '').split('.');
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.•••.${parts[3]}`;
  }
  return 'IP-protegida';
}

function sanitizeAuditPayload(obj) {
  if (typeof obj === 'string') {
    if (/\?reset=[a-zA-Z0-9_-]{16,}/i.test(obj)) {
      return obj.replace(/(\?reset=)[a-zA-Z0-9_-]+/gi, '$1[OCULTO]');
    }
    return obj;
  }
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(sanitizeAuditPayload);
  const forbidden = /password|secret|token|authorization|apikey|api_key|cookie|hash|^html$/i;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (forbidden.test(k)) {
      out[k] = '[OCULTO]';
    } else {
      out[k] = sanitizeAuditPayload(v);
    }
  }
  return out;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function queryAuditLogs({
  tab = 'all',
  type = '',
  q = '',
  range = '30d',
  limit = 100,
} = {}) {
  const days = range === '1d' ? 1 : range === '7d' ? 7 : range === '90d' ? 90 : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const safeLimit = Math.min(500, Math.max(10, Number(limit) || 100));
  const cleanQ = String(q || '').trim().toLowerCase();

  if (tab === 'webhooks') {
    const hooks = await N8nWebhookLog.findAll({
      where: { created_at: { [Op.gte]: since } },
      order: [['created_at', 'DESC']],
      limit: safeLimit,
    });
    const items = hooks
      .map((h) => ({
        id: h.id,
        eventId: h.event_id,
        workflowCode: h.workflow_code,
        eventName: h.event_name,
        httpStatus: h.http_status,
        retryCount: h.retry_count,
        deliveryState:
          h.payload_meta?.deliveryState ||
          (h.http_status >= 200 && h.http_status < 300 ? 'SENT' : 'FAILED'),
        error: h.payload_meta?.error || null,
        payloadMeta: sanitizeAuditPayload(h.payload_meta || {}),
        createdAt: h.created_at,
      }))
      .filter((h) =>
        !cleanQ ||
        `${h.workflowCode} ${h.eventName} ${h.eventId || ''}`.toLowerCase().includes(cleanQ)
      );
    return { tab, total: items.length, items };
  }

  if (tab === 'security') {
    const blocked = await AiAgentLog.findAll({
      where: { status: 'BLOCKED', created_at: { [Op.gte]: since } },
      order: [['created_at', 'DESC']],
      limit: safeLimit,
    });
    const items = blocked
      .map((b) => ({
        id: `SEC-${b.id}`,
        eventCode: 'DANTE_BLOCKED',
        entityType: b.agent_code,
        actorName: 'Dante · Escudo IA',
        actorRole: b.user_role || 'sistema',
        ipMasked: 'IP-protegida',
        beforeData: null,
        afterData: sanitizeAuditPayload({
          input: b.input_summary,
          reason: b.output_summary,
          metadata: b.metadata || {},
        }),
        createdAt: b.created_at,
      }))
      .filter((i) =>
        !cleanQ ||
        `${i.eventCode} ${i.entityType} ${JSON.stringify(i.afterData)}`.toLowerCase().includes(cleanQ)
      );
    return { tab, total: items.length, items };
  }

  const where = { created_at: { [Op.gte]: since } };
  if (type) {
    where.event_code = { [Op.iLike]: `%${type}%` };
  }

  const rows = await AuditLog.findAll({
    where,
    order: [['created_at', 'DESC']],
    limit: safeLimit,
  });

  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))];
  const users =
    actorIds.length > 0
      ? await User.findAll({
          where: { id: { [Op.in]: actorIds } },
          attributes: ['id', 'full_name', 'email'],
        })
      : [];
  const userMap = new Map(users.map((u) => [u.id, u.full_name || u.email]));

  const items = rows
    .map((r) => ({
      id: `AUD-${r.id}`,
      rawId: r.id,
      eventCode: r.event_code,
      entityType: r.entity_type,
      entityId: r.entity_id,
      actorName: (r.actor_id && userMap.get(r.actor_id)) || 'Sistema',
      actorRole: r.actor_role || 'sistema',
      ipMasked: maskIp(r.ip_masked),
      beforeData: sanitizeAuditPayload(r.before_data),
      afterData: sanitizeAuditPayload(r.after_data),
      metadata: sanitizeAuditPayload(r.metadata || {}),
      createdAt: r.created_at,
    }))
    .filter((i) =>
      !cleanQ ||
      `${i.id} ${i.eventCode} ${i.entityType} ${i.actorName}`.toLowerCase().includes(cleanQ)
    );

  return { tab, total: items.length, items };
}

async function exportAuditCsv(filters, { actorId, actorRole, ip }) {
  const result = await queryAuditLogs({ ...filters, tab: 'all', limit: 500 });
  await recordAudit({
    eventCode: 'AUDIT_CSV_EXPORTED',
    entityType: 'audit_logs',
    entityId: 'export',
    actorId,
    actorRole,
    ip,
    afterData: { rowsExported: result.items.length, range: filters.range || '30d' },
  });

  const header = 'ID,Fecha,Evento,Entidad,Usuario,Rol,IP_Protegida';
  const lines = result.items.map((r) =>
    [
      r.id,
      new Date(r.createdAt).toISOString(),
      r.eventCode,
      r.entityType,
      r.actorName,
      r.actorRole,
      r.ipMasked,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...lines].join('\n');
}

module.exports = {
  maskIp,
  sanitizeAuditPayload,
  queryAuditLogs,
  exportAuditCsv,
};
