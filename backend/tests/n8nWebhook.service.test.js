const {
  signWebhookPayload,
  verifyWebhookSignature,
} = require('../src/services/n8nWebhookService');

describe('n8nWebhookService · Firma HMAC-SHA256', () => {
  test('firma y verifica correctamente un payload JSON con clave secreta', () => {
    const secret = 'vertice-test-secret-2026';
    const raw = JSON.stringify({ eventId: 'WF-01-123', orderCode: 'VRT-2026-ABCD' });
    const sig = signWebhookPayload(raw, secret);

    expect(sig.startsWith('sha256=')).toBe(true);
    expect(verifyWebhookSignature(raw, sig, secret)).toBe(true);
    expect(verifyWebhookSignature(`${raw} `, sig, secret)).toBe(false);
    expect(verifyWebhookSignature(raw, 'sha256=invalida', secret)).toBe(false);
  });
});
