import { apiRequest } from './client';
import type { AuthUser, ExchangeRate } from '../types/catalog';

export interface CrCanton {
  name: string;
  isGam: boolean;
  districts: string[];
}

export interface CrProvince {
  name: string;
  cantons: CrCanton[];
}

export interface PublicWorkshopSettings {
  legal?: Partial<Record<'name'|'identification'|'address'|'email'|'phone'|'responseTime'|'shippingTime'|'pickupTime',string>>;
  sinpePhone: string;
  sinpeHolder: string;
  workshopHours: string;
  shippingGamCrc: number;
  shippingOutsideGamCrc: number;
  minOrderCrc: number;
  quoteValidityDays: number;
  exchangeRate: ExchangeRate;
}

export interface UserAddress {
  id: string;
  label: string;
  recipientName: string;
  phoneCr: string;
  province: string;
  canton: string;
  district: string;
  addressDetails: string;
  postalCode: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface OrderItemDto {
  id: string;
  itemKind: 'SUPPLY' | 'PRODUCT_3D' | 'CUSTOM';
  supplyId: string | null;
  product3dId: string | null;
  itemLabel: string;
  imageUrl?: string | null;
  qty: number;
  unitPriceCrc: number;
}

export interface PaymentDto {
  id: string;
  method: 'SINPE' | 'PAYPAL_SANDBOX';
  externalRef: string | null;
  amountCrc: number;
  amountUsd: number;
  hasProof: boolean;
  status: string;
  rejectionReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface OrderDto {
  id: string;
  orderCode: string;
  userId: string;
  quoteId: string | null;
  quoteRequestId?: string | null;
  deliveryMethod: 'RETIRO_TALLER' | 'CORREOS_CR';
  shippingAddress: Record<string, string | null | undefined>;
  trackingCode: string | null;
  couponCode: string | null;
  subtotalCrc: number;
  discountCrc: number;
  taxIvaCrc: number;
  shippingCrc: number;
  totalCrc: number;
  totalUsd: number;
  status: string;
  items: OrderItemDto[];
  payments: PaymentDto[];
  latestPayment: PaymentDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteVersionDto {
  id: string;
  versionNum: number;
  supplyId: string | null;
  quantity: number;
  materialCostCrc: number;
  laborCostCrc: number;
  taxIvaCrc: number;
  totalCrc: number;
  rateUsed: number;
  clientNote: string;
  status: string;
  validUntil: string | null;
  createdAt: string;
}

export interface QuoteAttachmentDto {
  id: string;
  fileKind: 'PHOTO' | 'MODEL_3D' | string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
  parsedMeta?: Record<string, unknown>;
  createdAt: string;
}

export interface ClientQuoteRequestDto {
  id: string;
  code: string;
  description: string;
  desiredPolymer: string | null;
  quantity: number;
  dimensionsCm?: { width?: number; height?: number; depth?: number } | null;
  rejectionReason: string | null;
  status: string;
  attachments?: QuoteAttachmentDto[];
  preview3d?: QuoteAttachmentDto | null;
  quotes: QuoteVersionDto[];
  latestQuote: QuoteVersionDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveSessionDto {
  id: string;
  userAgent?: string | null;
  ip?: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent?: boolean;
}

export interface CheckoutOrderResponse {
  idempotentReplay: boolean;
  order: OrderDto;
  paypal: { id: string; status: string; approveUrl: string | null } | null;
  sinpeInfo: { phone: string; holder: string } | null;
}

// ---------- Auth ----------
export function loginWithPassword(payload: { email: string; password: string }) {
  return apiRequest<{ mfaRequired: boolean; user?: AuthUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function registerAccount(payload: {
  fullName: string;
  email: string;
  password: string;
  phoneCr?: string | null;
  acceptPrivacy: boolean;
  acceptTerms: boolean;
  policyVersion: string;
}) {
  return apiRequest<{ user: AuthUser }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function verifyMfaCode(code: string) {
  return apiRequest<{ user: AuthUser }>('/auth/mfa/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function requestPasswordReset(email: string) {
  return apiRequest<{ message?: string; devResetToken?: string }>(
    '/auth/password-reset/request',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    }
  );
}

export function confirmPasswordReset(payload: { token: string; newPassword: string }) {
  return apiRequest<{ message?: string }>('/auth/password-reset/confirm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setupMfaTotp() {
  return apiRequest<{ qrDataUrl: string; manualKey: string; otpauthUrl: string }>(
    '/auth/mfa/setup',
    { method: 'POST' }
  );
}

export function confirmMfaTotp(code: string) {
  return apiRequest<{ backupCodes: string[] }>('/auth/mfa/confirm', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function disableMfaTotp(payload: { code: string; currentPassword?: string | null }) {
  return apiRequest<{ mfaEnabled: boolean }>('/auth/mfa/disable', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function changeAccountPassword(payload: {
  currentPassword: string;
  newPassword: string;
}) {
  return apiRequest<{ message?: string }>('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setAccountPassword(newPassword: string) {
  return apiRequest<{ ok?: boolean }>('/auth/set-password', {
    method: 'POST',
    body: JSON.stringify({ newPassword }),
  });
}

export function listActiveSessions() {
  return apiRequest<{ sessions?: ActiveSessionDto[]; items?: ActiveSessionDto[] }>(
    '/auth/sessions'
  );
}

export function revokeOtherSessions() {
  return apiRequest<{ revokedCount?: number; message?: string }>(
    '/auth/sessions/revoke-others',
    { method: 'POST' }
  );
}

// ---------- Geo, Settings, Checkout ----------
export function fetchCrGeo() {
  return apiRequest<{ provinces: CrProvince[] }>('/geo/cr');
}

export function fetchPublicSettings() {
  return apiRequest<PublicWorkshopSettings>('/settings/public');
}

export function fetchPayPalConfig() {
  return apiRequest<{ clientId: string; currency: string }>('/checkout/paypal/config');
}

export async function fetchPayableQuote(code: string): Promise<{
  quoteRequest: ClientQuoteRequestDto;
  quote: QuoteVersionDto;
}> {
  const res = await apiRequest<{
    quoteRequest: ClientQuoteRequestDto;
    payableQuote?: QuoteVersionDto;
    quote?: QuoteVersionDto;
  }>(`/checkout/quote/${encodeURIComponent(code)}`);
  const resolvedQuote = res.payableQuote ?? res.quote ?? res.quoteRequest.latestQuote;
  if (!resolvedQuote) {
    throw new Error('La cotización no tiene un presupuesto vigente para pago.');
  }
  return {
    quoteRequest: res.quoteRequest,
    quote: resolvedQuote,
  };
}

export function validateCheckoutCoupon(couponCode: string, subtotalCrc: number) {
  return apiRequest<{
    valid: boolean;
    couponCode: string;
    discountPct: number;
    discountCrc: number;
  }>('/checkout/validate-coupon', {
    method: 'POST',
    body: JSON.stringify({ couponCode, subtotalCrc }),
  });
}

export function createCheckoutOrder(formOrBody: FormData | Record<string, unknown>, idempotencyKey: string) {
  const isForm = formOrBody instanceof FormData;
  return apiRequest<CheckoutOrderResponse>('/checkout/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: isForm ? formOrBody : JSON.stringify(formOrBody),
  });
}

export function capturePayPalOrder(orderId: string, paypalOrderId?: string | null) {
  return apiRequest<{ order: OrderDto }>(`/checkout/paypal/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST',
    body: JSON.stringify({ paypalOrderId: paypalOrderId || undefined }),
  });
}

// ---------- Me: Profile, Addresses, Orders, Quotes, Privacy ----------
export function updateMyProfile(payload: { fullName?: string; phoneCr?: string | null }) {
  return apiRequest<{ user: AuthUser & { phoneCr?: string | null } }>('/me/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchMyProfileDetail() {
  return apiRequest<{
    user: AuthUser & {
      phoneCr?: string | null;
      authProvider?: string;
      emailVerified?: boolean;
      createdAt?: string;
    };
  }>('/me/profile');
}

export function listMyAddresses() {
  return apiRequest<{ items: UserAddress[] }>('/me/addresses');
}

export function createMyAddress(payload: Omit<UserAddress, 'id' | 'createdAt'>) {
  return apiRequest<{ address: UserAddress }>('/me/addresses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateMyAddress(
  id: string,
  payload: Partial<Omit<UserAddress, 'id' | 'createdAt'>>
) {
  return apiRequest<{ address: UserAddress }>(`/me/addresses/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function setDefaultMyAddress(id: string) {
  return apiRequest<{ address: UserAddress }>(`/me/addresses/${encodeURIComponent(id)}/default`, {
    method: 'PATCH',
  });
}

export function deleteMyAddress(id: string) {
  return apiRequest<{ ok: boolean }>(`/me/addresses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function listMyOrders() {
  return apiRequest<{ items: OrderDto[] }>('/me/orders');
}

export function resubmitSinpeProof(orderId: string, proofFile: File, sinpeRef?: string) {
  const form = new FormData();
  form.append('proof', proofFile);
  if (sinpeRef && sinpeRef.trim()) {
    form.append('sinpeRef', sinpeRef.trim());
  }
  return apiRequest<{ order: OrderDto }>(
    `/me/orders/${encodeURIComponent(orderId)}/payment-proof`,
    {
      method: 'POST',
      body: form,
    }
  );
}

export function cancelMyOrder(orderId: string) {
  return apiRequest<{ order: OrderDto }>(`/me/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
  });
}

export function listMyQuotes() {
  return apiRequest<{ items: ClientQuoteRequestDto[] }>('/me/quotes');
}

export function rejectMyQuote(quoteRequestId: string) {
  return apiRequest<{ ok?: boolean }>(`/me/quotes/${encodeURIComponent(quoteRequestId)}/reject`, {
    method: 'POST',
  });
}

export function submitItemReview(
  kind: 'PRODUCT_3D' | 'SUPPLY',
  itemId: string,
  payload: { rating: number; comment: string }
) {
  const base = kind === 'PRODUCT_3D' ? '/products' : '/supplies';
  return apiRequest<{ review: unknown }>(`${base}/${encodeURIComponent(itemId)}/reviews`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function requestPrivacyDeletion(payload: {
  confirmationText: 'ELIMINAR';
  currentPassword?: string | null;
}) {
  return apiRequest<{ message?: string; requestId?: string }>('/me/privacy/delete-request', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
