const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { sequelize, RefreshToken, User, Role } = require('../models');
const { sha256Hex, randomTokenHex, maskIp } = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');

const ACCESS_COOKIE = 'vc_access';
const REFRESH_COOKIE = 'vc_refresh';
const CSRF_COOKIE = 'vc_csrf';

const JWT_ISSUER = 'vertice-cr-api';
const JWT_AUDIENCE = 'vertice-cr-web';
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function signAccessToken({ userId, email, roles, sessionFamilyId = null }) {
  const payload = {
    sub: userId,
    email,
    roles,
  };
  if (sessionFamilyId) {
    payload.sid = sessionFamilyId;
  }
  return jwt.sign(
    payload,
    env.jwtAccessSecret,
    {
      algorithm: 'HS256',
      expiresIn: ACCESS_TTL_SECONDS,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
}

function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.jwtAccessSecret, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
  } catch {
    throw new AppError('Sesión inválida o expirada', 401, 'INVALID_ACCESS_TOKEN');
  }
}

function signMfaChallengeToken({ userId }) {
  return jwt.sign(
    {
      sub: userId,
      purpose: 'mfa_challenge',
    },
    env.jwtAccessSecret,
    {
      algorithm: 'HS256',
      expiresIn: 5 * 60,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    }
  );
}

function verifyMfaChallengeToken(token) {
  try {
    const payload = jwt.verify(token, env.jwtAccessSecret, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    if (payload.purpose !== 'mfa_challenge' || !payload.sub) {
      throw new Error('Invalid purpose');
    }
    return payload;
  } catch {
    throw new AppError(
      'El desafío de verificación expiró o no es válido',
      401,
      'INVALID_MFA_CHALLENGE'
    );
  }
}

async function createRefreshSession({
  userId,
  userAgent = null,
  ip = null,
  familyId = crypto.randomUUID(),
  transaction = null,
}) {
  const rawToken = randomTokenHex(48);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  const record = await RefreshToken.create(
    {
      user_id: userId,
      token_hash: tokenHash,
      user_agent: userAgent ? String(userAgent).slice(0, 255) : null,
      expires_at: expiresAt,
      family_id: familyId,
      ip_masked: maskIp(ip),
    },
    transaction ? { transaction } : undefined
  );

  return { rawToken, record };
}

async function rotateRefreshSession({ rawToken, userAgent = null, ip = null }) {
  if (!rawToken) {
    throw new AppError('Token de renovación requerido', 401, 'MISSING_REFRESH_TOKEN');
  }

  const tokenHash = sha256Hex(rawToken);
  const t = await sequelize.transaction();

  try {
    const existing = await RefreshToken.findOne({
      where: { token_hash: tokenHash },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });

    if (!existing) {
      await t.rollback();
      throw new AppError('Sesión inválida o expirada', 401, 'INVALID_REFRESH_TOKEN');
    }

    if (existing.revoked_at || existing.replaced_by_token_id) {
      await RefreshToken.update(
        { revoked_at: new Date() },
        {
          where: { family_id: existing.family_id, revoked_at: null },
          transaction: t,
        }
      );

      await recordAudit({
        eventCode: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'refresh_tokens',
        entityId: existing.id,
        actorId: existing.user_id,
        ip,
        metadata: { family_id: existing.family_id },
        transaction: t,
      });

      await t.commit();
      throw new AppError(
        'Sesión revocada por detección de reutilización',
        401,
        'REFRESH_REUSE_DETECTED'
      );
    }

    if (new Date(existing.expires_at) <= new Date()) {
      await existing.update({ revoked_at: new Date() }, { transaction: t });
      await t.commit();
      throw new AppError('La sesión expiró', 401, 'REFRESH_EXPIRED');
    }

    const user = await User.findByPk(existing.user_id, {
      include: [
        {
          model: Role,
          as: 'roles',
          attributes: ['code'],
          through: { attributes: [] },
        },
      ],
      transaction: t,
    });

    if (!user || !user.is_active) {
      await existing.update({ revoked_at: new Date() }, { transaction: t });
      await t.commit();
      throw new AppError('Cuenta inactiva o no encontrada', 401, 'ACCOUNT_INACTIVE');
    }

    const next = await createRefreshSession({
      userId: user.id,
      userAgent,
      ip,
      familyId: existing.family_id,
      transaction: t,
    });

    await existing.update(
      {
        revoked_at: new Date(),
        replaced_by_token_id: next.record.id,
      },
      { transaction: t }
    );

    await t.commit();

    const roles = user.roles.map((r) => r.code);
    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      roles,
      sessionFamilyId: existing.family_id,
    });

    return {
      user,
      roles,
      accessToken,
      refreshToken: next.rawToken,
    };
  } catch (err) {
    if (!t.finished) {
      await t.rollback();
    }
    throw err;
  }
}

function setAuthCookies(res, { accessToken, refreshToken, csrfToken }) {
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    maxAge: ACCESS_TTL_SECONDS * 1000,
    path: '/',
  });

  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    maxAge: REFRESH_TTL_MS,
    path: '/api',
  });

  if (csrfToken) {
    res.cookie(CSRF_COOKIE, csrfToken, {
      httpOnly: false,
      secure: env.cookieSecure,
      sameSite: 'lax',
      maxAge: REFRESH_TTL_MS,
      path: '/',
    });
  }
}

function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, { path: '/', sameSite: 'lax', secure: env.cookieSecure });
  res.clearCookie(REFRESH_COOKIE, { path: '/api', sameSite: 'lax', secure: env.cookieSecure });
  res.clearCookie(CSRF_COOKIE, { path: '/', sameSite: 'lax', secure: env.cookieSecure });
}

module.exports = {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  CSRF_COOKIE,
  signAccessToken,
  verifyAccessToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
  createRefreshSession,
  rotateRefreshSession,
  setAuthCookies,
  clearAuthCookies,
};
