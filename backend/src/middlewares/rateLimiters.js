const rateLimit = require('express-rate-limit');
const env = require('../config/env');

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 300 : 30,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Demasiadas solicitudes de autenticación. Esperá unos minutos e intentá de nuevo.',
    },
  },
});

const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 1000 : 1200,
  skip: (req) =>
    req.method === 'GET' &&
    (req.path === '/v1/health' ||
      req.path === '/health' ||
      req.path === '/v1/auth/me' ||
      req.path === '/v1/auth/csrf'),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Límite de solicitudes alcanzado. Intentá de nuevo más tarde.',
    },
  },
});

const aiAdvisorRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 200 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'AI_RATE_LIMIT_EXCEEDED',
      message:
        'Alcanzaste el límite de consultas al asesor (20 cada 15 min). Intentá de nuevo en unos minutos.',
    },
  },
});

const couponRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 300 : 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'COUPON_RATE_LIMIT_EXCEEDED',
      message: 'Demasiados intentos con cupones. Esperá unos minutos e intentá de nuevo.',
    },
  },
});

const campaignImageRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 100 : 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: { code: 'CAMPAIGN_IMAGE_RATE_LIMIT', message: 'Alcanzaste el límite de imágenes. Esperá unos minutos.' },
  },
});

module.exports = {
  campaignImageRateLimiter,
  authRateLimiter,
  apiRateLimiter,
  aiAdvisorRateLimiter,
  couponRateLimiter,
};
