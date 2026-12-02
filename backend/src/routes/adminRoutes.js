const express = require('express');
const { z } = require('zod');
const adminController = require('../controllers/adminController');
const {
  authenticate,
  requierePermiso,
} = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { validateBody } = require('../middlewares/validateMiddleware');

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

router.use(authenticate, requierePermiso(['taller', 'admin']));

// Dashboard y Pedidos (Pantalla 10)
router.get('/dashboard/summary', adminController.getDashboardSummary);
router.get('/orders', adminController.listOrders);
router.patch(
  '/orders/:id/status',
  csrfProtection,
  validateBody(advanceOrderSchema),
  adminController.advanceOrderStatus
);
router.post('/payments/:id/verify', csrfProtection, adminController.verifyPayment);
router.post(
  '/payments/:id/reject',
  csrfProtection,
  validateBody(rejectReasonSchema),
  adminController.rejectPayment
);

// Cotizaciones (Pantalla 11)
router.get('/quotes', adminController.listQuotes);
router.get('/quotes/:id', adminController.getQuote);
router.post(
  '/quotes/:id/draft',
  csrfProtection,
  validateBody(quoteCalcSchema),
  adminController.saveQuoteDraft
);
router.post(
  '/quotes/:id/send',
  csrfProtection,
  validateBody(quoteCalcSchema),
  adminController.sendQuote
);
router.post(
  '/quotes/:id/new-version',
  csrfProtection,
  adminController.newQuoteVersion
);
router.post(
  '/quotes/:id/reject',
  csrfProtection,
  validateBody(rejectReasonSchema),
  adminController.rejectQuote
);

// Catálogo e Inventario / Kardex (Pantalla 12)
router.get('/supplies', adminController.listSupplies);
router.post(
  '/supplies',
  csrfProtection,
  validateBody(createSupplySchema),
  adminController.createSupply
);
router.patch('/supplies/:id', csrfProtection, adminController.updateSupply);

router.post(
  '/products',
  csrfProtection,
  validateBody(createProductSchema),
  adminController.createProduct
);
router.patch(
  '/products/:id/publish',
  csrfProtection,
  validateBody(togglePublishSchema),
  adminController.toggleProductPublish
);

router.get('/inventory/movements', adminController.listKardex);
router.post(
  '/inventory/movements',
  csrfProtection,
  validateBody(movementSchema),
  adminController.recordMovement
);

// Hacienda CR (tasa y contribuyentes)
router.post(
  '/hacienda/exchange-rate',
  csrfProtection,
  adminController.refreshExchangeRate
);
router.get('/hacienda/taxpayer/:cedula', adminController.lookupTaxpayer);

module.exports = router;
