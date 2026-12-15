const bcrypt = require('bcrypt');
const {
  sequelize,
  User,
  Role,
  UserAddress,
  UserPasskey,
  MfaBackupCode,
  RefreshToken,
  LegalConsent,
  Order,
  OrderItem,
  Payment,
  QuoteRequest,
  Quote,
  ProductReview,
  ProductQuestion,
  AccountDeletionRequest,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');

async function exportMyData({ userId, ip = null }) {
  const user = await User.findByPk(userId, {
    attributes: [
      'id',
      'full_name',
      'email',
      'auth_provider',
      'mfa_enabled',
      'is_active',
      'phone_cr',
      'email_verified',
      'created_at',
      'updated_at',
    ],
    include: [
      {
        model: Role,
        as: 'roles',
        attributes: ['code', 'label'],
        through: { attributes: [] },
      },
    ],
  });

  if (!user || !user.is_active) {
    throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  }

  const [
    addresses,
    consents,
    orders,
    quoteRequests,
    reviews,
    questions,
    deletionRequests,
  ] = await Promise.all([
    UserAddress.findAll({ where: { user_id: userId } }),
    LegalConsent.findAll({ where: { user_id: userId } }),
    Order.findAll({
      where: { user_id: userId },
      include: [
        { model: OrderItem, as: 'items' },
        {
          model: Payment,
          as: 'payments',
          attributes: ['id', 'method', 'amount_crc', 'amount_usd', 'status', 'paid_at', 'created_at'],
        },
      ],
    }),
    QuoteRequest.findAll({
      where: { user_id: userId },
      include: [{ model: Quote, as: 'quotes' }],
    }),
    ProductReview.findAll({ where: { user_id: userId } }),
    ProductQuestion.findAll({ where: { user_id: userId } }),
    AccountDeletionRequest.findAll({ where: { user_id: userId } }),
  ]);

  await recordAudit({
    eventCode: 'PRIVACY_DATA_EXPORTED',
    entityType: 'users',
    entityId: userId,
    actorId: userId,
    actorRole: (user.roles?.[0] && user.roles[0].code) || 'cliente',
    ip,
  });

  return {
    exportedAt: new Date().toISOString(),
    legalBasis: 'Ley N.° 8968 de Costa Rica (Derechos ARCO)',
    profile: user.toJSON(),
    addresses: addresses.map((a) => a.toJSON()),
    claims: await require('../models/CustomerClaim').findAll({ where: { user_id: userId } }),
    legalConsents: consents.map((c) => c.toJSON()),
    orders: orders.map((o) => o.toJSON()),
    quoteRequests: quoteRequests.map((q) => q.toJSON()),
    reviews: reviews.map((r) => r.toJSON()),
    questions: questions.map((q) => q.toJSON()),
    deletionRequests: deletionRequests.map((d) => d.toJSON()),
  };
}

async function requestAccountDeletion({
  userId,
  confirmationText,
  currentPassword = null,
  ip = null,
}) {
  if (String(confirmationText || '').trim() !== 'ELIMINAR') {
    throw new AppError(
      'Debés escribir exactamente ELIMINAR para confirmar la baja de tu cuenta',
      400,
      'CONFIRMATION_TEXT_MISMATCH'
    );
  }

  return sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!user || !user.is_active) {
      throw new AppError('Cuenta no disponible', 404, 'USER_NOT_FOUND');
    }

    if (user.auth_provider === 'LOCAL' && user.password_hash) {
      if (!currentPassword) {
        throw new AppError(
          'Ingresá tu contraseña actual para confirmar la eliminación',
          400,
          'REAUTHENTICATION_REQUIRED'
        );
      }
      const valid = await bcrypt.compare(currentPassword, user.password_hash);
      if (!valid) {
        throw new AppError(
          'Contraseña actual incorrecta',
          401,
          'INVALID_PASSWORD'
        );
      }
    }

    const now = new Date();
    const deletionRecord = await AccountDeletionRequest.create(
      {
        user_id: user.id,
        status: 'COMPLETED',
        confirmed_at: now,
        completed_at: now,
        legal_note:
          'Perfil anonimizado según Ley N.° 8968. La baja del perfil no elimina automáticamente pedidos, comprobantes, archivos ni reclamos.',
      },
      { transaction }
    );

    await LegalConsent.update({ revoked_at: now }, {
      where: { user_id: user.id, doc_type: ['MARKETING','PHOTO_3D'], revoked_at: null }, transaction,
    });
    await UserAddress.destroy({ where: { user_id: user.id }, transaction });
    await UserPasskey.destroy({ where: { user_id: user.id }, transaction });
    await MfaBackupCode.destroy({ where: { user_id: user.id }, transaction });
    await RefreshToken.update(
      { revoked_at: now },
      { where: { user_id: user.id, revoked_at: null }, transaction }
    );

    const originalEmail = user.email;
    const originalName = user.full_name;

    await user.update(
      {
        full_name: 'Usuario Anonimizado',
        email: `anon-${user.id}@deleted.verticecr.app`,
        phone_cr: null,
        password_hash: null,
        oauth_sub: null,
        mfa_enabled: false,
        mfa_secret_enc: null,
        is_active: false,
        anonymized_at: now,
      },
      { transaction }
    );

    await recordAudit({
      eventCode: 'PRIVACY_ACCOUNT_ANONYMIZED',
      entityType: 'account_deletion_requests',
      entityId: deletionRecord.id,
      actorId: user.id,
      actorRole: 'cliente',
      ip,
      afterData: { status: 'COMPLETED', anonymizedAt: now.toISOString() },
      transaction,
    });

    if (originalEmail && !String(originalEmail).endsWith('@deleted.verticecr.app')) {
      const { sendAccountDeletionEmail } = require('./mailService');
      sendAccountDeletionEmail({
        to: originalEmail,
        fullName: originalName,
        legalNote: deletionRecord.legal_note,
      }).catch(() => {});
    }

    return {
      ok: true,
      deletionRequestId: deletionRecord.id,
      status: deletionRecord.status,
      completedAt: deletionRecord.completed_at,
      legalNote: deletionRecord.legal_note,
    };
  });
}

module.exports = {
  exportMyData,
  requestAccountDeletion,
};
