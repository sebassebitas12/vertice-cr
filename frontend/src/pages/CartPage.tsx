import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { fetchExchangeRate, fetchProducts, fetchSupplies } from '../api/catalogApi';
import { fetchPublicSettings } from '../api/clientAreaApi';
import {
  getCachedExchangeRate,
  getCachedProducts,
  getCachedSupplies,
  setCachedExchangeRate,
  setCachedProducts,
  setCachedSupplies,
} from '../api/catalogCache';
import { useAuth } from '../context/AuthContext';
import { useCart, type DeliveryEstimateMode } from '../context/CartContext';
import { usePreferences } from '../context/PreferencesContext';
import type { ExchangeRate, Product3D, Supply } from '../types/catalog';
import { formatCrc, formatUsdFromCrc } from '../utils/format';

const SHIPPING_COST_MAP: Record<DeliveryEstimateMode, number> = {
  RETIRO_TALLER: 0,
  GAM: 2800,
  FUERA_GAM: 3800,
};

export default function CartPage() {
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
    syncWithCatalog,
    addItem,
    updateQty,
    removeItem,
    removeUnavailable,
    undoRemove,
    clearCart,
  } = useCart();

  const [confirmClear, setConfirmClear] = useState(false);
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

  useEffect(() => {
    void syncWithCatalog();
  }, [syncWithCatalog]);

  useEffect(() => {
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
  }, [exchangeRate, catalogProducts.length, catalogSupplies.length]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = window.setTimeout(() => setConfirmClear(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmClear]);

  const formatPrice = (crc: number) =>
    !isEs && exchangeRate?.sellRate
      ? formatUsdFromCrc(crc, exchangeRate.sellRate)
      : formatCrc(crc);

  const pieces = items.filter((i) => i.kind === 'PRODUCT_3D');
  const supplies = items.filter((i) => i.kind === 'SUPPLY');
  const shippingCrc =
    deliveryEstimate === 'RETIRO_TALLER'
      ? 0
      : deliveryEstimate === 'GAM'
      ? shippingRates.gam
      : shippingRates.outside;
  const estimatedTotalCrc = subtotalCrc + shippingCrc;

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
      for (const s of catalogSupplies
        .filter((x) => x.isActive && x.stockQty > 0 && x.supplyType !== 'FILAMENTO' && !inCartIds.has(x.id))
        .slice(0, 2)) {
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
      for (const p of catalogProducts
        .filter((x) => x.isPublished && x.stockMode === 'STOCK' && x.stockQty > 0 && x.basePriceCrc <= 8500 && !inCartIds.has(x.id))
        .sort((a, b) => a.basePriceCrc - b.basePriceCrc)) {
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

  const handleCheckout = () => {
    navigate(user ? '/checkout' : '/acceso?next=/checkout');
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/tienda"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Seguir comprando en Tienda
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
            Tu carrito ({totalCount})
          </h1>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
              } else {
                clearCart();
                setConfirmClear(false);
              }
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              confirmClear
                ? 'bg-red-500 text-white'
                : 'text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500'
            }`}
          >
            {confirmClear ? '¿Confirmar vaciar carrito?' : 'Vaciar carrito'}
          </button>
        )}
      </div>

      {lastRemoved && (
        <div className="mb-6 flex items-center justify-between gap-4 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--text-primary)]">
          <span className="font-medium">Quitaste «{lastRemoved.name}» del carrito.</span>
          <button
            type="button"
            onClick={undoRemove}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Deshacer
          </button>
        </div>
      )}

      {syncNotice && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span>{syncNotice}</span>
          </span>
          {unavailableCount > 0 && (
            <button
              type="button"
              onClick={removeUnavailable}
              className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              Quitar no disponibles ({unavailableCount})
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div className="matte-card rounded-2xl p-10 text-center sm:p-12">
          {lastCompletedOrderCode && (
            <Link
              to="/mis-pedidos"
              className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--accent)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Pedido {lastCompletedOrderCode} listo · ver estado</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}

          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bg-canvas)] text-[var(--text-muted)]">
            <ShoppingBag className="h-6 w-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
            Todavía no agregaste productos
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            Explorá las piezas 3D de línea o nuestros filamentos e insumos con entrega inmediata en Costa Rica.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/tienda"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Ir a la tienda
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/cotizar"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-6 py-3 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
            >
              Cotizar una pieza a medida
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {[
              { title: 'Piezas 3D de catálogo', badge: 'Taller Desamparados', list: pieces },
              { title: 'Filamentos e insumos en stock', badge: 'Despacho inmediato', list: supplies },
            ]
              .filter((g) => g.list.length > 0)
              .map((group) => (
                <section key={group.title} className="matte-card space-y-4 rounded-2xl p-5">
                  <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3">
                    <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                      {group.title}
                    </h2>
                    <span className="rounded-full bg-[var(--bg-canvas)] px-3 py-1 text-xs text-[var(--text-secondary)]">
                      {group.badge}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {group.list.map((item) => {
                      const href =
                        item.kind === 'PRODUCT_3D'
                          ? `/producto/${item.slugOrSku}`
                          : `/insumo/${item.slugOrSku}`;
                      const isUnavailable = Boolean(item.unavailable);
                      const atMax = !isUnavailable && item.maxStock !== null && item.quantity >= item.maxStock;
                      return (
                        <div
                          key={item.key}
                          className={`flex flex-col gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
                            isUnavailable
                              ? 'border-red-500/30 bg-[var(--bg-canvas)] opacity-70'
                              : 'border-[var(--hairline)] bg-[var(--bg-canvas)]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-3.5">
                            <Link
                              to={href}
                              className="h-18 w-18 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-surface)]"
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
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <Link
                                  to={href}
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
                                  item.polymer ? `Material: ${item.polymer}` : null,
                                  item.colorName,
                                  `${formatPrice(item.unitPriceCrc)} c/u`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                              {atMax && item.maxStock !== null && (
                                <p className="mt-1 text-[11px] font-medium text-[var(--accent)]">
                                  Alcanzaste el stock máximo disponible ({item.maxStock} u.)
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-4 sm:justify-end">
                            {isUnavailable ? (
                              <span className="text-xs text-[var(--text-muted)]">No disponible</span>
                            ) : (
                              <div className="inline-flex items-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)]">
                                <button
                                  type="button"
                                  aria-label="Restar unidad"
                                  onClick={() => updateQty(item.key, item.quantity - 1)}
                                  className="flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="min-w-8 text-center text-sm font-semibold">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Sumar unidad"
                                  disabled={atMax}
                                  onClick={() => updateQty(item.key, item.quantity + 1)}
                                  className="flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}

                            <span className="min-w-22 text-right text-sm font-bold text-[var(--text-primary)]">
                              {formatPrice(item.unitPriceCrc * item.quantity)}
                            </span>

                            <button
                              type="button"
                              onClick={() => removeItem(item.key)}
                              aria-label={`Quitar ${item.name}`}
                              className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}

            {crossSellSuggestions.length > 0 && (
              <section className="matte-card rounded-2xl p-5">
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Complementos útiles disponibles hoy
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {crossSellSuggestions.map((sug) => {
                    const sugHref =
                      sug.kind === 'PRODUCT_3D'
                        ? `/producto/${sug.slugOrSku}`
                        : `/insumo/${sug.slugOrSku}`;
                    return (
                      <div
                        key={sug.key}
                        className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3"
                      >
                        <Link
                          to={sugHref}
                          className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-surface)]"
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
                            className="block truncate text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent)]"
                          >
                            {sug.name}
                          </Link>
                          <p className="mt-0.5 text-sm font-bold text-[var(--accent)]">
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
          </div>

          <aside className="matte-card sticky top-24 h-fit space-y-5 rounded-2xl p-6">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Resumen de compra
            </h2>

            {/* Selector transparente de modalidad de entrega */}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Estimá tu entrega
              </p>
              <div className="space-y-1.5">
                {(
                  [
                    {
                      id: 'RETIRO_TALLER',
                      title: 'Retiro en Desamparados',
                      sub: 'L–S · 9:00 a. m. – 6:00 p. m.',
                      price: 'Gratis',
                      icon: Store,
                    },
                    {
                      id: 'GAM',
                      title: 'Correos CR · Dentro del GAM',
                      sub: '1 a 2 días hábiles con guía',
                      price: formatPrice(shippingRates.gam),
                      icon: Truck,
                    },
                    {
                      id: 'FUERA_GAM',
                      title: 'Correos CR · Fuera del GAM',
                      sub: '2 a 3 días hábiles con guía',
                      price: formatPrice(shippingRates.outside),
                      icon: Truck,
                    },
                  ] as const
                ).map((opt) => {
                  const active = deliveryEstimate === opt.id;
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDeliveryEstimate(opt.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">
                            {opt.title}
                          </span>
                          <span className="block text-[11px] text-[var(--text-muted)]">
                            {opt.sub}
                          </span>
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-xs font-bold ${
                          opt.id === 'RETIRO_TALLER'
                            ? 'text-emerald-500'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.price}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-[var(--hairline)] pt-4 text-sm">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Artículos ({totalCount})</span>
                <span>{formatPrice(subtotalCrc)}</span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Entrega estimada</span>
                <span className={shippingCrc === 0 ? 'font-semibold text-emerald-500' : ''}>
                  {shippingCrc === 0 ? 'Gratis' : formatPrice(shippingCrc)}
                </span>
              </div>
              <div className="flex justify-between border-t border-[var(--hairline)] pt-3 text-base font-bold text-[var(--text-primary)]">
                <span>Total estimado</span>
                <span>{formatPrice(estimatedTotalCrc)}</span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Todos los precios publicados incluyen el 13 % de IVA.
              </p>
            </div>

            <button
              type="button"
              disabled={availableItems.length === 0}
              onClick={handleCheckout}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-45 cursor-pointer"
            >
              {user ? 'Continuar al pago' : 'Ingresar y pagar'}
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="flex items-start gap-2 rounded-xl bg-[var(--bg-canvas)] p-3 text-[11px] text-[var(--text-muted)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>
                Inspección dimensional antes de entrega y garantía de reposición 1 a 1 por 30 días hábiles (Ley N.° 7472).
              </span>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
