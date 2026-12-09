import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fetchProducts, fetchSupplies } from '../api/catalogApi';
import {
  getCachedProducts,
  getCachedSupplies,
  setCachedProducts,
  setCachedSupplies,
} from '../api/catalogCache';
import { useAuth } from './AuthContext';
import type { CartItem, Product3D, Supply } from '../types/catalog';

export type DeliveryEstimateMode = 'RETIRO_TALLER' | 'GAM' | 'FUERA_GAM';

interface CartContextValue {
  items: CartItem[];
  availableItems: CartItem[];
  unavailableCount: number;
  totalCount: number;
  subtotalCrc: number;
  deliveryEstimate: DeliveryEstimateMode;
  setDeliveryEstimate: (mode: DeliveryEstimateMode) => void;
  toastMessage: string | null;
  syncNotice: string | null;
  lastRemoved: CartItem | null;
  lastCompletedOrderCode: string | null;
  drawerOpen: boolean;
  syncingCatalog: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  syncWithCatalog: () => Promise<void>;
  addItem: (item: Omit<CartItem, 'quantity'>, qty?: number, openOnAdd?: boolean) => void;
  updateQty: (key: string, quantity: number) => void;
  removeItem: (key: string) => void;
  removeUnavailable: () => void;
  undoRemove: () => void;
  clearCart: (completedOrderCode?: string) => void;
}

const LEGACY_KEY = 'vertice_cart_v1';
const GUEST_KEY = 'vertice_cart_v2:guest';
const LAST_ORDER_KEY = 'vertice_last_completed_order';

const POLYMER_TIER_SURCHARGE_CRC: Record<string, number> = {
  'PLA+': 0,
  PLA: 0,
  PETG: 1500,
  ASA: 2400,
};

function getPolymerDeltaCrc(basePolymer?: string | null, targetPolymer?: string | null): number {
  const normBase =
    String(basePolymer || 'PLA+').toUpperCase() === 'PLA'
      ? 'PLA+'
      : String(basePolymer || 'PLA+').toUpperCase();
  const normTarget =
    String(targetPolymer || normBase).toUpperCase() === 'PLA'
      ? 'PLA+'
      : String(targetPolymer || normBase).toUpperCase();
  if (!(normBase in POLYMER_TIER_SURCHARGE_CRC) || !(normTarget in POLYMER_TIER_SURCHARGE_CRC)) {
    return 0;
  }
  return Math.max(0, POLYMER_TIER_SURCHARGE_CRC[normTarget] - POLYMER_TIER_SURCHARGE_CRC[normBase]);
}

function keyForUser(userId: string | null | undefined): string {
  return userId ? `vertice_cart_v2:${userId}` : GUEST_KEY;
}

function readCartFromStorage(storageKey: string): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function writeCartToStorage(storageKey: string, items: CartItem[]) {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(storageKey);
    } else {
      window.localStorage.setItem(storageKey, JSON.stringify(items));
    }
  } catch {
    // ignore storage write failures
  }
}

function readInitialLastOrder(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage.getItem(LAST_ORDER_KEY);
  } catch {
    return null;
  }
}

function mergeCartLists(base: CartItem[], incoming: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>();
  for (const item of base) map.set(item.key, { ...item });
  for (const item of incoming) {
    const existing = map.get(item.key);
    if (!existing) {
      map.set(item.key, { ...item });
    } else {
      const nextQty = existing.quantity + item.quantity;
      const capped =
        existing.maxStock !== null ? Math.min(nextQty, Math.max(1, existing.maxStock)) : nextQty;
      map.set(item.key, { ...existing, quantity: capped });
    }
  }
  return Array.from(map.values());
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const activeKey = keyForUser(user?.id);
  const activeKeyRef = useRef<string>(activeKey);
  const initializedUserRef = useRef<string | null | undefined>(undefined);
  const lastSyncTsRef = useRef<number>(0);

  const [items, setItems] = useState<CartItem[]>(() => {
    const guest = readCartFromStorage(GUEST_KEY);
    if (guest.length > 0) return guest;
    const legacy = readCartFromStorage(LEGACY_KEY);
    if (legacy.length > 0 && typeof window !== 'undefined') {
      writeCartToStorage(GUEST_KEY, legacy);
      window.localStorage.removeItem(LEGACY_KEY);
      return legacy;
    }
    return [];
  });
  const [deliveryEstimate, setDeliveryEstimate] = useState<DeliveryEstimateMode>('RETIRO_TALLER');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [lastRemoved, setLastRemoved] = useState<CartItem | null>(null);
  const [lastCompletedOrderCode, setLastCompletedOrderCode] = useState<string | null>(
    readInitialLastOrder
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [syncingCatalog, setSyncingCatalog] = useState(false);

  const skipNextPersistRef = useRef(false);
  useEffect(() => {
    if (authLoading) return;
    const nextUserId = user?.id ?? null;
    if (initializedUserRef.current === nextUserId) return;

    const nextKey = keyForUser(nextUserId);
    activeKeyRef.current = nextKey;
    skipNextPersistRef.current = true;

    setLastRemoved(null);
    setSyncNotice(null);
    setLastCompletedOrderCode(null);
    setDeliveryEstimate('RETIRO_TALLER');
    setDrawerOpen(false);
    try {
      window.sessionStorage.removeItem(LAST_ORDER_KEY);
    } catch {
      // ignore
    }

    if (nextUserId) {
      const userSaved = readCartFromStorage(nextKey);
      const guestSaved = readCartFromStorage(GUEST_KEY);
      const legacySaved = readCartFromStorage(LEGACY_KEY);
      const merged = mergeCartLists(userSaved, mergeCartLists(guestSaved, legacySaved));
      writeCartToStorage(nextKey, merged);
      try {
        window.localStorage.removeItem(GUEST_KEY);
        window.localStorage.removeItem(LEGACY_KEY);
      } catch {
        // ignore
      }
      setItems(merged);
    } else {
      setItems(readCartFromStorage(GUEST_KEY));
    }
    initializedUserRef.current = nextUserId;
  }, [authLoading, user?.id]);

  // Persistir cambios en el key de la cuenta activa
  useEffect(() => {
    if (authLoading) return;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }
    writeCartToStorage(activeKeyRef.current, items);
  }, [items, authLoading]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  useEffect(() => {
    if (!lastRemoved) return;
    const timer = window.setTimeout(() => setLastRemoved(null), 5000);
    return () => window.clearTimeout(timer);
  }, [lastRemoved]);

  useEffect(() => {
    if (!syncNotice) return;
    const timer = window.setTimeout(() => setSyncNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [syncNotice]);

  // Sincronización en vivo contra catálogo real (actualiza fotos, precios, stock y detecta agotados)
  const syncWithCatalog = useCallback(async () => {
    const now = Date.now();
    if (now - lastSyncTsRef.current < 15000) return;
    lastSyncTsRef.current = now;

    setSyncingCatalog(true);
    try {
      let products: Product3D[] = getCachedProducts() ?? [];
      let supplies: Supply[] = getCachedSupplies() ?? [];
      if (products.length === 0 || supplies.length === 0) {
        const [pRes, sRes] = await Promise.all([
          fetchProducts({ limit: 100 }),
          fetchSupplies({ limit: 100 }),
        ]);
        products = pRes.items;
        supplies = sRes.items;
        setCachedProducts(products);
        setCachedSupplies(supplies);
      }

      const prodById = new Map(products.map((p) => [p.id, p]));
      const prodBySlug = new Map(products.map((p) => [p.slug, p]));
      const supById = new Map(supplies.map((s) => [s.id, s]));
      const supBySku = new Map(supplies.map((s) => [s.sku, s]));

      let adjustedStock = false;
      let foundUnavailable = false;

      setItems((prev) => {
        if (prev.length === 0) return prev;
        return prev.map((it) => {
          if (it.kind === 'PRODUCT_3D') {
            const live = prodById.get(it.id) || prodBySlug.get(it.slugOrSku);
            if (!live || !live.isPublished) {
              foundUnavailable = true;
              return { ...it, unavailable: true };
            }
            const updatedUnitPrice =
              live.basePriceCrc + getPolymerDeltaCrc(live.defaultPolymer, it.polymer);
            return {
              ...it,
              id: live.id,
              slugOrSku: live.slug,
              name: live.name,
              imageUrl: live.imageUrl || it.imageUrl,
              unitPriceCrc: updatedUnitPrice,
              unavailable: false,
            };
          } else {
            const live = supById.get(it.id) || supBySku.get(it.slugOrSku);
            if (!live || !live.isActive || live.stockQty <= 0) {
              foundUnavailable = true;
              return { ...it, maxStock: 0, unavailable: true };
            }
            const nextQty = Math.min(it.quantity, live.stockQty);
            if (nextQty < it.quantity) adjustedStock = true;
            return {
              ...it,
              id: live.id,
              slugOrSku: live.sku,
              name: live.name,
              imageUrl: live.imageUrl || it.imageUrl,
              unitPriceCrc: live.priceCrc,
              maxStock: live.stockQty,
              quantity: nextQty,
              unavailable: false,
            };
          }
        });
      });

      if (foundUnavailable) {
        setSyncNotice('Algunos artículos del carrito ya no están disponibles en inventario.');
      } else if (adjustedStock) {
        setSyncNotice('Ajustamos una cantidad según el stock real disponible en planta.');
      }
    } catch {
      // No bloquear experiencia si falla la red en background
    } finally {
      setSyncingCatalog(false);
    }
  }, []);

  const openDrawer = useCallback(() => {
    setDrawerOpen(true);
    void syncWithCatalog();
  }, [syncWithCatalog]);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const addItem = useCallback(
    (item: Omit<CartItem, 'quantity'>, qty = 1, openOnAdd = true) => {
      const cleanQty = Math.max(1, Math.round(qty));
      setItems((prev) => {
        const idx = prev.findIndex((x) => x.key === item.key);
        if (idx === -1) {
          const capped =
            item.maxStock !== null ? Math.min(cleanQty, Math.max(1, item.maxStock)) : cleanQty;
          return [...prev, { ...item, unavailable: false, quantity: capped }];
        }
        return prev.map((existing, i) => {
          if (i !== idx) return existing;
          const nextQty = existing.quantity + cleanQty;
          const capped =
            existing.maxStock !== null
              ? Math.min(nextQty, Math.max(1, existing.maxStock))
              : nextQty;
          return { ...existing, unavailable: false, quantity: capped };
        });
      });
      setLastRemoved(null);
      setLastCompletedOrderCode(null);
      try {
        window.sessionStorage.removeItem(LAST_ORDER_KEY);
      } catch {
        // ignore
      }
      setToastMessage(`${item.name} agregado al carrito`);
      if (openOnAdd) {
        setDrawerOpen(true);
      }
    },
    []
  );

  const updateQty = useCallback((key: string, quantity: number) => {
    const clean = Math.round(quantity);
    setItems((prev) => {
      if (clean <= 0) {
        const found = prev.find((it) => it.key === key) || null;
        if (found) setLastRemoved(found);
        return prev.filter((it) => it.key !== key);
      }
      return prev.map((it) => {
        if (it.key !== key) return it;
        const capped = it.maxStock !== null ? Math.min(clean, Math.max(1, it.maxStock)) : clean;
        return { ...it, quantity: capped };
      });
    });
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => {
      const found = prev.find((it) => it.key === key) || null;
      if (found) setLastRemoved(found);
      return prev.filter((it) => it.key !== key);
    });
  }, []);

  const removeUnavailable = useCallback(() => {
    setItems((prev) => prev.filter((it) => !it.unavailable));
    setSyncNotice(null);
    setToastMessage('Artículos agotados retirados del carrito');
  }, []);

  const undoRemove = useCallback(() => {
    setLastRemoved((removed) => {
      if (!removed) return null;
      setItems((prev) => {
        if (prev.some((x) => x.key === removed.key)) return prev;
        return [...prev, removed];
      });
      setToastMessage(`${removed.name} restaurado`);
      return null;
    });
  }, []);

  // Limpieza SINCRÓNICA en memoria + localStorage (cero carritos fantasma post-compra)
  const clearCart = useCallback((completedOrderCode?: string) => {
    setItems([]);
    setLastRemoved(null);
    setSyncNotice(null);
    try {
      window.localStorage.removeItem(activeKeyRef.current);
      window.localStorage.removeItem(GUEST_KEY);
      window.localStorage.removeItem(LEGACY_KEY);
      if (completedOrderCode) {
        window.sessionStorage.setItem(LAST_ORDER_KEY, completedOrderCode);
        setLastCompletedOrderCode(completedOrderCode);
      }
    } catch {
      // ignore
    }
  }, []);

  const availableItems = useMemo(() => items.filter((it) => !it.unavailable), [items]);
  const unavailableCount = useMemo(
    () => items.filter((it) => Boolean(it.unavailable)).length,
    [items]
  );

  const totalCount = useMemo(
    () => availableItems.reduce((acc, it) => acc + it.quantity, 0),
    [availableItems]
  );

  const subtotalCrc = useMemo(
    () => availableItems.reduce((acc, it) => acc + it.unitPriceCrc * it.quantity, 0),
    [availableItems]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      availableItems,
      unavailableCount,
      totalCount,
      subtotalCrc,
      deliveryEstimate,
      setDeliveryEstimate,
      toastMessage,
      syncNotice,
      lastRemoved,
      lastCompletedOrderCode,
      drawerOpen,
      syncingCatalog,
      openDrawer,
      closeDrawer,
      syncWithCatalog,
      addItem,
      updateQty,
      removeItem,
      removeUnavailable,
      undoRemove,
      clearCart,
    }),
    [
      items,
      availableItems,
      unavailableCount,
      totalCount,
      subtotalCrc,
      deliveryEstimate,
      toastMessage,
      syncNotice,
      lastRemoved,
      lastCompletedOrderCode,
      drawerOpen,
      syncingCatalog,
      openDrawer,
      closeDrawer,
      syncWithCatalog,
      addItem,
      updateQty,
      removeItem,
      removeUnavailable,
      undoRemove,
      clearCart,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside CartProvider');
  }
  return ctx;
}
