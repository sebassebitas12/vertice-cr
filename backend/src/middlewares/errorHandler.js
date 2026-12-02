const multer = require('multer');
const {
  ValidationError,
  UniqueConstraintError,
  ForeignKeyConstraintError,
  DatabaseError,
} = require('sequelize');
const { AppError } = require('../utils/errors');

function notFoundHandler(_req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Ruta no encontrada',
    },
  });
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      error: {
        code: err.code || 'UPLOAD_ERROR',
        message:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'El archivo supera el tamaño máximo permitido'
            : 'Error al procesar los archivos adjuntos',
      },
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof UniqueConstraintError) {
    return res.status(409).json({
      error: {
        code: 'UNIQUE_CONFLICT',
        message: 'Ya existe un registro con ese identificador único',
      },
    });
  }

  if (err instanceof ValidationError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Los datos no cumplen las reglas de validación',
      },
    });
  }

  if (err instanceof ForeignKeyConstraintError) {
    return res.status(400).json({
      error: {
        code: 'INVALID_REFERENCE',
        message: 'El recurso referenciado no existe o no puede modificarse',
      },
    });
  }

  if (err instanceof DatabaseError && err.parent?.code === '22P02') {
    return res.status(400).json({
      error: {
        code: 'INVALID_IDENTIFIER',
        message: 'El identificador o tipo de dato enviado no es válido',
      },
    });
  }

  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'El cuerpo de la solicitud no es un JSON válido',
      },
    });
  }

  console.error('Unhandled error:', err.message);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Ocurrió un error interno en el servidor',
    },
  });
}

module.exports = { notFoundHandler, errorHandler };
