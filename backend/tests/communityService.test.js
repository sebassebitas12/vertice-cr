jest.mock('../src/models', () => ({
  Product3D: { findOne: jest.fn() },
  Supply: { findOne: jest.fn() },
  Order: { findOne: jest.fn() },
  OrderItem: {},
  ProductReview: { findOne: jest.fn(), create: jest.fn() },
  ProductQuestion: { create: jest.fn(), findAll: jest.fn(), findByPk: jest.fn() },
  User: {},
}));

jest.mock('../src/services/auditService', () => ({
  recordAudit: jest.fn().mockResolvedValue(undefined),
}));

const models = require('../src/models');
const communityService = require('../src/services/communityService');

describe('communityService — Reseñas verificadas y Preguntas moderadas', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('rechaza reseña con 403 si el usuario no tiene un pedido ENTREGADO de esa pieza', async () => {
    models.Product3D.findOne.mockResolvedValue({ id: 'prod-1', is_published: true });
    models.Order.findOne.mockResolvedValue(null);

    await expect(
      communityService.createReview({
        userId: 'user-1',
        targetType: 'PRODUCT_3D',
        targetId: 'prod-1',
        rating: 5,
        comment: 'Excelente acabado',
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'VERIFIED_PURCHASE_REQUIRED',
    });
  });

  test('crea reseña verificada cuando existe pedido ENTREGADO y no está duplicada', async () => {
    models.Product3D.findOne.mockResolvedValue({ id: 'prod-1', is_published: true });
    models.Order.findOne.mockResolvedValue({ id: 'ord-1', status: 'ENTREGADO' });
    models.ProductReview.findOne.mockResolvedValue(null);
    models.ProductReview.create.mockResolvedValue({
      id: 'rev-1',
      rating: 5,
      comment: 'Muy resistente y puntual',
      created_at: '2026-12-14T12:00:00.000Z',
    });

    const res = await communityService.createReview({
      userId: 'user-1',
      targetType: 'PRODUCT_3D',
      targetId: 'prod-1',
      rating: 5,
      comment: '  Muy resistente y puntual  ',
    });

    expect(res.isVerifiedPurchase).toBe(true);
    expect(res.rating).toBe(5);
    expect(models.ProductReview.create).toHaveBeenCalledWith(
      expect.objectContaining({
        order_id: 'ord-1',
        is_verified_purchase: true,
        is_published: true,
      })
    );
  });

  test('crea pregunta oculta por defecto y permite al taller responder y publicar', async () => {
    models.Supply.findOne.mockResolvedValue({ id: 'sup-1', is_active: true });
    models.ProductQuestion.create.mockResolvedValue({
      id: 'q-1',
      question_text: '¿Sirve para boquilla de 0.4 mm?',
      is_published: false,
      created_at: '2026-12-14T12:05:00.000Z',
    });

    const created = await communityService.createQuestion({
      userId: 'user-2',
      targetType: 'SUPPLY',
      targetId: 'sup-1',
      questionText: '¿Sirve para boquilla de 0.4 mm?',
    });

    expect(created.isPublished).toBe(false);

    const mockRow = {
      id: 'q-1',
      question_text: '¿Sirve para boquilla de 0.4 mm?',
      answer_text: null,
      is_published: false,
      answered_at: null,
      update: jest.fn().mockImplementation(async function (fields) {
        Object.assign(this, fields);
      }),
    };
    models.ProductQuestion.findByPk.mockResolvedValue(mockRow);

    const moderated = await communityService.answerAndPublishQuestion({
      questionId: 'q-1',
      answerText: 'Sí, funciona perfecto con boquilla 0.4 mm a 210 °C.',
      isPublished: true,
      actorId: 'admin-1',
      actorRole: 'admin',
    });

    expect(moderated.answerText).toContain('0.4 mm');
    expect(mockRow.is_published).toBe(true);
  });
});
