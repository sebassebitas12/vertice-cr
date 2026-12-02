const { AppError } = require('../utils/errors');
const { ACCESS_COOKIE, verifyAccessToken } = require('../services/tokenService');
const { recordAudit } = require('../services/auditService');

function authenticate(req, _res, next) {
  const token = req.cookies && req.cookies[ACCESS_COOKIE];
  if (!token) {
    return next(new AppError('Autenticación requerida', 401, 'UNAUTHORIZED'));
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      roles: Array.isArray(payload.roles) ? payload.roles : [],
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

function optionalAuthenticate(req, _res, next) {
  const token = req.cookies && req.cookies[ACCESS_COOKIE];
  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const payload = verifyAccessToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      roles: Array.isArray(payload.roles) ? payload.roles : [],
    };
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
