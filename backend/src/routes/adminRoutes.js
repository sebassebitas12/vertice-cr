const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const adminController = require('../controllers/adminController');
const { ALL_ALLOWED_POLYMERS, FDM_POLYMERS } = require('../constants/polymers');
const { MAX_QUOTE_PREVIEW_BYTES } = require('../utils/quotePreviewGlb');
const quotePreviewUpload = multer({ storage: multer.memoryStorage(), limits: { files: 1, fileSize: MAX_QUOTE_PREVIEW_BYTES } });

const invoiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});
const {
  authenticate,
  requierePermiso,
} = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { aiAdvisorRateLimiter, campaignImageRateLimiter } = require('../middlewares/rateLimiters');
const {
  validateBody,
  validateUuidParam,
} = require('../middlewares/validateMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

const ALLOWED_PRODUCT_CATEGORIES = [
  'Escritorio y Setup',
  'Hogar y Decoración',
  'Coleccionables y Gaming',
  'Organización y Taller',
  'Electrónica y Makers',
  'Ciclismo, Auto y Acción',
  'Accesorios y Llaveros',
  'Repuestos Técnicos',
];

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
    .enum(ALL_ALLOWED_POLYMERS)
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
  manualTotalCrc: z.coerce.number().min(500).max(50000000).optional().nullable(),
  clientNote: z.string().max(1000).optional(),
});

const quoteModelPreviewSchema = z.object({
  sourceAttachmentId: z.string().uuid(),
  provider: z.enum(['hunyuan3d_turbo', 'hunyuan3d', 'hunyuan3d_21', 'trellis', 'trellis2']),
  detail: z.enum(['fast', 'detailed']).optional(),
  customerAuthorizationConfirmed: z.literal(true),
});

const quoteModelChatSchema = z.object({
  message: z.string().trim().min(2).max(500),
  conversation: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(800),
  })).max(8).optional(),
});

const quoteAiChatSchema = z.object({
  message: z.string().trim().min(2).max(600),
  currentForm: z.object({
    polymer: z.enum(ALL_ALLOWED_POLYMERS).optional(),
    supplyId: z.string().uuid().nullable().optional(),
    quantity: z.coerce.number().int().min(1).max(99).optional(),
    weightGrams: z.coerce.number().min(0).max(5000).optional(),
    printHours: z.coerce.number().min(0).max(200).optional(),
    wastePct: z.coerce.number().min(0).max(100).optional(),
    cadFixedCrc: z.coerce.number().min(0).max(500000).optional(),
    marginPct: z.coerce.number().min(0).max(500).optional(),
    validityDays: z.coerce.number().int().min(1).max(30).optional(),
    manualTotalCrc: z.union([z.null(), z.coerce.number().min(0).max(50000000)]).optional(),
    clientNote: z.string().max(1000).optional(),
  }).optional().default({}),
  conversation: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(1000),
  })).max(8).optional().default([]),
  modelMetrics: z.object({
    widthMm: z.coerce.number().min(0).max(5000).optional(),
    depthMm: z.coerce.number().min(0).max(5000).optional(),
    heightMm: z.coerce.number().min(0).max(5000).optional(),
    volumeCm3: z.coerce.number().min(0).max(500000).optional(),
    faceCount: z.coerce.number().int().min(0).max(50000000).optional(),
  }).nullable().optional(),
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
  imageUrl: z.string().trim().max(500).optional().nullable(),
  usageScope: z.enum(['VENTA_Y_TALLER', 'SOLO_TALLER']).optional(),
});

const updateSupplySchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    supplyType: z.enum(['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO']).optional(),
    polymer: z.string().trim().max(30).optional().nullable(),
    diameterMm: z.coerce.number().positive().optional().nullable(),
    costCrc: z.coerce.number().min(0).optional(),
    priceCrc: z.coerce.number().min(0).optional(),
    minStock: z.coerce.number().int().min(0).optional(),
    colorName: z.string().trim().max(60).optional().nullable(),
    imageUrl: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().optional(),
    usageScope: z.enum(['VENTA_Y_TALLER', 'SOLO_TALLER']).optional(),
    stockQty: z.any().optional(),
    stock_qty: z.any().optional(),
  });

const createProductSchema = z.object({
  slug: z.string().trim().min(2).max(120),
  sku: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(2).max(140),
  description: z.string().max(2000).optional(),
  category: z.enum(ALLOWED_PRODUCT_CATEGORIES),
  defaultPolymer: z.enum(ALL_ALLOWED_POLYMERS),
  basePriceCrc: z.coerce.number().min(0),
  unitCostCrc: z.coerce.number().min(0).optional(),
  estHours: z.coerce.number().positive(),
  stockMode: z.enum(['ON_DEMAND', 'STOCK']).optional(),
  stockQty: z.coerce.number().int().min(0).optional(),
  imageUrl: z.string().trim().max(500).optional().nullable(),
  galleryUrls: z.array(z.string().trim().max(500)).max(8).optional(),
  isFeatured: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

const aiProductDraftSchema = z.object({
  name: z.string().trim().max(140).optional().default(''),
  notes: z.string().trim().max(500).optional().default(''),
  instruction: z.string().trim().max(600).optional().default(''),
  imageUrl: z.string().trim().max(500).optional().default(''),
  galleryUrls: z.array(z.string().trim().max(500)).max(5).optional().default([]),
  imageBase64: z.string().max(6000000).optional().default(''),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  imagesBase64: z
    .array(
      z.object({
        base64: z.string().max(4000000),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
      })
    )
    .max(5)
    .optional()
    .default([]),
  currentForm: z.object({
    name: z.string().max(140).optional(),
    sku: z.string().max(40).optional(),
    description: z.string().max(1000).optional(),
    category: z.string().max(80).optional(),
    defaultPolymer: z.string().max(30).optional(),
    estHours: z.coerce.number().optional(),
    unitCostCrc: z.coerce.number().optional(),
    basePriceCrc: z.coerce.number().optional(),
  }).optional().default({}),
});

const aiSupplyDraftSchema = z.object({
  name: z.string().trim().max(140).optional().default(''),
  instruction: z.string().trim().max(600).optional().default(''),
  imageUrl: z.string().trim().max(500).optional().default(''),
  imageBase64: z.string().max(6000000).optional().default(''),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  forEdit: z.boolean().optional().default(false),
  currentForm: z.object({
    name: z.string().max(140).optional(),
    sku: z.string().max(40).optional(),
    supplyType: z.string().max(30).optional(),
    polymer: z.string().max(30).nullable().optional(),
    colorName: z.string().max(60).nullable().optional(),
    costCrc: z.coerce.number().optional(),
    priceCrc: z.coerce.number().optional(),
    stockQty: z.coerce.number().optional(),
    minStock: z.coerce.number().optional(),
  }).optional().default({}),
});

const dashboardCopilotSchema = z.object({
  question: z.string().trim().max(500).optional().default(''),
});

const campaignAiDraftSchema = z.object({
  message: z.string().trim().min(2).max(600),
  currentForm: z.object({
    name: z.string().max(120).optional(),
    destinationPath: z.string().max(80).optional(),
    objective: z.string().max(80).optional(),
    budgetCrc: z.coerce.number().optional(),
    couponCode: z.string().max(32).nullable().optional(),
    discountPct: z.coerce.number().optional(),
    maxUses: z.union([z.null(), z.coerce.number()]).optional(),
  }).optional().default({}),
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
  conversation: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(1000),
      })
    )
    .max(10)
    .optional()
    .default([]),
});

const polymerRateSchema = z.object({
  polymer: z.enum(ALL_ALLOWED_POLYMERS),
  newRateCrcG: z.coerce.number().positive().max(500),
});

const weeklyReportSchema = z.object({
  enabled: z.boolean(),
});

const createCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120),
  destinationPath: z.string().trim().max(160).optional().default('/'),
  targetType: z.enum(['PRODUCT_3D', 'SUPPLY', 'GENERAL']).optional().default('GENERAL'),
  objective: z.string().trim().min(2).max(160).optional().default('Ventas en tienda web'),
  budgetCrc: z.coerce.number().min(0).optional().default(0),
  couponCode: z.string().trim().max(32).optional().nullable(),
  discountPct: z.coerce.number().min(0).max(80).optional().default(0),
  maxUses: z.coerce.number().int().min(1).optional().nullable(),
});

const campaignBriefSchema = z.object({
  audience: z.string().trim().max(140).optional().default(''),
  message: z.string().trim().max(450).optional().default(''),
});

const campaignImageSchema = campaignBriefSchema.extend({
  aspectRatio: z.enum(['1:1', '4:5', '9:16']),
  style: z.enum(['workshop', 'closeup', 'context']),
  destinationPath: z.enum(['/tienda', '/cotizar']).optional(),
  references: z.array(z.object({
    kind: z.enum(['product', 'supply']),
    itemId: z.string().uuid(),
    photoIndex: z.number().int().min(0).max(99),
  })).min(1).max(3),
});

const campaignImageActionSchema = z.object({ action: z.enum(['select', 'discard']) });

const campaignStatusSchema = z.object({
  status: z.enum(['BORRADOR', 'ACTIVA', 'PAUSADA', 'FINALIZADA']),
});

const testWebhookSchema = z.object({
  workflowCode: z.enum(['WF-01', 'WF-02', 'WF-03']),
  eventName: z.string().trim().min(2).max(80).optional(),
  payload: z.record(z.string(), z.any()).optional(),
});

const pauseAiSchema = z.object({
  paused: z.boolean(),
});

const securityAlertsSchema = z.object({
  enabled: z.boolean(),
});

const danteChatSchema = z.object({
  question: z.string().trim().min(2).max(400),
});

const updateSettingsSchema = z.object({
  shippingGamCrc: z.coerce.number().min(0).max(100000).optional(),
  shippingOutsideGamCrc: z.coerce.number().min(0).max(100000).optional(),
  machineRateCrcHour: z.coerce.number().positive().max(100000).optional(),
  defaultMarginPct: z.coerce.number().min(0).max(500).optional(),
  defaultWastePct: z.coerce.number().min(0).max(100).optional(),
  quoteValidityDays: z.coerce.number().int().min(1).max(60).optional(),
  minOrderCrc: z.coerce.number().min(0).max(1000000).optional(),
  workshopHours: z.string().trim().min(2).max(160).optional(),
  sinpePhone: z.string().trim().regex(/^[0-9]{8}$/, 'El teléfono SINPE debe tener 8 dígitos').optional(),
  sinpeHolder: z.string().trim().min(2).max(120).optional(),
  aiMonthlyBudgetUsd: z.coerce.number().min(0).max(1000).optional(),
  polymerRatesCrc: z
    .record(
      z.enum(ALL_ALLOWED_POLYMERS),
      z.coerce.number().positive().max(1000)
    )
    .optional(),
});

const updateNotificationsSchema = z.object({
  notifyWeeklyReport: z.boolean().optional(),
  notifySecurityAlerts: z.boolean().optional(),
  notifyLowStock: z.boolean().optional(),
});

const newSupplyDraftSchema = z
  .object({
    name: z.string().trim().min(2).max(140).optional(),
    sku: z.string().trim().min(2).max(40).optional(),
    supplyType: z.enum(['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO']).optional(),
    polymer: z.union([z.enum(FDM_POLYMERS), z.null()]).optional(),
    colorName: z.union([z.string().trim().max(60), z.null()]).optional(),
    priceCrc: z.coerce.number().min(0).max(10000000).optional(),
    minStock: z.coerce.number().int().min(0).max(500).optional(),
    usageScope: z.enum(['VENTA_Y_TALLER', 'SOLO_TALLER']).optional(),
    imageUrl: z.union([z.string().trim().max(500), z.null()]).optional(),
  })
  .optional()
  .nullable();

const supplierInvoiceLineItemSchema = z.object({
  index: z.number().int().min(0).optional(),
  sku: z.string().trim().max(40).optional(),
  description: z.string().trim().min(1).max(160).optional(),
  qty: z.coerce.number().int().min(1).max(100000).optional(),
  unitCostCrc: z.coerce.number().min(0).max(100000000).optional(),
  action: z.enum(['LINK_SUPPLY', 'CREATE_SUPPLY', 'EXPENSE_ONLY']).optional(),
  supplyId: z.string().uuid().optional().nullable(),
  newSupplyDraft: newSupplyDraftSchema,
});

const deleteSupplierSchema = z.object({
  supplierName: z.string().trim().min(1).max(140),
  supplierTaxId: z.string().trim().max(40).optional().nullable(),
});

const confirmSupplierInvoiceSchema = z.object({
  items: z.array(supplierInvoiceLineItemSchema).optional(),
});

const saveSupplierInvoiceDraftSchema = z.object({
  supplierName: z.string().trim().min(2).max(140).optional(),
  supplierTaxId: z.string().trim().max(30).optional().nullable(),
  items: z.array(supplierInvoiceLineItemSchema).optional(),
});

const supplierInvoiceAiAssistSchema = z.object({
  instruction: z.string().trim().max(600).optional().default(''),
  items: z.array(supplierInvoiceLineItemSchema).optional().default([]),
});

const inviteTeamSchema = z.object({
  email: z.string().trim().email().max(160),
  roleCode: z.enum(['taller', 'admin', 'auditor']),
});

router.use(authenticate);
const legal = require('../controllers/legalController');
router.get('/claims', requierePermiso(['admin']), legal.inbox);
router.post('/claims/:id/answer', requierePermiso(['admin']), csrfProtection, validateUuidParam('id'),
  validateBody(z.object({ response: z.string().trim().min(10).max(1500) })), legal.answer);

// Rutas de lectura accesibles a admin y auditor (Pantallas 16 y 18)
router.get(
  '/ai/overview',
  requierePermiso(['admin', 'auditor']),
  adminController.getAiSecurityOverview
);
router.post(
  '/ai/dante-chat',
  aiAdvisorRateLimiter,
  csrfProtection,
  requierePermiso(['admin', 'auditor']),
  moderationGuard(['question']),
  validateBody(danteChatSchema),
  adminController.askDanteChat
);
router.get(
  '/audit',
  requierePermiso(['admin', 'auditor']),
  adminController.listAuditLogs
);
router.get(
  '/audit/export.csv',
  requierePermiso(['admin', 'auditor']),
  adminController.exportAuditCsv
);

router.use(requierePermiso(['taller', 'admin']));

// Controles exclusivos de admin para Pantallas 16 y 17
router.post(
  '/ai/pause-all',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(pauseAiSchema),
  adminController.pauseAllCommercialAi
);
router.patch(
  '/settings/security-alerts',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(securityAlertsSchema),
  adminController.toggleSecurityAlerts
);
router.get(
  '/settings',
  requierePermiso(['admin']),
  adminController.getAdminSettings
);
router.patch(
  '/settings',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(updateSettingsSchema),
  adminController.updateAdminSettings
);
router.patch(
  '/settings/notifications',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(updateNotificationsSchema),
  adminController.updateAdminNotifications
);
router.post(
  '/team/invite',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(inviteTeamSchema),
  adminController.inviteTeamMember
);

// Dashboard y Pedidos (Pantalla 10)
router.get('/dashboard/summary', adminController.getDashboardSummary);
router.post(
  '/dashboard/ai-copilot',
  aiAdvisorRateLimiter,
  csrfProtection,
  moderationGuard(['question']),
  validateBody(dashboardCopilotSchema),
  adminController.askDashboardCopilot
);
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
router.put(
  '/quotes/:id/preview-3d',
  csrfProtection,
  validateUuidParam('id'),
  quotePreviewUpload.single('file'),
  adminController.saveQuotePreview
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
  '/quotes/:id/resend-email',
  csrfProtection,
  validateUuidParam('id'),
  adminController.resendQuoteEmail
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
router.post(
  '/quotes/:id/ai-chat',
  aiAdvisorRateLimiter,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(quoteAiChatSchema),
  adminController.chatQuoteCalculatorWithAi
);

// Catálogo e Inventario / Kardex (Pantalla 12)
router.post(
  '/quotes/:id/3d-preview',
  aiAdvisorRateLimiter,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(quoteModelPreviewSchema),
  legal.photoPermission,
  adminController.generateQuoteModelPreview
);
router.post(
  '/quotes/:id/3d-assistant',
  aiAdvisorRateLimiter,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(quoteModelChatSchema),
  adminController.askQuoteModelAssistant
);

router.get('/supplies', adminController.listSupplies);
router.post(
  '/supplies/ai-draft',
  aiAdvisorRateLimiter,
  csrfProtection,
  validateBody(aiSupplyDraftSchema),
  adminController.generateSupplyAiDraft
);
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
  '/catalog/upload-image',
  csrfProtection,
  invoiceUpload.single('file'),
  adminController.uploadCatalogImage
);
router.post(
  '/products/ai-draft',
  csrfProtection,
  validateBody(aiProductDraftSchema),
  adminController.generateProductAiDraft
);
router.post(
  '/products',
  csrfProtection,
  moderationGuard(['name', 'description']),
  validateBody(createProductSchema),
  adminController.createProduct
);
router.patch(
  '/products/:id',
  csrfProtection,
  validateUuidParam('id'),
  moderationGuard(['name', 'description']),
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

// Webhooks n8n (WF-01, WF-02, WF-03) — solo admin
router.get('/webhooks', requierePermiso(['admin']), adminController.listWebhookLogs);
router.post(
  '/webhooks/:id/retry',
  csrfProtection,
  requierePermiso(['admin']),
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

// Pantalla 13 · Proveedores y Facturas (taller y admin)
router.get('/supplier-invoices', adminController.listSupplierInvoices);
router.post(
  '/supplier-invoices/extract',
  csrfProtection,
  invoiceUpload.single('file'),
  adminController.extractSupplierInvoice
);
router.patch(
  '/supplier-invoices/:id',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(saveSupplierInvoiceDraftSchema),
  adminController.saveSupplierInvoiceDraft
);
router.post(
  '/supplier-invoices/:id/ai-assist',
  aiAdvisorRateLimiter,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(supplierInvoiceAiAssistSchema),
  adminController.assistSupplierInvoiceWithAi
);
router.post(
  '/supplier-invoices/:id/confirm',
  csrfProtection,
  validateUuidParam('id'),
  validateBody(confirmSupplierInvoiceSchema),
  adminController.confirmSupplierInvoice
);
router.post(
  '/supplier-invoices/:id/discard',
  csrfProtection,
  validateUuidParam('id'),
  adminController.discardSupplierInvoice
);
router.delete(
  '/supplier-invoices/supplier',
  csrfProtection,
  validateBody(deleteSupplierSchema),
  adminController.deleteSupplier
);
router.get(
  '/supplier-invoices/:id/file',
  validateUuidParam('id'),
  adminController.downloadSupplierInvoiceFile
);

// Pantalla 14 · Costos y Reportes (Solo admin)
router.get(
  '/reports/financial',
  requierePermiso(['admin']),
  adminController.getFinancialReport
);
router.get(
  '/reports/financial/export.csv',
  requierePermiso(['admin']),
  adminController.exportFinancialCsv
);
router.post(
  '/reports/ai-brief',
  csrfProtection,
  requierePermiso(['admin']),
  adminController.runValeriaReportBrief
);
router.patch(
  '/settings/polymer-rates',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(polymerRateSchema),
  adminController.updatePolymerRate
);
router.patch(
  '/settings/weekly-report',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(weeklyReportSchema),
  adminController.toggleWeeklyReport
);

// Pantalla 15 · Campañas y Meta Ads (Solo admin)
router.get('/campaigns', requierePermiso(['admin']), adminController.listCampaigns);
router.post(
  '/campaigns/ai-draft',
  aiAdvisorRateLimiter,
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(campaignAiDraftSchema),
  adminController.draftCampaignWithLucas
);
router.post(
  '/campaigns',
  csrfProtection,
  requierePermiso(['admin']),
  validateBody(createCampaignSchema),
  adminController.createCampaign
);
router.post(
  '/campaigns/:id/ai-kit',
  csrfProtection,
  requierePermiso(['admin']),
  validateUuidParam('id'),
  validateBody(campaignBriefSchema),
  adminController.regenerateCampaignCopy
);
router.post(
  '/campaigns/:id/images',
  csrfProtection,
  requierePermiso(['admin']),
  validateUuidParam('id'),
  campaignImageRateLimiter,
  validateBody(campaignImageSchema),
  adminController.generateCampaignImage
);
router.get(
  '/campaigns/:id/images/:imageId',
  requierePermiso(['admin']),
  validateUuidParam('id'),
  validateUuidParam('imageId'),
  adminController.getCampaignImage
);
router.get(
  '/campaigns/:id/images/:imageId/references/:referenceIndex',
  requierePermiso(['admin']),
  validateUuidParam('id'),
  validateUuidParam('imageId'),
  adminController.getCampaignImageReference
);
router.patch(
  '/campaigns/:id/images/:imageId',
  csrfProtection,
  requierePermiso(['admin']),
  validateUuidParam('id'),
  validateUuidParam('imageId'),
  validateBody(campaignImageActionSchema),
  adminController.changeCampaignImage
);
router.patch(
  '/campaigns/:id/status',
  csrfProtection,
  requierePermiso(['admin']),
  validateUuidParam('id'),
  validateBody(campaignStatusSchema),
  adminController.updateCampaignStatus
);

// Hacienda CR (tasa y contribuyentes)
router.post(
  '/hacienda/exchange-rate',
  csrfProtection,
  adminController.refreshExchangeRate
);
router.get('/hacienda/taxpayer/:cedula', adminController.lookupTaxpayer);

module.exports = router;
