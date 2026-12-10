jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn(), assertAllowedExternalUrl: (url) => new URL(url) }));
jest.mock('../src/services/aiGuardService', () => ({
  assertCommercialAiActive: jest.fn(async () => true),
  isMonthlyAiBudgetAvailable: jest.fn(async () => true),
}));
jest.mock('../src/services/storageService', () => ({
  uploadPrivateFile: jest.fn(),
  readPrivateFile: jest.fn(),
  removePrivateFileQuietly: jest.fn(),
}));
jest.mock('../src/services/auditService', () => ({ recordAudit: jest.fn() }));

const env = require('../src/config/env');
const { AiAgentLog, Campaign, Product3D, sequelize } = require('../src/models');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const { assertCommercialAiActive } = require('../src/services/aiGuardService');
const storage = require('../src/services/storageService');
const {
  changeCampaignImage,
  generateCampaignImage,
  getCampaignImage,
  toPublicStudio,
} = require('../src/services/campaignCreativeService');

const brief = { aspectRatio: '9:16', style: 'workshop', audience: 'Dueños de impresoras 3D', message: 'Mantenimiento en el taller' };
const actor = { actorId: 'admin-fixture', actorRole: 'admin' };
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const storagePath = 'supabase://private/fixture.png';

function mockCampaign(studio = { images: [], selectedId: null }) {
  const campaign = {
    id: 'campaign-fixture', name: 'Mantenimiento', objective: 'Ventas', status: 'APPROVED',
    creative_assets: studio,
    update: jest.fn(async (fields) => Object.assign(campaign, fields)),
  };
  jest.spyOn(Campaign, 'findByPk').mockResolvedValue(campaign);
  return campaign;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(env, 'geminiApiKey', 'local-fixture-key');
  jest.replaceProperty(env, 'geminiCampaignImageModel', 'imagen-fixture');
  jest.replaceProperty(env, 'geminiCampaignImageEstimatedUsd', 0.035);
  jest.spyOn(sequelize, 'transaction').mockImplementation((fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue(null);
  storage.uploadPrivateFile.mockResolvedValue(storagePath);
  storage.readPrivateFile.mockResolvedValue(bytes);
});

afterEach(() => jest.restoreAllMocks());

test('crea una variante privada y reporta el consumo real del proveedor', async () => {
  const campaign = mockCampaign();
  safeExternalFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      modelVersion: 'imagen-fixture-v2',
      candidates: [{ content: { parts: [{ inlineData: { data: bytes.toString('base64') } }] } }],
      usageMetadata: { promptTokenCount: 65, totalTokenCount: 1185 },
    }),
  });

  const { studio, generatedId } = await generateCampaignImage(campaign.id, brief, actor);
  const [requestUrl, options] = safeExternalFetch.mock.calls[0];
  expect(requestUrl).toContain('/models/imagen-fixture:generateContent');
  expect(options.headers['x-goog-api-key']).toBe('local-fixture-key');
  expect(JSON.parse(options.body).generationConfig.imageConfig.aspectRatio).toBe('9:16');
  expect(studio).toMatchObject({
    selectedId: null,
    brief: { audience: brief.audience, message: brief.message },
    images: [{ id: generatedId, usage: { model: 'imagen-fixture-v2', tokensIn: 65, tokensOut: 1120, totalTokens: 1185, costEstimated: true } }],
  });
  expect(JSON.stringify(studio)).not.toContain(storagePath);
  expect(campaign.creative_assets.images[0].storagePath).toBe(storagePath);
  expect(AiAgentLog.create).toHaveBeenCalledWith(expect.objectContaining({ tokens_in: 65, tokens_out: 1120 }), expect.anything());
});

test('si Gemini no responde con imagen, conserva las variantes anteriores', async () => {
  const campaign = mockCampaign();
  safeExternalFetch.mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [] }) });
  await expect(generateCampaignImage(campaign.id, brief, actor)).rejects.toMatchObject({ code: 'CAMPAIGN_IMAGE_UNAVAILABLE' });
  expect(storage.uploadPrivateFile).not.toHaveBeenCalled();
  expect(campaign.update).not.toHaveBeenCalled();
});

test('respeta la pausa comercial antes de llamar a Gemini', async () => {
  const campaign = mockCampaign();
  assertCommercialAiActive.mockResolvedValueOnce(false);
  await expect(generateCampaignImage(campaign.id, brief, actor)).rejects.toMatchObject({ code: 'CAMPAIGN_AI_UNAVAILABLE' });
  expect(safeExternalFetch).not.toHaveBeenCalled();
});

test('permite seleccionar una imagen y descargar únicamente archivos de su campaña', async () => {
  const image = { id: 'image-fixture', mime: 'image/png', ext: 'png', storagePath };
  const campaign = mockCampaign({ images: [image], selectedId: null });
  await expect(changeCampaignImage(campaign.id, image.id, 'select', actor))
    .resolves.toMatchObject({ studio: { selectedId: image.id } });
  await expect(getCampaignImage(campaign.id, 'otra-imagen')).rejects.toMatchObject({ statusCode: 404 });
  await expect(getCampaignImage(campaign.id, image.id)).resolves.toMatchObject({ buffer: bytes, mime: 'image/png' });
  await expect(changeCampaignImage(campaign.id, image.id, 'discard', actor)).rejects.toMatchObject({ code: 'CAMPAIGN_IMAGE_SELECTED' });
  expect(toPublicStudio(campaign).images[0]).not.toHaveProperty('storagePath');
});

test('envía varias fotos del catálogo junto al texto y conserva sus nombres en la variante', async () => {
  const campaign = mockCampaign();
  const referenceBase = 'https://store-fixture.supabase.co/storage/v1/object/public/catalog-media/';
  jest.replaceProperty(env, 'supabaseUrl', 'https://store-fixture.supabase.co');
  const productLookup = jest.spyOn(Product3D, 'findOne').mockResolvedValue({
    name: 'Pieza de referencia',
    image_url: referenceBase + 'principal.png',
    gallery_urls: [referenceBase + 'principal.png', referenceBase + 'lateral.png'],
  });
  const download = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(bytes));
  safeExternalFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: bytes.toString('base64') } }] } }] }),
  });
  const first = { kind: 'product', itemId: 'pieza', photoIndex: 0 };
  const result = await generateCampaignImage(campaign.id, {
    ...brief, references: [first, { ...first, photoIndex: 1 }, first],
  }, actor);

  expect(productLookup).toHaveBeenCalledWith({ where: { id: 'pieza', is_published: true } });
  expect(download.mock.calls.map(([url]) => url.href)).toEqual([referenceBase + 'principal.png', referenceBase + 'lateral.png']);
  const { contents } = JSON.parse(safeExternalFetch.mock.calls[0][1].body);
  expect(contents[0].parts).toEqual([
    { text: expect.stringContaining('referencia principal') },
    { inlineData: { data: bytes.toString('base64'), mimeType: 'image/png' } },
    { inlineData: { data: bytes.toString('base64'), mimeType: 'image/png' } },
  ]);
  expect(result.studio.images[0].referenceNames).toEqual(['Pieza de referencia']);
});

test('rechaza una referencia fuera del almacén del catálogo antes de llamar al proveedor', async () => {
  const campaign = mockCampaign();
  jest.replaceProperty(env, 'supabaseUrl', 'https://store-fixture.supabase.co');
  jest.spyOn(Product3D, 'findOne').mockResolvedValue({
    name: 'Foto externa', image_url: 'https://other-fixture.supabase.co/photo.png',
  });
  const download = jest.spyOn(global, 'fetch');
  await expect(generateCampaignImage(campaign.id, {
    ...brief, references: [{ kind: 'product', itemId: 'pieza', photoIndex: 0 }],
  }, actor)).rejects.toMatchObject({ code: 'CAMPAIGN_REFERENCE_UNAVAILABLE' });
  expect(download).not.toHaveBeenCalled();
  expect(safeExternalFetch).not.toHaveBeenCalled();
});
