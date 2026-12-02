const {
  Product3D,
  Supply,
  Order,
  OrderItem,
  ProductReview,
  ProductQuestion,
  User,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');

async function ensureTargetExists(targetType, targetId) {
  if (targetType === 'PRODUCT_3D') {
    const product = await Product3D.findOne({
      where: { id: targetId, is_published: true },
    });
    if (!product) {
      throw new AppError('Pieza 3D no encontrada', 404, 'PRODUCT_NOT_FOUND');
    }
    return product;
  }

  const supply = await Supply.findOne({
    where: { id: targetId, is_active: true },
  });
  if (!supply) {
    throw new AppError('Insumo no encontrado', 404, 'SUPPLY_NOT_FOUND');
  }
  return supply;
}

async function createReview({
  userId,
  targetType,
  targetId,
  rating,
  comment,
  ip = null,
}) {
  await ensureTargetExists(targetType, targetId);

  const itemWhere =
    targetType === 'PRODUCT_3D'
      ? { product_3d_id: targetId }
      : { supply_id: targetId };

  const deliveredOrder = await Order.findOne({
    where: { user_id: userId, status: 'ENTREGADO' },
    include: [
      {
        model: OrderItem,
        as: 'items',
        where: itemWhere,
        required: true,
      },
    ],
    order: [['created_at', 'DESC']],
  });

  if (!deliveredOrder) {
    throw new AppError(
      'Solo podés calificar productos de pedidos que ya fueron entregados',
      403,
      'VERIFIED_PURCHASE_REQUIRED'
    );
  }

  const existing = await ProductReview.findOne({
    where: {
      user_id: userId,
      order_id: deliveredOrder.id,
      ...(targetType === 'PRODUCT_3D'
        ? { product_3d_id: targetId }
        : { supply_id: targetId }),
    },
  });

  if (existing) {
    throw new AppError(
      'Ya enviaste una reseña para esta compra',
      409,
      'REVIEW_ALREADY_EXISTS'
    );
  }

  const review = await ProductReview.create({
    product_3d_id: targetType === 'PRODUCT_3D' ? targetId : null,
    supply_id: targetType === 'SUPPLY' ? targetId : null,
    user_id: userId,
    order_id: deliveredOrder.id,
    rating: Number(rating),
    comment: String(comment).trim(),
    is_verified_purchase: true,
    is_published: true,
  });

  await recordAudit({
    eventCode: 'PRODUCT_REVIEW_CREATED',
    entityType: 'product_reviews',
    entityId: review.id,
    actorId: userId,
    actorRole: 'cliente',
    ip,
    afterData: { targetType, targetId, rating: review.rating },
  });

  return {
    id: review.id,
    rating: review.rating,
    comment: review.comment,
    isVerifiedPurchase: true,
    createdAt: review.created_at,
  };
}

async function createQuestion({
  userId,
  targetType,
  targetId,
  questionText,
  ip = null,
}) {
  await ensureTargetExists(targetType, targetId);

  // Capa 3 de moderación: is_published = false por defecto hasta aprobación humana
  const question = await ProductQuestion.create({
    product_3d_id: targetType === 'PRODUCT_3D' ? targetId : null,
    supply_id: targetType === 'SUPPLY' ? targetId : null,
    user_id: userId,
    question_text: String(questionText).trim(),
    is_published: false,
  });

  await recordAudit({
    eventCode: 'PRODUCT_QUESTION_SUBMITTED',
    entityType: 'product_questions',
    entityId: question.id,
    actorId: userId,
    actorRole: 'cliente',
    ip,
    afterData: { targetType, targetId, isPublished: false },
  });

  return {
    id: question.id,
    questionText: question.question_text,
    isPublished: question.is_published,
    createdAt: question.created_at,
  };
}

async function listAdminQuestions({ pendingOnly = true } = {}) {
  const where = pendingOnly ? { is_published: false } : {};
  const rows = await ProductQuestion.findAll({
    where,
    include: [
      { model: User, as: 'user', attributes: ['full_name', 'email'] },
      { model: Product3D, as: 'product3d', attributes: ['name', 'slug'] },
      { model: Supply, as: 'supply', attributes: ['name', 'sku'] },
    ],
    order: [['created_at', 'DESC']],
  });

  return rows.map((q) => ({
    id: q.id,
    questionText: q.question_text,
    answerText: q.answer_text,
    isPublished: q.is_published,
    authorName: q.user?.full_name || 'Cliente',
    targetName: q.product3d?.name || q.supply?.name || null,
    createdAt: q.created_at,
    answeredAt: q.answered_at,
  }));
}

async function answerAndPublishQuestion({
  questionId,
  answerText,
  isPublished = true,
  actorId,
  actorRole,
  ip = null,
}) {
  const question = await ProductQuestion.findByPk(questionId);
  if (!question) {
    throw new AppError('Pregunta no encontrada', 404, 'QUESTION_NOT_FOUND');
  }

  await question.update({
    answer_text: String(answerText).trim(),
    answered_by: actorId,
    answered_at: new Date(),
    is_published: Boolean(isPublished),
  });

  await recordAudit({
    eventCode: 'PRODUCT_QUESTION_MODERATED',
    entityType: 'product_questions',
    entityId: question.id,
    actorId,
    actorRole,
    ip,
    afterData: { isPublished: question.is_published },
  });

  return {
    id: question.id,
    questionText: question.question_text,
    answerText: question.answer_text,
    isPublished: question.is_published,
    answeredAt: question.answered_at,
  };
}

module.exports = {
  createReview,
  createQuestion,
  listAdminQuestions,
  answerAndPublishQuestion,
};
