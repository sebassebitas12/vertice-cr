const { Op } = require('sequelize');
const { sequelize, User, Order, QuoteRequest, RequestAttachment,
  AccountDeletionRequest, CustomerClaim } = require('../models');
const storage = require('./storageService');

const pendingNote = 'Perfil cerrado. La eliminación de adjuntos queda pendiente mientras haya gestiones abiertas o archivos sin verificar. Conservamos los registros de pedidos, pagos y reclamos para revisión separada.';
const completeNote = 'Perfil cerrado. Se completó la limpieza de los adjuntos registrados de tus cotizaciones. Los registros de pedidos, pagos y reclamos se revisan por separado.';

// Solo se procesa una baja nueva, confirmada y ya anonimizada. Nunca se
// recorren cuentas históricas marcadas como completadas.
async function finishDeletion(id) {
  return sequelize.transaction(async transaction => {
    const job = await AccountDeletionRequest.findOne({
      where: { id, status: 'REQUESTED', confirmed_at: { [Op.ne]: null }, cleanup_requested: true },
      transaction, lock: transaction.LOCK.UPDATE, skipLocked: true,
    });
    if (!job) return;
    const user_id = job.user_id;
    const user = await User.findByPk(user_id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user?.anonymized_at || user.is_active) return;
    const openClaim = await CustomerClaim.findOne({ where: { user_id, answered_at: null }, transaction });
    const openOrder = await Order.findOne({
      where: { user_id, status: { [Op.notIn]: ['ENTREGADO', 'CANCELADO'] } }, transaction,
    });
    if (openClaim || openOrder) return;
    const requests = await QuoteRequest.findAll({
      where: { user_id }, transaction, lock: transaction.LOCK.UPDATE,
    });
    const closed = requests.filter(r => ['RECHAZADA', 'CANCELADA', 'APROBADA'].includes(r.status));
    const files = await RequestAttachment.findAll({
      where: { request_id: closed.map(r => r.id) }, limit: 8, transaction, lock: transaction.LOCK.UPDATE,
    });
    for (const file of files) {
      const shared = await RequestAttachment.count({ where: { storage_path: file.storage_path }, transaction });
      if (shared !== 1) continue;
      await storage.eraseQuoteFile(file.storage_path);
      await file.destroy({ transaction });
    }
    if (await RequestAttachment.count({ where: { request_id: requests.map(r => r.id) }, transaction })) return;
    return job.update({ status: 'COMPLETED', completed_at: new Date(), legal_note: completeNote }, { transaction });
  });
}

async function attemptDeletion(id) {
  try { return await finishDeletion(id); }
  catch { console.warn('Baja pendiente de reintento. Revisá el almacenamiento privado.', id); }
}

function startCleanup() {
  async function run() {
    try {
      const jobs = await AccountDeletionRequest.findAll({
        where: { status: 'REQUESTED', cleanup_requested: true }, attributes: ['id'],
      });
      for (const job of jobs) await attemptDeletion(job.id);
    } catch { console.warn('No se pudo consultar la cola de bajas.'); }
    finally { setTimeout(run, 15 * 60 * 1000).unref(); }
  }
  void run();
}
module.exports = { pendingNote, attemptDeletion, startCleanup };
