const { randomUUID } = require('node:crypto');
const { sequelize, User, QuoteRequest, RequestAttachment, Order, CustomerClaim,
  AccountDeletionRequest, PasswordResetToken } = require('../src/models');
const storage = require('../src/services/storageService');
const { attemptDeletion } = require('../src/services/privacyCleanup');
const { requestAccountDeletion } = require('../src/services/privacyService');
jest.mock('../src/services/mailService', () => ({sendAccountDeletionEmail: jest.fn().mockResolvedValue(true)}));

const users = [];
const quotes = [];
const paths = [];
async function fixture(status = 'CANCELADA') {
  const user = await User.create({ full_name:'Privacidad local', email:randomUUID()+'@example.org',auth_provider:'GOOGLE' });
  users.push(user.id);
  const quote = await QuoteRequest.create({user_id:user.id,code:randomUUID().slice(0,18),description:'Prueba local',status});
  quotes.push(quote.id);
  const path = await storage.uploadPrivateFile({folder:'quote-photos',buffer:Buffer.from('fixture'),ext:'png'});
  paths.push(path);
  const file = await RequestAttachment.create({request_id:quote.id,file_kind:'PHOTO',mime_type:'image/png',size_bytes:7,storage_path:path});
  return {user,quote,file,path};
}
const close = user => requestAccountDeletion({userId:user.id,confirmationText:'ELIMINAR'});
afterEach(()=>jest.restoreAllMocks());
afterAll(async()=>{
  try {
    for (const path of paths) await storage.removePrivateFileQuietly(path);
    const where = {user_id:users};
    await RequestAttachment.destroy({where:{request_id:quotes}});
    for (const model of [CustomerClaim, Order, AccountDeletionRequest, PasswordResetToken, QuoteRequest]) {
      await model.destroy({where});
    }
    await User.update({is_active:false},{where:{id:users}});
  } finally { await sequelize.close(); }
});
test('una baja elimina el archivo real y la recuperación de clave solo del titular',async()=>{
  const a = await fixture(), b = await fixture();
  await PasswordResetToken.create({user_id:a.user.id,token_hash:randomUUID(),expires_at:new Date(Date.now()+60000)});
  await expect(close(a.user)).resolves.toMatchObject({status:'COMPLETED'});
  expect(await RequestAttachment.findByPk(a.file.id)).toBeNull();
  expect(await PasswordResetToken.count({where:{user_id:a.user.id}})).toBe(0);
  await expect(storage.readPrivateFile(a.path)).rejects.toThrow();
  expect((await storage.readPrivateFile(b.path)).toString()).toBe('fixture');
});
test('espera hasta cerrar reclamo y pedido, luego reintenta sin duplicar',async()=>{
  const a = await fixture('APROBADA');
  const order = await Order.create({user_id:a.user.id,order_code:randomUUID().slice(0,18),status:'EN_PRODUCCION',
    total_crc:2000,total_usd:4,idempotency_key:randomUUID(),delivery_method:'RETIRO_TALLER'});
  const claim = await CustomerClaim.create({user_id:a.user.id,message:'Prueba de archivo pendiente'});
  const job = await close(a.user);
  expect(job.status).toBe('REQUESTED');
  await claim.update({answered_at:new Date(), response:'Resuelto'});
  await attemptDeletion(job.deletionRequestId);
  expect(await RequestAttachment.findByPk(a.file.id)).toBeTruthy();
  await order.update({status:'ENTREGADO'});
  await expect(attemptDeletion(job.deletionRequestId)).resolves.toMatchObject({status:'COMPLETED'});
  expect(await RequestAttachment.findByPk(a.file.id)).toBeNull();
  await expect(attemptDeletion(job.deletionRequestId)).resolves.toBeUndefined();
});
test('si el almacenamiento falla conserva la referencia para reintentar',async()=>{
  const a = await fixture();
  jest.spyOn(storage,'eraseQuoteFile').mockRejectedValueOnce(new Error('offline'));
  const job = await close(a.user);
  expect(job.status).toBe('REQUESTED');
  expect(await RequestAttachment.findByPk(a.file.id)).toBeTruthy();
  await expect(attemptDeletion(job.deletionRequestId)).resolves.toMatchObject({status:'COMPLETED'});
});
test('respeta la cotización abierta y rechaza rutas fuera de cotizaciones',async()=>{
  const a = await fixture('EN_REVISION');
  await expect(close(a.user)).resolves.toMatchObject({status:'REQUESTED'});
  expect(await RequestAttachment.findByPk(a.file.id)).toBeTruthy();
  await expect(storage.eraseQuoteFile('local://payments/'+randomUUID()+'.png')).rejects.toThrow();
});
