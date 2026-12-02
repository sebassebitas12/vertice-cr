const express = require('express');
const multer = require('multer');
const checkoutController = require('../controllers/checkoutController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');

const router = express.Router();

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

router.post(
  '/orders',
  authenticate,
  csrfProtection,
  uploadProof.single('proof'),
  checkoutController.createOrder
);

router.post(
  '/paypal/:orderId/capture',
  authenticate,
  csrfProtection,
  checkoutController.capturePayPal
);

module.exports = router;
