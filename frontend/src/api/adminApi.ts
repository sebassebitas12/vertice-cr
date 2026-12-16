import { apiRequest } from './client';
import type { FdmPolymer } from '../constants/polymers';

export const SINPE_REJECTION_REASONS = [
  'Comprobante ilegible',
  'Monto no coincide',
  'Comprobante duplicado',
  'No reflejado en SINPE',
  'Cuenta destino incorrecta',
] as const;

export const QUOTE_REJECTION_REASONS = [
  'La pieza no cabe en nuestras impresoras',
  'Necesitamos fotos más claras o medidas',
  'No podemos imprimir esta pieza con el acabado o la precisión que requiere',
  'El artículo no forma parte de los servicios del taller',
  'La pieza requiere un diseño que el taller no puede ofrecer',
  'No podemos garantizar la seguridad para el uso indicado',
] as const;

export const KARDEX_REASONS = [
  { value: 'SUPPLIER_RESTOCK', label: 'Reposición de proveedor (+)', sign: 1 },
  { value: 'PRODUCTION_CONSUMPTION', label: 'Consumo de producción (-)', sign: -1 },
  { value: 'DAMAGED_SPOILED', label: 'Merma o bobina dañada (-)', sign: -1 },
  { value: 'CUSTOMER_RETURN', label: 'Devolución de cliente (+)', sign: 1 },
  { value: 'PHYSICAL_COUNT', label: 'Ajuste por conteo físico (+/-)', sign: 0 },
  { value: 'INTERNAL_CALIBRATION', label: 'Calibración interna (-)', sign: -1 },
] as const;

export type KardexReasonCode = (typeof KARDEX_REASONS)[number]['value'];

export const ORDER_NEXT_TRANSITIONS: Record<string, string[]> = {
  PENDIENTE_PAGO: ['CANCELADO'],
  PAGADO: ['EN_PRODUCCION', 'CANCELADO'],
  EN_PRODUCCION: ['LISTO', 'CANCELADO'],
  LISTO: ['ENVIADO', 'ENTREGADO'],
  ENVIADO: ['ENTREGADO'],
  ENTREGADO: [],
  CANCELADO: [],
};

export interface DashboardSummary {
  range: string;
  kpis: {
    salesCrc: number;
    paidOrdersCount: number;
    sinpePendingCount: number;
    shopSinpePendingCount: number;
    quoteSinpePendingCount: number;
    sinpePendingTotalCrc?: number;
    quotesPendingCount: number;
    lowStockCount: number;
  };
  lowStockAlerts: Array<{
    id: string;
    sku: string;
    name: string;
    stockQty: number;
    minStock: number;
  }>;
  productionQueueCount: number;
  readyDeliveriesCount: number;
  productionBreakdown: {
    paid: number;
    printing: number;
    ready: number;
  };
  todayDeliveries: {
    pickup: number;
    correos: number;
  };
  buyerSummary?: {
    narrative: string;
    aiUsage: AiUsageInfo;
    uniqueBuyersCount: number;
    quotesRequestedCount: number;
    customQuotesOrdersCount: number;
    sinpeCount: number;
    paypalCount: number;
    correosCount: number;
    pickupCount: number;
    topItems: Array<{ label: string; qty: number; totalCrc: number }>;
  };
}

export interface AdminOrderPayment {
  id: string;
  method: string;
  externalRef: string | null;
  amountCrc: number;
  amountUsd: number;
  hasProof: boolean;
  status: string;
  rejectionReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface AdminOrderItem {
  id: string;
  itemKind: string;
  itemLabel: string;
  imageUrl?: string | null;
  qty: number;
  unitPriceCrc: number;
}

export interface AdminOrderQuoteAttachment {
  id: string;
  requestId: string;
  quoteCode: string;
  fileName: string;
  fileKind: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AdminOrder {
  id: string;
  orderCode: string;
  userId: string;
  customer?: {
    id: string;
    fullName: string;
    email: string;
    phoneCr: string | null;
  };
  quoteId?: string | null;
  quoteCode?: string | null;
  quoteDescription?: string | null;
  quoteAttachments?: AdminOrderQuoteAttachment[];
  deliveryMethod: string;
  shippingAddress: Record<string, string | undefined>;
  trackingCode: string | null;
  couponCode: string | null;
  subtotalCrc: number;
  discountCrc: number;
  taxIvaCrc: number;
  shippingCrc: number;
  totalCrc: number;
  totalUsd: number;
  status: string;
  items: AdminOrderItem[];
  payments: AdminOrderPayment[];
  latestPayment: AdminOrderPayment | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminQuoteVersion {
  id: string;
  versionNum: number;
  supplyId: string | null;
  quantity: number;
  materialCostCrc: number;
  laborCostCrc: number;
  taxIvaCrc: number;
  netProfitCrc?: number;
  totalCrc: number;
  rateUsed: number;
  calcParams: Record<string, unknown>;
  clientNote: string;
  status: string;
  validUntil: string | null;
  createdAt: string;
}

export interface AdminQuoteAttachment {
  id: string;
  fileKind: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
  parsedMeta: Record<string, unknown>;
  createdAt: string;
}

export interface AdminQuoteRequest {
  id: string;
  code: string;
  userId: string;
  customer?: {
    id: string;
    fullName: string;
    email: string;
    phoneCr: string | null;
  };
  description: string;
  desiredPolymer: string | null;
  quantity: number;
  dimensionsCm: Record<string, number | string | undefined>;
  rejectionReason: string | null;
  status: string;
  attachments: AdminQuoteAttachment[];
  preview3d?: AdminQuoteAttachment | null;
  quotes: AdminQuoteVersion[];
  latestQuote: AdminQuoteVersion | null;
  fulfillmentStatus?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteCalcPayload {
  polymer?: FdmPolymer | 'RESINA';
  supplyId?: string | null;
  quantity?: number;
  weightGrams: number;
  polymerRateCrcG?: number;
  wastePct?: number;
  printHours: number;
  machineRateCrcHour?: number;
  cadFixedCrc?: number;
  marginPct?: number;
  validityDays?: number;
  manualTotalCrc?: number | null;
  clientNote?: string;
}

export type SupplyUsageScope = 'VENTA_Y_TALLER' | 'SOLO_TALLER';

export interface AdminSupply {
  id: string;
  sku: string;
  name: string;
  supplyType: string;
  polymer: string | null;
  colorName: string | null;
  diameterMm: number | null;
  costCrc: number;
  priceCrc: number;
  stockQty: number;
  minStock: number;
  imageUrl?: string | null;
  isActive: boolean;
  usageScope?: SupplyUsageScope;
}

export interface AdminSuppliesResponse {
  summary: {
    totalSkus: number;
    archivedSkus?: number;
    lowOrCriticalCount: number;
    investedTotalCrc: number;
  };
  items: AdminSupply[];
}

export interface AdminProduct {
  id: string;
  slug: string;
  sku: string | null;
  name: string;
  description?: string | null;
  category: string;
  defaultPolymer: string;
  basePriceCrc: number;
  unitCostCrc?: number;
  estHours: number;
  stockMode: string;
  stockQty: number;
  imageUrl?: string | null;
  galleryUrls?: string[];
  isFeatured: boolean;
  isPublished: boolean;
}

export interface KardexMovement {
  id: string;
  supplyId: string;
  sku: string | null;
  supplyName: string | null;
  supplyImageUrl?: string | null;
  movementType: string;
  reasonCode: string;
  qtyDelta: number;
  referenceType: string | null;
  actorName: string;
  notes: string | null;
  createdAt: string;
}

export function fetchDashboardSummary(range: '1d' | '7d' | '30d' = '7d') {
  return apiRequest<DashboardSummary>(`/admin/dashboard/summary?range=${range}`);
}

export interface DashboardPriorityAction {
  id: string;
  urgency: 'alta' | 'media' | 'baja';
  badge: string;
  title: string;
  detail: string;
  ctaLabel: string;
  actionType: 'OPEN_ORDER' | 'FILTER_STAGE' | 'NAVIGATE';
  orderId?: string;
  stage?: 'sinpe' | 'production' | 'ready' | 'all';
  href?: string;
}

export interface DashboardCopilotResponse {
  agentCode: string;
  agentName: string;
  usedLlm: boolean;
  reply: string;
  priorityActions: DashboardPriorityAction[];
  uiAction?: {
    type: 'OPEN_ORDER' | 'FILTER_STAGE' | 'NAVIGATE';
    orderId?: string;
    stage?: 'sinpe' | 'production' | 'ready' | 'all';
    href?: string;
  } | null;
  aiUsage?: AiUsageInfo;
}

export function askDashboardCopilot(question = '') {
  return apiRequest<DashboardCopilotResponse>('/admin/dashboard/ai-copilot', {
    method: 'POST',
    timeoutMs: 25000,
    body: JSON.stringify({ question }),
  });
}

export function fetchAdminOrders(params?: { stage?: string; status?: string; q?: string; origin?: 'shop'; quoteRequestId?: string }) {
  const sp = new URLSearchParams();
  if (params?.stage) sp.set('stage', params.stage);
  if (params?.origin) sp.set('origin', params.origin);
  if (params?.quoteRequestId) sp.set('quoteRequestId', params.quoteRequestId);
  if (params?.status) sp.set('status', params.status);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  return apiRequest<{ items: AdminOrder[] }>(`/admin/orders${qs ? `?${qs}` : ''}`);
}

export function advanceAdminOrderStatus(
  orderId: string,
  payload: { nextStatus: string; trackingCode?: string | null }
) {
  return apiRequest<{ order: AdminOrder }>(`/admin/orders/${orderId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function verifySinpePayment(paymentId: string) {
  return apiRequest<{ order: AdminOrder }>(`/admin/payments/${paymentId}/verify`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function rejectSinpePayment(paymentId: string, reason: string) {
  return apiRequest<{ ok: boolean; status: string; rejectionReason: string }>(
    `/admin/payments/${paymentId}/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
}

export function getAdminOrderInvoicePdfUrl(orderId: string) {
  return `/api/v1/admin/orders/${orderId}/invoice.pdf`;
}

export function getAdminPaymentProofUrl(paymentId: string) {
  return `/api/v1/admin/payments/${paymentId}/proof`;
}

export interface QuoteWorkshopRates {
  machineRateCrcHour: number;
  defaultMarginPct: number;
  defaultWastePct: number;
  quoteValidityDays: number;
  polymerRatesCrc: Record<string, number>;
  exchangeRateSell?: number | null;
}

export const QUOTE_QUEUE_FILTERS = [
  ["all", "Todas"],
  ["pending", "Pendientes"],
  ["received", "Recibidas"],
  ["review", "En revisión"],
  ["sent", "Presupuesto publicado"],
  ["accepted", "Aceptadas"],
  ["pending-payment", "Pago pendiente"],
  ["paid", "Pagadas"],
  ["production", "En producción"],
  ["ready", "Listas"],
  ["shipped", "Enviadas"],
  ["delivered", "Entregadas"],
  ["rejected", "Rechazadas por el taller"],
  ["customer-cancelled", "Canceladas por el cliente"],
  ["order-cancelled", "Trabajo cancelado"]
] as const;

export type QuoteQueueTab = (typeof QUOTE_QUEUE_FILTERS)[number][0];

export function fetchAdminQuotes(params?: { tab?: QuoteQueueTab; q?: string }) {
  const sp = new URLSearchParams();
  if (params?.tab) sp.set('tab', params.tab);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  return apiRequest<{ items: AdminQuoteRequest[]; workshopRates?: QuoteWorkshopRates | null }>(
    `/admin/quotes${qs ? `?${qs}` : ''}`
  );
}

export function saveAdminQuoteDraft(requestId: string, payload: QuoteCalcPayload) {
  return apiRequest<{ quote: AdminQuoteVersion }>(`/admin/quotes/${requestId}/draft`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function sendAdminQuote(requestId: string, payload: QuoteCalcPayload) {
  return apiRequest<{ quote: AdminQuoteVersion; notification: { sent: boolean } }>(`/admin/quotes/${requestId}/send`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resendAdminQuoteEmail(requestId: string) {
  return apiRequest<{ notification: { sent: boolean } }>(`/admin/quotes/${requestId}/resend-email`, {
    method: 'POST',
  });
}

export function createAdminQuoteNewVersion(requestId: string) {
  return apiRequest<{ quote: AdminQuoteVersion }>(`/admin/quotes/${requestId}/new-version`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function rejectAdminQuote(requestId: string, reason: string) {
  return apiRequest<{ ok: boolean; status: string; notification: { sent: boolean } }>(`/admin/quotes/${requestId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function uploadAdminQuotePreview(requestId: string, file: File) {
  const body = new FormData();
  body.set('file', file);
  return apiRequest<{ preview3d: AdminQuoteAttachment }>('/admin/quotes/' + encodeURIComponent(requestId) + '/preview-3d', {
    method: 'PUT',
    body,
  });
}

export function getAdminQuoteAttachmentUrl(requestId: string, attachmentId: string) {
  return `/api/v1/admin/quotes/${requestId}/attachments/${attachmentId}`;
}

export type QuoteModelProvider = 'hunyuan3d_turbo' | 'hunyuan3d' | 'hunyuan3d_21' | 'trellis';
export type QuoteModelDetail = 'fast' | 'detailed';
export type QuoteModelPlan = { provider: QuoteModelProvider; detail: QuoteModelDetail };

export interface QuoteModelChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface QuoteModelPreviewResponse {
  attachment: AdminQuoteAttachment & {
    generationUsage: {
      providerModel: string;
      tokensIn: number;
      tokensOut: number;
      totalTokens: number;
      gpuQuotaMaxSeconds: number;
      textured?: boolean;
      fallbackToWhiteMesh?: boolean;
    };
  };
}

export function generateAdminQuoteModelPreview(
  requestId: string,
  payload: {
    sourceAttachmentId: string;
    provider: QuoteModelProvider;
    detail?: QuoteModelDetail;
    customerAuthorizationConfirmed: true;
  }
) {
  return apiRequest<QuoteModelPreviewResponse>(`/admin/quotes/${requestId}/3d-preview`, {
    method: 'POST',
    timeoutMs: 540000,
    body: JSON.stringify(payload),
  });
}

export function askAdminQuoteModelAssistant(
  requestId: string,
  payload: { message: string; conversation: QuoteModelChatTurn[] }
) {
  return apiRequest<{ reply: string; generationPlan?: QuoteModelPlan | null; aiUsage?: AiUsageInfo }>(`/admin/quotes/${requestId}/3d-assistant`, {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify(payload),
  });
}

export function fetchAdminSupplies(params?: { stockFilter?: string; q?: string }) {
  const sp = new URLSearchParams();
  if (params?.stockFilter) sp.set('stockFilter', params.stockFilter);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  return apiRequest<AdminSuppliesResponse>(`/admin/supplies${qs ? `?${qs}` : ''}`);
}

export function fetchAdminProducts(q?: string) {
  const sp = new URLSearchParams();
  if (q) sp.set('q', q);
  const qs = sp.toString();
  return apiRequest<{ total: number; items: AdminProduct[] }>(`/admin/products${qs ? `?${qs}` : ''}`);
}

export function toggleAdminProductPublish(productId: string, isPublished: boolean) {
  return apiRequest<{ product: AdminProduct }>(`/admin/products/${productId}/publish`, {
    method: 'PATCH',
    body: JSON.stringify({ isPublished }),
  });
}

export function fetchKardexMovements(limit = 50) {
  return apiRequest<{ items: KardexMovement[] }>(`/admin/inventory/movements?limit=${limit}`);
}

export function recordKardexMovement(payload: {
  supplyId: string;
  reasonCode: KardexReasonCode;
  qtyDelta: number;
  notes?: string;
}) {
  return apiRequest<{ movement: unknown; supply: AdminSupply; lowStockTriggered: boolean }>(
    '/admin/inventory/movements',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function getKardexExportCsvUrl() {
  return '/api/v1/admin/inventory/movements/export.csv';
}

export interface AiUsageInfo {
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  costUsd: number;
  usageAvailable?: boolean;
  costEstimated?: boolean;
}

export interface QuoteAiEstimateResponse {
  agentCode: string;
  agentName: string;
  humanReviewRequired: boolean;
  usedLlm: boolean;
  aiUsage?: AiUsageInfo;
  suggestion: {
    suggestedPolymer: FdmPolymer;
    weightGrams: number;
    printHours: number;
    wastePct: number;
    cadFixedCrc: number;
    marginPct: number;
    validityDays: number;
    rationale: string;
    clientNoteDraft: string;
    suggestedSupplyId: string | null;
    suggestedSupplyName: string | null;
    polymerRateCrcG: number;
    machineRateCrcHour: number;
    previewTotals: {
      realCostCrc: number;
      taxIvaCrc: number;
      totalClientCrc: number;
      netProfitCrc: number;
      refUsd: number;
    };
  };
}

export interface QuoteModelMetricsPayload {
  widthMm?: number;
  depthMm?: number;
  heightMm?: number;
  volumeCm3?: number;
  faceCount?: number;
}

export function estimateAdminQuoteWithAi(
  requestId: string,
  modelMetrics?: QuoteModelMetricsPayload | null
) {
  return apiRequest<QuoteAiEstimateResponse>(`/admin/quotes/${requestId}/ai-estimate`, {
    method: 'POST',
    body: JSON.stringify(modelMetrics ? { modelMetrics } : {}),
  });
}

export interface QuoteFormSnapshot {
  polymer: FdmPolymer;
  supplyId: string | null;
  quantity: number;
  weightGrams: number;
  printHours: number;
  wastePct: number;
  cadFixedCrc: number;
  marginPct: number;
  validityDays: number;
  manualTotalCrc: number | null;
  clientNote: string;
}

export type QuoteFormPatch = Partial<QuoteFormSnapshot>;

export interface QuoteAiChatResponse {
  agentCode: string;
  agentName: string;
  usedLlm: boolean;
  reply: string;
  patch: QuoteFormPatch;
  appliedChanges: Array<{
    field: keyof QuoteFormSnapshot | string;
    label: string;
    value: string;
  }>;
  previewTotals: {
    realCostCrc: number;
    taxIvaCrc: number;
    totalClientCrc: number;
    netProfitCrc: number;
    refUsd: number;
  };
  aiUsage?: AiUsageInfo;
}

export function chatAdminQuoteCalculatorWithAi(
  requestId: string,
  payload: {
    message: string;
    currentForm: QuoteFormSnapshot;
    conversation?: Array<{ role: 'user' | 'assistant'; content: string }>;
    modelMetrics?: QuoteModelMetricsPayload | null;
  }
) {
  return apiRequest<QuoteAiChatResponse>(`/admin/quotes/${requestId}/ai-chat`, {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify(payload),
  });
}

export interface SupplyFormSnapshot {
  name: string;
  sku: string;
  supplyType: 'FILAMENTO' | 'BOQUILLA' | 'CAMA_PEI' | 'ADHESIVO' | 'REPUESTO';
  polymer: FdmPolymer | null;
  colorName: string;
  costCrc: number;
  priceCrc: number;
  stockQty: number;
  minStock: number;
}

export interface BrunoUiAction {
  type:
    | 'ASK_ITEM_KIND'
    | 'OPEN_CREATE_SUPPLY'
    | 'OPEN_CREATE_PRODUCT'
    | 'OPEN_EDIT_SUPPLY'
    | 'OPEN_EDIT_PRODUCT'
    | 'OPEN_KARDEX_ADJUST'
    | 'FILTER_CATALOG';
  tab?: 'supplies' | 'products' | 'kardex' | 'questions';
  targetId?: string;
  stockFilter?: 'all' | 'low' | 'critical' | 'ok' | 'archived' | null;
  polymerChip?: string | null;
  searchQuery?: string | null;
  quickChoices?: Array<{
    label: string;
    actionType: 'OPEN_CREATE_SUPPLY' | 'OPEN_CREATE_PRODUCT';
  }>;
  supplyDraft?: Partial<SupplyFormSnapshot>;
  productDraft?: Partial<ProductFormSnapshot>;
  kardexAdjust?: {
    supplyId: string;
    qtyDelta: number;
    reasonCode: KardexReasonCode;
    notes?: string;
  };
}

export interface InventoryAssistantResponse {
  agentCode: string;
  agentName: string;
  usedLlm: boolean;
  aiUsage?: AiUsageInfo;
  answer: string;
  uiAction?: BrunoUiAction | null;
  metrics: {
    totalUnits: number;
    totalSkus: number;
    lowOrCriticalCount: number;
    investedTotalCrc: number;
    estimatedReorderCrc: number;
    publishedProducts: number;
    totalProducts: number;
  };
  reorderPlan: Array<{
    supplyId: string;
    sku: string;
    name: string;
    polymer: string;
    stockQty: number;
    minStock: number;
    consumed30d: number;
    recommendedOrderQty: number;
    estimatedCostCrc: number;
    urgency: 'CRITICO' | 'BAJO';
  }>;
}

export function askInventoryAssistant(
  question = '',
  conversation: Array<{ role: 'user' | 'assistant'; content: string }> = []
) {
  return apiRequest<InventoryAssistantResponse>('/admin/ai/inventory-assistant', {
    method: 'POST',
    timeoutMs: 25000,
    body: JSON.stringify({ question, conversation }),
  });
}

export function createAdminSupply(payload: {
  sku: string;
  name: string;
  supplyType: 'FILAMENTO' | 'BOQUILLA' | 'CAMA_PEI' | 'ADHESIVO' | 'REPUESTO';
  polymer?: string | null;
  colorName?: string | null;
  diameterMm?: number | null;
  costCrc: number;
  priceCrc: number;
  stockQty?: number;
  minStock?: number;
  imageUrl?: string | null;
  usageScope?: SupplyUsageScope;
}) {
  return apiRequest<{ supply: AdminSupply }>('/admin/supplies', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateAdminSupply(
  supplyId: string,
  payload: {
    name?: string;
    supplyType?: 'FILAMENTO' | 'BOQUILLA' | 'CAMA_PEI' | 'ADHESIVO' | 'REPUESTO';
    polymer?: string | null;
    diameterMm?: number | null;
    costCrc?: number;
    priceCrc?: number;
    minStock?: number;
    colorName?: string | null;
    imageUrl?: string | null;
    isActive?: boolean;
    usageScope?: SupplyUsageScope;
  }
) {
  return apiRequest<{ supply: AdminSupply }>(`/admin/supplies/${supplyId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export const PRODUCT_CATEGORIES = [
  'Escritorio y Setup',
  'Hogar y Decoración',
  'Coleccionables y Gaming',
  'Organización y Taller',
  'Electrónica y Makers',
  'Ciclismo, Auto y Acción',
  'Accesorios y Llaveros',
  'Repuestos Técnicos',
] as const;

export function createAdminProduct(payload: {
  slug: string;
  sku?: string | null;
  name: string;
  description?: string;
  category: string;
  defaultPolymer: FdmPolymer | 'RESINA';
  basePriceCrc: number;
  unitCostCrc?: number;
  estHours: number;
  stockMode?: 'ON_DEMAND' | 'STOCK';
  stockQty?: number;
  imageUrl?: string | null;
  galleryUrls?: string[];
  isFeatured?: boolean;
  isPublished?: boolean;
}) {
  return apiRequest<{ product: AdminProduct }>('/admin/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateAdminProduct(
  productId: string,
  payload: Partial<{
    sku: string | null;
    name: string;
    description: string;
    category: string;
    defaultPolymer: FdmPolymer | 'RESINA';
    basePriceCrc: number;
    unitCostCrc: number;
    estHours: number;
    stockMode: 'ON_DEMAND' | 'STOCK';
    stockQty: number;
    imageUrl: string | null;
    galleryUrls: string[];
    isFeatured: boolean;
    isPublished: boolean;
  }>
) {
  return apiRequest<{ product: AdminProduct }>(`/admin/products/${productId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function uploadAdminCatalogImage(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return apiRequest<{ imageUrl: string }>('/admin/catalog/upload-image', {
    method: 'POST',
    body: fd,
  });
}

export interface ProductFormSnapshot {
  name: string;
  sku: string;
  category: string;
  defaultPolymer: FdmPolymer;
  description: string;
  estHours: number;
  unitCostCrc: number;
  basePriceCrc: number;
}

export function generateAdminSupplyAiDraft(payload: {
  name?: string;
  instruction?: string;
  imageUrl?: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  forEdit?: boolean;
  currentForm?: Partial<SupplyFormSnapshot>;
}) {
  return apiRequest<{
    aiUsage: AiUsageInfo;
    reply: string;
    usedLlm: boolean;
    usedVision: boolean;
    patch: Partial<SupplyFormSnapshot>;
    appliedChanges: Array<{ field: string; label: string; value: string }>;
    draft: SupplyFormSnapshot;
  }>('/admin/supplies/ai-draft', {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify(payload),
  });
}

export function generateAdminProductAiDraft(payload: {
  name?: string;
  notes?: string;
  instruction?: string;
  imageUrl?: string;
  galleryUrls?: string[];
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  imagesBase64?: Array<{ base64: string; mimeType?: 'image/jpeg' | 'image/png' | 'image/webp' }>;
  currentForm?: Partial<ProductFormSnapshot>;
}) {
  return apiRequest<{
    aiUsage: AiUsageInfo;
    reply: string;
    usedLlm: boolean;
    usedVision: boolean;
    patch: Partial<ProductFormSnapshot>;
    appliedChanges: Array<{ field: string; label: string; value: string }>;
    draft: ProductFormSnapshot;
  }>('/admin/products/ai-draft', {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify(payload),
  });
}

export function refreshAdminExchangeRate() {
  return apiRequest<{ sellRate: number; buyRate: number; source: string; fetchedAt: string }>(
    '/admin/hacienda/exchange-rate',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

// Pantalla 13 · Proveedores y Facturas (AG-04 Elena)
export interface SupplierNewSupplyDraft {
  name: string;
  sku: string;
  supplyType: 'FILAMENTO' | 'BOQUILLA' | 'CAMA_PEI' | 'ADHESIVO' | 'REPUESTO';
  polymer: FdmPolymer | null;
  usageScope?: SupplyUsageScope;
  imageUrl?: string | null;
  colorName: string;
  priceCrc: number;
  minStock: number;
}

export interface SupplierInvoiceItem {
  index: number;
  sku: string;
  description: string;
  qty: number;
  unitPriceOrig: number;
  lineTotalOrig: number;
  unitCostCrc: number;
  lineTotalCrc: number;
  action: 'LINK_SUPPLY' | 'CREATE_SUPPLY' | 'EXPENSE_ONLY';
  supplyId: string | null;
  newSupplyDraft?: SupplierNewSupplyDraft | null;
}

export interface SupplierInvoice {
  id: string;
  supplierName: string;
  supplierTaxId: string | null;
  haciendaVerified: boolean;
  invoiceNumber: string | null;
  invoiceDate: string;
  currency: 'CRC' | 'USD';
  exchangeRateUsed: number | null;
  subtotalCrc: number;
  discountCrc: number;
  taxCrc: number;
  totalCrc: number;
  extractedItems: SupplierInvoiceItem[];
  status: 'BORRADOR' | 'VALIDADA' | 'CONTABILIZADA' | 'RECHAZADA';
  fileUrl: string | null;
  aiUsage?: AiUsageInfo | null;
  createdAt: string;
}

export function fetchSupplierInvoices(status?: string) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest<{ items: SupplierInvoice[] }>(`/admin/supplier-invoices${qs}`);
}

export function extractSupplierInvoiceFile(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return apiRequest<{ invoice: SupplierInvoice }>('/admin/supplier-invoices/extract', {
    method: 'POST',
    body: fd,
  });
}

export function createManualSupplierInvoice(payload: {
  supplierName: string;
  supplierTaxId?: string;
  invoiceNumber?: string;
  currency: 'CRC' | 'USD';
  lines: Array<{ sku: string; description: string; qty: number; unitPriceOrig: number }>;
}) {
  return apiRequest<{ invoice: SupplierInvoice }>('/admin/supplier-invoices/extract', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function saveSupplierInvoiceDraft(
  invoiceId: string,
  payload: {
    supplierName?: string;
    supplierTaxId?: string | null;
    items: SupplierInvoiceItem[];
  }
) {
  return apiRequest<{ invoice: SupplierInvoice }>(`/admin/supplier-invoices/${invoiceId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface SupplierInvoiceAiAssistResponse {
  agentCode: string;
  agentName: string;
  usedLlm: boolean;
  reply: string;
  items: SupplierInvoiceItem[];
  changedIndices: number[];
  appliedChanges: Array<{ index: number; label: string; value: string }>;
  warnings: string[];
  summary: {
    linkedCount: number;
    createCount: number;
    expenseCount: number;
    totalUnits: number;
    linesSumCrc: number;
  };
  aiUsage?: AiUsageInfo;
}

export function assistSupplierInvoiceWithElena(
  invoiceId: string,
  payload: { instruction?: string; items?: SupplierInvoiceItem[] }
) {
  return apiRequest<SupplierInvoiceAiAssistResponse>(
    `/admin/supplier-invoices/${invoiceId}/ai-assist`,
    {
      method: 'POST',
      timeoutMs: 30000,
      body: JSON.stringify(payload),
    }
  );
}

export function confirmSupplierInvoice(invoiceId: string, items: SupplierInvoiceItem[]) {
  return apiRequest<{ invoice: SupplierInvoice; unitsAdded: number }>(
    `/admin/supplier-invoices/${invoiceId}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify({ items }),
    }
  );
}

export function discardSupplierInvoice(invoiceId: string) {
  return apiRequest<{ invoice: SupplierInvoice }>(
    `/admin/supplier-invoices/${invoiceId}/discard`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function deleteAdminSupplier(payload: { supplierName: string; supplierTaxId?: string | null }) {
  return apiRequest<{ deletedCount: number; supplierName: string }>(
    '/admin/supplier-invoices/supplier',
    {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }
  );
}

export function getSupplierInvoiceFileUrl(invoiceId: string) {
  return `/api/v1/admin/supplier-invoices/${invoiceId}/file`;
}

// Pantalla 14 · Costos y Reportes (AG-06 Valeria)
export interface FinancialReportResponse {
  range: string;
  category: string;
  kpis: {
    grossCrc: number;
    taxableBaseCrc: number;
    taxIvaCrc: number;
    productionCostCrc: number;
    supplierSpendCrc: number;
    netProfitCrc: number;
    netMarginPct: number;
    paidOrdersCount: number;
  };
  series: Array<{ label: string; baseCrc: number; costCrc: number; profitCrc?: number; marginPct: number }>;
  seriesGranularity?: 'day' | 'week';
  topItems?: Array<{
    label: string;
    kind: string;
    qty: number;
    grossCrc: number;
    baseCrc: number;
    sharePct: number;
  }>;
  categoryBreakdown: Array<{
    key: string;
    label: string;
    grossCrc: number;
    baseCrc: number;
    costCrc: number;
    profitCrc: number;
    marginPct: number;
    sharePct: number;
    ordersCount: number;
  }>;
  gateways: Array<{ method: string; ordersCount: number; totalCrc: number }>;
  exchangeHistory: Array<{
    id: string;
    buyRate: number;
    sellRate: number;
    source: string;
    fetchedAt: string;
  }>;
  polymerRatesCrc: Record<string, number>;
  notifyWeeklyReport: boolean;
}

export interface ValeriaBriefResponse {
  agentCode: string;
  agentName: string;
  aiUsage?: AiUsageInfo;
  summary: string;
  bestCategory: { label: string; marginPct: number; profitCrc: number } | null;
  suggestedRateChange: {
    polymer: string;
    currentCrcG: number;
    suggestedCrcG: number;
    reason: string;
  };
}

export function fetchFinancialReport(range = '30d', category = 'all') {
  return apiRequest<FinancialReportResponse>(
    `/admin/reports/financial?range=${encodeURIComponent(range)}&category=${encodeURIComponent(category)}`
  );
}

export function runValeriaBrief(range = '30d') {
  return apiRequest<ValeriaBriefResponse>('/admin/reports/ai-brief', {
    method: 'POST',
    body: JSON.stringify({ range }),
  });
}

export function applyPolymerRateChange(polymer: string, newRateCrcG: number) {
  return apiRequest<{ polymerRatesCrc: Record<string, number> }>('/admin/settings/polymer-rates', {
    method: 'PATCH',
    body: JSON.stringify({ polymer, newRateCrcG }),
  });
}

export function setWeeklyReportPreference(enabled: boolean) {
  return apiRequest<{ notifyWeeklyReport: boolean }>('/admin/settings/weekly-report', {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export function getFinancialExportCsvUrl(range = '30d', mode: 'summary' | 'iva' = 'summary') {
  return `/api/v1/admin/reports/financial/export.csv?range=${encodeURIComponent(range)}&mode=${mode}`;
}

// Pantalla 15 · Campañas y Meta Ads (AG-07 Lucas)
export interface CampaignBrief {
  audience: string;
  message: string;
}

export interface CampaignPhotoReference {
  kind: 'product' | 'supply';
  itemId: string;
  photoIndex: number;
}

export type CampaignImageRatio = '1:1' | '4:5' | '9:16';
export type CampaignImageStyle = 'workshop' | 'closeup' | 'context';
export type CampaignImageDestination = '/tienda' | '/cotizar';

export interface CampaignImageReferencePhoto {
  index: number;
  name: string;
  kind: 'product' | 'supply';
  itemId?: string;
  photoIndex?: number;
}

export interface CampaignCreativeStudio {
  brief: CampaignBrief;
  selectedId: string | null;
  images: Array<{
    id: string;
    aspectRatio: CampaignImageRatio;
    referenceNames?: string[];
    referencePhotos?: CampaignImageReferencePhoto[];
    destinationPath?: CampaignImageDestination;
    compositionVersion?: number;
    style: CampaignImageStyle;
    createdAt: string;
    usage: AiUsageInfo & { costEstimated: boolean };
  }>;
}
export interface AdminCampaign {
  id: string;
  name: string;
  slug: string;
  targetType: string;
  destinationPath: string;
  objective: string;
  budgetCrc: number;
  couponCode: string | null;
  discountPct: number;
  maxUses: number | null;
  usesCount: number;
  clicksCount: number;
  status: string;
  attributedOrdersCount: number;
  attributedSalesCrc: number;
  roas: number | null;
  metaKit: {
    utmUrl: string;
    primaryText: string;
    headline: string;
    descriptionAndCta: string;
  };
  creativeStudio: CampaignCreativeStudio;
  tokensUsed?: number;
  costUsd?: number;
  aiUsage?: AiUsageInfo | null;
  createdAt: string;
}

export interface AdminCampaignsResponse {
  imageGenerationEnabled: boolean;
  kpis: {
    totalBudgetCrc: number;
    totalClicks: number;
    totalOrders: number;
    totalSalesCrc: number;
    roas: number;
  };
  items: AdminCampaign[];
}

export function fetchAdminCampaigns(tab: 'active' | 'coupons' | 'ended' = 'active') {
  return apiRequest<AdminCampaignsResponse>(`/admin/campaigns?tab=${tab}`);
}

export interface CampaignFormSnapshot {
  name: string;
  destinationPath: string;
  objective: string;
  budgetCrc: number;
  couponCode: string | null;
  discountPct: number;
  maxUses: number | null;
}

export function draftAdminCampaignWithLucas(payload: {
  message: string;
  currentForm?: Partial<CampaignFormSnapshot>;
}) {
  return apiRequest<{
    agentCode: string;
    agentName: string;
    usedLlm: boolean;
    reply: string;
    patch: Partial<CampaignFormSnapshot>;
    appliedChanges: Array<{ field: string; label: string; value: string }>;
    aiUsage?: AiUsageInfo;
  }>('/admin/campaigns/ai-draft', {
    method: 'POST',
    timeoutMs: 30000,
    body: JSON.stringify(payload),
  });
}

export function createAdminCampaign(payload: {
  name: string;
  destinationPath: string;
  objective: string;
  budgetCrc: number;
  couponCode?: string | null;
  discountPct?: number;
  maxUses?: number | null;
}) {
  return apiRequest<{ campaign: AdminCampaign }>('/admin/campaigns', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function regenerateCampaignWithLucas(campaignId: string, brief: CampaignBrief) {
  return apiRequest<{ agentCode: string; agentName: string; aiUsage: AiUsageInfo; campaign: AdminCampaign }>(
    `/admin/campaigns/${campaignId}/ai-kit`,
    {
      method: 'POST',
      body: JSON.stringify(brief),
    }
  );
}

export function campaignImageUrl(campaignId: string, imageId: string, download = false) {
  const path = '/api/v1/admin/campaigns/' + encodeURIComponent(campaignId) + '/images/' + encodeURIComponent(imageId);
  return download ? path + '?download=1' : path;
}

export function campaignImageReferenceUrl(
  campaignId: string,
  imageId: string,
  referenceIndex: number,
  cutout = false
) {
  const base =
    '/api/v1/admin/campaigns/' +
    encodeURIComponent(campaignId) +
    '/images/' +
    encodeURIComponent(imageId) +
    '/references/' +
    referenceIndex;
  return cutout ? base + '?cutout=1' : base;
}

export function generateCampaignImage(
  campaignId: string,
  brief: CampaignBrief & {
    aspectRatio: CampaignImageRatio;
    style: CampaignImageStyle;
    destinationPath: CampaignImageDestination;
    references: CampaignPhotoReference[];
  }
) {
  return apiRequest<{ studio: CampaignCreativeStudio; generatedId: string }>(
    '/admin/campaigns/' + encodeURIComponent(campaignId) + '/images',
    { method: 'POST', body: JSON.stringify(brief) }
  );
}

export function changeCampaignImage(campaignId: string, imageId: string, action: 'select' | 'discard') {
  return apiRequest<{ studio: CampaignCreativeStudio }>(
    '/admin/campaigns/' + encodeURIComponent(campaignId) + '/images/' + encodeURIComponent(imageId),
    { method: 'PATCH', body: JSON.stringify({ action }) }
  );
}

export function updateAdminCampaignStatus(
  campaignId: string,
  status: 'BORRADOR' | 'ACTIVA' | 'PAUSADA' | 'FINALIZADA'
) {
  return apiRequest<{ campaign: AdminCampaign }>(`/admin/campaigns/${campaignId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

// Pantalla 16 · Agentes IA y Seguridad (AG-08 Dante)
export interface AiAgentRosterItem {
  code: string;
  shortCode: string;
  name: string;
  roleDesc: string;
  badge: string;
  alwaysOn: boolean;
  active: boolean;
  tasks30d: number;
  tokensIn30d: number;
  tokensOut30d: number;
  totalTokens30d: number;
  lastModel: string | null;
  configuredModel?: string | null;
  costUsdMonth: number;
  blocked30d: number;
}

export interface AiDailyTokenPoint {
  date: string;
  label: string;
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  tasks: number;
  costUsd: number;
}

export interface AiSecurityOverviewResponse {
  kpis: {
    totalTasks30d: number;
    activeAgentsCount: number;
    monthlyCostUsd: number;
    monthlyBudgetUsd: number;
    budgetUsedPct: number;
    totalTokensIn30d: number;
    totalTokensOut30d: number;
    totalTokens30d: number;
    blockedCount: number;
    avgLatencySec: number;
  };
  controls: {
    commercialPaused: boolean;
    securityAlertsEnabled: boolean;
  };
  roster: AiAgentRosterItem[];
  dailyTokenSeries: AiDailyTokenPoint[];
  liveActivity: Array<{
    id: string;
    agentCode: string;
    providerModel: string | null;
    status: string;
    inputSummary: string;
    outputSummary: string;
    tokensIn: number;
    tokensOut: number;
    totalTokens: number;
    usageAvailable?: boolean;
    latencyMs: number;
    costUsd: number;
    createdAt: string;
  }>;
  attackAlerts: Array<{
    id: string;
    agentCode: string;
    inputSummary: string;
    outputSummary: string;
    createdAt: string;
  }>;
}

export function fetchAiSecurityOverview() {
  return apiRequest<AiSecurityOverviewResponse>('/admin/ai/overview');
}

export function setCommercialAiPaused(paused: boolean) {
  return apiRequest<{ commercialPaused: boolean; danteShieldActive: boolean }>(
    '/admin/ai/pause-all',
    {
      method: 'POST',
      body: JSON.stringify({ paused }),
    }
  );
}

export function setSecurityAlertsEnabled(enabled: boolean) {
  return apiRequest<{ securityAlertsEnabled: boolean }>('/admin/settings/security-alerts', {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export function askDanteSecurityChat(question: string) {
  return apiRequest<{
    agentCode: string;
    agentName: string;
    readOnly: boolean;
    aiUsage?: AiUsageInfo;
    answer: string;
  }>('/admin/ai/dante-chat', {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
}

// Pantalla 17 · Configuración del Taller y Roles
export interface AdminWorkshopSettings {
  machineRateCrcHour: number;
  defaultMarginPct: number;
  defaultWastePct: number;
  quoteValidityDays: number;
  minOrderCrc: number;
  polymerRatesCrc: Record<string, number>;
  sinpePhone: string;
  sinpeHolder: string;
  workshopHours: string;
  shippingGamCrc: number;
  shippingOutsideGamCrc: number;
  aiMonthlyBudgetUsd: number;
  aiCommercialPaused: boolean;
  notifyWeeklyReport: boolean;
  notifySecurityAlerts: boolean;
  notifyLowStock: boolean;
}

export interface AdminSettingsResponse {
  settings: AdminWorkshopSettings;
  team: Array<{ id: string; fullName: string; email: string; roles: string[] }>;
  invitations: Array<{ id: string; email: string; roleCode: string; expiresAt: string }>;
}

export function fetchAdminSettings() {
  return apiRequest<AdminSettingsResponse>('/admin/settings');
}

export function updateAdminSettings(payload: Partial<AdminWorkshopSettings>) {
  return apiRequest<AdminSettingsResponse>('/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateAdminNotifications(payload: {
  notifyWeeklyReport?: boolean;
  notifySecurityAlerts?: boolean;
  notifyLowStock?: boolean;
}) {
  return apiRequest<AdminSettingsResponse>('/admin/settings/notifications', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function inviteAdminTeamMember(email: string, roleCode: 'taller' | 'admin' | 'auditor') {
  return apiRequest<{
    invitation: { id: string; email: string; roleCode: string; assignedImmediately: boolean };
  }>('/admin/team/invite', {
    method: 'POST',
    body: JSON.stringify({ email, roleCode }),
  });
}

// Pantalla 18 · Auditoría Inmutable OWASP A09
export interface AuditEntryItem {
  id: string;
  eventCode?: string;
  entityType?: string;
  entityId?: string | null;
  actorName?: string;
  actorRole?: string;
  ipMasked?: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
  workflowCode?: string;
  eventName?: string;
  eventId?: string;
  httpStatus?: number | null;
  retryCount?: number;
  deliveryState?: string;
  error?: string | null;
  payloadMeta?: Record<string, unknown>;
  createdAt: string;
}

export function fetchAuditLogs(params: {
  tab?: 'all' | 'security' | 'webhooks';
  type?: string;
  q?: string;
  range?: string;
}) {
  const sp = new URLSearchParams();
  if (params.tab) sp.set('tab', params.tab);
  if (params.type) sp.set('type', params.type);
  if (params.q) sp.set('q', params.q);
  if (params.range) sp.set('range', params.range);
  return apiRequest<{ tab: string; total: number; items: AuditEntryItem[] }>(
    `/admin/audit?${sp.toString()}`
  );
}

export function retryAdminWebhook(logId: string) {
  return apiRequest<{ id: string; deliveryState: string; httpStatus: number }>(
    `/admin/webhooks/${logId}/retry`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export function getAuditExportCsvUrl(range = '30d') {
  return `/api/v1/admin/audit/export.csv?range=${encodeURIComponent(range)}`;
}

// Moderación de Preguntas de Clientes (Pantalla 04 -> Panel 12)
export interface AdminProductQuestion {
  id: string;
  questionText: string;
  answerText: string | null;
  isPublished: boolean;
  authorName: string;
  targetName: string | null;
  createdAt: string;
  answeredAt: string | null;
}

export function fetchAdminQuestions(pendingOnly = false) {
  return apiRequest<{ items: AdminProductQuestion[] }>(
    `/admin/questions?pendingOnly=${pendingOnly ? 'true' : 'false'}`
  );
}

export function moderateAdminQuestion(
  questionId: string,
  payload: { answerText: string; isPublished: boolean }
) {
  return apiRequest<{
    id: string;
    questionText: string;
    answerText: string;
    isPublished: boolean;
    answeredAt: string;
  }>(`/admin/questions/${encodeURIComponent(questionId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}
