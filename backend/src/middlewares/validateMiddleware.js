const { AppError } = require('../utils/errors');

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        new AppError(
          'Los datos enviados no cumplen la validación requerida',
          400,
          'VALIDATION_ERROR',
          details
        )
      );
    }
    req.body = result.data;
    return next();
  };
}

function validateUuidParam(paramName = 'id') {
  return (req, _res, next) => {
    const val = req.params && req.params[paramName];
    if (!val || !UUID_REGEX.test(String(val))) {
      return next(
        new AppError(
          `El identificador '${paramName}' no tiene formato válido`,
          400,
          'INVALID_ID_FORMAT'
        )
      );
    }
    return next();
  };
}

module.exports = { validateBody, validateUuidParam };
