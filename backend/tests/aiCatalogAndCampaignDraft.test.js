jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));

const env = require('../src/config/env');
const { AiAgentLog, WorkshopSetting } = require('../src/models');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const {
  generateOrPatchCatalogProduct,
  generateOrPatchCatalogSupply,
  buildDeterministicCatalogPatch,
} = require('../src/services/aiCatalogDraftService');
const {
  draftCampaignFormWithLucas,
  buildDeterministicCampaignPatch,
  sanitizeCampaignPatch,
} = require('../src/services/aiCampaignDraftService');

const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

afterEach(() => {
  jest.restoreAllMocks();
  safeExternalFetch.mockReset();
});

test('generateOrPatchCatalogProduct usa Gemini Vision con la foto y llena los 8 campos del producto', async () => {
  jest.replaceProperty(env, 'geminiApiKey', 'fixture-gemini');
  jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue({ ai_commercial_paused: false, ai_monthly_budget_usd: 15 });
  jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
  const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      modelVersion: 'gemini-2.5-flash-lite',
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              reply: 'Analicé la foto y preparé la ficha completa para el soporte de audífonos.',
              patch: {
                name: 'Soporte Geométrico para Audífonos',
                sku: 'P3D-SOP-AUD-101',
                category: 'Escritorio y Setup',
                defaultPolymer: 'PLA+',
                description: 'Soporte vertical impreso en PLA+ negro mate para escritorio.',
                estHours: 3.4,
                unitCostCrc: 4800,
                basePriceCrc: 11450,
              },
            }),
          }],
        },
      }],
      usageMetadata: { promptTokenCount: 320, totalTokenCount: 440 },
    }),
  });

  const res = await generateOrPatchCatalogProduct({
    imageBase64: `data:image/png;base64,${PNG_1X1_B64}`,
    imageMimeType: 'image/png',
    actorId: 'admin-1',
    actorRole: 'admin',
  });

  expect(res.usedLlm).toBe(true);
  expect(res.usedVision).toBe(true);
  expect(res.patch).toMatchObject({
    name: 'Soporte Geométrico para Audífonos',
    sku: 'P3D-SOP-AUD-101',
    category: 'Escritorio y Setup',
    defaultPolymer: 'PLA+',
    estHours: 3.4,
    unitCostCrc: 4800,
    basePriceCrc: 11500, // redondeado a centena
  });
  expect(res.aiUsage).toMatchObject({ model: 'gemini-2.5-flash-lite', tokensIn: 320, tokensOut: 120 });
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
    agent_code: 'AG-05',
    status: 'OK',
  }));
});

test('generateOrPatchCatalogSupply analiza foto o instrucción de bobina y respeta modo edición sin stockQty', async () => {
  jest.replaceProperty(env, 'geminiApiKey', 'fixture-gemini');
  jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue({ ai_commercial_paused: false, ai_monthly_budget_usd: 15 });
  jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
  const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      modelVersion: 'gemini-2.5-flash-lite',
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              reply: 'Preparé la ficha de la bobina PETG Azul Marino.',
              patch: {
                name: 'Filamento PETG Azul Marino 1 kg',
                sku: 'FIL-PETG-BLU-1KG',
                supplyType: 'FILAMENTO',
                polymer: 'PETG',
                colorName: 'Azul Marino',
                costCrc: 9800,
                priceCrc: 15850,
                stockQty: 6,
                minStock: 3,
              },
            }),
          }],
        },
      }],
      usageMetadata: { promptTokenCount: 250, totalTokenCount: 340 },
    }),
  });

  const created = await generateOrPatchCatalogSupply({
    imageBase64: `data:image/png;base64,${PNG_1X1_B64}`,
    imageMimeType: 'image/png',
    forEdit: false,
    actorId: 'admin-1',
    actorRole: 'admin',
  });

  expect(created.usedVision).toBe(true);
  expect(created.patch).toMatchObject({
    name: 'Filamento PETG Azul Marino 1 kg',
    sku: 'FIL-PETG-BLU-1KG',
    supplyType: 'FILAMENTO',
    polymer: 'PETG',
    colorName: 'Azul Marino',
    costCrc: 9800,
    priceCrc: 15900,
    stockQty: 6,
    minStock: 3,
  });
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ agent_code: 'AG-05' }));

  // En modo edición nunca permite inyectar stockQty ni sku
  const edited = await generateOrPatchCatalogSupply({
    instruction: 'Subile el precio a 16900',
    forEdit: true,
    currentForm: { name: 'Filamento PETG Azul Marino 1 kg', priceCrc: 15900 },
  });
  expect(edited.patch.stockQty).toBeUndefined();
  expect(edited.patch.sku).toBeUndefined();
});

test('buildDeterministicCatalogPatch aplica ajustes directos por texto sin LLM', () => {
  const res = buildDeterministicCatalogPatch({
    instruction: 'Pasalo a ASA para exterior, horas 4.2, costo 6000 y precio 14500',
    currentForm: { name: 'Soporte para moto', sku: 'P3D-MOTO-1' },
  });
  expect(res.patch).toMatchObject({
    defaultPolymer: 'ASA',
    estHours: 4.2,
    unitCostCrc: 6000,
    basePriceCrc: 14500,
  });
});

test('draftCampaignFormWithLucas reemplaza campos de Nueva campaña y respeta tope 80%', async () => {
  jest.replaceProperty(env, 'deepseekApiKey', 'fixture-ds');
  jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue({ ai_commercial_paused: false, ai_monthly_budget_usd: 15 });
  jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
  const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      model: 'deepseek-chat',
      choices: [{
        message: {
          content: JSON.stringify({
            reply: 'Armé la campaña de Día del Padre en catálogo con cupón PAPA15.',
            patch: {
              name: 'Promo Día del Padre · Organizadores 3D',
              destinationPath: '/tienda',
              objective: 'Promoción de temporada',
              budgetCrc: 35000,
              couponCode: 'papa 15',
              discountPct: 15,
              maxUses: 40,
            },
          }),
        },
      }],
      usage: { prompt_tokens: 280, completion_tokens: 95 },
    }),
  });

  const res = await draftCampaignFormWithLucas({
    message: 'Promo Día del Padre en organizadores, 15%, cupón PAPA15, 40 usos, presupuesto 35 mil',
    currentForm: {},
    actorId: 'admin-1',
    actorRole: 'admin',
  });

  expect(res.usedLlm).toBe(true);
  expect(res.patch).toEqual({
    name: 'Promo Día del Padre · Organizadores 3D',
    destinationPath: '/tienda',
    objective: 'Promoción de temporada',
    budgetCrc: 35000,
    couponCode: 'PAPA15',
    discountPct: 15,
    maxUses: 40,
  });
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
    agent_code: 'AG-07',
    tokens_in: 280,
    tokens_out: 95,
  }));

  expect(sanitizeCampaignPatch({ discountPct: 95 })).toEqual({});
  const det = buildDeterministicCampaignPatch({
    message: 'Campaña para cotizaciones a medida con cupón MEDIDA20, 20%, tope 25 usos y presupuesto 30 mil',
  });
  expect(det.patch).toMatchObject({
    destinationPath: '/cotizar',
    objective: 'Cotizaciones a medida',
    couponCode: 'MEDIDA20',
    discountPct: 20,
    maxUses: 25,
    budgetCrc: 30000,
  });
});
