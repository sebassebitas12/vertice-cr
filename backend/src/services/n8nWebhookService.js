const crypto = require('crypto');
const env = require('../config/env');
const { N8nWebhookLog } = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');

const WORKFLOW_PATHS = {
  'WF-01': '/webhook/vertice-wf01',
  'WF-02': '/webhook/vertice-wf02',
  'WF-03': '/webhook/vertice-wf03',
};

const WEBHOOK_TIMEOUT_MS = 8000;
const EMAIL_EVENTS = new Set([
  'QUOTE_REQUESTED',
  'QUOTE_REQUEST_CREATED',
  'QUOTE_SENT',
  'QUOTE_REJECTED',
  'ORDER_PAID_PRODUCTION',
  'ORDER_READY',
  'AUTH_EMAIL',
]);

function signWebhookPayload(rawBody, secret = env.n8nWebhookSecret) {
  const digest = crypto
    .createHmac('sha256', String(secret || ''))
    .update(String(rawBody || ''), 'utf8')
    .digest('hex');
  return `sha256=${digest}`;
}

function verifyWebhookSignature(rawBody, signatureHeader, secret = env.n8nWebhookSecret) {
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;
  const expected = signWebhookPayload(rawBody, secret);
  const a = Buffer.from(signatureHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function resolveWebhookUrl(workflowCode) {
  if (workflowCode === 'WF-01' && env.n8nWf01Url) return env.n8nWf01Url;
  if (workflowCode === 'WF-02' && env.n8nWf02Url) return env.n8nWf02Url;
  if (workflowCode === 'WF-03' && env.n8nWf03Url) return env.n8nWf03Url;
  if (env.n8nBaseUrl && WORKFLOW_PATHS[workflowCode]) {
    return `${env.n8nBaseUrl}${WORKFLOW_PATHS[workflowCode]}`;
  }
  return '';
}

function sanitizePayload(payload) {
  if (!payload || typeof payload !== 'object') return {};
  const forbidden = /password|secret|token|authorization|apikey|api_key|cookie/i;
  const clean = {};
  for (const [k, v] of Object.entries(payload)) {
    if (forbidden.test(k)) continue;
    clean[k] = v;
  }
  return clean;
}

async function sendSignedRequest(url, bodyObj, { workflowCode, eventId }) {
  const rawBody = JSON.stringify(bodyObj);
  const timestamp = new Date().toISOString();
  const signature = signWebhookPayload(rawBody);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Vertice-Signature': signature,
        'X-Vertice-Event-Id': eventId,
        'X-Vertice-Workflow': workflowCode,
        'X-Vertice-Timestamp': timestamp,
      },
      body: rawBody,
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    let ok = res.ok;
    let error = ok ? null : `HTTP ${res.status}`;
    if (ok && workflowCode === 'WF-01' && EMAIL_EVENTS.has(bodyObj.eventName)) {
      let response;
      try { response = JSON.parse(text); } catch { response = null; }
      ok = response?.accepted === true && response?.delivered === true && response?.eventId === eventId;
      if (!ok) error = 'WF-01 no confirmó la entrega del correo';
    }
    return {
      ok,
      httpStatus: res.status,
      responseSnippet: text.slice(0, 300),
      error,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      responseSnippet: '',
      error: err?.name === 'AbortError'
        ? 'Timeout conectando con n8n'
        : `${String(err?.message || 'Error de red')}${err?.cause?.code ? ` (${err.cause.code})` : ''}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchN8nEvent({
  workflowCode,
  eventName,
  eventId = null,
  payload = {},
}) {
  if (!WORKFLOW_PATHS[workflowCode]) {
    throw new AppError(`Workflow no soportado: ${workflowCode}`, 400, 'INVALID_WORKFLOW');
  }

  const resolvedEventId = eventId || `${workflowCode}-${crypto.randomUUID()}`;
  const cleanPayload = sanitizePayload(payload);
  const targetUrl = resolveWebhookUrl(workflowCode);

  const deliveryPayload = targetUrl && !env.isTest && eventName === 'ORDER_PAID_PRODUCTION'
    ? await require('./orderNotificationService').prepareOrderPaidPayload(cleanPayload)
    : cleanPayload;
  const envelope = {
    eventId: resolvedEventId,
    workflowCode,
    eventName,
    emittedAt: new Date().toISOString(),
    source: 'vertice-cr-backend',
    data: deliveryPayload,
  };

  let httpStatus = null;
  let deliveryState = 'SKIPPED';
  let errorDetail = null;
  let responseSnippet = '';
  let deliveryAttempts = 0;

  if (targetUrl && !env.isTest) {
    const maxAttempts = EMAIL_EVENTS.has(eventName) ? 2 : 1;
    let result = null;
    while (deliveryAttempts < maxAttempts) {
      deliveryAttempts += 1;
      result = await sendSignedRequest(targetUrl, envelope, {
        workflowCode,
        eventId: resolvedEventId,
      });
      if (result.ok || [400, 401, 403, 404].includes(result.httpStatus)) break;
      if (deliveryAttempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    httpStatus = result.httpStatus;
    deliveryState = result.ok ? 'SENT' : 'FAILED';
    errorDetail = result.error;
    responseSnippet = result.responseSnippet;
  } else if (!targetUrl) {
    errorDetail = 'N8N_BASE_URL no configurado todavía';
  }

  const isSensitiveAuthEmail = eventName === 'AUTH_EMAIL';
  const storedPayloadData = isSensitiveAuthEmail
    ? {
        redacted: true,
        recipientDomain: String(cleanPayload.customerEmail || '').includes('@')
          ? String(cleanPayload.customerEmail).split('@')[1]
          : null,
        subject: cleanPayload.subject || null,
      }
    : cleanPayload;

  const log = await N8nWebhookLog.create({
    event_id: resolvedEventId,
    workflow_code: workflowCode,
    event_name: eventName,
    http_status: httpStatus,
    retry_count: Math.max(0, deliveryAttempts - 1),
    payload_meta: {
      deliveryState,
      targetConfigured: Boolean(targetUrl),
      error: errorDetail,
      responseSnippet,
      data: storedPayloadData,
    },
  });

  return {
    logId: log.id,
    eventId: resolvedEventId,
    workflowCode,
    eventName,
    deliveryState,
    httpStatus,
    error: errorDetail,
  };
}

function dispatchN8nEventAsync(params) {
  dispatchN8nEvent(params).catch(() => {
    // Nunca bloquea una transacción operativa de pedidos/cotizaciones/Kardex.
  });
}

async function retryWebhookDelivery({ logId, actorId, actorRole, ip }) {
  const log = await N8nWebhookLog.findByPk(logId);
  if (!log) {
    throw new AppError('Registro de webhook no encontrado', 404, 'WEBHOOK_LOG_NOT_FOUND');
  }
  if (log.event_name === 'AUTH_EMAIL') {
    throw new AppError(
      'Por seguridad, no se permite reintentar correos transaccionales de autenticación desde el panel.',
      400,
      'WEBHOOK_RETRY_FORBIDDEN'
    );
  }

  const targetUrl = resolveWebhookUrl(log.workflow_code);
  if (!targetUrl) {
    throw new AppError(
      'Configurá N8N_BASE_URL o la URL del flujo antes de reintentar.',
      400,
      'N8N_NOT_CONFIGURED'
    );
  }

  const prevMeta = log.payload_meta || {};
  const envelope = {
    eventId: log.event_id,
    workflowCode: log.workflow_code,
    eventName: log.event_name,
    emittedAt: new Date().toISOString(),
    isRetry: true,
    retryAttempt: Number(log.retry_count || 0) + 1,
    source: 'vertice-cr-backend',
    data: log.event_name === 'ORDER_PAID_PRODUCTION'
      ? await require('./orderNotificationService').prepareOrderPaidPayload(prevMeta.data || {})
      : prevMeta.data || {},
  };

  const result = await sendSignedRequest(targetUrl, envelope, {
    workflowCode: log.workflow_code,
    eventId: log.event_id,
  });

  await log.update({
    http_status: result.httpStatus,
    retry_count: Number(log.retry_count || 0) + 1,
    payload_meta: {
      ...prevMeta,
      deliveryState: result.ok ? 'SENT' : 'FAILED',
      lastRetryAt: new Date().toISOString(),
      error: result.error,
      responseSnippet: result.responseSnippet,
    },
  });

  await recordAudit({
    eventCode: 'WEBHOOK_RETRY',
    entityType: 'n8n_webhook_log',
    entityId: log.id,
    actorId,
    actorRole,
    ip,
    afterData: {
      workflowCode: log.workflow_code,
      eventId: log.event_id,
      httpStatus: result.httpStatus,
      retryCount: log.retry_count,
    },
  });

  return {
    id: log.id,
    eventId: log.event_id,
    workflowCode: log.workflow_code,
    eventName: log.event_name,
    httpStatus: log.http_status,
    retryCount: log.retry_count,
    deliveryState: result.ok ? 'SENT' : 'FAILED',
    error: result.error,
  };
}

async function listWebhookLogs({ workflowCode = null, limit = 50 } = {}) {
  const where = {};
  if (workflowCode && WORKFLOW_PATHS[workflowCode]) {
    where.workflow_code = workflowCode;
  }
  const rows = await N8nWebhookLog.findAll({
    where,
    order: [['created_at', 'DESC']],
    limit: Math.min(200, Math.max(1, Number(limit) || 50)),
  });
  return rows.map((r) => ({
    id: r.id,
    eventId: r.event_id,
    workflowCode: r.workflow_code,
    eventName: r.event_name,
    httpStatus: r.http_status,
    retryCount: r.retry_count,
    deliveryState: r.payload_meta?.deliveryState || (r.http_status >= 200 && r.http_status < 300 ? 'SENT' : 'FAILED'),
    error: r.payload_meta?.error || null,
    data: r.payload_meta?.data || {},
    createdAt: r.created_at,
  }));
}

module.exports = {
  signWebhookPayload,
  verifyWebhookSignature,
  resolveWebhookUrl,
  dispatchN8nEvent,
  dispatchN8nEventAsync,
  retryWebhookDelivery,
  listWebhookLogs,
};
