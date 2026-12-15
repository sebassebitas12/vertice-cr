const crypto = require('crypto');
const env = require('../config/env');
const { AiAgentLog, RequestAttachment } = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const storageService = require('./storageService');
const { removeImageBackgroundSafe } = require('./imageCutoutService');

const quoteService = require('./quoteService');
const { MAX_QUOTE_PREVIEW_BYTES } = require('../utils/quotePreviewGlb');

const MAX_REFERENCE_BYTES = 12 * 1024 * 1024;
const REFERENCE_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
const activeGenerations = new Set();
const PROVIDERS = {
  tripo3d: {
    code: 'tripo3d',
    kind: 'tripo3d',
    model: 'tripo3d/v2.5-image-to-3d',
    baseUrl: 'https://api.tripo3d.ai',
    quotaSeconds: 0,
  },
  hunyuan3d: {
    code: 'hunyuan3d',
    kind: 'gradio',
    model: 'tencent/Hunyuan3D-2',
    baseUrl: 'https://tencent-hunyuan3d-2.hf.space',
    apiPrefix: '',
    preprocessEndpoint: null,
    generationEndpoint: 'shape_generation',
    detailedGenerationEndpoint: 'generation_all',
    quotaSeconds: 40,
    detailedQuotaSeconds: 90,
  },
  trellis2: {
    code: 'trellis2',
    kind: 'gradio',
    model: 'microsoft/TRELLIS.2',
    baseUrl: 'https://microsoft-trellis-2.hf.space',
    apiPrefix: '/gradio_api',
    preprocessEndpoint: 'preprocess_image',
    generationEndpoint: 'generate_glb',
    quotaSeconds: 240,
  },
  trellis: {
    code: 'trellis',
    kind: 'gradio',
    model: 'trellis-community/TRELLIS',
    baseUrl: 'https://trellis-community-trellis.hf.space',
    apiPrefix: '/gradio_api',
    preprocessEndpoint: 'preprocess_image',
    generationEndpoint: 'generate_and_extract_glb',
    quotaSeconds: 120,
  },
};

function tripoAuthHeaders() {
  if (!env.tripo3dApiKey) {
    throw new AppError(
      'Falta TRIPO3D_API_KEY en Railway (podés generarla gratis en platform.tripo3d.ai/api-keys). También podés probar Hunyuan3D-2 o adjuntar un archivo .GLB manualmente.',
      503,
      'TRIPO3D_API_KEY_MISSING'
    );
  }
  return {
    Authorization: `Bearer ${env.tripo3dApiKey}`,
  };
}

function authHeaders() {
  if (!env.huggingFaceToken) {
    throw new AppError(
      'Falta HUGGINGFACE_TOKEN en el backend para usar el servicio de modelos 3D.',
      503,
      'HUGGINGFACE_TOKEN_MISSING'
    );
  }
  return {
    Authorization: `Bearer ${env.huggingFaceToken}`,
    'X-HF-Authorization': `Bearer ${env.huggingFaceToken}`,
  };
}

function makeMultipartFile(buffer, filename, mimeType, fieldName = 'files') {
  const boundary = `----Vertice3D${crypto.randomUUID().replace(/-/g, '')}`;
  const safeFilename = String(filename || 'referencia.png').replace(/[^a-zA-Z0-9._-]/g, '_');
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${safeFilename}"\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    boundary,
    body: Buffer.concat([head, buffer, tail]),
  };
}

async function fetchProvider(url, options, timeoutMs, providerModel) {
  try {
    return await safeExternalFetch(url, options, timeoutMs);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const isAbort = error?.name === 'AbortError' || /abort|timeout/i.test(String(error?.message || ''));
    if (isAbort) {
      throw new AppError(
        `El motor ${providerModel} en Hugging Face tardó demasiado o está saturado en este momento. Probá con otro motor (por ejemplo TRELLIS) o intentá en unos minutos.`,
        504,
        '3D_PROVIDER_TIMEOUT'
      );
    }
    throw new AppError(
      `No se pudo conectar con ${providerModel} en Hugging Face. Probá con otro motor o intentá de nuevo.`,
      502,
      '3D_PROVIDER_UNREACHABLE'
    );
  }
}

function resolveApiPrefix(provider, config) {
  if (typeof config?.api_prefix === 'string') {
    return config.api_prefix.replace(/\/+$/, '');
  }
  return typeof provider.apiPrefix === 'string' ? provider.apiPrefix.replace(/\/+$/, '') : '/gradio_api';
}

async function uploadImage(provider, buffer, mimeType, filename, config = null) {
  const apiPrefix = resolveApiPrefix(provider, config);
  const multipart = makeMultipartFile(buffer, filename, mimeType);
  const response = await fetchProvider(
    `${provider.baseUrl}${apiPrefix}/upload`,
    {
      method: 'POST',
      headers: {
        ...authHeaders(),
        'Content-Type': `multipart/form-data; boundary=${multipart.boundary}`,
        'Content-Length': String(multipart.body.length),
      },
      body: multipart.body,
    },
    45000,
    provider.model
  );
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        'El token de Hugging Face fue rechazado (HTTP ' + response.status + '). Revisá HUGGINGFACE_TOKEN en Railway.',
        502,
        '3D_AUTH_FAILED'
      );
    }
    throw new AppError(`Hugging Face no aceptó la imagen (HTTP ${response.status}).`, 502, '3D_UPLOAD_FAILED');
  }
  const result = await response.json();
  const path = Array.isArray(result) ? result[0] : result?.path;
  if (typeof path !== 'string' || !path.startsWith('/')) {
    throw new AppError('Hugging Face devolvió una referencia de imagen inválida.', 502, '3D_UPLOAD_FAILED');
  }
  return { path, orig_name: filename, meta: { _type: 'gradio.FileData' } };
}

function buildGenerationInputs(provider, imageFile, detail = 'fast') {
  const highDetail = detail === 'detailed';
  if (provider.code === 'hunyuan3d') {
    return [
      '',
      imageFile,
      null,
      null,
      null,
      null,
      highDetail ? 40 : 30,
      5.0,
      1234,
      highDetail ? 320 : 256,
      true,
      8000,
      false,
    ];
  }
  if (provider.code === 'trellis2') {
    return [
      imageFile,
      17,
      highDetail ? '1024' : '512',
      7.5,
      0.7,
      12,
      5.0,
      7.5,
      0.5,
      12,
      3.0,
      1.0,
      0.0,
      12,
      3.0,
      highDetail ? 180000 : 100000,
      1024,
    ];
  }
  return [imageFile, [], false, 17, 7.5, 12, 3.0, 12, 'stochastic', highDetail ? 0.97 : 0.95, 1024];
}

async function fetchGradioConfig(provider) {
  const response = await fetchProvider(
    provider.baseUrl + '/config',
    { headers: authHeaders() },
    20000,
    provider.model
  );
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        'El token de Hugging Face fue rechazado por el Space (HTTP ' + response.status + '). Revisá HUGGINGFACE_TOKEN en Railway.',
        502,
        '3D_AUTH_FAILED'
      );
    }
    throw new AppError('No se pudo leer la API del proveedor 3D (HTTP ' + response.status + ').', 502, '3D_API_SCHEMA_FAILED');
  }
  return response.json();
}

function resolveFunctionIdFromConfig(config, endpoint, required = true) {
  const dependency = (config.dependencies || []).find(
    (item) => item.api_name === endpoint || item.api_name === '/' + endpoint
  );
  if (!Number.isInteger(dependency?.id)) {
    if (!required) return null;
    throw new AppError('El proveedor 3D no publica la operación ' + endpoint + '.', 502, '3D_API_SCHEMA_FAILED');
  }
  return dependency.id;
}

async function postGradioJob(provider, endpoint, data, options = {}) {
  const config = options.config || (await fetchGradioConfig(provider));
  const apiPrefix = resolveApiPrefix(provider, config);
  const functionId = resolveFunctionIdFromConfig(config, endpoint, true);
  const sessionHash = options.sessionHash || crypto.randomUUID().replace(/-/g, '');
  const response = await fetchProvider(
    provider.baseUrl + apiPrefix + '/queue/join',
    {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, fn_index: functionId, session_hash: sessionHash }),
    },
    30000,
    provider.model
  );
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        'Hugging Face rechazó el token al encolar la tarea (HTTP ' + response.status + '). Revisá HUGGINGFACE_TOKEN en Railway.',
        502,
        '3D_AUTH_FAILED'
      );
    }
    throw new AppError('El servicio 3D rechazó la tarea (HTTP ' + response.status + ').', 502, '3D_JOB_FAILED');
  }
  return sessionHash;
}

function parseEventStream(raw) {
  const events = String(raw || '').split(/\r?\n\r?\n/).filter(Boolean);
  for (const event of events) {
    const eventName = event.match(/^event:\s*(.+)$/m)?.[1]?.trim();
    const dataLine = event.match(/^data:\s*(.+)$/m)?.[1]?.trim();
    if (!dataLine) continue;
    let payload;
    try {
      payload = JSON.parse(dataLine);
    } catch {
      if (eventName === 'error') {
        throw new AppError('La generación 3D falló en el proveedor.', 502, '3D_PROVIDER_FAILED');
      }
      continue;
    }
    if (eventName === 'error' || payload?.msg === 'process_failed' ||
        (payload?.msg === 'process_completed' && payload.success === false)) {
      const detail = String(payload?.output?.error || payload?.message || '');
      const cleanDetail = detail.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
      if (/quota|zerogpu.*limit|maximum allowed/i.test(detail)) {
        const hint = /240|180|maximum allowed/i.test(cleanDetail)
          ? 'Ese motor pide más segundos de GPU de los que permite el plan gratis. Cambiá al motor Hunyuan3D-2 (40 s GPU).'
          : 'Verificá que HUGGINGFACE_TOKEN en Railway sea un token tipo Read activo o cambiá al motor Hunyuan3D-2 (solo 40 s de GPU).';
        throw new AppError(
          `Hugging Face rechazó el cupo ZeroGPU (${cleanDetail || 'límite alcanzado'}). ${hint}`,
          429,
          '3D_GPU_QUOTA_LIMIT'
        );
      }
      throw new AppError(
        cleanDetail ? `La generación 3D falló en Hugging Face: ${cleanDetail}` : 'La generación 3D falló en el proveedor.',
        502,
        '3D_PROVIDER_FAILED'
      );
    }
    if (payload?.msg === 'process_completed') {
      const result = payload.output?.data;
      if (!Array.isArray(result)) {
        throw new AppError('El proveedor completó la tarea sin archivos de salida.', 502, '3D_PROVIDER_FAILED');
      }
      return result;
    }
    if (eventName === 'complete' || eventName === 'data') {
      if (Array.isArray(payload?.data)) return payload.data;
      if (Array.isArray(payload)) return payload;
    }
  }
  throw new AppError('La cola 3D excedio el tiempo maximo permitido.', 504, '3D_PROVIDER_TIMEOUT');
}

async function awaitGradioJob(provider, sessionHash, options = {}) {
  const apiPrefix = resolveApiPrefix(provider, options.config);
  const timeoutMs = Number(options.timeoutMs || provider.quotaSeconds * 1000 + 90000);
  const deadline = Date.now() + timeoutMs;
  const response = await fetchProvider(
    provider.baseUrl + apiPrefix + "/queue/data?session_hash=" + encodeURIComponent(sessionHash),
    { headers: authHeaders() },
    timeoutMs,
    provider.model
  );
  if (!response.ok) {
    throw new AppError("No se pudo obtener el resultado 3D (HTTP " + response.status + ").", 502, '3D_RESULT_FAILED');
  }
  if (!response.body) {
    return parseEventStream(await response.text());
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        throw new AppError('La cola 3D excedio el tiempo maximo permitido.', 504, '3D_PROVIDER_TIMEOUT');
      }
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new AppError('La cola 3D excedio el tiempo maximo permitido.', 504, '3D_PROVIDER_TIMEOUT')),
          remainingMs
        );
      });
      let readResult;
      try {
        readResult = await Promise.race([reader.read(), timeout]);
      } finally {
        clearTimeout(timer);
      }
      const { done, value } = readResult;
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      try {
        return parseEventStream(buffer);
      } catch (error) {
        if (error.code !== '3D_PROVIDER_TIMEOUT') throw error;
        if (done) throw error;
      }
      if (buffer.length > 128 * 1024) buffer = buffer.slice(-64 * 1024);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
function findFileResult(value) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFileResult(item);
      if (found) return found;
    }
  }
  if (value && typeof value === 'object') {
    if (typeof value.url === 'string' || typeof value.path === 'string') return value;
    for (const child of Object.values(value)) {
      const found = findFileResult(child);
      if (found) return found;
    }
  }
  if (typeof value === 'string' && (value.startsWith('/') || /^https:\/\//i.test(value))) return value;
  return null;
}

function getOutputUrl(provider, result, config = null) {
  const apiPrefix = resolveApiPrefix(provider, config);
  const file = findFileResult(result);
  if (!file) throw new AppError('La respuesta del proveedor no incluye archivo GLB.', 502, '3D_OUTPUT_MISSING');
  const rawUrl = typeof file === 'string' ? file : file.url;
  if (rawUrl && (/^https:\/\//i.test(rawUrl) || rawUrl.startsWith('/gradio_api/file=') || rawUrl.startsWith('/file='))) {
    const url = new URL(rawUrl, provider.baseUrl);
    if (url.protocol !== 'https:' || url.hostname !== new URL(provider.baseUrl).hostname) {
      throw new AppError('El proveedor devolvió un enlace de descarga no permitido.', 502, '3D_OUTPUT_INVALID_URL');
    }
    return url.toString();
  }
  const path = typeof file === 'string' ? file : file.path;
  if (typeof path !== 'string' || !path.startsWith('/')) throw new AppError('El proveedor devolvió una ruta inválida.', 502, '3D_OUTPUT_INVALID_URL');
  return provider.baseUrl + apiPrefix + '/file=' + encodeURI(path);
}
async function downloadGlbFromUrl(url, headers, providerModel) {
  const response = await fetchProvider(url, { headers }, 60000, providerModel);
  if (!response.ok) throw new AppError('No se pudo descargar la previsualización 3D.', 502, '3D_DOWNLOAD_FAILED');
  const reader = response.body?.getReader();
  if (!reader) throw new AppError('El proveedor devolvió un modelo vacío.', 502, '3D_DOWNLOAD_FAILED');
  const chunks = [];
  let size = 0;
  const timeout = AbortSignal.timeout(60000);
  const stop = () => { void reader.cancel().catch(() => {}); };
  timeout.addEventListener('abort', stop, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timeout.aborted) throw new AppError('La descarga del modelo tardó demasiado.', 504, '3D_DOWNLOAD_TIMEOUT');
      if (done) break;
      size += value.byteLength;
      if (size > MAX_QUOTE_PREVIEW_BYTES) {
        throw new AppError('La vista generada supera los 15 MB permitidos.', 502, '3D_OUTPUT_TOO_LARGE');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    timeout.removeEventListener('abort', stop);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function generateWithTripo3d(provider, imageBuffer, mimeType, extension, detail = 'fast') {
  const headers = tripoAuthHeaders();
  const multipart = makeMultipartFile(imageBuffer, 'referencia.' + extension, mimeType, 'file');
  const uploadRes = await fetchProvider(
    `${provider.baseUrl}/v2/openapi/upload`,
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': `multipart/form-data; boundary=${multipart.boundary}`,
        'Content-Length': String(multipart.body.length),
      },
      body: multipart.body,
    },
    30000,
    provider.model
  );
  const uploadJson = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok || uploadJson?.code !== 0 || !uploadJson?.data?.image_token) {
    if (uploadRes.status === 401 || uploadRes.status === 403) {
      throw new AppError(
        'TRIPO3D_API_KEY fue rechazada por Tripo3D. Verificá que la clave esté activa en Railway.',
        502,
        '3D_AUTH_FAILED'
      );
    }
    throw new AppError(
      `Tripo3D no aceptó la imagen (${uploadJson?.message || 'HTTP ' + uploadRes.status}).`,
      502,
      '3D_UPLOAD_FAILED'
    );
  }

  const imageToken = uploadJson.data.image_token;
  const taskPayload = {
    type: 'image_to_model',
    model_version: 'v2.5-20250123',
    file: {
      type: extension === 'jpg' ? 'jpg' : extension,
      file_token: imageToken,
    },
    texture: true,
    pbr: true,
    texture_quality: detail === 'detailed' ? 'detailed' : 'standard',
  };

  const taskRes = await fetchProvider(
    `${provider.baseUrl}/v2/openapi/task`,
    {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(taskPayload),
    },
    30000,
    provider.model
  );
  const taskJson = await taskRes.json().catch(() => ({}));
  if (!taskRes.ok || taskJson?.code !== 0 || !taskJson?.data?.task_id) {
    const rawMsg = String(taskJson?.message || '');
    if (taskRes.status === 402 || taskRes.status === 429 || /credit|balance|quota/i.test(rawMsg)) {
      throw new AppError(
        'Tripo3D indicó que se agotaron los créditos de esta clave API. Podés recargar créditos, cambiar de motor o adjuntar un archivo .GLB.',
        429,
        '3D_GPU_QUOTA_LIMIT'
      );
    }
    throw new AppError(
      `Tripo3D rechazó la generación (${rawMsg || 'HTTP ' + taskRes.status}).`,
      502,
      '3D_JOB_FAILED'
    );
  }

  const taskId = taskJson.data.task_id;
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const pollRes = await fetchProvider(
      `${provider.baseUrl}/v2/openapi/task/${encodeURIComponent(taskId)}`,
      { headers },
      20000,
      provider.model
    );
    const pollJson = await pollRes.json().catch(() => ({}));
    if (!pollRes.ok || pollJson?.code !== 0) continue;

    const status = String(pollJson?.data?.status || '').toLowerCase();
    if (status === 'success') {
      const out = pollJson?.data?.output || {};
      const resObj = pollJson?.data?.result || {};
      const glbUrl =
        out.pbr_model ||
        out.pbr_model_url ||
        out.model ||
        out.model_url ||
        out.base_model ||
        out.base_model_url ||
        resObj?.pbr_model?.url ||
        resObj?.model?.url ||
        null;
      if (!glbUrl || typeof glbUrl !== 'string') {
        throw new AppError('Tripo3D terminó sin entregar archivo GLB.', 502, '3D_OUTPUT_MISSING');
      }
      return await downloadGlbFromUrl(glbUrl, {}, provider.model);
    }
    if (['failed', 'cancelled', 'banned', 'expired'].includes(status)) {
      throw new AppError(
        `Tripo3D no pudo completar la figura 3D (estado: ${status}).`,
        502,
        '3D_PROVIDER_FAILED'
      );
    }
  }
  throw new AppError('Tripo3D tardó más del tiempo permitido. Intentá de nuevo.', 504, '3D_PROVIDER_TIMEOUT');
}

async function downloadGlb(provider, result, detail = 'fast', config = null) {
  let selectedResult = result;
  if (provider.code === 'trellis' && Array.isArray(result)) {
    selectedResult = result[3] || result[2];
  } else if (provider.code === 'hunyuan3d' && Array.isArray(result)) {
    selectedResult = detail === 'detailed' ? result[1] || result[0] : result[0];
  }
  return await downloadGlbFromUrl(getOutputUrl(provider, selectedResult, config), authHeaders(), provider.model);
}

async function generateQuotePreview(params) {
  if (activeGenerations.has(params.requestId)) {
    throw new AppError('Ya se está generando una vista para esta cotización.', 409, '3D_GENERATION_IN_PROGRESS');
  }
  activeGenerations.add(params.requestId);
  try {
    return await generateAndSavePreview(params);
  } finally {
    activeGenerations.delete(params.requestId);
  }
}

async function generateAndSavePreview({ requestId, sourceAttachmentId, providerCode, detail = 'fast', customerAuthorizationConfirmed, actorId, actorRole, ip }) {
  const startedAt = Date.now();
  const provider = PROVIDERS[providerCode];
  if (!provider) throw new AppError('Seleccioná un proveedor 3D disponible.', 400, '3D_PROVIDER_INVALID');
  if (customerAuthorizationConfirmed !== true) {
    throw new AppError('Confirmá que el cliente autorizó compartir esta imagen con el proveedor 3D.', 400, '3D_CUSTOMER_AUTHORIZATION_REQUIRED');
  }
  const request = await quoteService.getEditableQuotePreviewRequest(requestId);
  const sourceAttachment = await RequestAttachment.findOne({
    where: { id: sourceAttachmentId, request_id: requestId, file_kind: 'PHOTO' },
  });
  if (!sourceAttachment) throw new AppError('Seleccioná una fotografía de esta solicitud.', 400, '3D_SOURCE_INVALID');

  const extension = REFERENCE_EXTENSIONS[sourceAttachment.mime_type];
  if (!extension) throw new AppError('Usá una referencia JPG, PNG o WebP.', 400, '3D_SOURCE_INVALID');
  if (Number(sourceAttachment.size_bytes) > MAX_REFERENCE_BYTES) {
    throw new AppError('La foto supera el máximo de 12 MB para generación 3D.', 413, '3D_SOURCE_TOO_LARGE');
  }
  if (provider.kind === 'tripo3d') {
    tripoAuthHeaders();
  } else {
    authHeaders();
  }
  const { assertCommercialAiActive } = require('./aiGuardService');
  if (!(await assertCommercialAiActive())) {
    throw new AppError('El uso comercial de IA está pausado.', 503, 'AI_COMMERCIAL_PAUSED');
  }

  const effectiveQuotaSeconds =
    detail === 'detailed' && provider.detailedQuotaSeconds
      ? provider.detailedQuotaSeconds
      : provider.quotaSeconds;
  const effectiveGenerationEndpoint =
    detail === 'detailed' && provider.detailedGenerationEndpoint
      ? provider.detailedGenerationEndpoint
      : provider.generationEndpoint;

  const usageBase = {
    agent_code: 'AG-03',
    provider_model: provider.model,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    session_id: request.code,
    input_summary: `Previsualización 3D para ${request.code}`,
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    steps_count: 1,
    metadata: {
      quoteRequestId: request.id,
      sourceAttachmentId: sourceAttachment.id,
      provider: provider.code,
      detail,
      estimatedGpuQuotaSeconds: effectiveQuotaSeconds,
      externalImageProcessing: true,
      customerAuthorizationConfirmed: true,
      estimatedChargeUsd: null,
    },
  };
  try {
    const imageBuffer = await storageService.readPrivateFile(sourceAttachment.storage_path);
    if (imageBuffer.length > MAX_REFERENCE_BYTES) {
      throw new AppError('La foto supera el máximo de 12 MB para generación 3D.', 413, '3D_SOURCE_TOO_LARGE');
    }
    const checkPermission = () => require('./legalService').requirePhoto(request.user_id, requestId);
    let glbBuffer;
    if (provider.kind === 'tripo3d') {
      await checkPermission();
      glbBuffer = await generateWithTripo3d(
        provider,
        imageBuffer,
        sourceAttachment.mime_type,
        extension,
        detail
      );
    } else {
      const cleanCutout = await removeImageBackgroundSafe({
        buffer: imageBuffer,
        mimeType: sourceAttachment.mime_type,
        filename: 'referencia.' + extension,
        beforeUpload: checkPermission,
        preferCpu: true,
      });
      const uploadBuffer = cleanCutout?.buffer || imageBuffer;
      const uploadMime = cleanCutout?.mime || sourceAttachment.mime_type;
      const uploadExt = cleanCutout?.ext || extension;
      const spaceConfig = await fetchGradioConfig(provider);
      await checkPermission();
      const imageFile = await uploadImage(
        provider,
        uploadBuffer,
        uploadMime,
        'referencia.' + uploadExt,
        spaceConfig
      );
      const sessionHash = crypto.randomUUID().replace(/-/g, '');

      // Los Spaces TRELLIS / TRELLIS.2 crean su carpeta temporal por session_hash en start_session.
      const startSessionFn = resolveFunctionIdFromConfig(spaceConfig, 'start_session', false);
      if (startSessionFn !== null) {
        await postGradioJob(provider, 'start_session', [], { config: spaceConfig, sessionHash });
        await awaitGradioJob(provider, sessionHash, { timeoutMs: 25000, config: spaceConfig }).catch(() => {});
      }

      let inputForGeneration = imageFile;
      if (provider.preprocessEndpoint) {
        const preprocessedEvent = await postGradioJob(provider, provider.preprocessEndpoint, [imageFile], {
          config: spaceConfig,
          sessionHash,
        });
        const processedResult = await awaitGradioJob(provider, preprocessedEvent, { config: spaceConfig });
        const processedImage = findFileResult(processedResult);
        if (!processedImage) throw new AppError('El proveedor no devolvió la imagen preparada.', 502, '3D_PREPROCESS_FAILED');
        inputForGeneration = processedImage;
      }
      const generateEvent = await postGradioJob(
        provider,
        effectiveGenerationEndpoint,
        buildGenerationInputs(provider, inputForGeneration, detail),
        { config: spaceConfig, sessionHash }
      );
      const modelResult = await awaitGradioJob(provider, generateEvent, {
        timeoutMs: effectiveQuotaSeconds * 1000 + 90000,
        config: spaceConfig,
      });
      glbBuffer = await downloadGlb(provider, modelResult, detail, spaceConfig);
    }
    const preview = await quoteService.saveQuotePreview(
      request.id, { buffer: glbBuffer, originalname: 'vista-previa.glb' }, { actorId, actorRole, ip }
    );
    await AiAgentLog.create({
      ...usageBase,
      output_summary: `Previsualización GLB guardada en ${request.code}`,
      latency_ms: Math.max(1, Date.now() - startedAt),
      status: 'OK',
      metadata: { ...usageBase.metadata, outputAttachmentId: preview.id, outputBytes: glbBuffer.length },
    }).catch((error) => {
      console.error('No se pudo registrar el uso de generación 3D', error.name);
    });
    return {
      ...preview,
      generationUsage: {
        providerModel: provider.model,
        tokensIn: 0,
        tokensOut: 0,
        totalTokens: 0,
        gpuQuotaMaxSeconds: effectiveQuotaSeconds,
      },
    };
  } catch (error) {
    try {
      await AiAgentLog.create({
        ...usageBase,
        output_summary: `Falló la generación 3D de ${request.code}`,
        latency_ms: Math.max(1, Date.now() - startedAt),
        status: 'ERROR',
        metadata: { ...usageBase.metadata, errorCode: error.code || '3D_PROVIDER_FAILED' },
      });
    } catch {
      // El fallo de auditoría no oculta el error principal.
    }
    throw error;
  }
}

module.exports = {
  PROVIDERS,
  awaitGradioJob,
  buildGenerationInputs,
  getOutputUrl,
  parseEventStream,
  generateQuotePreview,
};
