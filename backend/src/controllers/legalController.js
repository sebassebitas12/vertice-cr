const { LegalConsent, QuoteRequest } = require('../models');
const Claim = require('../models/CustomerClaim');
const legal = require('../services/legalService');
const { AppError } = require('../utils/errors');

const handle = fn => async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store').json(await fn(req)); }
  catch (error) { next(error); }
};

exports.permissions = handle(async req => ({
  version: legal.VERSION,
  current: await legal.current(req.user.id),
  records: await LegalConsent.findAll({ where: { user_id: req.user.id }, order: [['accepted_at','DESC']] }),
}));
exports.decide = handle(async req => {
  await legal.decide(req.user.id, req.body);
  return { ok: true };
});
exports.photoPermission = async (req, res, next) => {
  try {
    const quote = await QuoteRequest.findByPk(req.params.id);
    if (!quote) throw new AppError('Cotización no encontrada.', 404, 'NOT_FOUND');
    await legal.requirePhoto(quote.user_id, quote.id);
    next();
  } catch (error) { next(error); }
};
exports.mine = handle(req => Claim.findAll({ where: { user_id: req.user.id }, order: [['created_at','DESC']] }));
exports.inbox = handle(() => Claim.findAll({ order: [['created_at','DESC']] }));
exports.open = handle(req => Claim.create({ user_id: req.user.id, message: req.body.message }));
exports.answer = handle(async req => {
  const [count] = await Claim.update({ response: req.body.response, answered_at: new Date() },
    { where: { id: req.params.id, answered_at: null } });
  if (!count) throw new AppError('El reclamo ya fue atendido o no existe.', 409, 'CLAIM_UNAVAILABLE');
  return { ok: true };
});
