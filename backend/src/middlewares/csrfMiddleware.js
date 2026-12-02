const env = require('../config/env');
const { randomTokenHex, timingSafeEqualStr } = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { CSRF_COOKIE } = require('../services/tokenService');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function issueCsrfToken(res) {
  const token = randomTokenHex(32);
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return token;
}

function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const origin = req.headers.origin;
  if (origin && !env.frontendOrigins.includes(origin)) {
    return next(
      new AppError('Origen no autorizado para mutación', 403, 'CSRF_ORIGIN_DENIED')
    );
  }

  const cookieToken = req.cookies && req.cookies[CSRF_COOKIE];
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken || !timingSafeEqualStr(cookieToken, headerToken)) {
    return next(
      new AppError('Token CSRF inválido o ausente', 403, 'CSRF_INVALID')
    );
  }

  return next();
}

module.exports = { issueCsrfToken, csrfProtection };
