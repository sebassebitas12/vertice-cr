import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  MessageSquare,
  Minus,
  Plus,
  ShieldCheck,
  Star,
  Truck,
  X,
} from 'lucide-react';
import {
  createProductQuestion,
  createProductReview,
  fetchExchangeRate,
  fetchProductBySlug,
  fetchProducts,
  fetchSupplies,
  fetchSupplyBySku,
} from '../api/catalogApi';
import {
  getCachedExchangeRate,
  getCachedProductDetail,
  getCachedProductSummary,
  getCachedProducts,
  getCachedSupplies,
  getCachedSupplyDetail,
} from '../api/catalogCache';
import { ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { usePreferences } from '../context/PreferencesContext';
import { fetchPublicSettings } from '../api/clientAreaApi';
import type { ExchangeRate, Product3D, Product3DDetail, Supply } from '../types/catalog';
import { formatCrc, formatSupplyTypeLabel, formatUsdFromCrc } from '../utils/format';
import {
  POLYMER_CATALOG,
  getPolymerFamily,
  getPolymerTierDeltaCrc,
  normalizePolymerValue,
} from '../constants/polymers';

interface ProductDetailPageProps {
  mode: 'product' | 'supply';
}

type DetailTab = 'details' | 'reviews' | 'questions';

const DETAIL_POLYMER_IDS = [
  'PLA',
  'PLA+',
  'PLA Matte',
  'PLA Silk',
  'PLA-CF',
  'PETG',
  'PETG-CF',
  'ASA',
  'TPU',
] as const;

const POLYMER_UPGRADE_OPTIONS = POLYMER_CATALOG.filter((p) =>
  (DETAIL_POLYMER_IDS as readonly string[]).includes(p.id)
).map((p) => ({
  id: p.id,
  label: p.label,
  note: `${p.tagEs} · hasta ${p.temp}`,
  tierCostCrc: p.tierCostCrc,
}));

function getPolymerDeltaCrc(basePolymer: string, targetPolymer: string): number {
  return getPolymerTierDeltaCrc(basePolymer, targetPolymer);
}

function getSwatchHex(colorName: string | null | undefined): string {
  const name = (colorName ?? '').toLowerCase();
  if (name.includes('negro') || name.includes('carbon')) return '#1e1f24';
  if (name.includes('blanco')) return '#eef0f4';
  if (name.includes('naranja')) return '#ff6a1f';
  if (name.includes('rojo') || name.includes('carmes')) return '#dc2626';
  if (name.includes('azul') || name.includes('marino') || name.includes('pacif')) return '#2563eb';
  if (name.includes('verde') || name.includes('esmerald') || name.includes('oliva')) return '#16a34a';
  if (name.includes('amarillo') || name.includes('oro') || name.includes('dorad')) return '#eab308';
  if (name.includes('morad') || name.includes('violet') || name.includes('lila')) return '#7c3aed';
  if (name.includes('terracot') || name.includes('cobre')) return '#c25938';
  if (name.includes('natural') || name.includes('arena') || name.includes('beige')) return '#d6cbb8';
  if (name.includes('turques') || name.includes('cian')) return '#06b6d4';
  if (name.includes('laton') || name.includes('latón') || name.includes('bronce')) return '#d4a24c';
  if (name.includes('acero') || name.includes('metal') || name.includes('inox')) return '#8b95a5';
  if (name.includes('gris') || name.includes('plata') || name.includes('fibra')) return '#6e7480';
  return '#4b5563';
}

function buildWarmProductDetail(slug: string | undefined): Product3DDetail | null {
  if (!slug) return null;
  const full = getCachedProductDetail(slug);
  if (full) return full;
  const summary = getCachedProductSummary(slug);
  if (!summary) return null;
  return {
    ...summary,
    availableFilaments: [],
    reviews: [],
    questions: [],
  };
}

export default function ProductDetailPage({ mode }: ProductDetailPageProps) {
  const { slug, sku } = useParams();
  return <ProductDetailContent key={`${mode}:${slug ?? sku ?? ''}`} mode={mode} slug={slug} sku={sku} />;
}

function ProductDetailContent({
  mode,
  slug,
  sku,
}: {
  mode: 'product' | 'supply';
  slug?: string;
  sku?: string;
}) {
  const { user } = useAuth();
  const { addItem } = useCart();
  const { locale } = usePreferences();
  const location = useLocation();
  const isEs = locale === 'es';
  const loginReturnUrl = `/acceso?next=${encodeURIComponent(location.pathname)}`;

  const [product, setProduct] = useState<Product3DDetail | null>(() =>
    mode === 'product' ? buildWarmProductDetail(slug) : null
  );
  const [supply, setSupply] = useState<Supply | null>(() =>
    mode === 'supply' && sku ? getCachedSupplyDetail(sku) : null
  );
  const [relatedProducts, setRelatedProducts] = useState<Product3D[]>(() =>
    (getCachedProducts() ?? []).filter((p) => p.slug !== slug).slice(0, 2)
  );
  const [relatedSupplies, setRelatedSupplies] = useState<Supply[]>(() =>
    (getCachedSupplies() ?? []).filter((s) => s.sku !== sku).slice(0, 2)
  );
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(() =>
    getCachedExchangeRate()
  );
  const [shippingGamCrc, setShippingGamCrc] = useState(2500);

  useEffect(() => {
    let active = true;
    fetchPublicSettings()
      .then((s) => {
        if (active && Number.isFinite(s.shippingGamCrc)) {
          setShippingGamCrc(s.shippingGamCrc);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const [loading, setLoading] = useState(() => {
    if (mode === 'product') return !buildWarmProductDetail(slug);
    return !(sku && getCachedSupplyDetail(sku));
  });
  const [error, setError] = useState<string | null>(null);

  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [selectedPolymer, setSelectedPolymer] = useState<string>(() => {
    const warm = mode === 'product' ? buildWarmProductDetail(slug) : null;
    if (!warm) return 'PLA+';
    return normalizePolymerValue(warm.defaultPolymer) ?? warm.defaultPolymer;
  });
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<DetailTab>('details');

  // Formularios de preguntas y reseñas (solo visibles con sesión)
  const [questionText, setQuestionText] = useState('');
  const [questionFeedback, setQuestionFeedback] = useState<string | null>(null);
  const [questionSubmitting, setQuestionSubmitting] = useState(false);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        // Todas las peticiones corren en paralelo (cero cascada)
        const mainPromise =
          mode === 'product' && slug
            ? fetchProductBySlug(slug)
            : mode === 'supply' && sku
            ? fetchSupplyBySku(sku)
            : Promise.reject(new Error('Artículo no especificado'));

        const [mainRes, rateRes, prodList, supList] = await Promise.all([
          mainPromise,
          fetchExchangeRate().catch(() => null),
          fetchProducts({ limit: 100 }).catch(() => ({ total: 0, items: [] as Product3D[] })),
          fetchSupplies({ limit: 100 }).catch(() => ({ total: 0, items: [] as Supply[] })),
        ]);

        if (cancelled) return;

        if (mode === 'product') {
          const detail = mainRes as Product3DDetail;
          setProduct(detail);
          const basePoly = normalizePolymerValue(detail.defaultPolymer) ?? detail.defaultPolymer;
          setSelectedPolymer(basePoly);
          const polyMatch =
            detail.availableFilaments.find((f) => f.inStock && normalizePolymerValue(f.polymer) === basePoly) ??
            detail.availableFilaments.find(
              (f) => f.inStock && getPolymerFamily(f.polymer) === getPolymerFamily(basePoly)
            );
          const fallbackMatch = detail.availableFilaments.find((f) => f.inStock);
          setSelectedColor(polyMatch?.colorName ?? fallbackMatch?.colorName ?? '');
        } else {
          setSupply(mainRes as Supply);
        }

        if (rateRes) setExchangeRate(rateRes);
        if (prodList.items.length > 0) {
          const currentCategory =
            mode === 'product' ? (mainRes as Product3DDetail).category : null;
          const others = prodList.items.filter((p) => p.slug !== slug);
          const sameCat = currentCategory
            ? others.filter((p) => p.category === currentCategory)
            : [];
          const diffCat = currentCategory
            ? others.filter((p) => p.category !== currentCategory)
            : others;
          setRelatedProducts([...sameCat, ...diffCat].slice(0, mode === 'product' ? 3 : 2));
        }
        if (supList.items.length > 0) {
          const currentSupply = mode === 'supply' ? (mainRes as Supply) : null;
          const others = supList.items.filter((s) => s.sku !== sku);
          const prioritized = currentSupply
            ? [
                ...others.filter(
                  (s) =>
                    (currentSupply.polymer && s.polymer === currentSupply.polymer) ||
                    s.supplyType === currentSupply.supplyType
                ),
                ...others.filter(
                  (s) =>
                    !(currentSupply.polymer && s.polymer === currentSupply.polymer) &&
                    s.supplyType !== currentSupply.supplyType
                ),
              ]
            : others;
          setRelatedSupplies(prioritized.slice(0, mode === 'supply' ? 2 : 1));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No pudimos cargar el producto');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [mode, slug, sku]);

  // Estrecho seguro: jamás desreferenciar nulo al cambiar entre /producto y /insumo
  const activeProduct = mode === 'product' ? product : null;
  const activeSupply = mode === 'supply' ? supply : null;

  const gallery = useMemo<string[]>(() => {
    const raw = activeProduct
      ? activeProduct.galleryUrls?.length
        ? activeProduct.galleryUrls
        : activeProduct.imageUrl
        ? [activeProduct.imageUrl]
        : []
      : activeSupply
      ? activeSupply.galleryUrls?.length
        ? activeSupply.galleryUrls
        : activeSupply.imageUrl
        ? [activeSupply.imageUrl]
        : []
      : [];
    return Array.from(new Set(raw.filter(Boolean)));
  }, [activeProduct, activeSupply]);

  const activePhoto = gallery[activeImageIdx] ?? gallery[0] ?? '';
  const sellRate = exchangeRate?.sellRate ?? 512;

  // Teclado y bloqueo de scroll cuando el lightbox de galería está abierto
  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
      if (e.key === 'ArrowRight' && gallery.length > 1) {
        setActiveImageIdx((idx) => (idx + 1) % gallery.length);
      }
      if (e.key === 'ArrowLeft' && gallery.length > 1) {
        setActiveImageIdx((idx) => (idx - 1 + gallery.length) % gallery.length);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxOpen, gallery.length]);

  const polymerDelta = useMemo(() => {
    if (!activeProduct) return 0;
    return getPolymerDeltaCrc(activeProduct.defaultPolymer, selectedPolymer);
  }, [activeProduct, selectedPolymer]);

  const heatDowngradeWarning =
    Boolean(activeProduct) &&
    activeProduct?.defaultPolymer === 'ASA' &&
    getPolymerFamily(selectedPolymer) === 'PLA';

  const finalUnitPriceCrc = activeProduct
    ? activeProduct.basePriceCrc + polymerDelta
    : activeSupply?.priceCrc ?? 0;

  const matchingColors = useMemo(() => {
    if (!activeProduct) return [];
    const exactPoly = activeProduct.availableFilaments.filter(
      (f) => normalizePolymerValue(f.polymer) === normalizePolymerValue(selectedPolymer)
    );
    const sameFamily =
      exactPoly.length > 0
        ? exactPoly
        : activeProduct.availableFilaments.filter(
            (f) => getPolymerFamily(f.polymer) === getPolymerFamily(selectedPolymer)
          );
    const source = sameFamily.length > 0 ? sameFamily : activeProduct.availableFilaments;
    const seen = new Set<string>();
    return source.filter((f) => {
      const key = f.colorName ?? '';
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [activeProduct, selectedPolymer]);

  // Color efectivo siempre sincronizado con las opciones visibles del polímero activo
  const effectiveColor = useMemo(() => {
    if (matchingColors.length === 0) return selectedColor;
    const exists = matchingColors.some((c) => c.colorName === selectedColor);
    if (exists) return selectedColor;
    return (
      matchingColors.find((c) => c.inStock)?.colorName ??
      matchingColors[0]?.colorName ??
      ''
    );
  }, [matchingColors, selectedColor]);

  const selectedPolymerInfo =
    POLYMER_UPGRADE_OPTIONS.find((opt) => opt.id === selectedPolymer) ??
    POLYMER_UPGRADE_OPTIONS[0];

  const handleAddToCart = () => {
    if (activeProduct) {
      addItem(
        {
          key: `PRODUCT:${activeProduct.slug}:${selectedPolymer}:${effectiveColor || 'std'}`,
          kind: 'PRODUCT_3D',
          id: activeProduct.id,
          slugOrSku: activeProduct.slug,
          name: activeProduct.name,
          imageUrl: activeProduct.imageUrl || activePhoto,
          polymer: selectedPolymer,
          colorName: effectiveColor || null,
          unitPriceCrc: finalUnitPriceCrc,
          maxStock: null,
        },
        quantity
      );
    } else if (activeSupply) {
      addItem(
        {
          key: `SUPPLY:${activeSupply.sku}`,
          kind: 'SUPPLY',
          id: activeSupply.id,
          slugOrSku: activeSupply.sku,
          name: activeSupply.name,
          imageUrl: activeSupply.imageUrl || activePhoto,
          polymer: activeSupply.polymer,
          colorName: activeSupply.colorName || null,
          unitPriceCrc: activeSupply.priceCrc,
          maxStock: activeSupply.stockQty,
        },
        quantity
      );
    }
  };

  const handleQuestionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProduct) return;
    if (questionText.trim().length < 5) {
      setQuestionFeedback('Escribí al menos 5 caracteres para enviar tu pregunta.');
      return;
    }
    setQuestionSubmitting(true);
    setQuestionFeedback(null);
    try {
      const res = await createProductQuestion(activeProduct.id, {
        questionText: questionText.trim(),
      });
      setProduct((prev) =>
        prev ? { ...prev, questions: [res.question, ...prev.questions] } : prev
      );
      setQuestionText('');
      setQuestionFeedback('Pregunta enviada. El taller te responderá pronto.');
    } catch (err) {
      setQuestionFeedback(
        err instanceof ApiError ? err.message : 'No pudimos enviar tu pregunta.'
      );
    } finally {
      setQuestionSubmitting(false);
    }
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeProduct) return;
    if (reviewComment.trim().length < 5) {
      setReviewFeedback('Escribí un comentario de al menos 5 caracteres.');
      return;
    }
    setReviewSubmitting(true);
    setReviewFeedback(null);
    try {
      const res = await createProductReview(activeProduct.id, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setProduct((prev) =>
        prev ? { ...prev, reviews: [res.review, ...prev.reviews] } : prev
      );
      setReviewComment('');
      setReviewFeedback('Reseña publicada correctamente.');
    } catch (err) {
      setReviewFeedback(
        err instanceof ApiError
          ? err.message
          : 'Solo clientes con pedido entregado pueden publicar una reseña.'
      );
    } finally {
      setReviewSubmitting(false);
    }
  };

  if (loading && !activeProduct && !activeSupply) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="matte-card h-[460px] rounded-2xl animate-pulse lg:col-span-7" />
          <div className="matte-card h-[460px] rounded-2xl animate-pulse lg:col-span-5" />
        </div>
      </main>
    );
  }

  if (error || (!activeProduct && !activeSupply)) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-20 text-center sm:px-6">
        <p className="font-display text-2xl font-bold text-[var(--text-primary)]">
          {error ?? 'Producto no encontrado'}
        </p>
        <Link
          to="/tienda"
          className="accent-btn mt-6 inline-flex items-center gap-2 rounded-full px-6 py-3 text-sm font-semibold"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a la tienda</span>
        </Link>
      </main>
    );
  }

  const title = activeProduct ? activeProduct.name : activeSupply?.name ?? '';
  const skuLabel = activeProduct
    ? activeProduct.sku ?? activeProduct.slug
    : activeSupply?.sku ?? '';
  const breadcrumbCategory = activeProduct
    ? activeProduct.category
    : activeSupply?.supplyType === 'FILAMENTO'
    ? 'Filamentos 1.75 mm'
    : 'Insumos y repuestos';
  const stockQty = activeSupply?.stockQty ?? null;
  const lowStock = stockQty !== null && stockQty > 0 && stockQty <= (activeSupply?.minStock ?? 3);

  return (
    <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6">
      {/* Migas de pan limpias */}
      <nav
        aria-label="Ruta"
        className="mb-5 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]"
      >
        <Link to="/tienda" className="hover:text-[var(--text-primary)]">
          {isEs ? 'Tienda' : 'Shop'}
        </Link>
        <span>›</span>
        <Link
          to={
            activeProduct
              ? `/tienda?tipo=piezas&cat=${encodeURIComponent(activeProduct.category)}`
              : '/tienda?tipo=insumos'
          }
          className="hover:text-[var(--text-primary)]"
        >
          {breadcrumbCategory}
        </Link>
        <span>›</span>
        <span className="font-medium text-[var(--text-primary)]">{title}</span>
      </nav>

      {/* BLOQUE PRINCIPAL EQUILIBRADO: GALERÍA ALINEADA + CAJA COMPACTA DE COMPRA */}
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
        {/* Izquierda (7 cols): Foto principal a todo el ancho + miniaturas horizontales + 3 garantías al ras */}
        <div className="lg:col-span-7 space-y-3.5">
          <div className="relative w-full overflow-hidden rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] aspect-[16/10]">
            {activePhoto && (
              <img
                src={activePhoto}
                alt={title}
                onClick={() => setLightboxOpen(true)}
                className="h-full w-full cursor-zoom-in object-cover"
              />
            )}
            <span className="absolute left-4 top-4 rounded-full bg-black/82 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
              {activeProduct
                ? activeProduct.stockMode === 'STOCK' && activeProduct.stockQty > 0
                  ? `${selectedPolymer} · ${activeProduct.stockQty} ${isEs ? 'en stock' : 'in stock'}`
                  : `${selectedPolymer} · ${isEs ? 'Bajo pedido' : 'Made to order'}`
                : activeSupply?.polymer ?? formatSupplyTypeLabel(activeSupply?.supplyType)}
            </span>

            {activeSupply && stockQty !== null && (
              <span
                className={`absolute right-4 top-4 rounded-full bg-black/82 px-3 py-1 text-xs font-semibold backdrop-blur-sm ${
                  stockQty <= 0 ? 'text-red-300' : lowStock ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {stockQty <= 0
                  ? 'Agotado'
                  : lowStock
                  ? `Quedan ${stockQty}`
                  : `${stockQty} en stock`}
              </span>
            )}

            <button
              type="button"
              onClick={() => setLightboxOpen(true)}
              className="absolute bottom-4 right-4 inline-flex items-center gap-1.5 rounded-full bg-black/80 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-[var(--accent)] transition cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>{isEs ? 'Ampliar' : 'Zoom'}</span>
            </button>
          </div>

          {gallery.length > 1 && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex gap-2.5 overflow-x-auto py-0.5">
                {gallery.map((url, idx) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setActiveImageIdx(idx)}
                    className={`relative h-16 w-22 shrink-0 overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition cursor-pointer ${
                      idx === activeImageIdx
                        ? 'border-[var(--accent)] ring-1 ring-[var(--accent)] opacity-100'
                        : 'border-[var(--hairline)] opacity-65 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={url}
                      alt={`${title} vista ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  </button>
                ))}
              </div>
              <span className="hidden shrink-0 text-[11px] text-[var(--text-muted)] sm:inline">
                {activeImageIdx + 1} / {gallery.length} · {isEs ? 'Clic en la foto para ampliar' : 'Click photo to zoom'}
              </span>
            </div>
          )}

          {/* 3 garantías alineadas exactamente al mismo ancho de la foto principal */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  Retiro gratis · ₡0
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">Desamparados, SJ</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
              <Truck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  Envío desde {formatCrc(shippingGamCrc)}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">Correos de CR</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-3">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  SINPE y PayPal
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">Garantía real 1 a 1</p>
              </div>
            </div>
          </div>
        </div>

        {/* Derecha (5 cols): Caja compacta alineada en altura con la galería */}
        <div data-voice-block="true" className="lg:col-span-5">
          <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>SKU: {skuLabel}</span>
              <span
                className={`rounded-full border px-2.5 py-0.5 font-semibold ${
                  activeSupply && (stockQty ?? 0) <= 0
                    ? 'border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 text-[var(--status-danger)]'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {activeProduct
                  ? activeProduct.stockMode === 'STOCK' && activeProduct.stockQty > 0
                    ? `Entrega hoy · ${activeProduct.stockQty} disponibles`
                    : 'Producción 1–2 días hábiles'
                  : (stockQty ?? 0) <= 0
                  ? 'Agotado temporalmente'
                  : 'Listo para entrega hoy'}
              </span>
            </div>

            <h1 className="font-display text-2xl font-bold leading-snug text-[var(--text-primary)]">
              {title}
            </h1>

            <div className="flex items-baseline justify-between gap-4 border-b border-[var(--hairline)] pb-3.5">
              <div>
                <p className="font-display text-3xl font-bold text-[var(--accent)]">
                  {formatCrc(finalUnitPriceCrc)}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {formatUsdFromCrc(finalUnitPriceCrc, sellRate)} · IVA incluido
                </p>
              </div>
              {activeProduct && (
                <span className="text-xs text-[var(--text-secondary)]">
                  {Number(activeProduct.estHours || 0).toFixed(1)} h de impresión
                </span>
              )}
            </div>

            {/* Selector de material + swatches circulares en 1 sola fila */}
            {activeProduct && (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isEs ? 'Material de fabricación:' : 'Choose material:'}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {POLYMER_UPGRADE_OPTIONS.map((opt) => {
                      const active = selectedPolymer === opt.id;
                      const basePoly =
                        normalizePolymerValue(activeProduct.defaultPolymer) ??
                        activeProduct.defaultPolymer;
                      const isBase = basePoly === opt.id;
                      const optDelta = getPolymerDeltaCrc(basePoly, opt.id);
                      const priceHint = isBase
                        ? 'Incluido'
                        : optDelta === 0
                        ? 'Sin recargo'
                        : `+${formatCrc(optDelta)}`;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedPolymer(opt.id)}
                          className={`rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <p className="font-display text-xs font-bold text-[var(--text-primary)]">
                            {opt.id}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {priceHint}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {selectedPolymerInfo.label}: {selectedPolymerInfo.note}
                  </p>
                  {heatDowngradeWarning && (
                    <p className="flex items-start gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        Esta pieza está pensada para sol directo o calor en ASA; en {selectedPolymer} solo se recomienda bajo techo.
                      </span>
                    </p>
                  )}
                </div>

                {matchingColors.length > 0 && (
                  <div>
                    <p className="mb-2.5 text-xs font-semibold text-[var(--text-secondary)]">
                      {isEs ? 'Color en taller:' : 'Workshop color:'}{' '}
                      <span className="text-[var(--text-primary)]">{effectiveColor}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {matchingColors.slice(0, 8).map((c) => {
                        const active = effectiveColor === c.colorName;
                        const hex = getSwatchHex(c.colorName);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            disabled={!c.inStock}
                            title={
                              c.inStock
                                ? c.colorName ?? 'Color'
                                : `${c.colorName ?? 'Color'} (agotado)`
                            }
                            aria-label={`Color ${c.colorName ?? ''}`}
                            onClick={() => setSelectedColor(c.colorName ?? '')}
                            className={`relative h-7 w-7 rounded-full border border-black/20 dark:border-white/25 transition cursor-pointer disabled:opacity-30 ${
                              active
                                ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface)] scale-105'
                                : 'hover:scale-105'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}

            {/* Especificaciones rápidas para Insumo / Filamento */}
            {activeSupply && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {activeSupply.polymer ? 'Polímero' : 'Tipo de repuesto'}
                  </p>
                  <p className="mt-0.5 font-display text-sm font-bold text-[var(--text-primary)]">
                    {activeSupply.polymer ??
                      (activeSupply.supplyType === 'BOQUILLA'
                        ? 'Boquilla FDM'
                        : activeSupply.supplyType === 'CAMA_PEI'
                        ? 'Superficie PEI'
                        : activeSupply.supplyType === 'ADHESIVO'
                        ? 'Adhesión / Secado'
                        : 'Repuesto de taller')}
                  </p>
                </div>
                {activeSupply.colorName && (
                  <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">Color / Acabado</p>
                    <p className="mt-0.5 flex items-center gap-2 font-display text-sm font-bold text-[var(--text-primary)]">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/20 dark:ring-white/25"
                        style={{ backgroundColor: getSwatchHex(activeSupply.colorName) }}
                      />
                      <span className="truncate">{activeSupply.colorName}</span>
                    </p>
                  </div>
                )}
                {activeSupply.diameterMm !== null && (
                  <div className="rounded-xl bg-[var(--bg-canvas)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {activeSupply.supplyType === 'FILAMENTO' ? 'Diámetro' : 'Orificio / Medida'}
                    </p>
                    <p className="mt-0.5 font-display text-sm font-bold text-[var(--text-primary)]">
                      {activeSupply.supplyType === 'FILAMENTO'
                        ? `${Number(activeSupply.diameterMm).toFixed(2)} mm ±0.02`
                        : `${Number(activeSupply.diameterMm).toFixed(2)} mm`}
                    </p>
                  </div>
                )}
                <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3">
                  <p className="text-[11px] text-[var(--text-muted)]">Disponibilidad real</p>
                  <p
                    className={`mt-0.5 font-display text-sm font-bold ${
                      activeSupply.stockQty <= 0
                        ? 'text-[var(--status-danger)]'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {activeSupply.stockQty <= 0 ? 'Agotado' : `${activeSupply.stockQty} unidades`}
                  </p>
                </div>
              </div>
            )}

            {/* Cantidad + Botón principal Agregar al carrito */}
            <div className="flex items-center gap-2.5 pt-1">
              <div className="inline-flex items-center rounded-full bg-[var(--bg-canvas)] p-1">
                <button
                  type="button"
                  aria-label="Restar cantidad"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-8 text-center font-display text-sm font-bold text-[var(--text-primary)]">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label="Sumar cantidad"
                  onClick={() =>
                    setQuantity((q) =>
                      stockQty !== null
                        ? Math.min(Math.max(1, stockQty), q + 1)
                        : Math.min(20, q + 1)
                    )
                  }
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={Boolean(activeSupply) && (stockQty ?? 0) <= 0}
                onClick={handleAddToCart}
                className="accent-btn flex-1 rounded-full py-3 px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                {activeSupply && (stockQty ?? 0) <= 0
                  ? 'Agotado'
                  : `Agregar al carrito · ${formatCrc(finalUnitPriceCrc * quantity)}`}
              </button>
            </div>

            {activeProduct && (
              <Link
                to={`/cotizar?base=${encodeURIComponent(activeProduct.slug)}`}
                className="matte-btn flex w-full items-center justify-center gap-2 rounded-full bg-[var(--bg-canvas)] py-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>
                  {isEs
                    ? '¿Ocupás otra medida o modificación? Pedir a medida →'
                    : 'Need different dimensions? Request custom print →'}
                </span>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* PESTAÑAS EN SITIO (CERO SALTOS CON ANCLAS) */}
      <section className="mt-10">
        <div className="flex flex-wrap gap-2 border-b border-[var(--hairline)] pb-3">
          {(
            [
              { id: 'details', label: isEs ? 'Detalles y ficha técnica' : 'Technical specs' },
              ...(activeProduct
                ? [
                    {
                      id: 'reviews' as const,
                      label: `${isEs ? 'Reseñas verificadas' : 'Verified reviews'} (${activeProduct.reviews.length})`,
                    },
                    {
                      id: 'questions' as const,
                      label: `${isEs ? 'Preguntas y respuestas' : 'Q&A'} (${activeProduct.questions.length})`,
                    },
                  ]
                : []),
            ] as { id: DetailTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-6">
          {activeTab === 'details' && (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12" data-voice-block="true">
              <div className="lg:col-span-7 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                  — {isEs ? 'Ingeniería y fabricación local' : 'Local fabrication quality'}
                </p>
                <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
                  {title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {activeProduct
                    ? activeProduct.description
                    : isEs
                    ? 'Insumo calibrado y almacenado con control de humedad en nuestra planta de Desamparados para asegurar extrusión estable y acabados limpios.'
                    : 'Calibrated workshop supply stored in controlled humidity at our Desamparados facility.'}
                </p>

                {activeProduct && (
                  <div className="space-y-2 pt-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      ¿Cuál material te conviene?
                    </p>
                    {POLYMER_UPGRADE_OPTIONS.map((opt) => (
                      <div
                        key={opt.id}
                        className="flex items-center justify-between rounded-xl bg-[var(--bg-surface)] px-4 py-3 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-[var(--text-primary)]">
                            {opt.label}
                          </span>
                          <span className="ml-2 text-[var(--text-secondary)]">{opt.note}</span>
                        </div>
                        {selectedPolymer === opt.id && (
                          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)]">
                            Elegido
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-2xl bg-[var(--bg-surface)] p-5">
                <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                  Ficha técnica de taller
                </p>
                <dl className="divide-y divide-[var(--hairline)] text-xs">
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[var(--text-muted)]">Categoría</dt>
                    <dd className="font-medium text-[var(--text-primary)]">{breadcrumbCategory}</dd>
                  </div>
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[var(--text-muted)]">Material</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      {activeProduct
                        ? selectedPolymer
                        : activeSupply?.polymer ?? formatSupplyTypeLabel(activeSupply?.supplyType)}
                    </dd>
                  </div>
                  {activeProduct && (
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">Tiempo real en máquina</dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        {Number(activeProduct.estHours || 0).toFixed(1)} horas · boquilla 0.4 mm
                      </dd>
                    </div>
                  )}
                  {activeSupply && (
                    <div className="flex justify-between py-2.5">
                      <dt className="text-[var(--text-muted)]">Impresoras compatibles</dt>
                      <dd className="font-medium text-[var(--text-primary)]">
                        Bambu Lab, Prusa, Creality, Anycubic
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between py-2.5">
                    <dt className="text-[var(--text-muted)]">Control de calidad</dt>
                    <dd className="font-medium text-[var(--text-primary)]">
                      Inspección 1 a 1 en Desamparados, CR
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {activeTab === 'reviews' && activeProduct && (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-4">
                {activeProduct.reviews.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                    Todavía no hay reseñas para esta pieza. Al recibir tu pedido podés compartir tu experiencia verificada.
                  </div>
                ) : (
                  activeProduct.reviews.map((rev) => (
                    <article
                      key={rev.id}
                      className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text-primary)]">
                            {rev.authorName}
                          </span>
                          {rev.isVerifiedPurchase && (
                            <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                              Compra verificada
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 text-[var(--accent)]">
                          {Array.from({ length: rev.rating }).map((_, idx) => (
                            <Star key={idx} className="h-3.5 w-3.5 fill-current" />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-[var(--text-secondary)]">{rev.comment}</p>
                    </article>
                  ))
                )}
              </div>

              <div className="lg:col-span-5">
                {user ? (
                  <form
                    onSubmit={(e) => void handleReviewSubmit(e)}
                    className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-4"
                  >
                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      Escribir una reseña
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-label={`Calificar con ${n} ${n === 1 ? 'estrella' : 'estrellas'}`}
                          onClick={() => setReviewRating(n)}
                          className={`p-1 cursor-pointer ${
                            n <= reviewRating ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          <Star className="h-5 w-5 fill-current" />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      required
                      minLength={5}
                      maxLength={1000}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Contá qué te pareció el acabado y resistencia..."
                      className="w-full resize-none rounded-xl bg-[var(--bg-canvas)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    {reviewFeedback && (
                      <p className="text-xs font-medium text-[var(--accent)]">{reviewFeedback}</p>
                    )}
                    <button
                      type="submit"
                      disabled={reviewSubmitting}
                      className="accent-btn w-full rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {reviewSubmitting ? 'Enviando...' : 'Publicar reseña'}
                    </button>
                  </form>
                ) : (
                  <div className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-3">
                    <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                      Reseñas solo de clientes verificados
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Iniciá sesión con tu cuenta para calificar piezas que ya recibiste.
                    </p>
                    <Link
                      to={loginReturnUrl}
                      className="accent-btn inline-flex rounded-full px-5 py-2 text-xs font-semibold"
                    >
                      Iniciar sesión
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'questions' && activeProduct && (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-4">
                {activeProduct.questions.length === 0 ? (
                  <div className="rounded-2xl bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
                    Aún no hay preguntas en esta pieza. Consultanos cualquier duda de medidas o resistencia.
                  </div>
                ) : (
                  activeProduct.questions.map((q) => (
                    <article
                      key={q.id}
                      className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-2.5"
                    >
                      <p className="flex items-start gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
                        <span>{q.questionText}</span>
                      </p>
                      {q.answerText ? (
                        <p className="rounded-xl bg-[var(--bg-canvas)] p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                          <strong className="text-[var(--accent)]">Taller Vértice CR:</strong>{' '}
                          {q.answerText}
                        </p>
                      ) : (
                        <p className="text-xs text-[var(--text-muted)]">
                          Pendiente de respuesta del taller.
                        </p>
                      )}
                    </article>
                  ))
                )}
              </div>

              <div className="lg:col-span-5">
                {user ? (
                  <form
                    onSubmit={(e) => void handleQuestionSubmit(e)}
                    className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-4"
                  >
                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      Hacer una pregunta al taller
                    </h3>
                    <textarea
                      rows={3}
                      required
                      minLength={5}
                      maxLength={1000}
                      value={questionText}
                      onChange={(e) => setQuestionText(e.target.value)}
                      placeholder="¿Duda sobre medidas, colores o resistencia?"
                      className="w-full resize-none rounded-xl bg-[var(--bg-canvas)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                    />
                    {questionFeedback && (
                      <p className="text-xs font-medium text-[var(--accent)]">{questionFeedback}</p>
                    )}
                    <button
                      type="submit"
                      disabled={questionSubmitting}
                      className="accent-btn w-full rounded-full py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {questionSubmitting ? 'Enviando...' : 'Enviar pregunta'}
                    </button>
                  </form>
                ) : (
                  <div className="rounded-2xl bg-[var(--bg-surface)] p-5 space-y-3">
                    <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                      ¿Tenés alguna duda sobre esta pieza?
                    </p>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Iniciá sesión para escribirle directo al taller y recibir respuesta en tu cuenta.
                    </p>
                    <Link
                      to={loginReturnUrl}
                      className="accent-btn inline-flex rounded-full px-5 py-2 text-xs font-semibold"
                    >
                      Iniciar sesión
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* TAMBIÉN TE PUEDE SERVIR */}
      {(relatedProducts.length > 0 || relatedSupplies.length > 0) && (
        <section className="mt-16">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold text-[var(--text-primary)]">
              También te puede servir
            </h2>
            <Link
              to="/tienda"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              <span>Ver catálogo completo</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((p) => (
              <Link
                key={p.id}
                to={`/producto/${p.slug}`}
                className="matte-card flex flex-col overflow-hidden rounded-2xl"
              >
                <div className="aspect-[16/10] overflow-hidden bg-[var(--bg-canvas)]">
                  {p.imageUrl && (
                    <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="p-4">
                  <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                    {p.name}
                  </p>
                  <p className="mt-1 font-display text-base font-bold text-[var(--accent)]">
                    {formatCrc(p.basePriceCrc)}
                  </p>
                </div>
              </Link>
            ))}
            {relatedSupplies.map((s) => (
              <Link
                key={s.id}
                to={`/insumo/${s.sku}`}
                className="matte-card flex flex-col overflow-hidden rounded-2xl"
              >
                <div className="aspect-[16/10] overflow-hidden bg-[var(--bg-canvas)]">
                  {s.imageUrl && (
                    <img src={s.imageUrl} alt={s.name} className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="p-4">
                  <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                    {s.name}
                  </p>
                  <p className="mt-1 font-display text-base font-bold text-[var(--accent)]">
                    {formatCrc(s.priceCrc)}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* LIGHTBOX DE GALERÍA CON NAVEGACIÓN ←/→ Y ESC */}
      {lightboxOpen && activePhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista ampliada de galería"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/92 p-4 backdrop-blur-sm"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="absolute left-5 top-5 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white">
            {activeImageIdx + 1} / {gallery.length}
          </div>
          <button
            type="button"
            aria-label="Cerrar vista ampliada"
            onClick={() => setLightboxOpen(false)}
            className="absolute right-5 top-5 rounded-full bg-white/10 p-2.5 text-white hover:bg-[var(--accent)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          {gallery.length > 1 && (
            <button
              type="button"
              aria-label="Foto anterior"
              onClick={(e) => {
                e.stopPropagation();
                setActiveImageIdx((idx) => (idx - 1 + gallery.length) % gallery.length);
              }}
              className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-[var(--accent)] transition cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <img
            src={activePhoto}
            alt={`${title} — vista ${activeImageIdx + 1}`}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-[86vw] rounded-2xl object-contain"
          />
          {gallery.length > 1 && (
            <button
              type="button"
              aria-label="Foto siguiente"
              onClick={(e) => {
                e.stopPropagation();
                setActiveImageIdx((idx) => (idx + 1) % gallery.length);
              }}
              className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-[var(--accent)] transition cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      )}
    </main>
  );
}
