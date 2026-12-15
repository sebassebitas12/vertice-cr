const env = require('../config/env');
const authService = require('../services/authService');
const mfaService = require('../services/mfaService');
const googleOAuthService = require('../services/googleOAuthService');
const {
  REFRESH_COOKIE,
  setAuthCookies,
  clearAuthCookies,
} = require('../services/tokenService');
const { encryptAes256Gcm, decryptAes256Gcm } = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { issueCsrfToken } = require('../middlewares/csrfMiddleware');

const MFA_SETUP_COOKIE = 'vc_mfa_setup';
const MFA_CHALLENGE_COOKIE = 'vc_mfa_challenge';
const OAUTH_PKCE_COOKIE = 'vc_oauth_pkce';

function getCsrf(req, res) {
  const csrfToken = issueCsrfToken(res);
  res.status(200).json({ csrfToken });
}

async function register(req, res, next) {
  try {
    const result = await authService.register({
      fullName: req.body.fullName,
      email: req.body.email,
      password: req.body.password,
      phoneCr: req.body.phoneCr,
      acceptPrivacy: req.body.acceptPrivacy,
      acceptTerms: req.body.acceptTerms,
      withMfaIntent: req.body.withMfaIntent,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    res.status(201).json({
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

async function login(req, res, next) {
  try {
    const result = await authService.login({
      email: req.body.email,
      password: req.body.password,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    if (result.mfaRequired) {
      res.cookie(MFA_CHALLENGE_COOKIE, result.mfaChallengeToken, {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: 'lax',
        maxAge: 5 * 60 * 1000,
        path: '/api',
      });
      return res.status(200).json({ mfaRequired: true });
    }

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    return res.status(200).json({
      mfaRequired: false,
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    return next(err);
  }
}

async function verifyMfaLogin(req, res, next) {
  try {
    const challengeToken =
      (req.cookies && req.cookies[MFA_CHALLENGE_COOKIE]) ||
      req.body.challengeToken;

    if (!challengeToken) {
      throw new AppError(
        'No hay un desafío MFA activo',
        401,
        'MISSING_MFA_CHALLENGE'
      );
    }

    const result = await authService.verifyMfaLogin({
      challengeToken,
      code: req.body.code,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    res.clearCookie(MFA_CHALLENGE_COOKIE, {
      path: '/api',
      sameSite: 'lax',
      secure: env.cookieSecure,
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    res.status(200).json({
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    next(err);
  }
}

async function setupMfa(req, res, next) {
  try {
    const setup = await mfaService.generateTotpSetup({
      email: req.user.email,
    });

    res.cookie(MFA_SETUP_COOKIE, encryptAes256Gcm(setup.secret), {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/api',
    });

    res.status(200).json({
      qrDataUrl: setup.qrDataUrl,
      manualKey: setup.secret,
      otpauthUrl: setup.otpauthUrl,
    });
  } catch (err) {
    next(err);
  }
}

async function confirmMfa(req, res, next) {
  try {
    const encryptedSecret = req.cookies && req.cookies[MFA_SETUP_COOKIE];
    if (!encryptedSecret) {
      throw new AppError(
        'La sesión de configuración MFA expiró; generá un nuevo código QR',
        400,
        'MFA_SETUP_EXPIRED'
      );
    }

    let secret;
    try {
      secret = decryptAes256Gcm(encryptedSecret);
    } catch {
      throw new AppError('Configuración MFA inválida', 400, 'MFA_SETUP_INVALID');
    }

    const { backupCodes } = await mfaService.enableMfa({
      userId: req.user.id,
      secret,
      code: req.body.code,
      ip: req.ip,
    });

    res.clearCookie(MFA_SETUP_COOKIE, {
      path: '/api',
      sameSite: 'lax',
      secure: env.cookieSecure,
    });

    res.status(200).json({
      mfaEnabled: true,
      backupCodes,
    });
  } catch (err) {
    next(err);
  }
}

async function disableMfa(req, res, next) {
  try {
    const result = await mfaService.disableMfa({
      userId: req.user.id,
      currentPassword: req.body.currentPassword || null,
      code: req.body.code,
      ip: req.ip,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function refresh(req, res, next) {
  const rawRefreshToken = req.cookies && req.cookies[REFRESH_COOKIE];
  try {
    const result = await authService.refreshSession({
      rawRefreshToken,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    res.status(200).json({
      user: result.user,
      csrfToken: result.csrfToken,
    });
  } catch (err) {
    // Solo limpiar cookies de sesión si existía un refresh token inválido/expirado; no borrar vc_csrf a invitados
    if (rawRefreshToken) {
      clearAuthCookies(res);
    }
    next(err);
  }
}

async function logout(req, res, next) {
  try {
    const rawRefreshToken = req.cookies && req.cookies[REFRESH_COOKIE];
    await authService.logout({
      rawRefreshToken,
      actorId: req.user ? req.user.id : null,
      ip: req.ip,
    });

    clearAuthCookies(res);
    res.clearCookie(MFA_CHALLENGE_COOKIE, {
      path: '/api',
      sameSite: 'lax',
      secure: env.cookieSecure,
    });
    res.clearCookie(MFA_SETUP_COOKIE, {
      path: '/api',
      sameSite: 'lax',
      secure: env.cookieSecure,
    });

    res.status(200).json({ ok: true });
  } catch (err) {
    next(err);
  }
}

async function revokeOtherSessions(req, res, next) {
  try {
    const rawRefreshToken = req.cookies && req.cookies[REFRESH_COOKIE];
    const result = await authService.revokeOtherSessions({
      userId: req.user.id,
      currentRawRefreshToken: rawRefreshToken,
      ip: req.ip,
    });

    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function requestPasswordReset(req, res, next) {
  try {
    const result = await authService.requestPasswordReset({
      email: req.body.email,
      ip: req.ip,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function confirmPasswordReset(req, res, next) {
  try {
    const result = await authService.confirmPasswordReset({
      token: req.body.token,
      newPassword: req.body.newPassword,
      ip: req.ip,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

function googleStart(req, res, next) {
  try {
    const { authUrl, state, codeVerifier } =
      googleOAuthService.buildGoogleAuthStart();

    const acceptance = req.method === 'POST' ? {
      acceptTerms: req.body.acceptTerms, acceptPrivacy: req.body.acceptPrivacy, policyVersion: req.body.policyVersion,
    } : null;
    if (acceptance) require('../services/legalService').validateAcceptance(acceptance);
    const sealed = encryptAes256Gcm(JSON.stringify({ state, codeVerifier, acceptance }));
    res.cookie(OAUTH_PKCE_COOKIE, sealed, {
      httpOnly: true,
      secure: env.cookieSecure,
      sameSite: 'lax',
      maxAge: 10 * 60 * 1000,
      path: '/api',
    });

    if (req.query.mode === 'json') {
      return res.status(200).json({ authUrl });
    }
    return res.redirect(302, authUrl);
  } catch (err) {
    return next(err);
  }
}

async function googleCallback(req, res, next) {
  try {
    const sealed = req.cookies && req.cookies[OAUTH_PKCE_COOKIE];
    res.clearCookie(OAUTH_PKCE_COOKIE, {
      path: '/api',
      sameSite: 'lax',
      secure: env.cookieSecure,
    });

    if (!sealed) {
      throw new AppError(
        'La sesión OAuth de Google expiró',
        400,
        'OAUTH_SESSION_EXPIRED'
      );
    }

    let parsed;
    try {
      parsed = JSON.parse(decryptAes256Gcm(sealed));
    } catch {
      throw new AppError(
        'Estado OAuth inválido',
        400,
        'OAUTH_SESSION_INVALID'
      );
    }

    const result = await googleOAuthService.handleGoogleCallback({
      code: req.query.code,
      state: req.query.state,
      expectedState: parsed.state,
      codeVerifier: parsed.codeVerifier,
      acceptance: parsed.acceptance,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });

    if (result.mfaRequired) {
      res.cookie(MFA_CHALLENGE_COOKIE, result.mfaChallengeToken, {
        httpOnly: true,
        secure: env.cookieSecure,
        sameSite: 'lax',
        maxAge: 5 * 60 * 1000,
        path: '/api',
      });
      if (req.accepts('json') && !req.accepts('html')) {
        return res.status(200).json({ mfaRequired: true });
      }
      return res.redirect(302, `${env.frontendOrigins[0]}/acceso?mfa=1`);
    }

    setAuthCookies(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      csrfToken: result.csrfToken,
    });

    if (req.accepts('json') && !req.accepts('html')) {
      return res.status(200).json({
        user: result.user,
        csrfToken: result.csrfToken,
      });
    }

    return res.redirect(302, `${env.frontendOrigins[0]}/cuenta/pedidos`);
  } catch (err) {
    if (err?.code === 'LEGAL_REQUIRED' && !(req.accepts('json') && !req.accepts('html'))) {
      return res.redirect(
        302,
        `${env.frontendOrigins[0]}/acceso?modo=registro&googleLegal=1`
      );
    }
    return next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const user = await authService.getProfile(req.user.id);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}

async function listSessions(req, res, next) {
  try {
    const rawRefreshToken = req.cookies && req.cookies[REFRESH_COOKIE];
    const sessions = await authService.listActiveSessions({
      userId: req.user.id,
      currentRawRefreshToken: rawRefreshToken,
    });
    res.status(200).json({ items: sessions });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const rawRefreshToken = req.cookies && req.cookies[REFRESH_COOKIE];
    const result = await authService.changePassword({
      userId: req.user.id,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
      currentRawRefreshToken: rawRefreshToken,
      ip: req.ip,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function setPassword(req, res, next) {
  try {
    const result = await authService.setInitialPassword({
      userId: req.user.id,
      newPassword: req.body.newPassword,
      ip: req.ip,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCsrf,
  register,
  login,
  verifyMfaLogin,
  setupMfa,
  confirmMfa,
  disableMfa,
  refresh,
  logout,
  revokeOtherSessions,
  requestPasswordReset,
  confirmPasswordReset,
  googleStart,
  googleCallback,
  getMe,
  listSessions,
  changePassword,
  setPassword,
};
