const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const meController = require('../controllers/meController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { validateBody } = require('../middlewares/validateMiddleware');

const router = express.Router();
const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

const addressSchema = z.object({
  label: z.string().trim().min(1).max(50),
  recipientName: z.string().trim().min(2).max(120),
  phoneCr: z.string().trim().regex(/^[0-9]{8}$/, 'Teléfono CR de 8 dígitos'),
  province: z.string().trim().min(2).max(60),
  canton: z.string().trim().min(2).max(60),
  district: z.string().trim().min(2).max(60),
  addressDetails: z.string().trim().min(10).max(500),
  postalCode: z.string().trim().max(12).optional().nullable(),
  isDefault: z.boolean().optional(),
});

const updateAddressSchema = addressSchema.partial();

router.use(authenticate);

// Direcciones CR
router.get('/addresses', meController.listAddresses);
router.post(
  '/addresses',
  csrfProtection,
  validateBody(addressSchema),
  meController.createAddress
);
router.patch(
  '/addresses/:id',
  csrfProtection,
  validateBody(updateAddressSchema),
  meController.updateAddress
);
router.patch(
  '/addresses/:id/default',
  csrfProtection,
  meController.setDefaultAddress
);
router.delete('/addresses/:id', csrfProtection, meController.deleteAddress);

// Pedidos y PDF único
router.get('/orders', meController.listOrders);
router.get('/orders/:id', meController.getOrder);
router.get('/orders/:id/invoice.pdf', meController.downloadInvoicePdf);
router.post(
  '/orders/:id/payment-proof',
  csrfProtection,
  uploadProof.single('proof'),
  meController.resubmitSinpeProof
);

// Cotizaciones del cliente
router.get('/quotes', meController.listQuotes);
router.get('/quotes/:id', meController.getQuote);
router.post('/quotes/:id/reject', csrfProtection, meController.rejectQuote);
router.get(
  '/quotes/:id/attachments/:attachmentId',
  meController.downloadQuoteAttachment
);

module.exports = router;
