const { Op } = require('sequelize');
const { AppError } = require('../utils/errors');
const { User, Role, RefreshToken } = require('../models');
const { ACCESS_COOKIE, verifyAccessToken } = require('../services/tokenService');
const { recordAudit } = require('../services/auditService');

async function resolveActiveUserFromToken(token) {
  const payload = verifyAccessToken(token);

  const user = await User.findByPk(payload.sub, {
    attributes: ['id', 'email', 'full_name', 'is_active', 'anonymized_at'],
    include: [
      {
        model: Role,
        as: 'roles',
        attributes: ['code'],
        through: { attributes: [] },
      },
    ],
  });

  if (!user || !user.is_active || user.anonymized_at) {
    throw new AppError('Cuenta inactiva o revocada', 401, 'ACCOUNT_INACTIVE');
  }

  if (payload.sid) {
    const activeSession = await RefreshToken.findOne({
      where: {
        user_id: user.id,
        family_id: payload.sid,
        revoked_at: null,
        expires_at: { [Op.gt]: new Date() },
      },
      attributes: ['id'],
    });
    if (!activeSession) {
      throw new AppError('Sesión cerrada o revocada', 401, 'SESSION_REVOKED');
    }
  }

  const dbRoles = Array.isArray(user.roles) ? user.roles.map((r) => r.code) : [];
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    roles: dbRoles,
    sessionFamilyId: payload.sid || null,
  };
}

async function authenticate(req, _res, next) {
  const token = req.cookies && req.cookies[ACCESS_COOKIE];
  if (!token) {
    return next(new AppError('Autenticación requerida', 401, 'UNAUTHORIZED'));
  }

  try {
    req.user = await resolveActiveUserFromToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}

async function optionalAuthenticate(req, _res, next) {
  const token = req.cookies && req.cookies[ACCESS_COOKIE];
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    req.user = await resolveActiveUserFromToken(token);
  } catch {
    req.user = null;
  }
  return next();
}

function requierePermiso(allowedRoles = [], options = {}) {
  const bypassRoles = options.bypassRoles || ['admin'];

  return async (req, _res, next) => {
    if (!req.user || !req.user.id) {
      return next(new AppError('Autenticación requerida', 401, 'UNAUTHORIZED'));
    }

    const userRoles = Array.isArray(req.user.roles) ? req.user.roles : [];

    if (allowedRoles.length > 0) {
      const hasRole = userRoles.some((role) => allowedRoles.includes(role));
      if (!hasRole) {
        try {
          await recordAudit({
            eventCode: 'AUTH_FORBIDDEN',
            entityType: 'routes',
            entityId: req.originalUrl,
            actorId: req.user.id,
            actorRole: userRoles[0] || 'cliente',
            ip: req.ip,
            metadata: { requiredRoles: allowedRoles },
          });
        } catch {
          // No bloquear respuesta 403 si falla escritura auxiliar
        }
        return next(
          new AppError(
            'No tenés permisos para acceder a este recurso',
            403,
            'FORBIDDEN'
          )
        );
      }
    }

    if (typeof options.checkOwnership === 'function') {
      const hasBypass = userRoles.some((role) => bypassRoles.includes(role));
      if (!hasBypass) {
        const ownerId = await options.checkOwnership(req);
        if (!ownerId || String(ownerId) !== String(req.user.id)) {
          return next(
            new AppError('Recurso no encontrado', 404, 'RESOURCE_NOT_FOUND')
          );
        }
      }
    }

    return next();
  };
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  requierePermiso,
};
