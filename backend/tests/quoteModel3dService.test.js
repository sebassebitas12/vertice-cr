jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));
jest.mock('../src/services/aiGuardService', () => ({ assertCommercialAiActive: jest.fn().mockResolvedValue(true) }));
jest.mock('../src/services/imageCutoutService', () => ({ removeImageBackgroundSafe: jest.fn().mockResolvedValue(null) }));

const env = require('../src/config/env');
const { AiAgentLog, QuoteRequest, RequestAttachment } = require('../src/models');
const storage = require('../src/services/storageService');
const quoteService = require('../src/services/quoteService');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const {
  PROVIDERS,
  awaitGradioJob,
  buildGenerationInputs,
  generateQuotePreview,
  getOutputUrl,
  parseEventStream,
} = require('../src/services/quoteModel3dService');

beforeEach(() => {
  jest.spyOn(require('../src/services/legalService'), 'requirePhoto').mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  safeExternalFetch.mockReset();
});

function makeGlb() {
  const buffer = Buffer.alloc(20);
  buffer.write('glTF', 0, 'ascii');
  buffer.writeUInt32LE(2, 4);
  buffer.writeUInt32LE(buffer.length, 8);
  return buffer;
}

function makeQueueResponse(data) {
  const payload = JSON.stringify({ msg: 'process_completed', output: { data } });
  const bodyText = `event: process_completed\ndata: ${payload}\n\n`;
  const bytes = new TextEncoder().encode(bodyText);
  return {
    ok: true,
    body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
    text: async () => bodyText,
  };
}

test('envía los parámetros correctos a ambos Spaces de imagen a GLB', () => {
  expect(buildGenerationInputs(PROVIDERS.trellis2, { path: '/tmp/pig.png' })).toHaveLength(17);
  expect(buildGenerationInputs(PROVIDERS.trellis2, { path: '/tmp/pig.png' })).toMatchObject([
    { path: '/tmp/pig.png' }, 17, '512', 7.5, 0.7, 12, 5, 7.5, 0.5,
    12, 3, 1, 0, 12, 3, 100000, 1024,
  ]);
  expect(buildGenerationInputs(PROVIDERS.trellis2, { path: '/tmp/pig.png' }, 'detailed')[2]).toBe('1024');
  expect(buildGenerationInputs(PROVIDERS.trellis, { path: '/tmp/pig.png' }, 'detailed')[9]).toBe(0.97);
  expect(buildGenerationInputs(PROVIDERS.trellis, { path: '/tmp/pig.png' })).toHaveLength(11);
  expect(buildGenerationInputs(PROVIDERS.trellis, { path: '/tmp/pig.png' })).toMatchObject([
    { path: '/tmp/pig.png' }, [], false, 17, 7.5, 12, 3, 12, 'stochastic', 0.95, 1024,
  ]);
  expect(buildGenerationInputs(PROVIDERS.hunyuan3d, { path: '/tmp/pig.png' })).toHaveLength(13);
  expect(buildGenerationInputs(PROVIDERS.hunyuan3d, { path: '/tmp/pig.png' })).toMatchObject([
    '', { path: '/tmp/pig.png' }, null, null, null, null, 30, 5.0, 1234, 192, true, 8000, false,
  ]);
  expect(buildGenerationInputs(PROVIDERS.hunyuan3d, { path: '/tmp/pig.png' }, 'detailed')[9]).toBe(256);
});

test('parsea finalización y fallo de la cola Gradio', () => {
  const complete = 'event: process_completed\ndata: {"msg":"process_completed","output":{"data":[{"path":"/tmp/model.glb"}]}}\n\n';
  expect(parseEventStream(complete)).toEqual([{ path: '/tmp/model.glb' }]);
  expect(() => parseEventStream('event: process_completed\ndata: {"msg":"process_failed"}\n\n'))
    .toThrow(expect.objectContaining({ code: '3D_PROVIDER_FAILED' }));
  expect(() => parseEventStream('event: progress\ndata: {"progress":0.2}\n\n'))
    .toThrow(expect.objectContaining({ code: '3D_PROVIDER_TIMEOUT' }));
});

test('corta una cola Gradio que deja el stream abierto', async () => {
  jest.replaceProperty(env, 'huggingFaceToken', 'hf_fixture_token');
  safeExternalFetch.mockResolvedValue({
    ok: true,
    body: new ReadableStream({ start() {} }),
  });

  await expect(awaitGradioJob(PROVIDERS.trellis2, 'session-id', { timeoutMs: 5 }))
    .rejects.toMatchObject({ code: '3D_PROVIDER_TIMEOUT' });
});

test('descarga resultados solo desde el Space autorizado', () => {
  expect(getOutputUrl(PROVIDERS.trellis2, '/tmp/model.glb'))
    .toBe('https://microsoft-trellis-2.hf.space/gradio_api/file=/tmp/model.glb');
  expect(() => getOutputUrl(PROVIDERS.trellis2, { url: 'https://example.com/model.glb' }))
    .toThrow(expect.objectContaining({ code: '3D_OUTPUT_INVALID_URL' }));
});

test('rechaza generar si no se confirmó autorización del cliente', async () => {
  const findRequest = jest.spyOn(QuoteRequest, 'findByPk');
  await expect(generateQuotePreview({
    requestId: 'quote-id',
    sourceAttachmentId: 'photo-id',
    providerCode: 'trellis2',
    customerAuthorizationConfirmed: false,
  })).rejects.toMatchObject({ code: '3D_CUSTOMER_AUTHORIZATION_REQUIRED' });
  expect(findRequest).not.toHaveBeenCalled();
});

test('recorre la cola, guarda el GLB separado y registra cero tokens del generador', async () => {
  jest.replaceProperty(env, 'huggingFaceToken', 'hf_fixture_token');
  jest.spyOn(quoteService, 'getEditableQuotePreviewRequest').mockResolvedValue({
    id: 'quote-id',
    code: 'COT-2026-ABCD',
    status: 'RECIBIDA',
  });
  jest.spyOn(RequestAttachment, 'findOne').mockResolvedValue({
    id: 'photo-id',
    storage_path: 'quote-photos/source.png',
    mime_type: 'image/png',
    original_filename: 'cerdito.png',
  });
  const savePreview = jest.spyOn(quoteService, 'saveQuotePreview').mockResolvedValue({
    id: 'preview-id',
    fileKind: 'PREVIEW_3D',
  });
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  jest.spyOn(storage, 'readPrivateFile').mockResolvedValue(Buffer.from('fixture image'));

  const preprocessedFile = { path: '/tmp/preprocessed.png', meta: { _type: 'gradio.FileData' } };
  const glb = makeGlb();
  let queueResultIndex = 0;
  safeExternalFetch.mockImplementation(async (rawUrl, options = {}) => {
    const url = new URL(rawUrl);
    if (url.pathname === '/gradio_api/upload') {
      expect(options.headers['X-HF-Authorization']).toBe('Bearer hf_fixture_token');
      return { ok: true, json: async () => ['/tmp/uploaded.png'] };
    }
    if (url.pathname === '/config') {
      return {
        ok: true,
        json: async () => ({ dependencies: [
          { api_name: 'preprocess_image', id: 4 },
          { api_name: 'generate_glb', id: 7 },
        ] }),
      };
    }
    if (url.pathname === '/gradio_api/queue/join') return { ok: true };
    if (url.pathname === '/gradio_api/queue/data') {
      queueResultIndex += 1;
      return makeQueueResponse(queueResultIndex === 1 ? [preprocessedFile] : ['/tmp/generated.glb']);
    }
    if (url.pathname.startsWith('/gradio_api/file=')) {
      return new Response(glb);
    }
    throw new Error(`Unexpected provider request: ${rawUrl}`);
  });

  const result = await generateQuotePreview({
    requestId: 'quote-id',
    sourceAttachmentId: 'photo-id',
    providerCode: 'trellis2',
    customerAuthorizationConfirmed: true,
    actorId: 'admin-id',
    actorRole: 'admin',
  });

  expect(result).toMatchObject({
    id: 'preview-id',
    fileKind: 'PREVIEW_3D',
    generationUsage: { totalTokens: 0, gpuQuotaMaxSeconds: 240 },
  });
  expect(savePreview).toHaveBeenCalledWith(
    'quote-id',
    { buffer: glb, originalname: 'vista-previa.glb' },
    expect.objectContaining({ actorId: 'admin-id' })
  );
  expect(AiAgentLog.create).toHaveBeenCalledWith(expect.objectContaining({
    provider_model: 'microsoft/TRELLIS.2',
    tokens_in: 0,
    tokens_out: 0,
  }));
  expect(queueResultIndex).toBe(2);
});

test('genera vista 3D con Hunyuan3D-2 en una sola llamada de 40 s GPU sin preprocesado extra', async () => {
  jest.replaceProperty(env, 'huggingFaceToken', 'hf_fixture_token');
  jest.spyOn(quoteService, 'getEditableQuotePreviewRequest').mockResolvedValue({
    id: 'quote-id-hy',
    code: 'COT-2026-HY3D',
    status: 'RECIBIDA',
  });
  jest.spyOn(RequestAttachment, 'findOne').mockResolvedValue({
    id: 'photo-id-hy',
    storage_path: 'quote-photos/cerdito.jpg',
    mime_type: 'image/jpeg',
    original_filename: 'cerdito.jpg',
  });
  jest.spyOn(quoteService, 'saveQuotePreview').mockResolvedValue({
    id: 'preview-id-hy',
    fileKind: 'PREVIEW_3D',
  });
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  jest.spyOn(storage, 'readPrivateFile').mockResolvedValue(Buffer.from('fixture image'));

  const glb = makeGlb();
  let queueJoinCalls = 0;
  safeExternalFetch.mockImplementation(async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.pathname === '/upload') return { ok: true, json: async () => ['/tmp/cerdito.jpg'] };
    if (url.pathname === '/config') {
      return {
        ok: true,
        json: async () => ({
          api_prefix: '',
          dependencies: [
            { api_name: 'shape_generation', id: 5 },
            { api_name: 'generation_all', id: 6 },
          ],
        }),
      };
    }
    if (url.pathname === '/queue/join') {
      queueJoinCalls += 1;
      return { ok: true };
    }
    if (url.pathname === '/queue/data') {
      return makeQueueResponse([{ path: '/tmp/white_mesh.glb' }, '<div/>', {}, 1234]);
    }
    if (url.pathname.startsWith('/file=')) return new Response(glb);
    throw new Error(`Unexpected provider request: ${rawUrl}`);
  });

  const result = await generateQuotePreview({
    requestId: 'quote-id-hy',
    sourceAttachmentId: 'photo-id-hy',
    providerCode: 'hunyuan3d',
    detail: 'fast',
    customerAuthorizationConfirmed: true,
    actorId: 'admin-id',
    actorRole: 'admin',
  });

  expect(queueJoinCalls).toBe(1);
  expect(result.generationUsage).toMatchObject({
    providerModel: 'tencent/Hunyuan3D-2',
    gpuQuotaMaxSeconds: 40,
    textured: false,
    fallbackToWhiteMesh: false,
  });
});

test('genera vista 3D a color con textura IA en modo detailed usando generation_all', async () => {
  jest.replaceProperty(env, 'huggingFaceToken', 'hf_fixture_token');
  jest.spyOn(quoteService, 'getEditableQuotePreviewRequest').mockResolvedValue({
    id: 'quote-id-color',
    code: 'COT-2026-COLR',
    status: 'RECIBIDA',
  });
  jest.spyOn(RequestAttachment, 'findOne').mockResolvedValue({
    id: 'photo-id-color',
    storage_path: 'quote-photos/bulbasaur.jpg',
    mime_type: 'image/jpeg',
    original_filename: 'bulbasaur.jpg',
  });
  jest.spyOn(quoteService, 'saveQuotePreview').mockResolvedValue({
    id: 'preview-id-color',
    fileKind: 'PREVIEW_3D',
  });
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  jest.spyOn(storage, 'readPrivateFile').mockResolvedValue(Buffer.from('fixture image'));

  const glb = makeGlb();
  let downloadedPath = '';
  safeExternalFetch.mockImplementation(async (rawUrl) => {
    const url = new URL(rawUrl);
    if (url.pathname === '/upload') return { ok: true, json: async () => ['/tmp/bulbasaur.jpg'] };
    if (url.pathname === '/config') {
      return {
        ok: true,
        json: async () => ({
          api_prefix: '',
          dependencies: [
            { api_name: 'shape_generation', id: 5 },
            { api_name: 'generation_all', id: 6 },
          ],
        }),
      };
    }
    if (url.pathname === '/queue/join') return { ok: true };
    if (url.pathname === '/queue/data') {
      return makeQueueResponse([
        { path: '/tmp/white_mesh.glb' },
        { path: '/tmp/textured_mesh.glb' },
        '<div/>',
        {},
        1234,
      ]);
    }
    if (url.pathname.startsWith('/file=')) {
      downloadedPath = url.pathname;
      return new Response(glb);
    }
    throw new Error(`Unexpected provider request: ${rawUrl}`);
  });

  const result = await generateQuotePreview({
    requestId: 'quote-id-color',
    sourceAttachmentId: 'photo-id-color',
    providerCode: 'hunyuan3d_turbo',
    detail: 'detailed',
    customerAuthorizationConfirmed: true,
    actorId: 'admin-id',
    actorRole: 'admin',
  });

  expect(downloadedPath).toBe('/file=/tmp/textured_mesh.glb');
  expect(result.generationUsage).toMatchObject({
    providerModel: 'tencent/Hunyuan3D-2mini-Turbo',
    textured: true,
    fallbackToWhiteMesh: false,
  });
});

test('convierte AbortError de Hugging Face en AppError 504 claro y nunca en error 500 genérico', async () => {
  jest.replaceProperty(env, 'huggingFaceToken', 'hf_fixture_token');
  jest.spyOn(quoteService, 'getEditableQuotePreviewRequest').mockResolvedValue({
    id: 'quote-id-timeout',
    code: 'COT-2026-TMO',
    status: 'RECIBIDA',
  });
  jest.spyOn(RequestAttachment, 'findOne').mockResolvedValue({
    id: 'photo-id-tmo',
    storage_path: 'quote-photos/cerdito.jpg',
    mime_type: 'image/jpeg',
    original_filename: 'cerdito.jpg',
  });
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  jest.spyOn(storage, 'readPrivateFile').mockResolvedValue(Buffer.from('fixture image'));
  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';
  safeExternalFetch.mockRejectedValue(abortErr);

  await expect(
    generateQuotePreview({
      requestId: 'quote-id-timeout',
      sourceAttachmentId: 'photo-id-tmo',
      providerCode: 'hunyuan3d',
      detail: 'fast',
      customerAuthorizationConfirmed: true,
      actorId: 'admin-id',
      actorRole: 'admin',
    })
  ).rejects.toMatchObject({
    statusCode: 504,
    code: '3D_PROVIDER_TIMEOUT',
  });
});
