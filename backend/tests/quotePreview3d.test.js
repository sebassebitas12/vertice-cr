const { QuoteRequest, RequestAttachment } = require('../src/models');
const storage = require('../src/services/storageService');
const { listMyQuoteRequests, getAttachmentDownload } = require('../src/services/quoteService');
const { validateQuotePreviewGlb } = require('../src/utils/quotePreviewGlb');

const reqId = 'quote-request';
const userId = 'customer';
const preview = { id: 'glb-file', file_kind: 'PREVIEW_3D', storage_path: 'local://preview.glb', mime_type: 'model/gltf-binary' };
const reference = { id: 'photo-file', file_kind: 'PHOTO' };

function glb(manifest) {
  const json = JSON.stringify(manifest);
  const chunkBytes = Math.ceil(Buffer.byteLength(json) / 4) * 4;
  const result = Buffer.alloc(20 + chunkBytes + 12);
  result.write('glTF');
  result.writeUInt32LE(2, 4);
  result.writeUInt32LE(result.length, 8);
  result.writeUInt32LE(chunkBytes, 12);
  result.write('JSON', 16);
  result.fill(32, 20, 20 + chunkBytes);
  result.write(json, 20, 'utf8');
  result.writeUInt32LE(4, 20 + chunkBytes);
  result.writeUInt32LE(0x004e4942, 24 + chunkBytes);
  return { originalname: 'test.glb', buffer: result };
}

afterEach(() => jest.restoreAllMocks());

test('el visor del cliente solo recibe la vista del taller al publicarse la solicitud', async () => {
  const row = { id: reqId, user_id: userId, status: 'RECIBIDA', attachments: [reference, preview] };
  jest.spyOn(QuoteRequest, 'findAll').mockResolvedValue([row]);
  await expect(listMyQuoteRequests(userId)).resolves.toMatchObject([{ preview3d: null, attachments: [{ id: reference.id }] }]);
  row.status = 'COTIZADA';
  await expect(listMyQuoteRequests(userId)).resolves.toMatchObject([{ preview3d: { id: preview.id }, attachments: [{ id: reference.id }] }]);
});

test('la URL del archivo tampoco permite abrir una vista pendiente ni cruzar cuentas', async () => {
  const row = { ...preview, quoteRequest: { user_id: userId, status: 'RECIBIDA' } };
  jest.spyOn(RequestAttachment, 'findOne').mockResolvedValue(row);
  const read = jest.spyOn(storage, 'readPrivateFile').mockResolvedValue(Buffer.from('test'));
  jest.spyOn(storage, 'getSignedDownloadUrl').mockResolvedValue(null);
  const input = { requestId: reqId, attachmentId: preview.id, userId };
  await expect(getAttachmentDownload(input)).rejects.toMatchObject({ statusCode: 404 });
  expect(read).not.toHaveBeenCalled();
  await expect(getAttachmentDownload({ ...input, isStaff: true })).resolves.toMatchObject({ mimeType: 'model/gltf-binary' });
  row.quoteRequest.status = 'COTIZADA';
  await expect(getAttachmentDownload({ ...input, userId: 'other-customer' })).rejects.toMatchObject({ statusCode: 404 });
  await expect(getAttachmentDownload(input)).resolves.toMatchObject({ mimeType: 'model/gltf-binary' });
});

test('acepta GLB incrustado y rechaza archivos externos o con cabecera inválida', () => {
  const manifest = { asset: { version: '2.0' }, buffers: [{ byteLength: 4 }], meshes: [{ primitives: [] }] };
  expect(() => validateQuotePreviewGlb(glb(manifest))).not.toThrow();
  expect(() => validateQuotePreviewGlb(glb({ ...manifest, images: [{ uri: 'https://example.invalid/photo.png' }] })))
    .toThrow(expect.objectContaining({ code: 'UNSUPPORTED_QUOTE_PREVIEW' }));
  expect(() => validateQuotePreviewGlb({ originalname: 'test.glb', buffer: Buffer.from('bad') }))
    .toThrow(expect.objectContaining({ code: 'INVALID_QUOTE_PREVIEW' }));
});
