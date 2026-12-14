jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));

const env = require('../src/config/env');
const {
  AiAgentLog,
  QuoteRequest,
  Supply,
  WorkshopSetting,
} = require('../src/models');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const {
  chatAndPatchQuoteForm,
  buildDeterministicChatPatch,
  sanitizeAndSyncPatch,
} = require('../src/services/aiQuoteEstimatorService');

const SUPPLY_PLA = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Filamento PLA+ Negro Mate 1 kg',
  polymer: 'PLA+',
  color_name: 'Negro',
  stock_qty: 6,
};
const SUPPLY_PETG = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Filamento PETG Gris Técnico 1 kg',
  polymer: 'PETG',
  color_name: 'Gris',
  stock_qty: 4,
};
const SUPPLY_PLA_CF = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Filamento PLA-CF Reforzado Carbono 1 kg',
  polymer: 'PLA+',
  color_name: 'Negro',
  stock_qty: 5,
};

const SETTINGS = {
  machine_rate_crc_hour: 1800,
  default_margin_pct: 35,
  default_waste_pct: 10,
  quote_validity_days: 7,
  polymer_rates_crc: { 'PLA+': 20, PETG: 22, ABS: 23, ASA: 28, TPU: 30 },
  ai_commercial_paused: false,
  ai_monthly_budget_usd: 15,
};

const REQUEST_ROW = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  code: 'COT-2026-TEST',
  description: 'Soporte de audífonos para escritorio, 12x10x18 cm en PLA+ negro',
  desired_polymer: 'PLA+',
  quantity: 1,
  dimensions_cm: { width: 12, depth: 10, height: 18 },
  attachments: [],
};

afterEach(() => {
  jest.restoreAllMocks();
  safeExternalFetch.mockReset();
});

test('chatAndPatchQuoteForm aplica patch JSON del LLM sobre los 11 campos y registra tokens', async () => {
  jest.replaceProperty(env, 'deepseekApiKey', 'fixture-key');
  jest.spyOn(QuoteRequest, 'findByPk').mockResolvedValue(REQUEST_ROW);
  jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue(SETTINGS);
  jest.spyOn(Supply, 'findAll').mockResolvedValue([SUPPLY_PLA_CF, SUPPLY_PLA, SUPPLY_PETG]);
  jest.spyOn(AiAgentLog, 'sum').mockResolvedValue(0);
  const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});

  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      model: 'deepseek-chat',
      choices: [{
        message: {
          content: JSON.stringify({
            reply: 'Actualicé todos los campos para 3 soportes en PETG gris sin cargo de CAD.',
            patch: {
              polymer: 'PETG',
              supplyId: SUPPLY_PETG.id,
              quantity: 3,
              weightGrams: 140,
              printHours: 5.5,
              wastePct: 12,
              cadFixedCrc: 0,
              marginPct: 40,
              validityDays: 10,
              manualTotalCrc: 62000,
              clientNote: 'Impresión en PETG gris técnico. Entrega en 3 días hábiles.',
            },
          }),
        },
      }],
      usage: { prompt_tokens: 410, completion_tokens: 130 },
    }),
  });

  const res = await chatAndPatchQuoteForm({
    quoteRequestId: REQUEST_ROW.id,
    message: 'Pasalo a PETG gris, 3 unidades, 140g, 5.5h, merma 12%, sin CAD, margen 40%, vigencia 10 días, precio manual 62000 y nota de 3 días',
    currentForm: {
      polymer: 'PLA+',
      supplyId: SUPPLY_PLA.id,
      quantity: 1,
      weightGrams: 55,
      printHours: 2.2,
      wastePct: 10,
      cadFixedCrc: 4500,
      marginPct: 35,
      validityDays: 7,
      manualTotalCrc: null,
      clientNote: '',
    },
    actorId: 'user-1',
    actorRole: 'admin',
  });

  expect(res.usedLlm).toBe(true);
  expect(res.patch).toEqual({
    polymer: 'PETG',
    supplyId: SUPPLY_PETG.id,
    quantity: 3,
    weightGrams: 140,
    printHours: 5.5,
    wastePct: 12,
    cadFixedCrc: 0,
    marginPct: 40,
    validityDays: 10,
    manualTotalCrc: 62000,
    clientNote: 'Impresión en PETG gris técnico. Entrega en 3 días hábiles.',
  });
  expect(res.appliedChanges).toHaveLength(11);
  expect(res.previewTotals.totalClientCrc).toBe(62000);
  expect(res.aiUsage).toMatchObject({ model: 'deepseek-chat', tokensIn: 410, tokensOut: 130 });
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
    agent_code: 'AG-03',
    tokens_in: 410,
    tokens_out: 130,
    status: 'OK',
  }));
});

test('sanitizeAndSyncPatch descarta UUID inventado y asigna bobina estándar compatible al cambiar polímero', () => {
  const patch = sanitizeAndSyncPatch(
    { polymer: 'PLA+', supplyId: '99999999-9999-4999-8999-999999999999' },
    { polymer: 'PETG', supplyId: SUPPLY_PETG.id },
    [SUPPLY_PLA_CF, SUPPLY_PLA, SUPPLY_PETG]
  );
  // Debe elegir PLA+ estándar y no PLA-CF carbono
  expect(patch.polymer).toBe('PLA+');
  expect(patch.supplyId).toBe(SUPPLY_PLA.id);
});

test('buildDeterministicChatPatch reemplaza múltiples campos y vuelve a cálculo automático sin LLM', () => {
  const res1 = buildDeterministicChatPatch({
    message: 'Cambialo a PETG, 2 unidades, 120 g, 4.5 horas, merma 12%, sin CAD, margen 45%, vigencia 10 días, precio manual 35000 y nota: Entrega en 48 horas',
    currentForm: { polymer: 'PLA+', supplyId: SUPPLY_PLA.id },
    quoteRequest: REQUEST_ROW,
    settings: SETTINGS,
    supplies: [SUPPLY_PLA_CF, SUPPLY_PLA, SUPPLY_PETG],
  });
  expect(res1.patch).toMatchObject({
    polymer: 'PETG',
    supplyId: SUPPLY_PETG.id,
    quantity: 2,
    weightGrams: 120,
    printHours: 4.5,
    wastePct: 12,
    cadFixedCrc: 0,
    marginPct: 45,
    validityDays: 10,
    manualTotalCrc: 35000,
    clientNote: 'Entrega en 48 horas',
  });

  const res2 = buildDeterministicChatPatch({
    message: 'Volvé al cálculo automático',
    currentForm: { polymer: 'PETG', manualTotalCrc: 35000 },
    quoteRequest: REQUEST_ROW,
    settings: SETTINGS,
    supplies: [SUPPLY_PETG],
  });
  expect(res2.patch.manualTotalCrc).toBeNull();
});
