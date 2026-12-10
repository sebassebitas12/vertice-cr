const { sequelize, Order, Quote, QuoteRequest } = require('../src/models');
const { listAdminOrders } = require('../src/services/orderService');
const { approveAndSendQuote, saveQuoteDraft, createNewQuoteVersion, rejectQuoteRequest, QUOTE_REJECTION_REASONS } = require('../src/services/quoteService');

afterEach(() => jest.restoreAllMocks());

test('compras de tienda excluye pedidos enlazados a cotizaciones', async () => {
  const find = jest.spyOn(Order, 'findAll').mockResolvedValue([]);
  await expect(listAdminOrders({ origin: 'shop' })).resolves.toEqual([]);
  expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: { quote_id: null } }));
});

test('seguimiento de cotización carga solo pedidos de la solicitud exacta', async () => {
  const find = jest.spyOn(Order, 'findAll').mockResolvedValue([]);
  const quoteRequestId = '12345678-1234-1234-1234-123456789abc';
  await expect(listAdminOrders({ quoteRequestId })).resolves.toEqual([]);
  expect(find).toHaveBeenCalledWith(expect.objectContaining({
    where: { '$quote.request_id$': quoteRequestId },
  }));
});

test.each([
  ['COTIZADA', { status: 'ENVIADA' }],
  ['EN_REVISION', { status: 'VENCIDA', approved_by: 'taller-fixture' }],
])('una solicitud publicada no se puede volver a editar ni publicar (%s)', async (status, version) => {
  jest.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  jest.spyOn(QuoteRequest, 'findByPk').mockResolvedValue({ id: 'quote-fixture', status });
  jest.spyOn(Quote, 'findAll').mockResolvedValue([version]);
  const create = jest.spyOn(Quote, 'create').mockResolvedValue(null);
  await expect(approveAndSendQuote('quote-fixture', {}, {})).rejects.toMatchObject({ code: 'QUOTE_ALREADY_PUBLISHED', statusCode: 409 });
  await expect(saveQuoteDraft('quote-fixture', {}, {})).rejects.toMatchObject({ code: 'QUOTE_ALREADY_PUBLISHED', statusCode: 409 });
  await expect(createNewQuoteVersion('quote-fixture', {})).rejects.toMatchObject({ code: 'QUOTE_ALREADY_PUBLISHED', statusCode: 409 });
  expect(create).not.toHaveBeenCalled();
});

test('el rechazo no interrumpe una cotización con pago en gestión', async () => {
  jest.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
  const update = jest.fn();
  jest.spyOn(QuoteRequest, 'findByPk').mockResolvedValue({ id: 'quote-fixture', status: 'COTIZADA', update });
  jest.spyOn(Order, 'findOne').mockResolvedValue({ id: 'order-fixture' });

  await expect(rejectQuoteRequest('quote-fixture', QUOTE_REJECTION_REASONS[0], {}))
    .rejects.toMatchObject({ code: 'QUOTE_CHECKOUT_ACTIVE', statusCode: 409 });
  expect(update).not.toHaveBeenCalled();
});
