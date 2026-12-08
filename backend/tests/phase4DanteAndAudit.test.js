const { ROSTER_DEFINITIONS } = require('../src/services/aiDanteSecurityService');
const { maskIp, sanitizeAuditPayload } = require('../src/services/auditQueryService');

describe('Fase 4 · Dante (AG-08) y Auditoría Inmutable OWASP A09', () => {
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
});
