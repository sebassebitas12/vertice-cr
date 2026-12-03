import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { CartItem } from '../types/catalog';

interface CartContextValue {
  items: CartItem[];
  totalCount: number;
  subtotalCrc: number;
  toastMessage: string | null;
  addItem: (item: Omit<CartItem, 'quantity'>, qty?: number) => void;
  updateQty: (key: string, quantity: number) => void;
  removeItem: (key: string) => void;
  clearCart: () => void;
}

const STORAGE_KEY = 'vertice_cart_v1';

function loadInitialCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(loadInitialCart);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore storage write failures
    }
  }, [items]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const addItem = useCallback((item: Omit<CartItem, 'quantity'>, qty = 1) => {
    const cleanQty = Math.max(1, Math.round(qty));
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.key === item.key);
      if (idx === -1) {
        const capped = item.maxStock !== null ? Math.min(cleanQty, Math.max(1, item.maxStock)) : cleanQty;
        return [...prev, { ...item, quantity: capped }];
      }
      return prev.map((existing, i) => {
        if (i !== idx) return existing;
        const nextQty = existing.quantity + cleanQty;
        const capped =
          existing.maxStock !== null ? Math.min(nextQty, Math.max(1, existing.maxStock)) : nextQty;
        return { ...existing, quantity: capped };
      });
    });
    setToastMessage(`${item.name} agregado al carrito`);
  }, []);

  const updateQty = useCallback((key: string, quantity: number) => {
    const clean = Math.round(quantity);
    setItems((prev) =>
      prev
        .map((it) => {
          if (it.key !== key) return it;
          if (clean <= 0) return null;
          const capped = it.maxStock !== null ? Math.min(clean, Math.max(1, it.maxStock)) : clean;
          return { ...it, quantity: capped };
        })
        .filter((x): x is CartItem => x !== null)
    );
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const totalCount = useMemo(
    () => items.reduce((acc, it) => acc + it.quantity, 0),
    [items]
  );

  const subtotalCrc = useMemo(
    () => items.reduce((acc, it) => acc + it.unitPriceCrc * it.quantity, 0),
    [items]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      totalCount,
      subtotalCrc,
      toastMessage,
      addItem,
      updateQty,
      removeItem,
      clearCart,
    }),
    [items, totalCount, subtotalCrc, toastMessage, addItem, updateQty, removeItem, clearCart]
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
