const crypto = require('crypto');
const env = require('../config/env');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { validateImageBuffer } = require('../utils/fileValidator');

const MAX_CUTOUT_BYTES = 8 * 1024 * 1024;

const CUTOUT_PROVIDERS = [
  {
    code: 'bria-rmbg-2',
    baseUrl: 'https://briaai-bria-rmbg-2-0.hf.space',
    endpoint: 'image',
    timeoutMs: 32000,
    pickOutput: (data) => (Array.isArray(data) ? data[1] || data[0]?.[0] || data[0] : null),
  },
  {
    code: 'not-lain-rmbg-2',
    baseUrl: 'https://not-lain-background-removal.hf.space',
    endpoint: 'image',
    timeoutMs: 32000,
    pickOutput: (data) => (Array.isArray(data) ? data[0]?.[0] || data[1] || data[0] : null),
  },
  {
    code: 'bria-rmbg-1-4-cpu',
    baseUrl: 'https://briaai-bria-rmbg-1-4.hf.space',
    endpoint: 'run',
    timeoutMs: 42000,
    pickOutput: (data) => (Array.isArray(data) ? data[1] || data[0]?.[0] || data[0] : null),
  },
];

function optionalHfHeaders() {
  if (!env.huggingFaceToken) return {};
  return {
    Authorization: `Bearer ${env.huggingFaceToken}`,
    'X-HF-Authorization': `Bearer ${env.huggingFaceToken}`,
  };
}

function makeMultipartFile(buffer, filename, mimeType) {
  const boundary = `----VerticeCutout${crypto.randomUUID().replace(/-/g, '')}`;
  const safeName = String(filename || 'producto.png').replace(/[^a-zA-Z0-9._-]/g, '_');
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${safeName}"\r\nContent-Type: ${mimeType || 'image/jpeg'}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    boundary,
    body: Buffer.concat([head, buffer, tail]),
  };
}

function parseCallSse(rawText) {
  const blocks = String(rawText || '').split(/\r?\n\r?\n/).filter(Boolean);
  for (const block of blocks) {
    const eventName = block.match(/^event:\s*(.+)$/m)?.[1]?.trim();
    const dataLine = block.match(/^data:\s*(.+)$/m)?.[1]?.trim();
    if (!dataLine) continue;
    if (eventName === 'error') {
      throw new Error('CUTOUT_PROVIDER_ERROR');
    }
    if (eventName === 'complete') {
      return JSON.parse(dataLine);
    }
  }
  throw new Error('CUTOUT_NO_COMPLETE_EVENT');
}

function resolveOutputUrl(provider, item) {
  if (!item) return null;
  const rawUrl = typeof item === 'string' ? item : item.url;
  if (rawUrl && (/^https:\/\//i.test(rawUrl) || rawUrl.startsWith('/gradio_api/file='))) {
    const parsed = new URL(rawUrl, provider.baseUrl);
    if (parsed.protocol !== 'https:' || parsed.hostname !== new URL(provider.baseUrl).hostname) {
      return null;
    }
    return parsed.toString();
  }
  const rawPath = typeof item === 'string' ? item : item.path;
  if (typeof rawPath === 'string' && rawPath.startsWith('/')) {
    return `${provider.baseUrl}/gradio_api/file=${encodeURI(rawPath)}`;
  }
  return null;
}

async function runSingleProvider(provider, buffer, mimeType, filename) {
  const headers = optionalHfHeaders();
  const multipart = makeMultipartFile(buffer, filename, mimeType);

  const uploadRes = await safeExternalFetch(
    `${provider.baseUrl}/gradio_api/upload`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': `multipart/form-data; boundary=${multipart.boundary}`,
        'Content-Length': String(multipart.body.length),
      },
      body: multipart.body,
    },
    20000
  );
  if (!uploadRes.ok) {
    throw new Error(`UPLOAD_HTTP_${uploadRes.status}`);
  }
  const uploaded = await uploadRes.json();
  const uploadedPath = Array.isArray(uploaded) ? uploaded[0] : uploaded?.path;
  if (typeof uploadedPath !== 'string' || !uploadedPath.startsWith('/')) {
    throw new Error('UPLOAD_PATH_INVALID');
  }

  const callRes = await safeExternalFetch(
    `${provider.baseUrl}/gradio_api/call/${provider.endpoint}`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [
          {
            path: uploadedPath,
            orig_name: filename || 'producto.png',
            meta: { _type: 'gradio.FileData' },
          },
        ],
      }),
    },
    18000
  );
  if (!callRes.ok) {
    throw new Error(`CALL_HTTP_${callRes.status}`);
  }
  const callJson = await callRes.json();
  const eventId = callJson?.event_id;
  if (typeof eventId !== 'string' || !eventId) {
    throw new Error('MISSING_EVENT_ID');
  }

  const sseRes = await safeExternalFetch(
    `${provider.baseUrl}/gradio_api/call/${provider.endpoint}/${encodeURIComponent(eventId)}`,
    { headers },
    provider.timeoutMs
  );
  if (!sseRes.ok) {
    throw new Error(`SSE_HTTP_${sseRes.status}`);
  }
  const sseText = await sseRes.text();
  const outputData = parseCallSse(sseText);
  const picked = provider.pickOutput(outputData);
  const outputUrl = resolveOutputUrl(provider, picked);
  if (!outputUrl) {
    throw new Error('CUTOUT_OUTPUT_MISSING');
  }

  const fileRes = await safeExternalFetch(outputUrl, { headers }, 25000);
  if (!fileRes.ok) {
    throw new Error(`DOWNLOAD_HTTP_${fileRes.status}`);
  }
  const arrayBuffer = await fileRes.arrayBuffer();
  const cutoutBuffer = Buffer.from(arrayBuffer);
  const validated = validateImageBuffer(cutoutBuffer, { maxBytes: MAX_CUTOUT_BYTES });

  return {
    buffer: cutoutBuffer,
    mime: validated.mime,
    ext: validated.ext,
    provider: provider.code,
  };
}

async function removeImageBackgroundSafe({ buffer, mimeType, filename, beforeUpload, preferCpu = false }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return null;
  const orderedProviders = preferCpu
    ? [
        ...CUTOUT_PROVIDERS.filter((p) => p.code.includes('cpu')),
        ...CUTOUT_PROVIDERS.filter((p) => !p.code.includes('cpu')),
      ]
    : CUTOUT_PROVIDERS;
  for (const provider of orderedProviders) {
    // Una revocación debe detener también los reintentos con otros proveedores.
    if (beforeUpload) await beforeUpload();
    try {
      return await runSingleProvider(provider, buffer, mimeType, filename);
    } catch {
      // Intenta con el siguiente Space gratuito (incluye respaldo CPU sin cuota GPU).
    }
  }
  return null;
}

module.exports = {
  CUTOUT_PROVIDERS,
  parseCallSse,
  removeImageBackgroundSafe,
};
