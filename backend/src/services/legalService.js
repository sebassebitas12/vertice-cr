const { LegalConsent, User } = require('../models');
const { sequelize } = require('../config/database');
const { AppError } = require('../utils/errors');

const VERSION = '2026.12.15';
const required = ['TERMS', 'PRIVACY'];
const active = (user_id) => ({ user_id, policy_version: VERSION, revoked_at: null });
function validateAcceptance(body) {
  if (body?.acceptPrivacy !== true || body?.acceptTerms !== true || body?.policyVersion !== VERSION) {
    throw new AppError('Revisá y aceptá la versión vigente de ambos documentos.', 422, 'LEGAL_REQUIRED');
  }
}
function record(user_id, doc_type, source, resource_id, transaction) {
  return LegalConsent.create({ ...active(user_id), doc_type, source, resource_id }, { transaction });
}
async function current(userId) {
  const rows = await LegalConsent.findAll({ where: { ...active(userId), doc_type: required }, attributes: ['doc_type'] });
  return required.every(type => rows.some(row => row.doc_type === type));
}
async function requireCurrent(req, res, next) {
  try {
    if (!await current(req.user.id)) throw new AppError('Confirmá los documentos vigentes en tu perfil.', 403, 'LEGAL_REQUIRED');
    next();
  } catch (error) { next(error); }
}
async function decide(userId, body) {
  return sequelize.transaction(async transaction => {
    await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
    if (body.action === 'accept') validateAcceptance(body);
    if (body.action === 'revoke') {
      const [count] = await LegalConsent.update({ revoked_at: new Date() }, {
        where: { id: body.id, user_id: userId, revoked_at: null, doc_type: ['PHOTO_3D','MARKETING'] }, transaction,
      });
      if (!count) throw new AppError('Permiso no disponible.', 404, 'NOT_FOUND');
      return;
    }
    for (const doc_type of body.action === 'accept' ? required : ['MARKETING']) {
      const where = { ...active(userId), doc_type };
      if (!await LegalConsent.findOne({ where, transaction })) await record(userId, doc_type, 'profile', null, transaction);
    }
  });
}
async function requirePhoto(userId, requestId) {
  if (!await LegalConsent.findOne({ where: { ...active(userId), doc_type: 'PHOTO_3D', resource_id: requestId } })) {
    throw new AppError('El cliente no autorizó compartir las fotos de esta cotización con Hugging Face o retiró el permiso.', 403, 'PHOTO_PERMISSION_REQUIRED');
  }
}
function validatePurchase(body = {}) {
  if (!body || ![true, 'true'].includes(body.acceptPurchase) || body.policyVersion !== VERSION ||
      !/^\d{1,12}$/.test(String(body.expectedTotal ?? '')) || !['string','number'].includes(typeof body.expectedTotal)) {
    throw new AppError('Revisá el total y aceptá las condiciones de compra.', 422, 'PURCHASE_TERMS_REQUIRED');
  }
  return Number(body.expectedTotal);
}
async function confirmPending(order, expectedTotal) {
  if (Number(order.total_crc) !== expectedTotal) throw new AppError('Revisá el total del pedido pendiente.', 409, 'TOTAL_CHANGED');
  const where = { ...active(order.user_id), doc_type: 'PURCHASE', resource_id: order.id };
  await LegalConsent.findOrCreate({ where, defaults: { ...where, source: 'paypal_resume' } });
}
async function requirePurchase(order) {
  if (!await LegalConsent.findOne({ where: { ...active(order.user_id), doc_type: 'PURCHASE', resource_id: order.id } })) {
    throw new AppError('Volvé a la pantalla de pago y confirmá las condiciones.', 403, 'PURCHASE_TERMS_REQUIRED');
  }
}
module.exports = { confirmPending, requirePurchase, VERSION, record, current, requireCurrent, decide, validateAcceptance, requirePhoto, validatePurchase };
