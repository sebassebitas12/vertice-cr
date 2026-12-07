const helmet = require('helmet');
const cors = require('cors');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'",
        'https://www.paypal.com',
        'https://www.sandbox.paypal.com',
        'https://*.paypal.com',
        'https://*.paypalobjects.com',
      ],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: [
        "'self'",
        ...env.frontendOrigins,
        'https://www.paypal.com',
        'https://www.sandbox.paypal.com',
        'https://api-m.sandbox.paypal.com',
        'https://*.paypal.com',
        'https://*.supabase.co',
      ],
      frameSrc: [
        "'self'",
        'https://www.paypal.com',
        'https://www.sandbox.paypal.com',
        'https://*.paypal.com',
      ],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
    },
  },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
});

const corsMiddleware = cors({
  origin(origin, callback) {
    if (!origin || env.frontendOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(
      new AppError('Origen no autorizado por política CORS', 403, 'CORS_DENIED')
    );
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'Idempotency-Key'],
});

module.exports = { helmetMiddleware, corsMiddleware };
