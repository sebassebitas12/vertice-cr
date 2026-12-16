jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));
jest.mock('../src/services/aiGuardService', () => ({
  assertCommercialAiActive: jest.fn().mockResolvedValue(true),
  isMonthlyAiBudgetAvailable: jest.fn().mockResolvedValue(true),
}));

const env = require('../src/config/env');
const { AiAgentLog, QuoteRequest } = require('../src/models');
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const { chatAboutQuoteModel } = require('../src/services/quoteModelAssistantService');

afterEach(() => {
  jest.restoreAllMocks();
  safeExternalFetch.mockReset();
});

test('el chat guía al taller con texto, registra tokens y no transmite imágenes', async () => {
  jest.replaceProperty(env, 'deepseekApiKey', 'test-deepseek-key');
  jest.replaceProperty(env, 'deepseekModel', 'deepseek-flash');
  jest.replaceProperty(env, 'geminiApiKey', '');
  jest.spyOn(QuoteRequest, 'findByPk').mockResolvedValue({
    id: 'quote-id',
    code: 'COT-2026-ABCD',
    description: 'Cerdito decorativo de 12 cm',
    dimensions_cm: { alto: 12 },
  });
  const logSpy = jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: 'Pedí una vista lateral y confirmá el ancho.\nPLAN: TRELLIS2_DETAILED' } }],
      usage: { prompt_tokens: 37, completion_tokens: 16 },
    }),
  });

  const result = await chatAboutQuoteModel({
    requestId: 'quote-id',
    message: '¿Qué falta para mostrar la vista?',
    actorId: 'admin-id',
    actorRole: 'admin',
  });

  const requestBody = JSON.parse(safeExternalFetch.mock.calls[0][1].body);
  expect(requestBody.model).toBe('deepseek-flash');
  expect(JSON.stringify(requestBody.messages)).toContain('Cerdito decorativo de 12 cm');
  expect(requestBody.messages.every((item) => typeof item.content === 'string')).toBe(true);
  expect(JSON.stringify(requestBody.messages)).not.toContain('inlineData');
  expect(result.reply).toBe('Pedí una vista lateral y confirmá el ancho.');
  expect(result.generationPlan).toEqual({ provider: 'trellis2', detail: 'detailed' });
  expect(result.aiUsage).toMatchObject({ tokensIn: 37, tokensOut: 16, totalTokens: 53 });
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({
    provider_model: 'deepseek-flash',
    tokens_in: 37,
    tokens_out: 16,
    metadata: expect.objectContaining({ inputImageSent: false }),
  }));
});

test('usa Gemini como alternativa y registra los tokens devueltos por la API', async () => {
  jest.replaceProperty(env, 'deepseekApiKey', '');
  jest.replaceProperty(env, 'geminiApiKey', 'test-gemini-key');
  jest.replaceProperty(env, 'geminiModel', 'gemini-3.5-flash-lite');
  jest.spyOn(QuoteRequest, 'findByPk').mockResolvedValue({
    id: 'quote-id',
    code: 'COT-2026-ABCD',
    description: 'Cerdito decorativo',
    dimensions_cm: {},
  });
  jest.spyOn(AiAgentLog, 'create').mockResolvedValue({});
  safeExternalFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      modelVersion: 'gemini-test-version',
      candidates: [{ content: { parts: [{ text: 'Verificá el costado.' }] } }],
      usageMetadata: { promptTokenCount: 21, candidatesTokenCount: 9, totalTokenCount: 30 },
    }),
  });

  const result = await chatAboutQuoteModel({ requestId: 'quote-id', message: '¿Qué reviso?' });

  expect(safeExternalFetch.mock.calls[0][0]).toContain('/gemini-3.5-flash-lite:generateContent');
  expect(result.reply).toContain('costado');
  expect(result.aiUsage).toMatchObject({ model: 'gemini-test-version', tokensIn: 21, tokensOut: 9, totalTokens: 30 });
});
