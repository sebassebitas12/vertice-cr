const { AppError } = require('../utils/errors');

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

module.exports = { validateBody };
