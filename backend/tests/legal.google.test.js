jest.mock('../src/config/env', () => ({ googleClientId:'test', googleClientSecret:'test' }));
jest.mock('../src/config/database', () => ({}));
jest.mock('../src/models', () => ({
  sequelize: { transaction: fn => fn({}) },
  User: { findOne: jest.fn(), create: jest.fn(), findByPk: jest.fn() },
  Role: { findOne: jest.fn() }, LegalConsent: { findOrCreate: jest.fn() },
}));
jest.mock('../src/services/settingsAdminService', () => ({acceptPendingTeamInvitationsForUser: jest.fn()}));
jest.mock('../src/services/auditService', () => ({ recordAudit:jest.fn() }));
jest.mock('../src/services/tokenService', () => ({
  createRefreshSession: async () => ({record:{family_id:'test'}}), signAccessToken:jest.fn(),
}));
const { User, LegalConsent } = require('../src/models');
const { handleGoogleCallback } = require('../src/services/googleOAuthService');
const policyVersion = require('../src/services/legalService').VERSION;
const oauth = {code:'test',state:'same',expectedState:'same',codeVerifier:'test'};
const user = {id:'customer',email:'test@example.org',is_active:true};
beforeEach(() => {
  jest.clearAllMocks();
  User.create.mockResolvedValue(user);
  User.findByPk.mockResolvedValue(user);
  jest.spyOn(global, 'fetch')
    .mockResolvedValueOnce({ok:true,json:async()=>({access_token:'test'})})
    .mockResolvedValueOnce({ok:true,json:async()=>({...user,email_verified:true,sub:'test'})});
});
afterEach(() => jest.restoreAllMocks());
test('Google no crea una cuenta sin confirmación',async()=>{
  await expect(handleGoogleCallback(oauth)).rejects.toMatchObject({code:'LEGAL_REQUIRED'});
  expect(User.create).not.toHaveBeenCalled();
  expect(LegalConsent.findOrCreate).not.toHaveBeenCalled();
});
test('Google registra ambos documentos con la versión aceptada',async()=>{
  await handleGoogleCallback({...oauth,acceptance:{acceptTerms:true,acceptPrivacy:true,policyVersion}});
  expect(LegalConsent.findOrCreate.mock.calls.map(([row])=>row.defaults)).toEqual(
    ['PRIVACY','TERMS'].map(doc_type=>({user_id:user.id,doc_type,source:'google',policy_version:policyVersion}))
  );
});
test('iniciar sesión con una cuenta existente no fabrica evidencia',async()=>{
  User.findOne.mockResolvedValueOnce(user);
  await handleGoogleCallback(oauth);
  expect(LegalConsent.findOrCreate).not.toHaveBeenCalled();
});
