jest.mock('../src/models', () => ({
  User: { findByPk: jest.fn() },
  LegalConsent: { findOne: jest.fn(), findAll: jest.fn(), update: jest.fn(), create: jest.fn() },
}));
jest.mock('../src/config/database', () => ({ sequelize: { transaction: fn => fn({LOCK:{UPDATE:true}}) } }));
const {LegalConsent} = require('../src/models');
const legal = require('../src/services/legalService');
const policyVersion = legal.VERSION;
const registration = { policyVersion, acceptTerms:true, acceptPrivacy:true };
test.each([null, {}, {...registration,acceptPrivacy:false}, {...registration,acceptTerms:false}, {...registration,policyVersion:'2026.1'}])('rechaza registro sin evidencia vigente %j', body => {
  expect(()=>legal.validateAcceptance(body)).toThrow();
});
test('aceptación explícita y vigente',()=>expect(()=>legal.validateAcceptance(registration)).not.toThrow());
test.each([true,'true'])('valida pago JSON y multipart %j', acceptPurchase=>{
  expect(legal.validatePurchase({acceptPurchase,policyVersion,expectedTotal:'1234'})).toBe(1234);
});
test.each([false,'false',undefined,1,['true']])('rechaza aceptación de compra inválida %j',acceptPurchase=>{
  expect(()=>legal.validatePurchase({acceptPurchase,policyVersion,expectedTotal:100})).toThrow();
});
test('el permiso de foto debe seguir activo para ese cliente y esa solicitud', async()=>{
  LegalConsent.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({id:'ok'});
  await expect(legal.requirePhoto('u','q')).rejects.toThrow();
  expect(LegalConsent.findOne).toHaveBeenCalledWith({where:{user_id:'u',resource_id:'q',doc_type:'PHOTO_3D',revoked_at:null,policy_version:policyVersion}});
  await legal.requirePhoto('u','q');
});
test('no permite revocar decisiones ajenas',async()=>{
  LegalConsent.update.mockResolvedValueOnce([0]);
  await expect(legal.decide('u',{action:'revoke',id:'foreign'})).rejects.toThrow();
  expect(LegalConsent.update.mock.calls[0][1].where.user_id).toBe('u');
});
test('no se captura PayPal sin evidencia',async()=>{
  await expect(legal.requirePurchase({id:'o',user_id:'u'})).rejects.toThrow();
  await expect(legal.confirmPending({total_crc:123},120)).rejects.toThrow();
});
test('se requieren ambos documentos vigentes',async()=>{
  LegalConsent.findAll.mockResolvedValueOnce([{doc_type:'PRIVACY'}]).mockResolvedValueOnce([{doc_type:'PRIVACY'},{doc_type:'TERMS'}]);
  expect(await legal.current('u')).toBe(false);
  expect(await legal.current('u')).toBe(true);
});
