const net = require('net');
const env = require('../config/env');
const { AppError } = require('./errors');

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'api.hacienda.go.cr',
  'api-m.sandbox.paypal.com',
  'api-m.paypal.com',
  'oauth2.googleapis.com',
  'openidconnect.googleapis.com',
  'api.pwnedpasswords.com',
  'api.deepseek.com',
  'api.tripo3d.ai',
  'tencent-hunyuan3d-2.hf.space',
  'microsoft-trellis-2.hf.space',
  'trellis-community-trellis.hf.space',
  'briaai-bria-rmbg-2-0.hf.space',
  'not-lain-background-removal.hf.space',
  'briaai-bria-rmbg-1-4.hf.space',
  'generativelanguage.googleapis.com',
]);

const ALLOWED_EXTERNAL_SUFFIXES = [
  '.tripo3d.ai',
  '.tripo3d.com',
  '.cdn.bcebos.com',
];

if (env.supabaseUrl) {
  try {
    ALLOWED_EXTERNAL_HOSTS.add(new URL(env.supabaseUrl).hostname.toLowerCase());
  } catch {
    // Ignorar URL malformada en config opcional
  }
}

if (env.campaignImageWorkerUrl) {
  try {
    const workerUrl = new URL(env.campaignImageWorkerUrl);
    if (workerUrl.protocol === 'https:' && workerUrl.hostname.endsWith('.workers.dev')) {
      ALLOWED_EXTERNAL_HOSTS.add(workerUrl.hostname.toLowerCase());
    }
  } catch {
    // La validación de configuración deshabilita la generación si la URL es inválida.
  }
}

function assertAllowedExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl));
  } catch {
    throw new AppError('URL externa inválida', 400, 'INVALID_EXTERNAL_URL');
  }

  if (parsed.protocol !== 'https:') {
    throw new AppError(
      'Solo se permiten conexiones HTTPS salientes',
      403,
      'SSRF_BLOCKED'
    );
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      'URL con credenciales embebidas bloqueada',
      403,
      'SSRF_BLOCKED'
    );
  }

  const host = parsed.hostname.toLowerCase();

  if (
    net.isIP(host) !== 0 ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new AppError(
      'Destino interno o IP directa bloqueada por anti-SSRF',
      403,
      'SSRF_BLOCKED'
    );
  }

  const isSuffixAllowed = ALLOWED_EXTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
  if (!ALLOWED_EXTERNAL_HOSTS.has(host) && !isSuffixAllowed) {
    throw new AppError(
      `Host externo no autorizado: ${host}`,
      403,
      'SSRF_BLOCKED'
    );
  }

  return parsed;
}

async function safeExternalFetch(rawUrl, options = {}, timeoutMs = 8000) {
  const parsed = assertAllowedExternalUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(parsed.toString(), {
      ...options,
      signal: controller.signal,
      redirect: 'error',
    });
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  ALLOWED_EXTERNAL_HOSTS,
  assertAllowedExternalUrl,
  safeExternalFetch,
};
