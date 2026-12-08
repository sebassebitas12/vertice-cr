const crypto = require('crypto');
const bcrypt = require('bcrypt');
const OTPAuth = require('otpauth');
const QRCode = require('qrcode');
const { sequelize, User, MfaBackupCode } = require('../models');
const {
  sha256Hex,
  encryptAes256Gcm,
  decryptAes256Gcm,
} = require('../utils/crypto');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');

function normalizeCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

async function generateTotpSetup({ email }) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'Vertice CR',
    label: email,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });

  const otpauthUrl = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    width: 220,
    margin: 2,
  });

  return {
    secret: secret.base32,
    otpauthUrl,
    qrDataUrl,
  };
}

function verifyTotpCode({ secret, code }) {
  const cleaned = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return false;
  }

  const totp = new OTPAuth.TOTP({
    issuer: 'Vertice CR',
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  });

  const delta = totp.validate({ token: cleaned, window: 1 });
  return delta !== null;
}

function generateBackupCodes(count = 8) {
  const plainCodes = [];
  const hashedCodes = [];

  for (let i = 0; i < count; i += 1) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const plain = `${partA}-${partB}`;
    plainCodes.push(plain);
    hashedCodes.push(sha256Hex(normalizeCode(plain)));
  }

  return { plainCodes, hashedCodes };
}

async function enableMfa({ userId, secret, code, ip = null }) {
  if (!verifyTotpCode({ secret, code })) {
    throw new AppError(
      'El código de verificación de 6 dígitos no coincide',
      400,
      'INVALID_TOTP_CODE'
    );
  }

  const encryptedSecret = encryptAes256Gcm(secret);
  const { plainCodes, hashedCodes } = generateBackupCodes(8);

  await sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, { transaction });
    if (!user || !user.is_active) {
      throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    }

    await user.update(
      {
        mfa_secret_enc: encryptedSecret,
        mfa_enabled: true,
      },
      { transaction }
    );

    await MfaBackupCode.destroy({
      where: { user_id: userId },
      transaction,
    });

    await MfaBackupCode.bulkCreate(
      hashedCodes.map((codeHash) => ({
        user_id: userId,
        code_hash: codeHash,
      })),
      { transaction }
    );

    await recordAudit({
      eventCode: 'AUTH_MFA_ENABLED',
      entityType: 'users',
      entityId: userId,
      actorId: userId,
      ip,
      afterData: { mfa_enabled: true, backup_codes_count: plainCodes.length },
      transaction,
    });
  });

  return { backupCodes: plainCodes };
}

async function verifyUserMfa({ user, code, transaction = null }) {
  if (!user.mfa_enabled || !user.mfa_secret_enc) {
    throw new AppError('MFA no está activo en esta cuenta', 400, 'MFA_NOT_ENABLED');
  }

  const secret = decryptAes256Gcm(user.mfa_secret_enc);
  if (verifyTotpCode({ secret, code })) {
    return { method: 'TOTP' };
  }

  const normalized = normalizeCode(code);
  if (normalized.length >= 6) {
    const codeHash = sha256Hex(normalized);
    const backup = await MfaBackupCode.findOne({
      where: {
        user_id: user.id,
        code_hash: codeHash,
        used_at: null,
      },
      transaction,
    });

    if (backup) {
      await backup.update({ used_at: new Date() }, { transaction });
      return { method: 'BACKUP_CODE' };
    }
  }

  throw new AppError(
    'Código de verificación o respaldo inválido',
    401,
    'INVALID_MFA_CODE'
  );
}

async function disableMfa({ userId, currentPassword = null, code, ip = null }) {
  return sequelize.transaction(async (transaction) => {
    const user = await User.findByPk(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user || !user.is_active) {
      throw new AppError('Usuario no encontrado', 404, 'USER_NOT_FOUND');
    }
    if (!user.mfa_enabled || !user.mfa_secret_enc) {
      throw new AppError(
        'La verificación en dos pasos ya está desactivada',
        400,
        'MFA_NOT_ENABLED'
      );
    }

    if (user.password_hash) {
      if (!currentPassword) {
        throw new AppError(
          'Ingresá tu contraseña actual para desactivar la verificación en dos pasos',
          400,
          'PASSWORD_REQUIRED'
        );
      }
      const ok = await bcrypt.compare(String(currentPassword), user.password_hash);
      if (!ok) {
        throw new AppError('Contraseña actual incorrecta', 401, 'INVALID_PASSWORD');
      }
    }

    await verifyUserMfa({ user, code, transaction });

    await user.update(
      {
        mfa_enabled: false,
        mfa_secret_enc: null,
      },
      { transaction }
    );

    await MfaBackupCode.destroy({
      where: { user_id: userId },
      transaction,
    });

    await recordAudit({
      eventCode: 'AUTH_MFA_DISABLED',
      entityType: 'users',
      entityId: userId,
      actorId: userId,
      ip,
      afterData: { mfa_enabled: false },
      transaction,
    });

    return { mfaEnabled: false };
  });
}

module.exports = {
  generateTotpSetup,
  verifyTotpCode,
  generateBackupCodes,
  enableMfa,
  verifyUserMfa,
  disableMfa,
};
