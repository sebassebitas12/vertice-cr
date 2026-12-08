import { apiRequest } from './client';

export const SINPE_REJECTION_REASONS = [
  'Comprobante ilegible',
  'Monto no coincide',
  'Comprobante duplicado',
  'No reflejado en SINPE',
  'Cuenta destino incorrecta',
] as const;

export const QUOTE_REJECTION_REASONS = [
  'Supera volumen 25×25×25 cm',
  'Fotos insuficientes o sin medidas',
  'Pieza no viable en FDM',
  'Requiere CAD complejo fuera de alcance',
  'Uso de riesgo estructural/médico/alimentario',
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
  qty: number;
  unitPriceCrc: number;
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
  quotes: AdminQuoteVersion[];
  latestQuote: AdminQuoteVersion | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteCalcPayload {
  polymer?: 'PLA' | 'PLA+' | 'PETG' | 'ABS' | 'ASA' | 'TPU' | 'RESINA';
  supplyId?: string | null;
  quantity?: number;
  weightGrams: number;
  wastePct?: number;
  printHours: number;
  cadFixedCrc?: number;
  marginPct?: number;
  validityDays?: number;
  clientNote?: string;
}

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
  isActive: boolean;
}

export interface AdminSuppliesResponse {
  summary: {
    totalSkus: number;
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
  category: string;
  defaultPolymer: string;
  basePriceCrc: number;
  estHours: number;
  stockMode: string;
  stockQty: number;
  isFeatured: boolean;
  isPublished: boolean;
}

export interface KardexMovement {
  id: string;
  supplyId: string;
  sku: string | null;
  supplyName: string | null;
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

export function fetchAdminOrders(params?: { stage?: string; status?: string; q?: string }) {
  const sp = new URLSearchParams();
  if (params?.stage) sp.set('stage', params.stage);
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

export function fetchAdminQuotes(params?: { tab?: 'pending' | 'sent' | 'accepted' | 'all'; q?: string }) {
  const sp = new URLSearchParams();
  if (params?.tab) sp.set('tab', params.tab);
  if (params?.q) sp.set('q', params.q);
  const qs = sp.toString();
  return apiRequest<{ items: AdminQuoteRequest[] }>(`/admin/quotes${qs ? `?${qs}` : ''}`);
}

export function saveAdminQuoteDraft(requestId: string, payload: QuoteCalcPayload) {
  return apiRequest<{ quote: AdminQuoteVersion }>(`/admin/quotes/${requestId}/draft`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function sendAdminQuote(requestId: string, payload: QuoteCalcPayload) {
  return apiRequest<{ quote: AdminQuoteVersion }>(`/admin/quotes/${requestId}/send`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createAdminQuoteNewVersion(requestId: string) {
  return apiRequest<{ quote: AdminQuoteVersion }>(`/admin/quotes/${requestId}/new-version`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function rejectAdminQuote(requestId: string, reason: string) {
  return apiRequest<{ ok: boolean; status: string }>(`/admin/quotes/${requestId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function getAdminQuoteAttachmentUrl(requestId: string, attachmentId: string) {
  return `/api/v1/admin/quotes/${requestId}/attachments/${attachmentId}`;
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

export interface QuoteAiEstimateResponse {
  agentCode: string;
  agentName: string;
  humanReviewRequired: boolean;
  usedLlm: boolean;
  suggestion: {
    suggestedPolymer: 'PLA+' | 'PETG' | 'ASA' | 'ABS' | 'TPU';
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

export function estimateAdminQuoteWithAi(
  requestId: string,
  payload?: {
    operatorNote?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }
) {
  return apiRequest<QuoteAiEstimateResponse>(`/admin/quotes/${requestId}/ai-estimate`, {
    method: 'POST',
    body: JSON.stringify(payload || {}),
  });
}

export interface InventoryAssistantResponse {
  agentCode: string;
  agentName: string;
  usedLlm: boolean;
  answer: string;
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

export function askInventoryAssistant(question = '') {
  return apiRequest<InventoryAssistantResponse>('/admin/ai/inventory-assistant', {
    method: 'POST',
    body: JSON.stringify({ question }),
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
    costCrc?: number;
    priceCrc?: number;
    minStock?: number;
    colorName?: string | null;
    isActive?: boolean;
  }
) {
  return apiRequest<{ supply: AdminSupply }>(`/admin/supplies/${supplyId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function createAdminProduct(payload: {
  slug: string;
  sku?: string | null;
  name: string;
  description?: string;
  category: string;
  defaultPolymer: 'PLA' | 'PLA+' | 'PETG' | 'ABS' | 'ASA' | 'TPU' | 'RESINA';
  basePriceCrc: number;
  unitCostCrc?: number;
  estHours: number;
  stockMode?: 'ON_DEMAND' | 'STOCK';
  stockQty?: number;
  isFeatured?: boolean;
  isPublished?: boolean;
}) {
  return apiRequest<{ product: AdminProduct }>('/admin/products', {
    method: 'POST',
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
