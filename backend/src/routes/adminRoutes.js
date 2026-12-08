const express = require('express');
const { z } = require('zod');
const adminController = require('../controllers/adminController');
const {
  authenticate,
  requierePermiso,
} = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const {
  validateBody,
  validateUuidParam,
} = require('../middlewares/validateMiddleware');

const router = express.Router();

const advanceOrderSchema = z.object({
  nextStatus: z.enum([
    'EN_PRODUCCION',
    'LISTO',
    'ENVIADO',
    'ENTREGADO',
    'CANCELADO',
  ]),
  trackingCode: z.string().trim().max(80).optional().nullable(),
});

const rejectReasonSchema = z.object({
  reason: z.string().trim().min(3).max(160),
});

const quoteCalcSchema = z.object({
  polymer: z
    .enum(['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'RESINA'])
    .optional(),
  supplyId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().int().min(1).max(99).optional(),
  weightGrams: z.coerce.number().positive(),
  polymerRateCrcG: z.coerce.number().positive().optional(),
  wastePct: z.coerce.number().min(0).max(100).optional(),
  printHours: z.coerce.number().positive(),
  machineRateCrcHour: z.coerce.number().positive().optional(),
  cadFixedCrc: z.coerce.number().min(0).optional(),
  marginPct: z.coerce.number().min(0).max(500).optional(),
  validityDays: z.coerce.number().int().min(1).max(30).optional(),
  clientNote: z.string().max(1000).optional(),
});

const createSupplySchema = z.object({
  sku: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  supplyType: z.enum(['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO']),
  polymer: z.string().trim().max(30).optional().nullable(),
  colorName: z.string().trim().max(60).optional().nullable(),
  diameterMm: z.coerce.number().positive().optional().nullable(),
  costCrc: z.coerce.number().min(0),
  priceCrc: z.coerce.number().min(0),
  stockQty: z.coerce.number().int().min(0).optional(),
  minStock: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().url().optional().nullable(),
});

const updateSupplySchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    costCrc: z.coerce.number().min(0).optional(),
    priceCrc: z.coerce.number().min(0).optional(),
    minStock: z.coerce.number().int().min(0).optional(),
    colorName: z.string().trim().max(60).optional().nullable(),
    imageUrl: z.string().trim().url().optional().nullable(),
    isActive: z.boolean().optional(),
    stockQty: z.any().optional(),
    stock_qty: z.any().optional(),
  });

const createProductSchema = z.object({
  slug: z.string().trim().min(2).max(120),
  sku: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(2).max(140),
  description: z.string().max(2000).optional(),
  category: z.string().trim().min(2).max(60),
  defaultPolymer: z.enum(['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'RESINA']),
  basePriceCrc: z.coerce.number().min(0),
  unitCostCrc: z.coerce.number().min(0).optional(),
  estHours: z.coerce.number().positive(),
  stockMode: z.enum(['ON_DEMAND', 'STOCK']).optional(),
  stockQty: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().url().optional().nullable(),
  isFeatured: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

const updateProductSchema = createProductSchema.partial();

const togglePublishSchema = z.object({
  isPublished: z.boolean(),
});

const movementSchema = z.object({
  supplyId: z.string().uuid(),
  reasonCode: z.enum([
    'SUPPLIER_RESTOCK',
    'PRODUCTION_CONSUMPTION',
    'DAMAGED_SPOILED',
    'CUSTOMER_RETURN',
    'PHYSICAL_COUNT',
    'INTERNAL_CALIBRATION',
  ]),
  qtyDelta: z.coerce.number().int().refine((v) => v !== 0, 'Cantidad no puede ser 0'),
  referenceType: z.string().trim().max(60).optional(),
  referenceId: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

const moderateQuestionSchema = z.object({
  answerText: z.string().trim().min(3).max(1200),
  isPublished: z.boolean().optional().default(true),
});

const inventoryAssistantSchema = z.object({
  question: z.string().trim().max(400).optional().default(''),
});

const testWebhookSchema = z.object({
  workflowCode: z.enum(['WF-01', 'WF-02', 'WF-03']),
  eventName: z.string().trim().min(2).max(80).optional(),
  payload: z.record(z.string(), z.any()).optional(),
});

router.use(authenticate, requierePermiso(['taller', 'admin']));

// Dashboard y Pedidos (Pantalla 10)
router.get('/dashboard/summary', adminController.getDashboardSummary);
router.get('/orders', adminController.listOrders);
router.get('/orders/:id', validateUuidParam('id'), adminController.getOrderDetail);
router.get(
  '/orders/:id/invoice.pdf',
  validateUuidParam('id'),
  adminController.downloadOrderInvoicePdf
);
router.patch(
  '/orders/:id/status',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(advanceOrderSchema),
  adminController.advanceOrderStatus
);
router.get(
  '/payments/:id/proof',
  validateUuidParam('id'),
  adminController.downloadPaymentProof
);
router.post(
  '/payments/:id/verify',
  csrfProtection,
  validateUuidParam('id'),
  adminController.verifyPayment
);
router.post(
  '/payments/:id/reject',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(rejectReasonSchema),
  adminController.rejectPayment
);

// Cotizaciones (Pantalla 11)
router.get('/quotes', adminController.listQuotes);
router.get('/quotes/:id', validateUuidParam('id'), adminController.getQuote);
router.get(
  '/quotes/:id/attachments/:attachmentId',
  validateUuidParam('id'),
  validateUuidParam('attachmentId'),
  adminController.downloadQuoteAttachment
);
router.post(
  '/quotes/:id/draft',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(quoteCalcSchema),
  adminController.saveQuoteDraft
);
router.post(
  '/quotes/:id/send',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(quoteCalcSchema),
  adminController.sendQuote
);
router.post(
  '/quotes/:id/new-version',
  csrfProtection,
  validateUuidParam('id'),
  adminController.newQuoteVersion
);
router.post(
  '/quotes/:id/reject',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(rejectReasonSchema),
  adminController.rejectQuote
);
router.post(
  '/quotes/:id/ai-estimate',
  csrfProtection,
  validateUuidParam('id'),
  adminController.estimateQuoteWithAi
);

// Catálogo e Inventario / Kardex (Pantalla 12)
router.get('/supplies', adminController.listSupplies);
router.post(
  '/supplies',
  csrfProtection,
  validateBody(createSupplySchema),
  adminController.createSupply
);
router.patch(
  '/supplies/:id',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(updateSupplySchema),
  adminController.updateSupply
);

router.get('/products', adminController.listProducts);
router.post(
  '/products',
  csrfProtection,
  validateBody(createProductSchema),
  adminController.createProduct
);
router.patch(
  '/products/:id',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(updateProductSchema),
  adminController.updateProduct
);
router.patch(
  '/products/:id/publish',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(togglePublishSchema),
  adminController.toggleProductPublish
);

router.get('/inventory/movements', adminController.listKardex);
router.get('/inventory/movements/export.csv', adminController.exportKardexCsv);
router.post(
  '/inventory/movements',
  csrfProtection,
  validateBody(movementSchema),
  adminController.recordMovement
);
router.post(
  '/ai/inventory-assistant',
  csrfProtection,
  validateBody(inventoryAssistantSchema),
  adminController.runInventoryAssistant
);

// Moderación Q&A
router.get('/questions', adminController.listQuestions);
router.patch(
  '/questions/:id',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(moderateQuestionSchema),
  adminController.moderateQuestion
);

// Webhooks n8n (WF-01, WF-02, WF-03)
router.get('/webhooks', adminController.listWebhookLogs);
router.post(
  '/webhooks/:id/retry',
  csrfProtection,
  validateUuidParam('id'),
  adminController.retryWebhook
);
router.post(
  '/webhooks/test',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(testWebhookSchema),
  adminController.testWebhook
);

// Hacienda CR (tasa y contribuyentes)
router.post(
  '/hacienda/exchange-rate',
  csrfProtection,
  adminController.refreshExchangeRate
);
router.get('/hacienda/taxpayer/:cedula', adminController.lookupTaxpayer);

module.exports = router;
