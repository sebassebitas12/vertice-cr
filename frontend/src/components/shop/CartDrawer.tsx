import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { fetchExchangeRate, fetchProducts, fetchSupplies } from '../../api/catalogApi';
import { fetchPublicSettings } from '../../api/clientAreaApi';
import {
  getCachedExchangeRate,
  getCachedProducts,
  getCachedSupplies,
  setCachedExchangeRate,
  setCachedProducts,
  setCachedSupplies,
} from '../../api/catalogCache';
import { useAuth } from '../../context/AuthContext';
import { useCart, type DeliveryEstimateMode } from '../../context/CartContext';
import { usePreferences } from '../../context/PreferencesContext';
import type { CartItem, ExchangeRate, Product3D, Supply } from '../../types/catalog';
import { formatCrc, formatUsdFromCrc } from '../../utils/format';

const SHIPPING_COST_MAP: Record<DeliveryEstimateMode, number> = {
  RETIRO_TALLER: 0,
  GAM: 2800,
  FUERA_GAM: 3800,
};

function CartRow({
  item,
  formatPrice,
  onUpdateQty,
  onRemove,
  onNavigate,
}: {
  item: CartItem;
  formatPrice: (crc: number) => string;
  onUpdateQty: (key: string, qty: number) => void;
  onRemove: (key: string) => void;
  onNavigate: () => void;
}) {
  const href =
    item.kind === 'PRODUCT_3D'
      ? `/producto/${item.slugOrSku}`
      : `/insumo/${item.slugOrSku}`;
  const isUnavailable = Boolean(item.unavailable);
  const atLimit = !isUnavailable && item.maxStock !== null && item.quantity >= item.maxStock;

  return (
    <div
      className={`flex gap-4 border-b border-[var(--hairline)] py-4 transition last:border-b-0 ${
        isUnavailable ? 'opacity-60' : ''
      }`}
    >
      <Link
        to={href}
        onClick={onNavigate}
        className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-[var(--bg-surface)]"
      >
        {item.imageUrl ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-[var(--text-muted)]">
            <Package className="h-5 w-5" />
          </div>
        )}
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={href}
            onClick={onNavigate}
            className="block truncate text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
          >
            {item.name}
          </Link>
          {isUnavailable && (
            <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-500">
              Agotado
            </span>
          )}
        </div>

        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
          {[
            item.polymer,
            item.colorName,
            item.kind === 'PRODUCT_3D' ? 'Impresión 3D' : 'Entrega inmediata',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>

        {atLimit && item.maxStock !== null && (
          <p className="mt-1 text-[11px] font-medium text-[var(--accent)]">
            Máximo disponible en planta ({item.maxStock} u.)
          </p>
        )}

        <div className="mt-2.5 flex items-center justify-between gap-2">
          {isUnavailable ? (
            <span className="text-xs text-[var(--text-muted)]">
              No se cobrará al pagar
            </span>
          ) : (
            <div className="inline-flex items-center rounded-full bg-[var(--bg-surface)]">
              <button
                type="button"
                aria-label="Restar unidad"
                onClick={() => onUpdateQty(item.key, item.quantity - 1)}
                className="flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-7 text-center text-xs font-semibold text-[var(--text-primary)]">
                {item.quantity}
              </span>
              <button
                type="button"
                aria-label="Sumar unidad"
                disabled={atLimit}
                onClick={() => onUpdateQty(item.key, item.quantity + 1)}
                className="flex h-7 w-7 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-[var(--text-primary)]">
              {formatPrice(item.unitPriceCrc * item.quantity)}
            </span>
            <button
              type="button"
              aria-label={`Quitar ${item.name}`}
              onClick={() => onRemove(item.key)}
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CartDrawer() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { locale } = usePreferences();
  const isEs = locale === 'es';
  const {
    items,
    availableItems,
    unavailableCount,
    totalCount,
    subtotalCrc,
    deliveryEstimate,
    setDeliveryEstimate,
    syncNotice,
    lastRemoved,
    lastCompletedOrderCode,
    drawerOpen,
    closeDrawer,
    addItem,
    updateQty,
    removeItem,
    removeUnavailable,
    undoRemove,
  } = useCart();

  const [shippingRates, setShippingRates] = useState<{ gam: number; outside: number }>({
    gam: SHIPPING_COST_MAP.GAM,
    outside: SHIPPING_COST_MAP.FUERA_GAM,
  });
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(getCachedExchangeRate);
  const [catalogProducts, setCatalogProducts] = useState<Product3D[]>(
    () => getCachedProducts() ?? []
  );
  const [catalogSupplies, setCatalogSupplies] = useState<Supply[]>(
    () => getCachedSupplies() ?? []
  );

  // Bloqueo de scroll del body y cierre con Escape (ergonomía Baymard móvil/escritorio)
  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen, closeDrawer]);

  // Cargar tipo de cambio + catálogo cacheado para cross-sell contextual real
  useEffect(() => {
    if (!drawerOpen) return;
    let active = true;
    if (!exchangeRate) {
      fetchExchangeRate()
        .then((rate) => {
          if (!active) return;
          setExchangeRate(rate);
          setCachedExchangeRate(rate);
        })
        .catch(() => {});
    }
    if (catalogProducts.length === 0) {
      fetchProducts({ limit: 60 })
        .then((res) => {
          if (!active) return;
          setCatalogProducts(res.items);
          setCachedProducts(res.items);
        })
        .catch(() => {});
    }
    if (catalogSupplies.length === 0) {
      fetchSupplies({ limit: 40 })
        .then((res) => {
          if (!active) return;
          setCatalogSupplies(res.items);
          setCachedSupplies(res.items);
        })
        .catch(() => {});
    }
    fetchPublicSettings()
      .then((pub) => {
        if (!active) return;
        setShippingRates({
          gam: pub.shippingGamCrc || SHIPPING_COST_MAP.GAM,
          outside: pub.shippingOutsideGamCrc || SHIPPING_COST_MAP.FUERA_GAM,
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [drawerOpen, exchangeRate, catalogProducts.length, catalogSupplies.length]);

  const formatPrice = (crc: number) =>
    !isEs && exchangeRate?.sellRate
      ? formatUsdFromCrc(crc, exchangeRate.sellRate)
      : formatCrc(crc);

  // Cross-sell contextual (Regla de 2 artículos económicos en stock, sin saturar el cajón)
  const crossSellSuggestions = useMemo(() => {
    if (availableItems.length === 0) return [];
    const inCartIds = new Set(items.map((i) => i.id));
    const hasSupplyInCart = availableItems.some((i) => i.kind === 'SUPPLY');

    const picks: {
      key: string;
      kind: 'PRODUCT_3D' | 'SUPPLY';
      id: string;
      slugOrSku: string;
      name: string;
      imageUrl: string | null;
      polymer: string | null;
      unitPriceCrc: number;
      maxStock: number | null;
    }[] = [];

    if (hasSupplyInCart) {
      const hardware = catalogSupplies.filter(
        (s) =>
          s.isActive &&
          s.stockQty > 0 &&
          s.supplyType !== 'FILAMENTO' &&
          !inCartIds.has(s.id) &&
          s.priceCrc <= 12000
      );
      for (const s of hardware.slice(0, 2)) {
        picks.push({
          key: `SUPPLY:${s.sku}`,
          kind: 'SUPPLY',
          id: s.id,
          slugOrSku: s.sku,
          name: s.name,
          imageUrl: s.imageUrl,
          polymer: s.polymer,
          unitPriceCrc: s.priceCrc,
          maxStock: s.stockQty,
        });
      }
    }

    if (picks.length < 2) {
      const addOns = catalogProducts
        .filter(
          (p) =>
            p.isPublished &&
            p.stockMode === 'STOCK' &&
            p.stockQty > 0 &&
            p.basePriceCrc <= 8500 &&
            !inCartIds.has(p.id)
        )
        .sort((a, b) => a.basePriceCrc - b.basePriceCrc);

      for (const p of addOns) {
        if (picks.length >= 2) break;
        picks.push({
          key: `PRODUCT:${p.slug}:${p.defaultPolymer}`,
          kind: 'PRODUCT_3D',
          id: p.id,
          slugOrSku: p.slug,
          name: p.name,
          imageUrl: p.imageUrl,
          polymer: p.defaultPolymer,
          unitPriceCrc: p.basePriceCrc,
          maxStock: null,
        });
      }
    }

    return picks.slice(0, 2);
  }, [availableItems, items, catalogProducts, catalogSupplies]);

  if (!drawerOpen) return null;

  const pieces = items.filter((i) => i.kind === 'PRODUCT_3D');
  const supplies = items.filter((i) => i.kind === 'SUPPLY');
  const shippingCrc =
    deliveryEstimate === 'RETIRO_TALLER'
      ? 0
      : deliveryEstimate === 'GAM'
      ? shippingRates.gam
      : shippingRates.outside;
  const estimatedTotalCrc = subtotalCrc + shippingCrc;

  const goCheckout = () => {
    closeDrawer();
    if (!user) {
      navigate('/acceso?next=/checkout');
    } else {
      navigate('/checkout');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Carrito de compras"
    >
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs"
        onClick={closeDrawer}
      />

      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--hairline)] bg-[var(--bg-canvas)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Tu carrito ({totalCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Cerrar carrito"
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="dark-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {lastRemoved && (
            <div className="flex items-center justify-between gap-3 border-b border-[var(--hairline)] pb-3 text-xs text-[var(--text-primary)]">
              <span className="truncate font-medium">Quitaste «{lastRemoved.name}»</span>
              <button
                type="button"
                onClick={undoRemove}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Deshacer
              </button>
            </div>
          )}

          {syncNotice && (
            <div className="flex items-start justify-between gap-2 border-b border-[var(--hairline)] pb-3 text-xs text-[var(--text-secondary)]">
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>{syncNotice}</span>
              </span>
              {unavailableCount > 0 && (
                <button
                  type="button"
                  onClick={removeUnavailable}
                  className="shrink-0 font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  Limpiar
                </button>
              )}
            </div>
          )}

          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              {lastCompletedOrderCode ? (
                <Link
                  to="/mis-pedidos"
                  onClick={closeDrawer}
                  className="mb-8 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Pedido {lastCompletedOrderCode} listo · ver estado</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              ) : null}

              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-surface)] text-[var(--text-muted)]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Tu carrito está vacío
              </p>
              <p className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]">
                Agregá piezas 3D o filamentos e insumos en stock para iniciar tu pedido.
              </p>
              <Link
                to="/tienda"
                onClick={closeDrawer}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
              >
                Explorar tienda
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <>
              {pieces.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>
                      Piezas 3D ({pieces.filter((p) => !p.unavailable).reduce((a, b) => a + b.quantity, 0)})
                    </span>
                    <span>Taller Desamparados</span>
                  </div>
                  <div className="space-y-2.5">
                    {pieces.map((item) => (
                      <CartRow
                        key={item.key}
                        item={item}
                        formatPrice={formatPrice}
                        onUpdateQty={updateQty}
                        onRemove={removeItem}
                        onNavigate={closeDrawer}
                      />
                    ))}
                  </div>
                </section>
              )}

              {supplies.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>
                      Filamentos e insumos ({supplies.filter((s) => !s.unavailable).reduce((a, b) => a + b.quantity, 0)})
                    </span>
                    <span>Stock inmediato</span>
                  </div>
                  <div className="space-y-2.5">
                    {supplies.map((item) => (
                      <CartRow
                        key={item.key}
                        item={item}
                        formatPrice={formatPrice}
                        onUpdateQty={updateQty}
                        onRemove={removeItem}
                        onNavigate={closeDrawer}
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* Cross-sell contextual (Regla de 2, 1-tap, nunca mueve el CTA sticky) */}
              {crossSellSuggestions.length > 0 && (
                <section className="border-t border-[var(--hairline)] pt-4">
                  <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Complementos útiles en stock hoy
                  </p>
                  <div className="space-y-2">
                    {crossSellSuggestions.map((sug) => {
                      const sugHref =
                        sug.kind === 'PRODUCT_3D'
                          ? `/producto/${sug.slugOrSku}`
                          : `/insumo/${sug.slugOrSku}`;
                      return (
                        <div key={sug.key} className="flex items-center gap-3 py-1">
                          <Link
                            to={sugHref}
                            onClick={closeDrawer}
                            className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-surface)]"
                          >
                            {sug.imageUrl && (
                              <img
                                src={sug.imageUrl}
                                alt={sug.name}
                                className="h-full w-full object-cover"
                              />
                            )}
                          </Link>
                          <div className="min-w-0 flex-1">
                            <Link
                              to={sugHref}
                              onClick={closeDrawer}
                              className="block truncate text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
                            >
                              {sug.name}
                            </Link>
                            <p className="text-xs font-bold text-[var(--accent)]">
                              {formatPrice(sug.unitPriceCrc)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => addItem(sug, 1, false)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Sumar
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {availableItems.length > 0 && (
          <div className="border-t border-[var(--hairline)] bg-[var(--bg-canvas)] px-5 py-4 space-y-3">
            {/* Estimador transparente de entrega (Baymard: cero costos sorpresa) */}
            <div className="grid grid-cols-3 gap-1 rounded-full bg-[var(--bg-surface)] p-1">
              {(
                [
                  { id: 'RETIRO_TALLER', label: 'Retiro ₡0', icon: Store },
                  { id: 'GAM', label: `GAM ${formatPrice(shippingRates.gam)}`, icon: Truck },
                  { id: 'FUERA_GAM', label: `Fuera ${formatPrice(shippingRates.outside)}`, icon: Truck },
                ] as const
              ).map((opt) => {
                const active = deliveryEstimate === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDeliveryEstimate(opt.id)}
                    className={`flex items-center justify-center gap-1 rounded-full px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Subtotal ({totalCount} u.)</span>
                <span>{formatPrice(subtotalCrc)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>
                  {deliveryEstimate === 'RETIRO_TALLER'
                    ? 'Retiro en Desamparados'
                    : deliveryEstimate === 'GAM'
                    ? 'Correos CR · GAM'
                    : 'Correos CR · Fuera de GAM'}
                </span>
                <span className={shippingCrc === 0 ? 'font-semibold text-[var(--text-primary)]' : ''}>
                  {shippingCrc === 0 ? 'Gratis' : formatPrice(shippingCrc)}
                </span>
              </div>
              <div className="flex items-baseline justify-between pt-1 border-t border-[var(--hairline)]">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  Total estimado (IVA inc.)
                </span>
                <span className="font-display text-xl font-bold text-[var(--text-primary)]">
                  {formatPrice(estimatedTotalCrc)}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={goCheckout}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                {user ? 'Continuar al pago' : 'Ingresar y continuar al pago'}
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                to="/carrito"
                onClick={closeDrawer}
                className="block py-1 text-center text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Ver espacio completo del carrito
              </Link>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
