const env = require('../config/env');
const {
  sequelize,
  User,
  Role,
  UserRole,
  LegalConsent,
} = require('../models');
const {
  randomTokenHex,
  timingSafeEqualStr,
  generatePkcePair,
} = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const { acceptPendingTeamInvitationsForUser } = require('./settingsAdminService');
const {
  signAccessToken,
  signMfaChallengeToken,
  createRefreshSession,
} = require('./tokenService');

function ensureGoogleConfigured() {
  if (!env.googleClientId || !env.googleClientSecret) {
    throw new AppError(
      'Google OAuth no está configurado en este entorno',
      503,
      'GOOGLE_OAUTH_NOT_CONFIGURED'
    );
  }
}

function buildGoogleAuthStart() {
  ensureGoogleConfigured();
  const state = randomTokenHex(24);
  const { verifier, challenge } = generatePkcePair();

  const params = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: env.googleRedirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'select_account',
  });

  return {
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    state,
    codeVerifier: verifier,
  };
}

async function exchangeCodeForTokens({ code, codeVerifier }) {
  const body = new URLSearchParams({
    code,
    client_id: env.googleClientId,
    client_secret: env.googleClientSecret,
    redirect_uri: env.googleRedirectUri,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  });

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!tokenRes.ok) {
    throw new AppError(
      'No se pudo validar la autorización con Google',
      401,
      'GOOGLE_TOKEN_EXCHANGE_FAILED'
    );
  }

  return tokenRes.json();
}

async function fetchGoogleUserInfo(accessToken) {
  const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    throw new AppError(
      'No se pudo obtener el perfil verificado de Google',
      401,
      'GOOGLE_USERINFO_FAILED'
    );
  }

  return res.json();
}

async function handleGoogleCallback({
  code,
  state,
  expectedState,
  codeVerifier,
  acceptance,
  ip = null,
  userAgent = null,
}) {
  ensureGoogleConfigured();

  if (
    !code ||
    !state ||
    !expectedState ||
    !codeVerifier ||
    !timingSafeEqualStr(state, expectedState)
  ) {
    throw new AppError(
      'Estado de autenticación Google inválido o expirado',
      400,
      'INVALID_OAUTH_STATE'
    );
  }

  const tokenData = await exchangeCodeForTokens({ code, codeVerifier });
  const profile = await fetchGoogleUserInfo(tokenData.access_token);

  if (!profile.email || !profile.email_verified || !profile.sub) {
    throw new AppError(
      'Tu cuenta de Google debe tener correo verificado',
      400,
      'GOOGLE_EMAIL_UNVERIFIED'
    );
  }

  const normalizedEmail = profile.email.trim().toLowerCase();

  const result = await sequelize.transaction(async (transaction) => {
    let user = await User.findOne({
      where: { oauth_sub: profile.sub },
      include: [
        {
          model: Role,
          as: 'roles',
          attributes: ['code'],
          through: { attributes: [] },
        },
      ],
      transaction,
    });

    if (!user) {
      user = await User.findOne({
        where: { email: normalizedEmail },
        include: [
          {
            model: Role,
            as: 'roles',
            attributes: ['code'],
            through: { attributes: [] },
          },
        ],
        transaction,
      });

      if (user) {
        await user.update(
          {
            oauth_sub: profile.sub,
            email_verified: true,
          },
          { transaction }
        );
      }
    }

    if (!user) {
      const fullName = String(profile.name || normalizedEmail.split('@')[0])
        .trim()
        .slice(0, 120);

      require('./legalService').validateAcceptance(acceptance);
      user = await User.create(
        {
          full_name: fullName.length >= 2 ? fullName : 'Cliente Google',
          email: normalizedEmail,
          auth_provider: 'GOOGLE',
          oauth_sub: profile.sub,
          email_verified: true,
          is_active: true,
        },
        { transaction }
      );

      const clientRole = await Role.findOne({
        where: { code: 'cliente' },
        transaction,
      });

      if (clientRole) {
        await UserRole.findOrCreate({
          where: { user_id: user.id, role_id: clientRole.id },
          defaults: { user_id: user.id, role_id: clientRole.id },
          transaction,
        });
      }

      for (const docType of ['PRIVACY', 'TERMS']) {
        await LegalConsent.findOrCreate({
          where: { user_id: user.id, doc_type: docType },
          defaults: {
            user_id: user.id,
            doc_type: docType,
            policy_version: require('./legalService').VERSION, source: 'google',
          },
          transaction,
        });
      }
    }

    await acceptPendingTeamInvitationsForUser(user, transaction);

    user = await User.findByPk(user.id, {
      include: [
        {
          model: Role,
          as: 'roles',
          attributes: ['code'],
          through: { attributes: [] },
        },
      ],
      transaction,
    });

    if (!user.is_active) {
      throw new AppError('Cuenta inactiva', 403, 'ACCOUNT_INACTIVE');
    }

    const roles = (user.roles || []).map((r) => r.code);

    if (user.mfa_enabled) {
      return {
        mfaRequired: true,
        mfaChallengeToken: signMfaChallengeToken({ userId: user.id }),
      };
    }

    const { rawToken: refreshToken, record: refreshRecord } = await createRefreshSession({
      userId: user.id,
      userAgent,
      ip,
      transaction,
    });

    await recordAudit({
      eventCode: 'AUTH_GOOGLE_LOGIN',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      actorRole: roles[0] || 'cliente',
      ip,
      metadata: { provider: 'GOOGLE' },
      transaction,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      roles,
      sessionFamilyId: refreshRecord.family_id,
    });

    return {
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        mfaEnabled: user.mfa_enabled,
        roles,
      },
      accessToken,
      refreshToken,
      csrfToken: randomTokenHex(32),
    };
  });

  return result;
}

module.exports = {
  buildGoogleAuthStart,
  handleGoogleCallback,
};
