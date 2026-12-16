const { getAiAndSecurityOverview, ROSTER_DEFINITIONS } = require('../src/services/aiDanteSecurityService');
const { maskIp, sanitizeAuditPayload } = require('../src/services/auditQueryService');
const { AiAgentLog, WorkshopSetting } = require('../src/models');
const { getLatestAiUsageByEntity } = require('../src/services/aiUsageHistoryService');
const { getGeminiTokens } = require('../src/utils/aiUsage');

describe('Fase 4 · Dante (AG-08) y Auditoría Inmutable OWASP A09', () => {
  afterEach(() => jest.restoreAllMocks());

  test('la plantilla de agentes IA incluye exactamente los 8 asistentes y Dante siempre activo', () => {
    expect(ROSTER_DEFINITIONS).toHaveLength(8);
    const dante = ROSTER_DEFINITIONS.find((a) => a.code === 'AG-08');
    expect(dante).toBeDefined();
    expect(dante.alwaysOn).toBe(true);
  });

  test('enmascara direcciones IP y redacta secretos en evidencia de auditoría', () => {
    expect(maskIp('186.15.104.42')).toBe('186.15.•••.42');
    const sanitized = sanitizeAuditPayload({
      tarifa_asa: 26,
      passwordHash: 'secret123',
      nested: { apiKey: 'sk-live-999', ok: true },
    });
    expect(sanitized.tarifa_asa).toBe(26);
    expect(sanitized.passwordHash).toBe('[OCULTO]');
    expect(sanitized.nested.apiKey).toBe('[OCULTO]');
    expect(sanitized.nested.ok).toBe(true);
  });

  test('el gráfico conserva el último modelo real al recibir ejecuciones automáticas', async () => {
    const now = new Date();
    jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue(null);
    jest.spyOn(AiAgentLog, 'findAll').mockResolvedValue([
      { agent_code: 'AG-02', provider_model: 'vertice-tools-engine', created_at: now },
      { agent_code: 'AG-02', provider_model: 'gemini:gemini-prueba', tokens_in: 40, tokens_out: 8, created_at: now },
      { agent_code: 'AG-02', provider_model: 'otro-modelo', tokens_in: 30, tokens_out: 2, created_at: now },
      { agent_code: 'AG-03', provider_model: 'deterministic-fdm-estimator', created_at: now },
    ]);

    const report = await getAiAndSecurityOverview();
    expect(report.roster.find((agent) => agent.code === 'AG-02')).toMatchObject({
      lastModel: 'gemini-prueba',
      totalTokens30d: 80,
    });
    expect(report.roster.find((agent) => agent.code === 'AG-03').lastModel).toBeNull();
  });

  test('agrupa los bloqueos de MODERATION_GUARD en Dante (AG-08) y expone su modelo configurado', async () => {
    const now = new Date();
    jest.spyOn(WorkshopSetting, 'findByPk').mockResolvedValue(null);
    jest.spyOn(AiAgentLog, 'findAll').mockResolvedValue([
      { agent_code: 'MODERATION_GUARD', provider_model: 'deterministic-guard', status: 'BLOCKED', created_at: now },
      { agent_code: 'MODERATION_GUARD', provider_model: 'deterministic-guard', status: 'BLOCKED', created_at: now },
    ]);

    const report = await getAiAndSecurityOverview();
    const dante = report.roster.find((agent) => agent.code === 'AG-08');
    expect(dante).toMatchObject({
      tasks30d: 2,
      blocked30d: 2,
      alwaysOn: true,
    });
    expect(typeof dante.configuredModel).toBe('string');
    expect(dante.configuredModel.length).toBeGreaterThan(0);
  });

  test('asigna el consumo vigente a cada versión guardada y conserva los valores históricos', async () => {
    jest.spyOn(AiAgentLog, 'findAll').mockResolvedValue([
      { provider_model: 'modelo-prueba', tokens_in: 20, tokens_out: 7, metadata: { campaignId: 'primera' } },
      { provider_model: 'modelo-anterior', tokens_in: 90, tokens_out: 30, metadata: { campaignId: 'primera' } },
      { provider_model: 'deterministic-meta-copywriter', metadata: { campaignId: 'segunda' } },
    ]);

    const usage = await getLatestAiUsageByEntity('AG-07', 'campaignId', ['primera', 'segunda']);
    expect(usage.get('primera')).toMatchObject({ model: 'modelo-prueba', totalTokens: 27 });
    expect(usage.get('segunda')).toMatchObject({ model: null, totalTokens: 0 });
  });

  test('incluye los tokens adicionales del proveedor y distingue consumo no informado', () => {
    expect(getGeminiTokens({
      usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10, thoughtsTokenCount: 5, totalTokenCount: 40 },
    })).toEqual({ tokensIn: 25, tokensOut: 15, usageAvailable: true });
    expect(getGeminiTokens({}).usageAvailable).toBe(false);
  });
});
