import { apiRequest } from './client';
import {
  dedupeRequest,
  getCachedExchangeRate,
  getCachedProductDetail,
  getCachedProducts,
  getCachedSupplies,
  getCachedSupplyDetail,
  setCachedExchangeRate,
  setCachedProductDetail,
  setCachedProducts,
  setCachedSupplies,
  setCachedSupplyDetail,
} from './catalogCache';
import type {
  AdvisorResponse,
  AuthUser,
  ExchangeRate,
  ItemQuestion,
  ItemReview,
  Product3D,
  Product3DDetail,
  QuoteRequestSummary,
  Supply,
} from '../types/catalog';

export interface ProductListResponse {
  total: number;
  items: Product3D[];
}

export interface SupplyListResponse {
  total: number;
  items: Supply[];
}

export async function fetchProducts(params: {
  featured?: boolean;
  polymer?: string;
  category?: string;
  q?: string;
  sort?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<ProductListResponse> {
  const isFullUnfiltered =
    params.featured === undefined &&
    !params.polymer &&
    !params.category &&
    !params.q &&
    !params.sort &&
    !params.offset &&
    (params.limit === undefined || params.limit >= 65);

  if (isFullUnfiltered) {
    const cached = getCachedProducts();
    if (cached) {
      return { total: cached.length, items: cached };
    }
    return dedupeRequest('products:all', async () => {
      const res = await apiRequest<ProductListResponse>('/products?limit=100');
      setCachedProducts(res.items);
      return res;
    });
  }

  const qs = new URLSearchParams();
  if (params.featured !== undefined) qs.set('featured', String(params.featured));
  if (params.polymer) qs.set('polymer', params.polymer);
  if (params.category) qs.set('category', params.category);
  if (params.q) qs.set('q', params.q);
  if (params.sort) qs.set('sort', params.sort);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString();
  return apiRequest<ProductListResponse>(`/products${query ? `?${query}` : ''}`);
}

export async function fetchProductBySlug(
  slug: string,
  bypassCache = false
): Promise<Product3DDetail> {
  if (!bypassCache) {
    const cached = getCachedProductDetail(slug);
    if (cached) return cached;
  }
  return dedupeRequest(`product:${slug}`, async () => {
    const detail = await apiRequest<Product3DDetail>(`/products/${encodeURIComponent(slug)}`);
    setCachedProductDetail(slug, detail);
    return detail;
  });
}

export async function fetchSupplies(params: {
  polymer?: string;
  supplyType?: string;
  inStock?: boolean;
  q?: string;
  sort?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<SupplyListResponse> {
  const isFullUnfiltered =
    !params.polymer &&
    !params.supplyType &&
    params.inStock === undefined &&
    !params.q &&
    !params.sort &&
    !params.offset &&
    (params.limit === undefined || params.limit >= 45);

  if (isFullUnfiltered) {
    const cached = getCachedSupplies();
    if (cached) {
      return { total: cached.length, items: cached };
    }
    return dedupeRequest('supplies:all', async () => {
      const res = await apiRequest<SupplyListResponse>('/supplies?limit=100');
      setCachedSupplies(res.items);
      return res;
    });
  }

  const qs = new URLSearchParams();
  if (params.polymer) qs.set('polymer', params.polymer);
  if (params.supplyType) qs.set('supplyType', params.supplyType);
  if (params.inStock !== undefined) qs.set('inStock', String(params.inStock));
  if (params.q) qs.set('q', params.q);
  if (params.sort) qs.set('sort', params.sort);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString();
  return apiRequest<SupplyListResponse>(`/supplies${query ? `?${query}` : ''}`);
}

export async function fetchSupplyBySku(
  skuOrId: string,
  bypassCache = false
): Promise<Supply> {
  if (!bypassCache) {
    const cached = getCachedSupplyDetail(skuOrId);
    if (cached) return cached;
  }
  return dedupeRequest(`supply:${skuOrId}`, async () => {
    const detail = await apiRequest<Supply>(`/supplies/${encodeURIComponent(skuOrId)}`);
    setCachedSupplyDetail(skuOrId, detail);
    return detail;
  });
}

export async function createProductReview(
  productId: string,
  payload: { rating: number; comment: string }
): Promise<{ review: ItemReview }> {
  return apiRequest<{ review: ItemReview }>(`/products/${productId}/reviews`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createProductQuestion(
  productId: string,
  payload: { questionText: string }
): Promise<{ question: ItemQuestion }> {
  return apiRequest<{ question: ItemQuestion }>(`/products/${productId}/questions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createSupplyReview(
  supplyId: string,
  payload: { rating: number; comment: string }
): Promise<{ review: ItemReview }> {
  return apiRequest<{ review: ItemReview }>(`/supplies/${supplyId}/reviews`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createSupplyQuestion(
  supplyId: string,
  payload: { questionText: string }
): Promise<{ question: ItemQuestion }> {
  return apiRequest<{ question: ItemQuestion }>(`/supplies/${supplyId}/questions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createQuoteRequest(
  formData: FormData,
  submissionKey: string
): Promise<{ quoteRequest: QuoteRequestSummary }> {
  return apiRequest<{ quoteRequest: QuoteRequestSummary }>('/quotes', {
    method: 'POST',
    headers: { 'Idempotency-Key': submissionKey },
    timeoutMs: 90000,
    body: formData,
  });
}

export interface QuoteGuideResponse {
  agentCode: string;
  blocked: boolean;
  mode?: 'llm' | 'fallback';
  usedVision?: boolean;
  message?: string;
  question?: string;
  suggestedPolymer?: 'PLA+' | 'PETG' | 'ASA' | 'ABS' | 'TPU' | null;
  polymerReason?: string;
  placeholder?: string;
  checklistHint?: string;
  meta?: { latencyMs: number };
}

export async function askQuoteGuide(payload: {
  allowVision: boolean; policyVersion: string;
  description: string;
  photosCount: number;
  hasModel3d: boolean;
  modelFileNames?: string[];
  photos?: { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }[];
}): Promise<QuoteGuideResponse> {
  return apiRequest<QuoteGuideResponse>('/ai/quote-guide', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function askShopAdvisor(payload: {
  message: string;
  context?: {
    tab?: string;
    category?: string | null;
    polymer?: string | null;
    searchText?: string;
  };
}): Promise<AdvisorResponse> {
  return apiRequest<AdvisorResponse>('/ai/advisor', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchExchangeRate(): Promise<ExchangeRate> {
  const cached = getCachedExchangeRate();
  if (cached) return cached;
  return dedupeRequest('exchange-rate', async () => {
    const rate = await apiRequest<ExchangeRate>('/exchange-rate');
    setCachedExchangeRate(rate);
    return rate;
  });
}

export async function fetchMe(): Promise<{ user: AuthUser } | null> {
  try {
    return await apiRequest<{ user: AuthUser }>('/auth/me');
  } catch {
    return null;
  }
}

export async function logoutSession(): Promise<void> {
  await apiRequest<void>('/auth/logout', { method: 'POST' });
}
