const request = require('supertest');
const OTPAuth = require('otpauth');
const app = require('../src/app');
const {
  sequelize,
  User,
  UserRole,
  RefreshToken,
  PasswordResetToken,
  MfaBackupCode,
  LegalConsent,
} = require('../src/models');
const { DEMO_SEED_PASSWORD } = require('../src/db/seedSequelize');

jest.setTimeout(30000);

function extractCookie(setCookieHeaders, name) {
  if (!Array.isArray(setCookieHeaders)) {
    return null;
  }
  const match = setCookieHeaders.find((c) => c.startsWith(`${name}=`));
  if (!match) {
    return null;
  }
  return match.split(';')[0].slice(name.length + 1);
}

describe('Auth, CSRF, JWT HttpOnly, MFA TOTP, RBAC y ABAC', () => {
  const createdUserIds = [];
  const uniqueSuffix = Date.now();
  const testEmail = `cliente.sec.${uniqueSuffix}@verticecr.app`;
  const testPassword = 'Tortuga-Azul-Rio-2026';
  const newResetPassword = 'Cafe-Leche-Monte-77!';

  let testUserId = null;

  afterAll(async () => {
    try {
      if (createdUserIds.length > 0) {
        await RefreshToken.destroy({ where: { user_id: createdUserIds } });
        await PasswordResetToken.destroy({ where: { user_id: createdUserIds } });
        await MfaBackupCode.destroy({ where: { user_id: createdUserIds } });
        await LegalConsent.destroy({ where: { user_id: createdUserIds } });
        await UserRole.destroy({ where: { user_id: createdUserIds } });
        await User.update(
          {
            is_active: false,
            anonymized_at: new Date(),
            password_hash: null,
            mfa_secret_enc: null,
            mfa_enabled: false,
          },
          { where: { id: createdUserIds } }
        );
      }
    } finally {
      await sequelize.close();
    }
  });

  test('GET /api/v1/health incluye cabeceras helmet y sin x-powered-by', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('bloquea mutaciones sin X-CSRF-Token o con Origin externo (403)', async () => {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf');
    expect(csrfRes.status).toBe(200);
    const csrfToken = csrfRes.body.csrfToken;

    const noTokenRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'nadie@verticecr.app', password: 'PasswordDePrueba123' });
    expect(noTokenRes.status).toBe(403);
    expect(noTokenRes.body.error.code).toBe('CSRF_INVALID');

    const badOriginRes = await agent
      .post('/api/v1/auth/login')
      .set('Origin', 'https://atacante.example.com')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: 'nadie@verticecr.app', password: 'PasswordDePrueba123' });
    expect(badOriginRes.status).toBe(403);
  });

  test('registro aplica política NIST SP 800-63B-4 y emite JWT solo en cookies HttpOnly', async () => {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf');
    const csrfToken = csrfRes.body.csrfToken;

    const shortPwdRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Prueba Corta',
        email: testEmail,
        password: 'Corta12345',
        acceptPrivacy: true, policyVersion: require('../src/services/legalService').VERSION,
        acceptTerms: true,
      });
    expect(shortPwdRes.status).toBe(400);
    expect(shortPwdRes.body.error.code).toBe('PASSWORD_POLICY_ERROR');

    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Cliente Prueba Seguridad',
        email: testEmail,
        password: testPassword,
        phoneCr: '88997766',
        acceptPrivacy: true, policyVersion: require('../src/services/legalService').VERSION,
        acceptTerms: true,
      });

    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe(testEmail);
    expect(regRes.body.user.roles).toEqual(['cliente']);
    expect(regRes.body.accessToken).toBeUndefined();
    expect(regRes.body.refreshToken).toBeUndefined();

    const setCookies = regRes.headers['set-cookie'] || [];
    const accessCookieHeader = setCookies.find((c) => c.startsWith('vc_access='));
    const refreshCookieHeader = setCookies.find((c) => c.startsWith('vc_refresh='));
    expect(accessCookieHeader).toContain('HttpOnly');
    expect(refreshCookieHeader).toContain('HttpOnly');

    testUserId = regRes.body.user.id;
    createdUserIds.push(testUserId);
  });

  test('rechaza JWT manipulado / alg:none con 401', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: testUserId, roles: ['admin'] })
    ).toString('base64url');
    const forgedJwt = `${header}.${payload}.`;

    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', [`vc_access=${forgedJwt}`]);

    expect(res.status).toBe(401);
  });

  test('rotación de refresh token y detección de reutilización revoca toda la familia', async () => {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf');
    const csrf1 = csrfRes.body.csrfToken;

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrf1)
      .send({ email: testEmail, password: testPassword });
    expect(loginRes.status).toBe(200);

    const refreshToken1 = extractCookie(loginRes.headers['set-cookie'], 'vc_refresh');
    const csrf2 = loginRes.body.csrfToken;
    expect(refreshToken1).toBeTruthy();

    // Primer refresh legítimo -> rota a refreshToken2
    const refreshRes1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`vc_refresh=${refreshToken1}`, `vc_csrf=${csrf2}`])
      .set('X-CSRF-Token', csrf2);
    expect(refreshRes1.status).toBe(200);

    const refreshToken2 = extractCookie(refreshRes1.headers['set-cookie'], 'vc_refresh');
    const csrf3 = refreshRes1.body.csrfToken;
    expect(refreshToken2).toBeTruthy();
    expect(refreshToken2).not.toBe(refreshToken1);

    // Reutilizar refreshToken1 ya rotado -> 401 REFRESH_REUSE_DETECTED
    const replayOldRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`vc_refresh=${refreshToken1}`, `vc_csrf=${csrf3}`])
      .set('X-CSRF-Token', csrf3);
    expect(replayOldRes.status).toBe(401);
    expect(replayOldRes.body.error.code).toBe('REFRESH_REUSE_DETECTED');

    // El refreshToken2 de la misma familia debe quedar revocado también
    const replayNewRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`vc_refresh=${refreshToken2}`, `vc_csrf=${csrf3}`])
      .set('X-CSRF-Token', csrf3);
    expect(replayNewRes.status).toBe(401);
  });

  test('configura MFA TOTP + 8 códigos de respaldo, exige desafío en login y bloquea reuso de backup', async () => {
    const agent = request.agent(app);
    const csrfRes = await agent.get('/api/v1/auth/csrf');
    let csrfToken = csrfRes.body.csrfToken;

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', csrfToken)
      .send({ email: testEmail, password: testPassword });
    expect(loginRes.status).toBe(200);
    csrfToken = loginRes.body.csrfToken;

    const setupRes = await agent
      .post('/api/v1/auth/mfa/setup')
      .set('X-CSRF-Token', csrfToken);
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setupRes.body.manualKey).toBeTruthy();

    const totp = new OTPAuth.TOTP({
      issuer: 'Vertice CR',
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(setupRes.body.manualKey),
    });

    const confirmRes = await agent
      .post('/api/v1/auth/mfa/confirm')
      .set('X-CSRF-Token', csrfToken)
      .send({ code: totp.generate() });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.mfaEnabled).toBe(true);
    expect(confirmRes.body.backupCodes).toHaveLength(8);

    // Nuevo agente hace login y debe recibir mfaRequired: true
    const mfaAgent = request.agent(app);
    const mfaCsrf = (await mfaAgent.get('/api/v1/auth/csrf')).body.csrfToken;

    const challengeLogin = await mfaAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', mfaCsrf)
      .send({ email: testEmail, password: testPassword });

    expect(challengeLogin.status).toBe(200);
    expect(challengeLogin.body.mfaRequired).toBe(true);

    // Antes de verificar MFA, no tiene acceso
    const unauthMe = await mfaAgent.get('/api/v1/auth/me');
    expect(unauthMe.status).toBe(401);

    // Verificar usando TOTP
    const verifyRes = await mfaAgent
      .post('/api/v1/auth/mfa/verify')
      .set('X-CSRF-Token', mfaCsrf)
      .send({ code: totp.generate() });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.user.mfaEnabled).toBe(true);

    const authMe = await mfaAgent.get('/api/v1/auth/me');
    expect(authMe.status).toBe(200);

    // Verificar usando un código de respaldo y confirmar que no se puede reutilizar
    const backupAgent = request.agent(app);
    const backupCsrf = (await backupAgent.get('/api/v1/auth/csrf')).body.csrfToken;
    await backupAgent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', backupCsrf)
      .send({ email: testEmail, password: testPassword });

    const oneBackup = confirmRes.body.backupCodes[0];
    const backupOk = await backupAgent
      .post('/api/v1/auth/mfa/verify')
      .set('X-CSRF-Token', backupCsrf)
      .send({ code: oneBackup });
    expect(backupOk.status).toBe(200);

    const backupAgent2 = request.agent(app);
    const backupCsrf2 = (await backupAgent2.get('/api/v1/auth/csrf')).body.csrfToken;
    await backupAgent2
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', backupCsrf2)
      .send({ email: testEmail, password: testPassword });

    const backupReplay = await backupAgent2
      .post('/api/v1/auth/mfa/verify')
      .set('X-CSRF-Token', backupCsrf2)
      .send({ code: oneBackup });
    expect(backupReplay.status).toBe(401);
  });

  test('anti-enumeración, bloqueo por fuerza bruta (423) y recuperación de contraseña', async () => {
    const bruteEmail = `brute.${uniqueSuffix}@verticecr.app`;
    const agent = request.agent(app);
    const csrfToken = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;

    const regRes = await agent
      .post('/api/v1/auth/register')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Usuario Fuerza Bruta',
        email: bruteEmail,
        password: testPassword,
        acceptPrivacy: true, policyVersion: require('../src/services/legalService').VERSION,
        acceptTerms: true,
      });
    expect(regRes.status).toBe(201);
    const bruteUserId = regRes.body.user.id;
    createdUserIds.push(bruteUserId);

    const unknownRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({ email: 'noexiste@verticecr.app', password: 'ClaveIncorrecta12345' });
    expect(unknownRes.status).toBe(401);
    expect(unknownRes.body.error.code).toBe('INVALID_CREDENTIALS');

    for (let i = 0; i < 5; i += 1) {
      const failRes = await agent
        .post('/api/v1/auth/login')
        .set('X-CSRF-Token', regRes.body.csrfToken)
        .send({ email: bruteEmail, password: 'ClaveIncorrecta12345' });
      expect(failRes.status).toBe(401);
      expect(failRes.body.error.code).toBe('INVALID_CREDENTIALS');
    }

    const lockedRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({ email: bruteEmail, password: testPassword });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.error.code).toBe('ACCOUNT_LOCKED');

    // Recuperación neutra en correo inexistente y real en correo existente
    const ghostReset = await agent
      .post('/api/v1/auth/password-reset/request')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({ email: 'fantasma@verticecr.app' });
    expect(ghostReset.status).toBe(200);
    expect(ghostReset.body.devResetToken).toBeUndefined();

    const realResetReq = await agent
      .post('/api/v1/auth/password-reset/request')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({ email: bruteEmail });
    expect(realResetReq.status).toBe(200);
    expect(realResetReq.body.devResetToken).toBeTruthy();

    const resetConfirm = await agent
      .post('/api/v1/auth/password-reset/confirm')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({
        token: realResetReq.body.devResetToken,
        newPassword: newResetPassword,
      });
    expect(resetConfirm.status).toBe(200);

    // Sesiones previas deben haber sido revocadas
    const activeTokens = await RefreshToken.count({
      where: { user_id: bruteUserId, revoked_at: null },
    });
    expect(activeTokens).toBe(0);

    const loginNewRes = await agent
      .post('/api/v1/auth/login')
      .set('X-CSRF-Token', regRes.body.csrfToken)
      .send({ email: bruteEmail, password: newResetPassword });
    expect(loginNewRes.status).toBe(200);
  });

  test('Google OAuth PKCE start genera state y code_challenge S256', async () => {
    const env = require('../src/config/env');
    if (!env.googleClientId) jest.replaceProperty(env, 'googleClientId', 'pkce-test');
    if (!env.googleClientSecret) jest.replaceProperty(env, 'googleClientSecret', 'pkce-test-only');
    const res = await request(app).get('/api/v1/auth/google/start?mode=json');
    jest.restoreAllMocks();
    expect(res.status).toBe(200);
    expect(res.body.authUrl).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(res.body.authUrl).toContain('code_challenge_method=S256');
    const pkceCookie = (res.headers['set-cookie'] || []).find((c) =>
      c.startsWith('vc_oauth_pkce=')
    );
    expect(pkceCookie).toContain('HttpOnly');
  });

  test('matriz RBAC y ABAC real (401 anónimo, 403 rol prohibido, 404 anti-IDOR, 200 autorizado)', async () => {
    const anonRes = await request(app).get('/api/v1/panel/ping');
    expect(anonRes.status).toBe(401);

    async function loginAs(email) {
      const agent = request.agent(app);
      const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
      const login = await agent
        .post('/api/v1/auth/login')
        .set('X-CSRF-Token', csrf)
        .send({ email, password: DEMO_SEED_PASSWORD });
      expect(login.status).toBe(200);
      return { agent, user: login.body.user };
    }

    const cliente = await loginAs('cliente@verticecr.app');
    const taller = await loginAs('taller@verticecr.app');
    const auditor = await loginAs('auditor@verticecr.app');
    const admin = await loginAs('admin@verticecr.app');

    // Cliente: sin acceso a panel/admin/auditoría; ABAC solo propio recurso
    expect((await cliente.agent.get('/api/v1/panel/ping')).status).toBe(403);
    expect((await cliente.agent.get('/api/v1/admin/ping')).status).toBe(403);
    expect((await cliente.agent.get('/api/v1/audit/ping')).status).toBe(403);
    expect(
      (await cliente.agent.get(`/api/v1/me/resources/${cliente.user.id}`)).status
    ).toBe(200);
    expect(
      (await cliente.agent.get(`/api/v1/me/resources/${admin.user.id}`)).status
    ).toBe(404);

    // Taller: acceso a panel, bloqueado de admin y auditoría
    expect((await taller.agent.get('/api/v1/panel/ping')).status).toBe(200);
    expect((await taller.agent.get('/api/v1/admin/ping')).status).toBe(403);
    expect((await taller.agent.get('/api/v1/audit/ping')).status).toBe(403);

    // Auditor: acceso a auditoría, bloqueado de panel y admin
    expect((await auditor.agent.get('/api/v1/audit/ping')).status).toBe(200);
    expect((await auditor.agent.get('/api/v1/panel/ping')).status).toBe(403);
    expect((await auditor.agent.get('/api/v1/admin/ping')).status).toBe(403);

    // Admin: acceso completo incluyendo bypass ABAC
    expect((await admin.agent.get('/api/v1/panel/ping')).status).toBe(200);
    expect((await admin.agent.get('/api/v1/admin/ping')).status).toBe(200);
    expect((await admin.agent.get('/api/v1/audit/ping')).status).toBe(200);
    expect(
      (await admin.agent.get(`/api/v1/me/resources/${cliente.user.id}`)).status
    ).toBe(200);
  });
});


