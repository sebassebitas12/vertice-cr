const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const checkoutController = require('../controllers/checkoutController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { couponRateLimiter } = require('../middlewares/rateLimiters');
const {
  validateBody,
  validateUuidParam,
} = require('../middlewares/validateMiddleware');

const router = express.Router();

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const validateCouponSchema = z.object({
  couponCode: z.string().trim().min(2).max(40),
  subtotalCrc: z.coerce.number().min(0).optional().default(0),
});

// Configuracion publica del SDK de PayPal (solo clientId publico y moneda, nunca secretos)
router.get('/paypal/config', checkoutController.getPayPalConfig);

router.get('/quote/:code', authenticate, checkoutController.getPayableQuote);

router.post(
  '/validate-coupon',
  couponRateLimiter,
  authenticate,
  csrfProtection,
  validateBody(validateCouponSchema),
  checkoutController.validateCoupon
);

router.post(
  '/orders',
  authenticate,
  csrfProtection,
  require('../services/legalService').requireCurrent,
  uploadProof.single('proof'),
  checkoutController.createOrder
);

router.post(
  '/paypal/:orderId/capture',
  authenticate,
  csrfProtection,
  validateUuidParam('orderId'),
  checkoutController.capturePayPal
);

module.exports = router;
