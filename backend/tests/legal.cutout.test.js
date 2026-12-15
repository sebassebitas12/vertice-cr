jest.mock('../src/utils/ssrfGuard', () => ({ safeExternalFetch: jest.fn() }));
const { safeExternalFetch } = require('../src/utils/ssrfGuard');
const { removeImageBackgroundSafe } = require('../src/services/imageCutoutService');

test.each([0, 1])('revocar detiene el recorte tras %i envíos', async allowed => {
  safeExternalFetch.mockReset().mockRejectedValue(new Error('offline'));
  const beforeUpload = jest.fn().mockRejectedValue(new Error('revocado'));
  if (allowed) beforeUpload.mockResolvedValueOnce();
  await expect(removeImageBackgroundSafe({
    buffer: Buffer.from('fixture'), mimeType: 'image/jpeg', filename: 'foto.jpg', beforeUpload,
  })).rejects.toThrow('revocado');
  expect(safeExternalFetch).toHaveBeenCalledTimes(allowed);
});
