import type { ExchangeRate, Product3D, Product3DDetail, Supply } from '../types/catalog';

const TTL_MS = 5 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

let allProductsCache: CacheEntry<Product3D[]> | null = null;
let allSuppliesCache: CacheEntry<Supply[]> | null = null;
let exchangeRateCache: CacheEntry<ExchangeRate> | null = null;

const productDetailCache = new Map<string, CacheEntry<Product3DDetail>>();
const supplyDetailCache = new Map<string, CacheEntry<Supply>>();

const inflight = new Map<string, Promise<unknown>>();

function isFresh<T>(entry: CacheEntry<T> | null | undefined): entry is CacheEntry<T> {
  return Boolean(entry && entry.expiresAt > Date.now());
}

export function getCachedProducts(): Product3D[] | null {
  return isFresh(allProductsCache) ? allProductsCache.value : null;
}

export function setCachedProducts(items: Product3D[]) {
  allProductsCache = { value: items, expiresAt: Date.now() + TTL_MS };
}

export function getCachedSupplies(): Supply[] | null {
  return isFresh(allSuppliesCache) ? allSuppliesCache.value : null;
}

export function setCachedSupplies(items: Supply[]) {
  allSuppliesCache = { value: items, expiresAt: Date.now() + TTL_MS };
}

export function getCachedExchangeRate(): ExchangeRate | null {
  return isFresh(exchangeRateCache) ? exchangeRateCache.value : null;
}

export function setCachedExchangeRate(rate: ExchangeRate) {
  exchangeRateCache = { value: rate, expiresAt: Date.now() + TTL_MS };
}

export function getCachedProductDetail(slug: string): Product3DDetail | null {
  const entry = productDetailCache.get(slug);
  return isFresh(entry) ? entry.value : null;
}

export function setCachedProductDetail(slug: string, detail: Product3DDetail) {
  productDetailCache.set(slug, { value: detail, expiresAt: Date.now() + TTL_MS });
}

export function getCachedSupplyDetail(sku: string): Supply | null {
  const entry = supplyDetailCache.get(sku);
  if (isFresh(entry)) return entry.value;
  const list = getCachedSupplies();
  return list?.find((s) => s.sku === sku || s.id === sku) ?? null;
}

export function setCachedSupplyDetail(sku: string, detail: Supply) {
  supplyDetailCache.set(sku, { value: detail, expiresAt: Date.now() + TTL_MS });
}

export function getCachedProductSummary(slug: string): Product3D | null {
  const detail = getCachedProductDetail(slug);
  if (detail) return detail;
  const list = getCachedProducts();
  return list?.find((p) => p.slug === slug) ?? null;
}

export function dedupeRequest<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = loader().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}
