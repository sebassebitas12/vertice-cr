const { AuditLog } = require('../models');
const { maskIp } = require('../utils/crypto');

const SENSITIVE_KEY_PATTERN =
  /password|token|secret|hash|authorization|cookie|mfa_secret|code_hash/i;

function sanitizeAuditValue(value) {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeAuditValue);
  }
  if (typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeAuditValue(val);
      }
    }
    return clean;
  }
  return value;
}

async function recordAudit({
  eventCode,
  entityType,
  entityId = null,
  actorId = null,
  actorRole = null,
  ip = null,
  beforeData = null,
  afterData = null,
  metadata = {},
  transaction = null,
}) {
  return AuditLog.create(
    {
      event_code: eventCode,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      actor_id: actorId || null,
      actor_role: actorRole || null,
      ip_masked: ip ? maskIp(ip) : null,
      before_data: beforeData ? sanitizeAuditValue(beforeData) : null,
      after_data: afterData ? sanitizeAuditValue(afterData) : null,
      metadata: sanitizeAuditValue(metadata) || {},
    },
    transaction ? { transaction } : undefined
  );
}

module.exports = { recordAudit, sanitizeAuditValue };
