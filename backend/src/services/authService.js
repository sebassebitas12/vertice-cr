const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const {
  sequelize,
  User,
  Role,
  UserRole,
  RefreshToken,
  PasswordResetToken,
  LegalConsent,
} = require('../models');
const { sha256Hex, randomTokenHex } = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const {
  signAccessToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
  createRefreshSession,
  rotateRefreshSession,
} = require('./tokenService');
const mfaService = require('./mfaService');
const { assertPasswordNotCompromised } = require('./hibpService');
const { sendPasswordResetEmail } = require('./mailService');
const { evaluatePassword } = require('../utils/passwordPolicy');
const { assertEmailDomainHasMx } = require('../utils/emailDomainGuard');

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;
// Hash válido de 12 rondas para ejecutar bcrypt.compare en tiempo constante si el correo no existe
const DUMMY_BCRYPT_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6tZ1N6Q8fQ2G8a.7T6wR9jZ2v3K9K7G';

function sanitizeUser(user, roles) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    phoneCr: user.phone_cr || null,
    authProvider: user.password_hash ? 'LOCAL' : 'GOOGLE',
    mfaEnabled: Boolean(user.mfa_enabled),
    emailVerified: Boolean(user.email_verified),
    roles,
  };
}

function validatePasswordPolicy(password, withMfaIntent = false, context = {}) {
  const issues = evaluatePassword(password, { ...context, mfa: withMfaIntent });
  if (issues.length > 0) {
    throw new AppError(issues[0].message, 400, 'PASSWORD_POLICY_ERROR');
  }
}

async function findUserWithRolesByEmail(email, transaction = null) {
  return User.findOne({
    where: { email: email.trim().toLowerCase() },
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
}

async function register({
  fullName,
  email,
  password,
  phoneCr = null,
  acceptPrivacy,
  acceptTerms,
  withMfaIntent = false,
  ip = null,
  userAgent = null,
}) {
  if (!acceptPrivacy || !acceptTerms) {
    throw new AppError(
      'Debés aceptar la Política de Privacidad y los Términos y Condiciones',
      400,
      'LEGAL_CONSENT_REQUIRED'
    );
  }

  validatePasswordPolicy(password, withMfaIntent, { email, fullName });
  await assertEmailDomainHasMx(email);
  await assertPasswordNotCompromised(password);
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await User.findOne({ where: { email: normalizedEmail } });
  if (existing) {
    throw new AppError(
      'Ya existe una cuenta registrada con este correo',
      409,
      'EMAIL_ALREADY_EXISTS'
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  return sequelize.transaction(async (transaction) => {
    const clientRole = await Role.findOne({
      where: { code: 'cliente' },
      transaction,
    });
    if (!clientRole) {
      throw new AppError('Rol base cliente no encontrado', 500, 'ROLE_MISSING');
    }

    const user = await User.create(
      {
        full_name: fullName.trim(),
        email: normalizedEmail,
        password_hash: passwordHash,
        auth_provider: 'LOCAL',
        phone_cr: phoneCr || null,
        is_active: true,
        email_verified: false,
      },
      { transaction }
    );

    await UserRole.create(
      {
        user_id: user.id,
        role_id: clientRole.id,
      },
      { transaction }
    );

    for (const docType of ['PRIVACY', 'TERMS']) {
      await LegalConsent.create(
        {
          user_id: user.id,
          doc_type: docType,
          policy_version: '2026.1',
        },
        { transaction }
      );
    }

    const roles = ['cliente'];
    const { rawToken: refreshToken, record: refreshRecord } = await createRefreshSession({
      userId: user.id,
      userAgent,
      ip,
      transaction,
    });

    await recordAudit({
      eventCode: 'AUTH_REGISTER',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      actorRole: 'cliente',
      ip,
      afterData: { email: normalizedEmail, roles },
      transaction,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      roles,
      sessionFamilyId: refreshRecord.family_id,
    });

    return {
      user: sanitizeUser(user, roles),
      accessToken,
      refreshToken,
      csrfToken: randomTokenHex(32),
    };
  });
}

async function login({ email, password, ip = null, userAgent = null }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await findUserWithRolesByEmail(normalizedEmail);

  if (!user || !user.password_hash || !user.is_active) {
    await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
    throw new AppError('Credenciales inválidas', 401, 'INVALID_CREDENTIALS');
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(
      'Cuenta bloqueada temporalmente por múltiples intentos fallidos. Intentá en 15 minutos.',
      423,
      'ACCOUNT_LOCKED'
    );
  }

  const validPassword = await bcrypt.compare(password, user.password_hash);
  if (!validPassword) {
    const attempts = Number(user.failed_login_attempts || 0) + 1;
    const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;

    await user.update({
      failed_login_attempts: attempts,
      locked_until: shouldLock ? new Date(Date.now() + LOCK_DURATION_MS) : null,
    });

    if (shouldLock) {
      await recordAudit({
        eventCode: 'SECURITY_BRUTE_FORCE_LOCK',
        entityType: 'users',
        entityId: user.id,
        actorId: user.id,
        ip,
        metadata: { attempts },
      });
      try {
        const n8nWebhookService = require('./n8nWebhookService');
        const { WorkshopSetting } = require('../models');
        const settings = await WorkshopSetting.findOne().catch(() => null);
        if (!settings || settings.notify_security_alerts !== false) {
          n8nWebhookService.dispatchN8nEventAsync({
            workflowCode: 'WF-03',
            eventName: 'BRUTE_FORCE_LOGIN',
            payload: {
              userId: user.id,
              attempts,
              ip: ip || 'unknown',
              route: '/api/v1/auth/login',
            },
          });
        }
      } catch {
        // Nunca bloquear flujo de autenticación
      }
    }

    throw new AppError('Credenciales inválidas', 401, 'INVALID_CREDENTIALS');
  }

  if (user.failed_login_attempts > 0 || user.locked_until) {
    await user.update({ failed_login_attempts: 0, locked_until: null });
  }

  const roles = (user.roles || []).map((r) => r.code);

  if (user.mfa_enabled) {
    const mfaChallengeToken = signMfaChallengeToken({ userId: user.id });
    return {
      mfaRequired: true,
      mfaChallengeToken,
    };
  }

  const { rawToken: refreshToken, record: refreshRecord } = await createRefreshSession({
    userId: user.id,
    userAgent,
    ip,
  });

  await recordAudit({
    eventCode: 'AUTH_LOGIN',
    entityType: 'users',
    entityId: user.id,
    actorId: user.id,
    actorRole: roles[0] || 'cliente',
    ip,
  });

  const accessToken = signAccessToken({
    userId: user.id,
    email: user.email,
    roles,
    sessionFamilyId: refreshRecord.family_id,
  });

  return {
    mfaRequired: false,
    user: sanitizeUser(user, roles),
    accessToken,
    refreshToken,
    csrfToken: randomTokenHex(32),
  };
}

async function verifyMfaLogin({ challengeToken, code, ip = null, userAgent = null }) {
  const payload = verifyMfaChallengeToken(challengeToken);

  return sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(payload.sub, {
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

    if (!user || !user.is_active) {
      throw new AppError('Cuenta inactiva o no encontrada', 401, 'INVALID_CREDENTIALS');
    }

    const { method } = await mfaService.verifyUserMfa({
      user,
      code,
      transaction,
    });

    const roles = (user.roles || []).map((r) => r.code);
    const { rawToken: refreshToken, record: refreshRecord } = await createRefreshSession({
      userId: user.id,
      userAgent,
      ip,
      transaction,
    });

    await recordAudit({
      eventCode: 'AUTH_LOGIN_MFA',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      actorRole: roles[0] || 'cliente',
      ip,
      metadata: { method },
      transaction,
    });

    const accessToken = signAccessToken({
      userId: user.id,
      email: user.email,
      roles,
      sessionFamilyId: refreshRecord.family_id,
    });

    return {
      user: sanitizeUser(user, roles),
      accessToken,
      refreshToken,
      csrfToken: randomTokenHex(32),
    };
  });
}

async function refreshSession({ rawRefreshToken, ip = null, userAgent = null }) {
  const rotated = await rotateRefreshSession({
    rawToken: rawRefreshToken,
    userAgent,
    ip,
  });

  return {
    user: sanitizeUser(rotated.user, rotated.roles),
    accessToken: rotated.accessToken,
    refreshToken: rotated.refreshToken,
    csrfToken: randomTokenHex(32),
  };
}

async function logout({ rawRefreshToken, actorId = null, ip = null }) {
  if (rawRefreshToken) {
    const tokenHash = sha256Hex(rawRefreshToken);
    const record = await RefreshToken.findOne({ where: { token_hash: tokenHash } });
    if (record && !record.revoked_at) {
      await record.update({ revoked_at: new Date() });
    }
  }

  if (actorId) {
    await recordAudit({
      eventCode: 'AUTH_LOGOUT',
      entityType: 'users',
      entityId: actorId,
      actorId,
      ip,
    });
  }
}

async function revokeOtherSessions({ userId, currentRawRefreshToken, ip = null }) {
  const currentHash = currentRawRefreshToken
    ? sha256Hex(currentRawRefreshToken)
    : null;

  const where = {
    user_id: userId,
    revoked_at: null,
  };
  if (currentHash) {
    where.token_hash = { [Op.ne]: currentHash };
  }

  const [revokedCount] = await RefreshToken.update(
    { revoked_at: new Date() },
    { where }
  );

  await recordAudit({
    eventCode: 'AUTH_REVOKE_OTHER_SESSIONS',
    entityType: 'refresh_tokens',
    entityId: userId,
    actorId: userId,
    ip,
    metadata: { revoked_count: revokedCount },
  });

  return { revokedCount };
}

async function requestPasswordReset({ email, ip = null }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ where: { email: normalizedEmail } });

  let rawResetToken = null;

  if (user && user.is_active) {
    rawResetToken = randomTokenHex(32);
    const tokenHash = sha256Hex(rawResetToken);

    await PasswordResetToken.create({
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: new Date(Date.now() + RESET_TTL_MS),
    });

    await recordAudit({
      eventCode: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      ip,
    });

    if (process.env.NODE_ENV !== 'test') {
      // No bloquea ni revela si el correo existe: el fallo de envío solo se registra
      sendPasswordResetEmail({
        to: user.email,
        fullName: user.full_name,
        token: rawResetToken,
      }).catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[mail] No se pudo enviar recuperación:', err.message);
      });
    }
  }

  return {
    message:
      'Si el correo existe en Vértice CR, enviamos las instrucciones para restablecer tu contraseña.',
    ...(process.env.NODE_ENV === 'test' && rawResetToken
      ? { devResetToken: rawResetToken }
      : {}),
  };
}

async function confirmPasswordReset({ token, newPassword, ip = null }) {
  const tokenHash = sha256Hex(token);

  return sequelize.transaction(async (transaction) => {
    const resetRecord = await PasswordResetToken.findOne({
      where: {
        token_hash: tokenHash,
        used_at: null,
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!resetRecord || new Date(resetRecord.expires_at) <= new Date()) {
      throw new AppError(
        'El enlace de recuperación es inválido o ya expiró',
        400,
        'INVALID_RESET_TOKEN'
      );
    }

    const user = await User.findByPk(resetRecord.user_id, { transaction });
    if (!user || !user.is_active) {
      throw new AppError('Usuario no disponible', 400, 'INVALID_RESET_TOKEN');
    }

    validatePasswordPolicy(newPassword, Boolean(user.mfa_enabled), {
      email: user.email,
      fullName: user.full_name,
    });
    await assertPasswordNotCompromised(newPassword);

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await user.update(
      {
        password_hash: newHash,
        failed_login_attempts: 0,
        locked_until: null,
      },
      { transaction }
    );

    await resetRecord.update({ used_at: new Date() }, { transaction });

    await RefreshToken.update(
      { revoked_at: new Date() },
      {
        where: { user_id: user.id, revoked_at: null },
        transaction,
      }
    );

    await recordAudit({
      eventCode: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      ip,
      transaction,
    });

    return { ok: true };
  });
}

async function getProfile(userId) {
  const user = await User.findByPk(userId, {
    include: [
      {
        model: Role,
        as: 'roles',
        attributes: ['code', 'label'],
        through: { attributes: [] },
      },
    ],
  });

  if (!user || !user.is_active) {
    throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  }

  return sanitizeUser(
    user,
    (user.roles || []).map((r) => r.code)
  );
}

async function updateProfile({ userId, fullName, phoneCr, ip = null }) {
  const user = await User.findByPk(userId, {
    include: [
      {
        model: Role,
        as: 'roles',
        attributes: ['code'],
        through: { attributes: [] },
      },
    ],
  });

  if (!user || !user.is_active) {
    throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
  }

  const before = { fullName: user.full_name, phoneCr: user.phone_cr || null };
  await user.update({
    ...(fullName !== undefined ? { full_name: fullName.trim() } : {}),
    ...(phoneCr !== undefined ? { phone_cr: phoneCr || null } : {}),
  });

  const roles = (user.roles || []).map((r) => r.code);
  await recordAudit({
    eventCode: 'PROFILE_UPDATED',
    entityType: 'users',
    entityId: user.id,
    actorId: user.id,
    actorRole: roles[0] || 'cliente',
    ip,
    beforeData: before,
    afterData: { fullName: user.full_name, phoneCr: user.phone_cr || null },
  });

  return sanitizeUser(user, roles);
}

async function listActiveSessions({ userId, currentRawRefreshToken = null }) {
  const currentHash = currentRawRefreshToken
    ? sha256Hex(currentRawRefreshToken)
    : null;

  const rows = await RefreshToken.findAll({
    where: {
      user_id: userId,
      revoked_at: null,
      expires_at: { [Op.gt]: new Date() },
    },
    order: [['created_at', 'DESC']],
  });

  return rows.map((r) => ({
    id: r.id,
    userAgent: r.user_agent || 'Navegador desconocido',
    ipMasked: r.ip_masked || '•••',
    isCurrent: Boolean(currentHash && r.token_hash === currentHash),
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  }));
}

async function changePassword({
  userId,
  currentPassword,
  newPassword,
  currentRawRefreshToken = null,
  ip = null,
}) {
  const user = await User.findByPk(userId);
  if (!user || !user.is_active || !user.password_hash) {
    throw new AppError('Cuenta no disponible para cambio de clave', 400, 'INVALID_ACCOUNT');
  }

  const matches = await bcrypt.compare(currentPassword, user.password_hash);
  if (!matches) {
    throw new AppError('La contraseña actual no coincide', 401, 'INVALID_PASSWORD');
  }

  validatePasswordPolicy(newPassword, Boolean(user.mfa_enabled), {
    email: user.email,
    fullName: user.full_name,
  });
  await assertPasswordNotCompromised(newPassword);
  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const currentHash = currentRawRefreshToken
    ? sha256Hex(currentRawRefreshToken)
    : null;

  await sequelize.transaction(async (transaction) => {
    await user.update({ password_hash: newHash }, { transaction });

    const where = { user_id: user.id, revoked_at: null };
    if (currentHash) {
      where.token_hash = { [Op.ne]: currentHash };
    }
    await RefreshToken.update({ revoked_at: new Date() }, { where, transaction });

    await recordAudit({
      eventCode: 'AUTH_PASSWORD_CHANGED',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      ip,
      transaction,
    });
  });

  return { ok: true };
}

async function setInitialPassword({ userId, newPassword, ip = null }) {
  const user = await User.findByPk(userId);
  if (!user || !user.is_active) {
    throw new AppError('Cuenta no disponible', 400, 'INVALID_ACCOUNT');
  }
  if (user.password_hash) {
    throw new AppError(
      'Esta cuenta ya tiene contraseña; usá Cambiar contraseña',
      400,
      'PASSWORD_ALREADY_SET'
    );
  }

  validatePasswordPolicy(newPassword, Boolean(user.mfa_enabled), {
    email: user.email,
    fullName: user.full_name,
  });
  await assertPasswordNotCompromised(newPassword);
  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await sequelize.transaction(async (transaction) => {
    await user.update({ password_hash: newHash }, { transaction });
    await recordAudit({
      eventCode: 'AUTH_PASSWORD_CREATED',
      entityType: 'users',
      entityId: user.id,
      actorId: user.id,
      ip,
      transaction,
    });
  });

  return { ok: true };
}

module.exports = {
  register,
  login,
  verifyMfaLogin,
  refreshSession,
  logout,
  revokeOtherSessions,
  requestPasswordReset,
  confirmPasswordReset,
  getProfile,
  updateProfile,
  listActiveSessions,
  changePassword,
  setInitialPassword,
};
