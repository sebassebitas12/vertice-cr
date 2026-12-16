const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const meController = require('../controllers/meController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const {
  validateBody,
  validateUuidParam,
} = require('../middlewares/validateMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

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
  addressDetails: z.string().trim().min(5).max(500),
  postalCode: z.string().trim().max(12).optional().nullable(),
  isDefault: z.boolean().optional(),
});

const updateAddressSchema = addressSchema.partial();

const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phoneCr: z
      .string()
      .trim()
      .regex(/^[0-9]{8}$/, 'El teléfono CR debe tener 8 dígitos')
      .optional()
      .nullable(),
  })
  .refine(
    (d) => d.fullName !== undefined || d.phoneCr !== undefined,
    'Indicá al menos un campo para actualizar'
  );

const deletePrivacySchema = z.object({
  confirmationText: z.literal('ELIMINAR'),
  currentPassword: z.string().min(1).max(128).optional().nullable(),
});

router.use(authenticate);
const legal = require('../controllers/legalController');
const version = z.literal(require('../services/legalService').VERSION);
router.get('/legal', legal.permissions);
router.post('/legal', csrfProtection, validateBody(z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), acceptPrivacy: z.literal(true), acceptTerms: z.literal(true), policyVersion: version }),
  z.object({ action: z.literal('marketing'), policyVersion: version }),
  z.object({ action: z.literal('revoke'), id: z.string().uuid() }),
])), legal.decide);
router.get('/claims', legal.mine);
router.post('/claims', csrfProtection, validateBody(z.object({ message: z.string().trim().min(10).max(1500) })), legal.open);

// Perfil y Privacidad ARCO (Ley N.° 8968)
router.patch(
  '/profile',
  csrfProtection,
  moderationGuard(['fullName']),
  validateBody(updateProfileSchema),
  meController.updateProfile
);
router.get('/privacy/export', meController.exportPrivacyData);
router.post(
  '/privacy/delete-request',
  csrfProtection,
  validateBody(deletePrivacySchema),
  meController.requestPrivacyDeletion
);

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
  validateUuidParam('id'),
  validateBody(updateAddressSchema),
  meController.updateAddress
);
router.patch(
  '/addresses/:id/default',
  csrfProtection,
  validateUuidParam('id'),
  meController.setDefaultAddress
);
router.delete(
  '/addresses/:id',
  csrfProtection,
  validateUuidParam('id'),
  meController.deleteAddress
);

// Pedidos y PDF único
router.get('/orders', meController.listOrders);
router.get('/orders/:id', validateUuidParam('id'), meController.getOrder);
router.get(
  '/orders/:id/invoice.pdf',
  validateUuidParam('id'),
  meController.downloadInvoicePdf
);
router.post(
  '/orders/:id/payment-proof',
  csrfProtection,
  validateUuidParam('id'),
  uploadProof.single('proof'),
  meController.resubmitSinpeProof
);
router.post(
  '/orders/:id/cancel',
  csrfProtection,
  validateUuidParam('id'),
  meController.cancelOrder
);

// Cotizaciones del cliente
router.get('/quotes', meController.listQuotes);
router.get('/quotes/:id', validateUuidParam('id'), meController.getQuote);
router.post(
  '/quotes/:id/reject',
  csrfProtection,
  validateUuidParam('id'),
  meController.rejectQuote
);
router.get(
  '/quotes/:id/attachments/:attachmentId',
  validateUuidParam('id'),
  validateUuidParam('attachmentId'),
  meController.downloadQuoteAttachment
);

module.exports = router;
