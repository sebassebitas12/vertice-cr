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
  estimateCampaignImageUsd,
  generateCampaignImage,
  getCampaignImage,
  toPublicStudio,
} = require('../src/services/campaignCreativeService');

const brief = {
  aspectRatio: '4:5',
  style: 'workshop',
  audience: 'Dueños de impresoras 3D',
  message: 'Repuestos hechos para el taller',
  references: [{ kind: 'product', itemId: 'product-fixture', photoIndex: 0 }],
};
const actor = { actorId: 'admin-fixture', actorRole: 'admin', ip: '127.0.0.1' };
const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const storagePath = 'supabase://private/fixture.png';
const referenceBase = 'https://store-fixture.supabase.co/storage/v1/object/public/catalog-media/';

function mockCampaign(studio = { images: [], selectedId: null }) {
  const campaign = {
    id: 'campaign-fixture',
    slug: 'campana-fixture',
    name: 'Repuestos a medida',
    objective: 'Cotizaciones',
    status: 'ACTIVA',
    destination_path: '/cotizar',
    tokens_used: 0,
    cost_usd: 0,
    creative_assets: studio,
    update: jest.fn(async (fields) => Object.assign(campaign, fields)),
  };
  jest.spyOn(Campaign, 'findByPk').mockResolvedValue(campaign);
  return campaign;
}

function imageResponse() {
  return new Response(bytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
}

function mockProduct() {
  return jest.spyOn(Product3D, 'findOne').mockResolvedValue({
    name: 'Pieza aprobada',
    image_url: referenceBase + 'principal.png',
    gallery_urls: [referenceBase + 'principal.png', referenceBase + 'detalle.png'],
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(env, 'campaignImageWorkerUrl', 'https://worker-fixture.workers.dev');
  jest.replaceProperty(env, 'campaignImageWorkerToken', 'worker-test-token');
  jest.replaceProperty(env, 'campaignImageModel', '@cf/black-forest-labs/flux-2-klein-4b');
  jest.replaceProperty(env, 'campaignImageInputTileUsd', 0.000059);
  jest.replaceProperty(env, 'campaignImageOutputTileUsd', 0.000287);
  jest.replaceProperty(env, 'supabaseUrl', 'https://store-fixture.supabase.co');
  jest.spyOn(sequelize, 'transaction').mockImplementation((fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue(null);
  storage.uploadPrivateFile.mockResolvedValue(storagePath);
  storage.readPrivateFile.mockResolvedValue(bytes);
  storage.removePrivateFileQuietly.mockResolvedValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

test('envía fotos de un solo producto al generador y registra el costo de las referencias', async () => {
  const campaign = mockCampaign();
  const productLookup = mockProduct();
  const download = jest.spyOn(global, 'fetch').mockImplementation(async () => imageResponse());
  safeExternalFetch.mockResolvedValueOnce(imageResponse());

  const result = await generateCampaignImage(campaign.id, {
    ...brief,
    references: [
      { kind: 'product', itemId: 'product-fixture', photoIndex: 0 },
      { kind: 'product', itemId: 'product-fixture', photoIndex: 1 },
      { kind: 'product', itemId: 'product-fixture', photoIndex: 0 },
    ],
  }, actor);

  const [requestUrl, options] = safeExternalFetch.mock.calls[0];
  const form = options.body;
  expect(requestUrl).toBe('https://worker-fixture.workers.dev');
  expect(form).toBeInstanceOf(FormData);
  expect(form.get('model')).toBe('@cf/black-forest-labs/flux-2-klein-4b');
  expect(form.get('width')).toBe('1080');
  expect(form.get('height')).toBe('1350');
  expect(form.get('reference_url_0')).toBe(referenceBase + 'principal.png');
  expect(form.get('reference_url_1')).toBe(referenceBase + 'detalle.png');
  expect(form.get('reference_url_2')).toBeNull();
  expect(form.get('prompt')).toContain('Use reference image 0 as the exact product');
  expect(form.get('prompt')).toContain('Product identity: Pieza aprobada.');
  expect(form.get('prompt')).toContain('Do not draw any text, logo');
  expect(productLookup).toHaveBeenCalledTimes(2);
  expect(download.mock.calls.map(([url]) => url.href)).toEqual([
    referenceBase + 'principal.png',
    referenceBase + 'detalle.png',
  ]);
  expect(result.studio.images[0].referenceNames).toEqual(['Pieza aprobada']);
  expect(result.studio.images[0].compositionVersion).toBe(5);
  expect(result.studio.images[0].referencePhotos).toHaveLength(2);
  expect(JSON.stringify(result.studio)).not.toContain(referenceBase);
  expect(estimateCampaignImageUsd('4:5', 2)).toBe(0.002701);
  expect(AiAgentLog.create).toHaveBeenCalledWith(
    expect.objectContaining({
      cost_usd: 0.002701,
      status: 'OK',
      metadata: expect.objectContaining({ referencePhotosSentToProvider: true }),
    }),
    expect.anything()
  );
  expect(campaign.creative_assets.images[0].storagePath).toBe(storagePath);
});

test('rechaza referencias de productos distintos antes de llamar al proveedor', async () => {
  const campaign = mockCampaign();
  const productLookup = jest.spyOn(Product3D, 'findOne');

  await expect(generateCampaignImage(campaign.id, {
    ...brief,
    references: [
      { kind: 'product', itemId: 'product-fixture', photoIndex: 0 },
      { kind: 'product', itemId: 'another-product', photoIndex: 0 },
    ],
  }, actor)).rejects.toMatchObject({
    statusCode: 422,
    code: 'CAMPAIGN_REFERENCE_MIXED_ITEMS',
  });

  expect(productLookup).not.toHaveBeenCalled();
  expect(safeExternalFetch).not.toHaveBeenCalled();
});

test('si Cloudflare alcanza la cuota, no guarda una variante incompleta', async () => {
  const campaign = mockCampaign();
  mockProduct();
  jest.spyOn(global, 'fetch').mockImplementation(async () => imageResponse());
  safeExternalFetch.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'AI_DAILY_QUOTA_REACHED' }), {
    status: 429,
    headers: { 'Content-Type': 'application/json' },
  }));

  await expect(generateCampaignImage(campaign.id, brief, actor))
    .rejects.toMatchObject({ statusCode: 429, code: 'CAMPAIGN_IMAGE_PROVIDER_ERROR' });
  expect(storage.uploadPrivateFile).not.toHaveBeenCalled();
  expect(campaign.update).not.toHaveBeenCalled();
  expect(toPublicStudio(campaign).selectedId).toBeNull();
});

test('respeta la pausa comercial antes de consultar el catálogo o Cloudflare', async () => {
  const campaign = mockCampaign();
  const productLookup = jest.spyOn(Product3D, 'findOne');
  assertCommercialAiActive.mockResolvedValueOnce(false);

  await expect(generateCampaignImage(campaign.id, brief, actor))
    .rejects.toMatchObject({ code: 'CAMPAIGN_AI_UNAVAILABLE' });
  expect(productLookup).not.toHaveBeenCalled();
  expect(safeExternalFetch).not.toHaveBeenCalled();
});

test('limita la descarga y selección a variantes de la campaña y oculta las rutas privadas', async () => {
  const image = { id: 'image-fixture', mime: 'image/png', ext: 'png', storagePath, compositionVersion: 5 };
  const campaign = mockCampaign({ images: [image], selectedId: null });

  await expect(changeCampaignImage(campaign.id, image.id, 'select', actor))
    .resolves.toMatchObject({ studio: { selectedId: image.id } });
  await expect(getCampaignImage(campaign.id, 'another-campaign-image'))
    .rejects.toMatchObject({ statusCode: 404 });
  await expect(getCampaignImage(campaign.id, image.id))
    .resolves.toMatchObject({ buffer: bytes, mime: 'image/png' });
  await expect(changeCampaignImage(campaign.id, image.id, 'discard', actor))
    .rejects.toMatchObject({ code: 'CAMPAIGN_IMAGE_SELECTED' });
  expect(toPublicStudio(campaign).images[0]).not.toHaveProperty('storagePath');
});

test('no permite elegir una variante anterior que pudo inventar otra pieza', async () => {
  const legacyImage = { id: 'legacy-image', compositionVersion: 3, storagePath };
  const campaign = mockCampaign({ images: [legacyImage], selectedId: legacyImage.id });

  await expect(changeCampaignImage(campaign.id, legacyImage.id, 'select', actor))
    .rejects.toMatchObject({ statusCode: 409, code: 'CAMPAIGN_IMAGE_LEGACY' });
  expect(campaign.update).not.toHaveBeenCalled();
});

test('rechaza referencias fuera del bucket público de catálogo antes de llamar al Worker', async () => {
  const campaign = mockCampaign();
  jest.spyOn(Product3D, 'findOne').mockResolvedValue({
    name: 'Foto externa',
    image_url: 'https://other-fixture.supabase.co/photo.png',
    gallery_urls: [],
  });
  const download = jest.spyOn(global, 'fetch');

  await expect(generateCampaignImage(campaign.id, brief, actor))
    .rejects.toMatchObject({ code: 'CAMPAIGN_REFERENCE_UNAVAILABLE' });
  expect(download).not.toHaveBeenCalled();
  expect(safeExternalFetch).not.toHaveBeenCalled();
});
