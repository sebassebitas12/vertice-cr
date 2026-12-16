jest.mock('../src/services/auditService', () => ({ recordAudit: jest.fn() }));

const { sequelize, QuoteRequest, RequestAttachment, User } = require('../src/models');
const { createQuoteRequest } = require('../src/services/quoteService');
const storage = require('../src/services/storageService');

function createBinaryStl() {
  const buffer = Buffer.alloc(134);
  buffer.write('Vértice fixture', 0, 'ascii');
  buffer.writeUInt32LE(1, 80);
  const vertices = [[0, 0, 0], [10, 0, 0], [0, 10, 0]];
  vertices.forEach((vertex, index) => {
    vertex.forEach((value, axis) => {
      buffer.writeFloatLE(value, 96 + index * 12 + axis * 4);
    });
  });
  return buffer;
}

afterEach(() => {
  jest.restoreAllMocks();
});

test('guarda hasta tres modelos 3D en una solicitud y sus adjuntos', async () => {
  const attachments = [];
  let uploadCount = 0;
  jest.spyOn(QuoteRequest, 'count').mockResolvedValue(0);
  jest.spyOn(QuoteRequest, 'create').mockResolvedValue({
    id: 'request-fixture',
    code: 'COT-2026-ABCD',
    user_id: 'user-fixture',
    description: 'Necesito esta pieza para revisar medidas',
    desired_polymer: null,
    quantity: 1,
    dimensions_cm: {},
    status: 'RECIBIDA',
  });
  jest.spyOn(RequestAttachment, 'create').mockImplementation(async (values) => {
    const attachment = { ...values, id: `attachment-${attachments.length + 1}` };
    attachments.push(attachment);
    return attachment;
  });
  jest.spyOn(QuoteRequest, 'findByPk').mockImplementation(async () => ({
    id: 'request-fixture',
    code: 'COT-2026-ABCD',
    user_id: 'user-fixture',
    description: 'Necesito esta pieza para revisar medidas',
    desired_polymer: null,
    quantity: 1,
    dimensions_cm: {},
    status: 'RECIBIDA',
    attachments,
    quotes: [],
  }));
  jest.spyOn(User, 'findByPk').mockResolvedValue({ id: 'user-fixture', is_active: true });
  jest.spyOn(sequelize, 'transaction').mockImplementation(async (callback) => callback({ LOCK: { UPDATE: 'UPDATE' } }));
  jest.spyOn(storage, 'uploadPrivateFile').mockImplementation(async ({ folder, ext }) => {
    uploadCount += 1;
    return `${folder}/fixture-${uploadCount}.${ext}`;
  });

  const models = ['soporte-a.stl', 'soporte-b.stl', 'soporte-c.stl'].map((originalname) => ({
    originalname,
    buffer: createBinaryStl(),
  }));

  const result = await createQuoteRequest({
    userId: 'user-fixture',
    description: 'Necesito esta pieza para revisar medidas',
    model3dFiles: models,
  });

  expect(storage.uploadPrivateFile).toHaveBeenCalledTimes(3);
  expect(RequestAttachment.create).toHaveBeenCalledTimes(3);
  expect(result.attachments.map((attachment) => attachment.originalFilename)).toEqual(
    models.map((model) => model.originalname)
  );
});

test('rechaza más de tres modelos 3D antes de guardarlos', async () => {
  jest.spyOn(QuoteRequest, 'count').mockResolvedValue(0);
  const upload = jest.spyOn(storage, 'uploadPrivateFile');

  await expect(createQuoteRequest({
    userId: 'user-fixture',
    description: 'Necesito esta pieza para revisar medidas',
    model3dFiles: ['a.stl', 'b.stl', 'c.stl', 'd.stl'].map((originalname) => ({
      originalname,
      buffer: Buffer.alloc(0),
    })),
  })).rejects.toMatchObject({ code: 'TOO_MANY_3D_MODELS' });

  expect(upload).not.toHaveBeenCalled();
});

test('recupera un envío confirmado aunque el navegador haya perdido la respuesta', async () => {
  const submissionKey = 'f57e4ad4-be39-469a-8749-cc1dff94a467';
  const find = jest.spyOn(QuoteRequest, 'findOne').mockResolvedValue({
    id: 'request-fixture',
    code: 'COT-2026-ABCD',
    user_id: 'user-fixture',
    description: 'Necesito esta pieza para revisar medidas',
    status: 'RECIBIDA',
    quantity: 1,
    attachments: [],
    quotes: [],
  });
  const upload = jest.spyOn(storage, 'uploadPrivateFile');
  const result = await createQuoteRequest({ userId: 'user-fixture', description: 'La misma pieza', submissionKey });
  expect(find).toHaveBeenCalledWith(expect.objectContaining({
    where: { user_id: 'user-fixture', submission_key: submissionKey },
  }));
  expect(result).toMatchObject({ code: 'COT-2026-ABCD', replayed: true });
  expect(upload).not.toHaveBeenCalled();
});
