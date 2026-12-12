process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-01234567890123456789';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-01234567890123456789';
process.env.MFA_ENCRYPTION_KEY = '01234567890123456789012345678901';
process.env.CAMPAIGN_IMAGE_MODEL = 'test-background-model';
process.env.CAMPAIGN_IMAGE_WORKER_URL = 'https://images.example.test/generate';
process.env.CAMPAIGN_IMAGE_WORKER_TOKEN = 'test-worker-token';
process.env.CAMPAIGN_IMAGE_INPUT_TILE_USD = '0.0001';
process.env.CAMPAIGN_IMAGE_OUTPUT_TILE_USD = '0.0002';

jest.mock('../src/models', () => ({
  AiAgentLog: { create: jest.fn() },
  Campaign: { findByPk: jest.fn() },
  sequelize: { transaction: jest.fn() },
}));
jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));
jest.mock('../src/utils/fileValidator', () => ({ validateImageBuffer: jest.fn(() => ({ mime: 'image/png', ext: 'png' })) }));
jest.mock('../src/services/aiGuardService', () => ({
  assertCommercialAiActive: jest.fn(),
  isMonthlyAiBudgetAvailable: jest.fn(),
}));
jest.mock('../src/services/auditService', () => ({ recordAudit: jest.fn() }));
jest.mock('../src/services/storageService', () => ({
  uploadPrivateFile: jest.fn(),
  readPrivateFile: jest.fn(),
  removePrivateFileQuietly: jest.fn(),
}));
jest.mock('../src/services/campaignReferenceService', () => ({ loadCampaignReferences: jest.fn() }));
jest.mock('../src/utils/aiUsage', () => ({ getLoggedAiUsage: jest.fn(() => ({ totalTokens: 0, costUsd: 0 })) }));

const { AiAgentLog, Campaign, sequelize } = require('../src/models');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const { assertCommercialAiActive, isMonthlyAiBudgetAvailable } = require('../src/services/aiGuardService');
const storage = require('../src/services/storageService');
const { loadCampaignReferences } = require('../src/services/campaignReferenceService');
const { generateCampaignImage, getCampaignImageReference } = require('../src/services/campaignCreativeService');

function setupCampaign() {
  const campaign = {
    id: 'd935d4ea-0e82-4c74-9c58-1890d23e94af',
    slug: 'repuestos_a_medida',
    name: 'Repuestos a medida',
    objective: 'Cotizaciones a medida',
    destination_path: '/tienda',
    status: 'APPROVED',
    creative_assets: { images: [], selectedId: null, brief: { audience: '', message: '' } },
    tokens_used: 0,
    cost_usd: 0,
    update: jest.fn(async (values) => Object.assign(campaign, values)),
  };
  Campaign.findByPk.mockResolvedValue(campaign);
  sequelize.transaction.mockImplementation(async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }));
  assertCommercialAiActive.mockResolvedValue(true);
  isMonthlyAiBudgetAvailable.mockResolvedValue(true);
  storage.uploadPrivateFile.mockImplementation(async ({ folder }) => folder + '/private-image.png');
  loadCampaignReferences.mockResolvedValue([{
    name: 'Estuche real del catálogo',
    kind: 'product',
    itemId: '6fd19e26-3a5d-41e7-9da8-955cb99e1622',
    photoIndex: 0,
    bytes: Buffer.from('approved-catalog-photo'),
    mime: 'image/png',
    ext: 'png',
    url: 'https://catalog.example.test/real-product.png',
  }]);
  safeExternalFetch.mockResolvedValue(new Response(Buffer.from('generated-ad-image'), {
    headers: { 'content-type': 'image/png' },
  }));
  return campaign;
}

beforeEach(() => {
  jest.clearAllMocks();
});

test('genera el anuncio a partir de la foto aprobada y compone marca y textos en el navegador', async () => {
  const campaign = setupCampaign();
  const result = await generateCampaignImage(campaign.id, {
    audience: '',
    message: '',
    aspectRatio: '4:5',
    style: 'workshop',
    destinationPath: '/cotizar',
    references: [{ kind: 'product', itemId: '6fd19e26-3a5d-41e7-9da8-955cb99e1622', photoIndex: 0 }],
  }, { actorId: 'admin-fixture', actorRole: 'admin' });

  const form = safeExternalFetch.mock.calls[0][1].body;
  expect([...form.keys()]).toEqual(['model', 'prompt', 'width', 'height', 'reference_url_0']);
  expect(form.get('reference_url_0')).toBe('https://catalog.example.test/real-product.png');
  expect(form.get('prompt')).toContain('Create a polished, photorealistic product advertisement');
  expect(form.get('prompt')).toContain('Use reference image 0 as the exact product');
  expect(form.get('prompt')).toContain('Product identity: Estuche real del catálogo.');
  expect(form.get('prompt')).toContain('Keep the lower third darker');
  expect(storage.uploadPrivateFile).toHaveBeenCalledTimes(2);
  expect(storage.uploadPrivateFile.mock.calls[1][0]).toMatchObject({
    folder: 'campaign-creative-references',
    buffer: Buffer.from('approved-catalog-photo'),
    contentType: 'image/png',
    ext: 'png',
  });
  expect(result.studio.images[0]).toMatchObject({
    compositionVersion: 5,
    destinationPath: '/cotizar',
    referenceNames: ['Estuche real del catálogo'],
    referencePhotos: [{
      index: 0,
      name: 'Estuche real del catálogo',
      kind: 'product',
      itemId: '6fd19e26-3a5d-41e7-9da8-955cb99e1622',
      photoIndex: 0,
    }],
  });
  expect(JSON.stringify(result.studio)).not.toContain('storagePath');
  expect(AiAgentLog.create).toHaveBeenCalledTimes(1);
});

test('sirve la foto privada original de la variante al compositor del navegador', async () => {
  const campaign = setupCampaign();
  await generateCampaignImage(campaign.id, {
    audience: '',
    message: '',
    aspectRatio: '4:5',
    style: 'workshop',
    references: [{ kind: 'product', itemId: '6fd19e26-3a5d-41e7-9da8-955cb99e1622', photoIndex: 0 }],
  }, { actorId: 'admin-fixture', actorRole: 'admin' });
  storage.readPrivateFile.mockResolvedValue(Buffer.from('approved-catalog-photo'));

  const result = await getCampaignImageReference(campaign.id, campaign.creative_assets.images[0].id, '0');

  expect(result.mime).toBe('image/png');
  expect(result.buffer).toEqual(Buffer.from('approved-catalog-photo'));
  expect(storage.readPrivateFile).toHaveBeenCalledWith('campaign-creative-references/private-image.png');
});

test('rechaza generar anuncios sin foto aprobada', async () => {
  const campaign = setupCampaign();
  loadCampaignReferences.mockResolvedValue([]);

  await expect(generateCampaignImage(campaign.id, {
    audience: '',
    message: '',
    aspectRatio: '4:5',
    style: 'workshop',
    references: [],
  }, { actorId: 'admin-fixture', actorRole: 'admin' })).rejects.toMatchObject({
    code: 'CAMPAIGN_REFERENCE_REQUIRED',
  });
  expect(safeExternalFetch).not.toHaveBeenCalled();
  expect(campaign.update).not.toHaveBeenCalled();
});
