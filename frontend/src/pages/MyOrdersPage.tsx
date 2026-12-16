import { Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Package,
  Palette,
  RefreshCw,
  Sparkles,
  Star,
  Truck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  cancelMyOrder,
  listMyOrders,
  listMyQuotes,
  rejectMyQuote,
  resubmitSinpeProof,
  submitItemReview,
  type ClientQuoteRequestDto,
  type OrderDto,
  type OrderItemDto,
  type QuoteVersionDto,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';
import { formatCrc } from '../utils/format';
import CustomSelect from '../components/ui/CustomSelect';
import { lazyWithRetry } from '../utils/lazyWithRetry';

import type { FilamentColorSelection } from '../components/three/QuoteModelPreview';

const QuoteModelPreview = lazyWithRetry(() => import('../components/three/QuoteModelPreview'));

const MAX_SINPE_PROOF_BYTES = 5 * 1024 * 1024;
const ALLOWED_SINPE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
const ALLOWED_SINPE_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

type TypeFilter = 'all' | 'order' | 'quote';
type StatusFilter =
  | 'all'
  | 'active'
  | 'waiting_quote'
  | 'quoted'
  | 'production'
  | 'delivery'
  | 'closed';

type UnifiedRecord =
  | { kind: 'order'; id: string; createdAt: string; data: OrderDto; quote?: ClientQuoteRequestDto }
  | { kind: 'quote'; id: string; createdAt: string; data: ClientQuoteRequestDto };

const ACTIVE_QUOTE_STATUSES = ['RECIBIDA', 'EN_REVISION', 'COTIZADA'];
const CLOSED_ORDER_STATUSES = ['ENTREGADO', 'CANCELADO'];
const CLOSED_QUOTE_STATUSES = ['APROBADA', 'RECHAZADA', 'CANCELADA'];

function formatDateCr(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-CR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getPublishedQuote(qr: ClientQuoteRequestDto): QuoteVersionDto | null {
  const q = qr.latestQuote;
  if (!q) return null;
  if (!['ENVIADA', 'ACEPTADA', 'VENCIDA'].includes(q.status)) return null;
  if (!Number.isFinite(q.totalCrc) || q.totalCrc <= 0) return null;
  return q;
}

function isQuoteExpired(q: QuoteVersionDto | null): boolean {
  if (!q) return false;
  if (q.status === 'VENCIDA') return true;
  if (!q.validUntil) return false;
  const endOfDay = new Date(`${q.validUntil}T23:59:59`);
  return !Number.isNaN(endOfDay.getTime()) && endOfDay.getTime() < Date.now();
}

function getOrderStatusMeta(order: OrderDto): { label: string; badgeClass: string } {
  switch (order.status) {
    case 'PENDIENTE_PAGO':
      return {
        label: order.latestPayment?.status === 'RECHAZADO' ? 'Comprobante observado' : 'Validando pago',
        badgeClass: 'badge-warn',
      };
    case 'PAGADO':
      return { label: 'Pagado', badgeClass: 'badge-success' };
    case 'EN_PRODUCCION':
      return { label: 'En producción', badgeClass: 'badge-warn' };
    case 'LISTO':
      return {
        label: order.deliveryMethod === 'RETIRO_TALLER' ? 'Lista para retiro' : 'Listo para envío',
        badgeClass: 'badge-success',
      };
    case 'ENVIADO':
      return { label: 'En camino', badgeClass: 'badge-info' };
    case 'ENTREGADO':
      return { label: 'Entregada', badgeClass: 'badge-success' };
    case 'CANCELADO':
      return { label: 'Cancelado', badgeClass: 'badge-danger' };
    default:
      return {
        label: 'En seguimiento',
        badgeClass: 'border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
      };
  }
}

function getQuoteStatusMeta(qr: ClientQuoteRequestDto): { label: string; badgeClass: string } {
  const published = getPublishedQuote(qr);
  const expired = isQuoteExpired(published);

  switch (qr.status) {
    case 'RECIBIDA':
      return {
        label: 'Recibida · Esperando cotización',
        badgeClass: 'border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
      };
    case 'EN_REVISION':
      return { label: 'En revisión · Esperando cotización', badgeClass: 'badge-info' };
    case 'COTIZADA':
      if (!published) {
        return {
          label: 'Esperando cotización',
          badgeClass: 'border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
        };
      }
      if (expired) {
        return { label: 'Cotización vencida', badgeClass: 'badge-warn' };
      }
      return {
        label: 'Cotización lista',
        badgeClass: 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]',
      };
    case 'APROBADA':
      return { label: 'Aprobada', badgeClass: 'badge-success' };
    case 'RECHAZADA':
      return { label: 'Rechazada', badgeClass: 'badge-danger' };
    case 'CANCELADA':
      return { label: 'Cancelada', badgeClass: 'badge-danger' };
    default:
      return {
        label: 'Esperando cotización',
        badgeClass: 'border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]',
      };
  }
}

function getOrderTimeline(order: OrderDto) {
  const stepOrder = ['PENDIENTE_PAGO', 'PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO'];
  const currentPos = stepOrder.indexOf(order.status);
  const thirdLabel = order.deliveryMethod === 'RETIRO_TALLER' ? 'Lista para retiro' : 'En camino';

  return [
    {
      label: 'Pago confirmado',
      done: currentPos >= 1,
      current: currentPos === 0,
      detail:
        order.latestPayment?.method === 'PAYPAL_SANDBOX' ? 'PayPal' : 'SINPE Móvil',
    },
    {
      label: 'En producción',
      done: currentPos >= 3,
      current: currentPos === 1 || currentPos === 2,
      detail: 'Taller Desamparados',
    },
    {
      label: thirdLabel,
      done: currentPos >= 5,
      current: currentPos === 3 || currentPos === 4,
      detail: order.trackingCode ? `Guía ${order.trackingCode}` : order.deliveryMethod === 'RETIRO_TALLER' ? 'Retiro en taller' : 'Correos de CR',
    },
    {
      label: 'Entregada',
      done: currentPos === 5,
      current: false,
      detail: currentPos === 5 ? formatDateCr(order.updatedAt) : 'Pendiente',
    },
  ];
}

function getQuoteTimeline(qr: ClientQuoteRequestDto) {
  const published = getPublishedQuote(qr);
  const pos =
    qr.status === 'RECIBIDA'
      ? 0
      : qr.status === 'EN_REVISION'
      ? 1
      : qr.status === 'COTIZADA'
      ? published
        ? 2
        : 1
      : qr.status === 'APROBADA'
      ? 3
      : 2;

  return [
    { label: 'Recibida', done: pos >= 1, current: pos === 0, detail: formatDateCr(qr.createdAt) },
    { label: 'Revisión del taller', done: pos >= 2, current: pos === 1, detail: 'Medidas y material' },
    {
      label: 'Precio enviado',
      done: pos >= 3,
      current: pos === 2 && qr.status === 'COTIZADA',
      detail: published
        ? formatCrc(published.totalCrc)
        : CLOSED_QUOTE_STATUSES.includes(qr.status)
        ? 'No emitida'
        : 'Esperando cotización',
    },
    {
      label: qr.status === 'RECHAZADA' ? 'Rechazada' : qr.status === 'CANCELADA' ? 'Cancelada' : 'Aprobada',
      done: qr.status === 'APROBADA',
      current: qr.status === 'RECHAZADA' || qr.status === 'CANCELADA',
      detail: CLOSED_QUOTE_STATUSES.includes(qr.status) ? formatDateCr(qr.updatedAt) : 'Paso final',
    },
  ];
}

function matchesStatusFilter(item: UnifiedRecord, filter: StatusFilter): boolean {
  if (filter === 'all') return true;
  if (item.kind === 'order') {
    const s = item.data.status;
    switch (filter) {
      case 'active':
        return !CLOSED_ORDER_STATUSES.includes(s);
      case 'waiting_quote':
      case 'quoted':
        return false;
      case 'production':
        return s === 'PAGADO' || s === 'EN_PRODUCCION';
      case 'delivery':
        return s === 'LISTO' || s === 'ENVIADO';
      case 'closed':
        return CLOSED_ORDER_STATUSES.includes(s);
      default:
        return true;
    }
  } else {
    const s = item.data.status;
    const hasPrice = Boolean(getPublishedQuote(item.data));
    switch (filter) {
      case 'active':
        return ACTIVE_QUOTE_STATUSES.includes(s);
      case 'waiting_quote':
        return s === 'RECIBIDA' || s === 'EN_REVISION' || (s === 'COTIZADA' && !hasPrice);
      case 'quoted':
        return s === 'COTIZADA' && hasPrice;
      case 'production':
      case 'delivery':
        return false;
      case 'closed':
        return CLOSED_QUOTE_STATUSES.includes(s);
      default:
        return true;
    }
  }
}

export default function MyOrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [detailParams, setDetailParams] = useSearchParams();
  const detailQuote = detailParams.get('quote');
  const detailOrder = detailParams.get('pedido');
  const isDetail = Boolean(detailQuote || detailOrder);
  const [confirmRejectId, setConfirmRejectId] = useState<string | null>(null);
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<string | null>(null);
  const [previewModelIds, setPreviewModelIds] = useState<Record<string, boolean>>({});
  const [previewColorByQuote, setPreviewColorByQuote] = useState<
    Record<string, FilamentColorSelection | null>
  >({});

  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [quotes, setQuotes] = useState<ClientQuoteRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [resubmitOrderId, setResubmitOrderId] = useState<string | null>(null);
  const [resubmitFile, setResubmitFile] = useState<File | null>(null);
  const [resubmitRef, setResubmitRef] = useState('');
  const [resubmitError, setResubmitError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<OrderItemDto | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewModalError, setReviewModalError] = useState<string | null>(null);

  const closeReviewModal = () => {
    setReviewTarget(null);
    setReviewComment('');
    setReviewRating(5);
    setReviewModalError(null);
  };

  useEffect(() => {
    if (!reviewTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        closeReviewModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewTarget, busyAction]);

  useEffect(() => {
    const prev = document.title;
    document.title = 'Mis pedidos y cotizaciones · Vértice CR';
    return () => {
      document.title = prev;
    };
  }, []);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ordRes, qRes] = await Promise.all([listMyOrders(), listMyQuotes()]);
      setOrders(ordRes.items || []);
      setQuotes(qRes.items || []);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos cargar tus pedidos y cotizaciones.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && user) {
      void loadAll();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user]);

  const unifiedList = useMemo<UnifiedRecord[]>(() => {
    const activeOrderByQuote = new Map<string, OrderDto>();
    const quotesById = new Map(quotes.map((quote) => [quote.id, quote]));
    const quotesByVersion = new Map(quotes.map((quote) => [quote.latestQuote?.id, quote]));
    const combined: UnifiedRecord[] = [];

    // Los pedidos llegan del más reciente al más antiguo.
    for (const order of orders) {
      const quote = (order.quoteRequestId && quotesById.get(order.quoteRequestId)) ||
        (order.quoteId && quotesByVersion.get(order.quoteId)) || undefined;
      if (quote) {
        if (order.status !== 'CANCELADO' && !activeOrderByQuote.has(quote.id)) {
          activeOrderByQuote.set(quote.id, order);
        }
        continue;
      }
      combined.push({ kind: 'order', id: `order:${order.id}`, createdAt: order.createdAt, data: order });
    }
    for (const quote of quotes) {
      const order = activeOrderByQuote.get(quote.id);
      const identity = { id: `quote:${quote.id}`, createdAt: quote.createdAt };
      combined.push(order
        ? { ...identity, kind: 'order', data: order, quote }
        : { ...identity, kind: 'quote', data: quote });
    }
    return combined.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [orders, quotes]);

  const filteredList = useMemo(() => {
    return unifiedList.filter((item) => {
      if (detailQuote) {
        return (item.kind === 'quote' ? item.data.code : item.quote?.code) === detailQuote;
      }
      if (detailOrder) return item.kind === 'order' && item.data.orderCode === detailOrder;
      const type = item.kind === 'order' && item.quote ? 'quote' : item.kind;
      if (typeFilter !== 'all' && type !== typeFilter) return false;
      return matchesStatusFilter(item, statusFilter);
    });
  }, [unifiedList, detailQuote, detailOrder, typeFilter, statusFilter]);

  const activeQuotesCount = useMemo(
    () => quotes.filter((q) => ACTIVE_QUOTE_STATUSES.includes(q.status)).length,
    [quotes]
  );

  const openDetail = (record: UnifiedRecord) => {
    const code = record.kind === 'quote' ? record.data.code : record.quote?.code;
    if (code) setDetailParams({ quote: code });
    else if (record.kind === 'order') setDetailParams({ pedido: record.data.orderCode });
    window.scrollTo(0, 0);
  };

  const handleSelectResubmitFile = (file: File | null) => {
    setResubmitError(null);
    if (!file) {
      setResubmitFile(null);
      return;
    }
    const lowerName = file.name.toLowerCase();
    const validExt = ALLOWED_SINPE_EXTS.some((ext) => lowerName.endsWith(ext));
    const validMime = !file.type || ALLOWED_SINPE_MIMES.includes(file.type);
    if (!validExt || !validMime) {
      setResubmitFile(null);
      setResubmitError('Solo se permiten imágenes JPG, PNG, WebP o archivos PDF.');
      return;
    }
    if (file.size > MAX_SINPE_PROOF_BYTES) {
      setResubmitFile(null);
      setResubmitError('El comprobante supera el límite de 5 MB.');
      return;
    }
    setResubmitFile(file);
  };

  const handleResubmitProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!resubmitOrderId || !resubmitFile) return;
    setBusyAction(true);
    setError(null);
    setResubmitError(null);
    try {
      await resubmitSinpeProof(resubmitOrderId, resubmitFile, resubmitRef);
      setResubmitOrderId(null);
      setResubmitFile(null);
      setResubmitRef('');
      setNotice('Comprobante SINPE reenviado al taller para validación.');
      await loadAll();
    } catch (err) {
      setResubmitError(err instanceof ApiError ? err.message : 'No pudimos subir el comprobante.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRejectQuote = async (quoteReqId: string, code: string) => {
    setBusyAction(true);
    setError(null);
    try {
      await rejectMyQuote(quoteReqId);
      setConfirmRejectId(null);
      setNotice(`Solicitud ${code} cancelada. Ya liberaste ese espacio activo.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cancelar la solicitud.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelOrder = async (orderId: string, orderCode: string) => {
    setBusyAction(true);
    setError(null);
    try {
      await cancelMyOrder(orderId);
      setConfirmCancelOrderId(null);
      setNotice(`Pedido ${orderCode} cancelado correctamente.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cancelar el pedido.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    const itemId =
      reviewTarget.itemKind === 'PRODUCT_3D' ? reviewTarget.product3dId : reviewTarget.supplyId;
    if (!itemId || reviewTarget.itemKind === 'CUSTOM') return;
    if (reviewComment.trim().length < 5) {
      setReviewModalError('Escribí al menos 5 caracteres para publicar tu reseña.');
      return;
    }
    setBusyAction(true);
    setReviewModalError(null);
    try {
      await submitItemReview(reviewTarget.itemKind, itemId, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      closeReviewModal();
      setNotice('Gracias. Publicamos tu reseña verificada en la ficha del producto.');
    } catch (err) {
      setReviewModalError(err instanceof ApiError ? err.message : 'No pudimos publicar tu reseña.');
    } finally {
      setBusyAction(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-8 space-y-4">
          <Package className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Iniciá sesión para ver tus pedidos
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Aquí podés seguir tus envíos, descargar comprobantes PDF y aprobar o rechazar tus
            cotizaciones a medida.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to={`/acceso?next=${encodeURIComponent(`/mis-pedidos${isDetail ? `?${detailParams}` : ''}`)}`}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)]"
            >
              <span>Iniciar sesión</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/tienda"
              className="inline-flex items-center rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]/50"
            >
              Explorar tienda
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const statusFilterOptions: { id: StatusFilter; label: string }[] = [
    { id: 'all', label: 'Todos los estados' },
    { id: 'active', label: 'En curso' },
    { id: 'waiting_quote', label: 'Esperando cotización' },
    { id: 'quoted', label: 'Cotización lista' },
    { id: 'production', label: 'En producción' },
    { id: 'delivery', label: 'Listo / En camino' },
    { id: 'closed', label: 'Entregados y cerrados' },
  ];

  const hasAnyRecords = unifiedList.length > 0;

  return (
    <main className="relative min-h-[calc(100vh-140px)]">
      <div className="relative z-10 mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Encabezado principal */}
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
              {isDetail ? (detailQuote || detailOrder) : 'Mis pedidos y cotizaciones'}
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Seguimiento en vivo de compras de tienda y piezas a medida.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]">
              Solicitudes activas:{' '}
              <strong className="text-[var(--text-primary)]">{activeQuotesCount} de 3</strong>
            </span>
            <Link
              to="/cotizar"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)]"
            >
              <span>Cotizar nueva pieza</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>

        {isDetail && <Link to='/mis-pedidos' className='btn-ghost mb-5 inline-flex px-3 py-2'>Volver a mis pedidos</Link>}
        {!isDetail && (
        <section
          aria-label="Filtros de pedidos y cotizaciones"
          className="mb-6 flex flex-col gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
        >
          {/* Filtro por tipo */}
          <div className="inline-flex rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-1">
            {(
              [
                { id: 'all' as const, label: `Todos (${unifiedList.length})` },
                { id: 'order' as const, label: `Pedidos (${orders.length})` },
                { id: 'quote' as const, label: `Cotizaciones (${quotes.length})` },
              ]
            ).map((opt) => {
              const active = typeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTypeFilter(opt.id)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer sm:flex-none sm:px-3 ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Filtro por estado con CustomSelect temático */}
          <div className="flex items-center gap-2.5 sm:w-64">
            <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)]">
              Estado:
            </span>
            <div className="min-w-0 flex-1">
              <CustomSelect
                ariaLabel="Filtrar por estado"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as StatusFilter)}
                options={statusFilterOptions.map((opt) => ({
                  value: opt.id,
                  label: opt.label,
                }))}
              />
            </div>
          </div>
        </section>
        )}

        {/* Mensajes de error y confirmación */}
        {error && (
          <div
            role="alert"
            className="alert-danger mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 px-3 py-1 text-xs font-semibold hover:bg-red-500/15 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-primary)]"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>{notice}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Cerrar aviso"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Estado de carga */}
        {loading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Cargando pedidos y cotizaciones">
            <div className="h-36 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] animate-pulse" />
            <div className="h-36 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] animate-pulse" />
            <div className="h-36 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] animate-pulse" />
          </div>
        ) : isDetail && filteredList.length === 0 ? (
          <p role="status" className="matte-card rounded-xl p-5">No encontramos este detalle en tu cuenta.</p>
        ) : filteredList.length === 0 ? (
          /* Estado vacío amigable */
          <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
            <Clock className="mx-auto h-9 w-9 text-[var(--text-muted)]" />
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              {hasAnyRecords
                ? 'No hay resultados con ese filtro'
                : 'Todavía no tenés pedidos ni cotizaciones'}
            </h2>
            <p className="mx-auto max-w-md text-sm text-[var(--text-secondary)]">
              {hasAnyRecords
                ? 'Probá cambiar el tipo o el estado seleccionado para ver todo tu historial.'
                : 'Explorá piezas 3D y filamentos en stock o envianos fotos de lo que querés fabricar a medida.'}
            </p>
            <div className="flex flex-wrap justify-center gap-3 pt-2">
              {hasAnyRecords ? (
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('all');
                    setStatusFilter('all');
                  }}
                  className="rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  Ver todo mi historial
                </button>
              ) : (
                <>
                  <Link
                    to="/tienda"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                  >
                    <span>Ir a la tienda</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    to="/cotizar"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]/50"
                  >
                    <span>Cotizar pieza</span>
                  </Link>
                </>
              )}
            </div>
          </section>
        ) : (
          /* Lista unificada cronológica */
          <div className="space-y-4">
            {filteredList.map((entry) => {
              const isExpanded = isDetail;

              if (entry.kind === 'quote') {
                const qr = entry.data;
                const badge = getQuoteStatusMeta(qr);
                const publishedQuote = getPublishedQuote(qr);
                const expired = isQuoteExpired(publishedQuote);
                const existingOrder = publishedQuote
                  ? orders.find(
                      (order) =>
                        order.quoteId === publishedQuote.id && order.status !== 'CANCELADO'
                    ) || null
                  : null;
                const canResumePaypal = Boolean(
                  existingOrder?.status === 'PENDIENTE_PAGO' &&
                    existingOrder.latestPayment?.method === 'PAYPAL_SANDBOX' &&
                    existingOrder.latestPayment.status === 'PENDIENTE'
                );
                const canDecide =
                  qr.status === 'COTIZADA' &&
                  publishedQuote !== null &&
                  publishedQuote.status === 'ENVIADA' &&
                  !expired &&
                  !existingOrder;
                const canCancelQuote =
                  ACTIVE_QUOTE_STATUSES.includes(qr.status) && !canDecide && !existingOrder;
                const photos = (qr.attachments || []).filter((a) => a.fileKind === 'PHOTO');
                const models = (qr.attachments || []).filter((a) => a.fileKind === 'MODEL_3D');
                const dims = qr.dimensionsCm || {};
                const dimParts = [
                  dims.width ? `Ancho ${dims.width} cm` : null,
                  dims.height ? `Alto ${dims.height} cm` : null,
                  dims.depth ? `Fondo ${dims.depth} cm` : null,
                ].filter(Boolean);
                const timeline = getQuoteTimeline(qr);
                const detailId = `detail-${qr.code}`;

                return (
                  <article
                    key={entry.id}
                    id={`record-${entry.id}`}
                    className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 transition hover:border-[var(--accent)]/35"
                  >
                    {/* Cabecera compacta de tarjeta */}
                    <div
                      className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                            <Wrench className="h-3 w-3 text-[var(--accent)]" />
                            <span>Cotización</span>
                          </span>
                          <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                            {qr.code}
                          </h2>
                          <span className="text-xs text-[var(--text-muted)]">
                            {formatDateCr(qr.createdAt)}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-sm text-[var(--text-secondary)]">
                          {qr.description}
                        </p>
                        {photos.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1.5">
                            {photos.slice(0, 3).map((att) => (
                              <img
                                key={att.id}
                                src={`/api/v1/me/quotes/${qr.id}/attachments/${att.id}`}
                                alt={att.originalFilename}
                                className="h-11 w-11 rounded-lg border border-[var(--hairline)] object-cover"
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                        <span
                          className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${badge.badgeClass}`}
                        >
                          {badge.label}
                        </span>
                        {publishedQuote ? (
                          <div className="text-right">
                            <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                              {formatCrc(publishedQuote.totalCrc)}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">IVA 13 % incluido</p>
                          </div>
                        ) : !CLOSED_QUOTE_STATUSES.includes(qr.status) ? (
                          <p className="text-xs font-medium text-[var(--text-muted)]">
                            Esperando cotización
                          </p>
                        ) : (
                          <p className="text-xs font-medium text-[var(--text-muted)]">Sin cobro</p>
                        )}
                      </div>
                    </div>

                    {/* Acciones principales y botón Ver detalle */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <span>{qr.quantity} ud(s).</span>
                        {qr.desiredPolymer && <span>· {qr.desiredPolymer}</span>}
                        {photos.length > 0 && <span>· {photos.length} foto(s)</span>}
                        {models.length > 0 && <span>· Archivo 3D adjunto</span>}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {existingOrder && (
                          canResumePaypal ? (
                            <Link
                              to={`/checkout?quote=${encodeURIComponent(qr.code)}`}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/50 bg-[var(--accent-soft)]/20 px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]"
                            >
                              <span>Continuar pago {existingOrder.orderCode}</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDetailParams({ pedido: existingOrder.orderCode })}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/50 bg-[var(--accent-soft)]/20 px-4 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)] cursor-pointer"
                            >
                              <span>
                                {existingOrder.status === 'PENDIENTE_PAGO'
                                  ? 'Ver comprobante'
                                  : 'Ver pedido'}{' '}
                                {existingOrder.orderCode}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                        {canDecide && (
                          <>
                            <Link
                              to={(() => {
                                const picked = previewColorByQuote[qr.id];
                                const base = `/checkout?quote=${encodeURIComponent(qr.code)}`;
                                return picked
                                  ? `${base}&color=${encodeURIComponent(`${picked.label} (${picked.finish})`)}`
                                  : base;
                              })()}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                            >
                              <span>Aprobar y pagar</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                            {confirmRejectId === qr.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => void handleRejectQuote(qr.id, qr.code)}
                                  className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                                >
                                  Confirmar rechazo
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRejectId(null)}
                                  className="rounded-full border border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => setConfirmRejectId(qr.id)}
                                className="rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                              >
                                Rechazar
                              </button>
                            )}
                          </>
                        )}

                        {canCancelQuote &&
                          (confirmRejectId === qr.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleRejectQuote(qr.id, qr.code)}
                                className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                              >
                                Confirmar cancelación
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRejectId(null)}
                                className="rounded-full border border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                Volver
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => setConfirmRejectId(qr.id)}
                              className="rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            >
                              Cancelar solicitud
                            </button>
                          ))}

                        {!isDetail && (
                          <button type="button" onClick={() => openDetail(entry)} className="btn-ghost inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold">
                            Ver detalle <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Detalle expandible de cotización */}
                    {isExpanded && (
                      <div
                        id={detailId}
                        className="mt-4 space-y-4 border-t border-[var(--hairline)] pt-4"
                      >
                        {/* Historial de estados */}
                        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5 sm:grid-cols-4">
                          {timeline.map((st) => (
                            <div key={st.label} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  st.done
                                    ? 'bg-emerald-500'
                                    : st.current
                                    ? 'bg-[var(--accent)]'
                                    : 'bg-[var(--hairline)]'
                                }`}
                              />
                              <p
                                className={`text-xs font-semibold ${
                                  st.done || st.current
                                    ? 'text-[var(--text-primary)]'
                                    : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {st.label}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">{st.detail}</p>
                            </div>
                          ))}
                        </div>

                        {/* Descripción y especificaciones */}
                        <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 space-y-2 text-sm">
                          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Pieza solicitada
                          </p>
                          <p className="whitespace-pre-line text-[var(--text-primary)]">
                            {qr.description}
                          </p>
                          <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-xs text-[var(--text-secondary)]">
                            <span>Cantidad: {qr.quantity} ud(s).</span>
                            <span>
                              Material: {qr.desiredPolymer || 'A criterio del taller'}
                            </span>
                            {dimParts.length > 0 && (
                              <span>Medidas aproximadas: {dimParts.join(' · ')}</span>
                            )}
                          </div>
                        </div>

                        {qr.preview3d && publishedQuote && (
                          <section className="space-y-3 rounded-2xl border border-[var(--accent)]/30 bg-[var(--bg-canvas)] p-4">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                                    Borrador 3D conceptual de tu pieza
                                  </h3>
                                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
                                    <Sparkles className="h-3 w-3" />
                                    Borrador pre-impresión
                                  </span>
                                </div>
                                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                                  Esta vista es un borrador de volumen y silueta para que aprobés la forma antes de imprimir. El color y el acabado final (mate, satinado o silk) los definís vos.
                                </p>
                              </div>
                            </div>

                            <Suspense fallback={<p className="text-xs">Cargando visor 3D…</p>}>
                              <QuoteModelPreview
                                key={qr.preview3d.id}
                                fileUrl={'/api/v1/me/quotes/' + qr.id + '/attachments/' + qr.preview3d.id}
                                fileName={qr.preview3d.originalFilename}
                                fileSize={qr.preview3d.sizeBytes}
                                compact
                                isConceptualDraft
                                onColorChange={(selection) =>
                                  setPreviewColorByQuote((prev) => ({ ...prev, [qr.id]: selection }))
                                }
                              />
                            </Suspense>

                            {(() => {
                              const picked = previewColorByQuote[qr.id];
                              const checkoutHref = picked
                                ? `/checkout?quote=${encodeURIComponent(qr.code)}&color=${encodeURIComponent(`${picked.label} (${picked.finish})`)}`
                                : `/checkout?quote=${encodeURIComponent(qr.code)}`;
                              return (
                                <div className="space-y-2.5">
                                  <div
                                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                                      picked
                                        ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/15'
                                        : 'border-[var(--hairline)] bg-[var(--bg-surface)]'
                                    }`}
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      {picked ? (
                                        <span
                                          className="h-5 w-5 shrink-0 rounded-full border border-white/30 shadow-xs"
                                          style={{
                                            background:
                                              picked.id === 'multicolor'
                                                ? 'conic-gradient(#72d6b0, #ff6a1f, #2563eb, #f4a7b9, #d4af37, #72d6b0)'
                                                : picked.hex,
                                          }}
                                        />
                                      ) : (
                                        <Palette className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-semibold text-[var(--text-primary)]">
                                          {picked
                                            ? `Tu preferencia de acabado: ${picked.label} · ${picked.finish}`
                                            : '¿En qué color o acabado te la imaginás?'}
                                        </p>
                                        <p className="text-[11px] text-[var(--text-secondary)]">
                                          {picked?.id === 'multicolor'
                                            ? 'Perfecto para piezas con ojos, relieves o varios tonos: el taller te confirma impresión multicolor (AMS) o acabado pintado a mano con barniz.'
                                            : picked
                                            ? 'Llevaremos esta referencia al resumen de tu pedido para confirmar el filamento exacto antes de imprimir.'
                                            : 'Probá un color sólido arriba o marcá multicolor si querés ojos y detalles pintados.'}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPreviewColorByQuote((prev) => ({
                                            ...prev,
                                            [qr.id]:
                                              prev[qr.id]?.id === 'multicolor'
                                                ? null
                                                : {
                                                    id: 'multicolor',
                                                    label: 'Multicolor / Detalles pintados',
                                                    finish: 'AMS o pintado a mano',
                                                    hex: 'multicolor',
                                                  },
                                          }))
                                        }
                                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                                          picked?.id === 'multicolor'
                                            ? 'border-[var(--accent)] bg-[var(--accent)]/20 text-[var(--text-primary)]'
                                            : 'border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]/60 hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        <span
                                          className="h-3 w-3 rounded-full"
                                          style={{
                                            background:
                                              'conic-gradient(#72d6b0, #ff6a1f, #2563eb, #f4a7b9, #d4af37, #72d6b0)',
                                          }}
                                        />
                                        <span>Multicolor / Ojos pintados</span>
                                      </button>
                                      {picked && canDecide && (
                                        <Link
                                          to={checkoutHref}
                                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--accent-hover)]"
                                        >
                                          <span>Aprobar con este acabado</span>
                                          <ArrowRight className="h-3 w-3" />
                                        </Link>
                                      )}
                                    </div>
                                  </div>

                                  <div className="grid gap-2 text-[11px] text-[var(--text-secondary)] sm:grid-cols-3">
                                    <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]/70 px-3 py-2">
                                      <p className="font-semibold text-[var(--text-primary)]">1. Borrador de forma</p>
                                      <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
                                        La malla se afina al laminar (slicer) para lograr detalles limpios y buena resistencia.
                                      </p>
                                    </div>
                                    <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]/70 px-3 py-2">
                                      <p className="font-semibold text-[var(--text-primary)]">2. Color a tu gusto</p>
                                      <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
                                        El modelo no fija el color final: vos definís el tono y si preferís acabado mate, satinado o silk.
                                      </p>
                                    </div>
                                    <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]/70 px-3 py-2">
                                      <p className="font-semibold text-[var(--text-primary)]">3. Confirmación en taller</p>
                                      <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-muted)]">
                                        Antes de arrancar la impresora confirmamos disponibilidad exacta de tu filamento elegido.
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </section>
                        )}

                        {/* Fotos y archivos 3D adjuntos */}
                        {(photos.length > 0 || models.length > 0) && (
                          <div className="space-y-2.5">
                            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                              Referencias adjuntas
                            </p>
                            {photos.length > 0 && (
                              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                {photos.map((att) => {
                                  const url = `/api/v1/me/quotes/${qr.id}/attachments/${att.id}`;
                                  return (
                                    <a
                                      key={att.id}
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="group overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]"
                                    >
                                      <img
                                        src={url}
                                        alt={att.originalFilename}
                                        className="aspect-square w-full object-cover transition group-hover:scale-105"
                                      />
                                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                                        <ImageIcon className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                                        <span className="truncate">{att.originalFilename}</span>
                                      </div>
                                    </a>
                                  );
                                })}
                              </div>
                            )}

                            {models.length > 0 && (
                              <div className="space-y-3">
                                {models.map((att) => {
                                  const modelUrl = `/api/v1/me/quotes/${qr.id}/attachments/${att.id}`;
                                  const show3d = Boolean(previewModelIds[att.id]);
                                  return (
                                    <div key={att.id} className="space-y-2.5">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <a
                                          href={modelUrl}
                                          className="inline-flex items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/50"
                                        >
                                          <Box className="h-4 w-4 text-[var(--accent)]" />
                                          <span>{att.originalFilename}</span>
                                          {att.sizeBytes > 0 && (
                                            <span className="text-[var(--text-muted)]">
                                              ({formatBytes(att.sizeBytes)})
                                            </span>
                                          )}
                                          <Download className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewModelIds((prev) => ({
                                              ...prev,
                                              [att.id]: !prev[att.id],
                                            }))
                                          }
                                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]/50 cursor-pointer"
                                        >
                                          <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
                                          <span>{show3d ? 'Ocultar vista 3D' : 'Ver en 3D'}</span>
                                        </button>
                                      </div>
                                      {show3d && (
                                        <Suspense
                                          fallback={
                                            <div className="h-56 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] animate-pulse" />
                                          }
                                        >
                                          <QuoteModelPreview
                                            fileUrl={modelUrl}
                                            fileName={att.originalFilename}
                                            fileSize={att.sizeBytes}
                                            compact
                                          />
                                        </Suspense>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {qr.rejectionReason && (
                          <div className="alert-danger rounded-xl border px-4 py-3 text-xs">
                            Motivo indicado por el taller: <strong>{qr.rejectionReason}</strong>
                          </div>
                        )}

                        {/* Presupuesto del taller (solo si existe precio enviado, nunca ₡0) */}
                        {publishedQuote ? (
                          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                                Presupuesto del taller
                              </p>
                              {publishedQuote.validUntil && (
                                <span className="text-xs text-[var(--text-muted)]">
                                  {expired
                                    ? `Venció el ${formatDateCr(publishedQuote.validUntil)}`
                                    : `Válido hasta ${formatDateCr(publishedQuote.validUntil)}`}
                                </span>
                              )}
                            </div>
                            {publishedQuote.clientNote && (
                              <p className="text-sm text-[var(--text-secondary)]">
                                {publishedQuote.clientNote}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--hairline)] text-sm">
                              <span className="text-[var(--text-secondary)]">
                                Total con IVA 13 % incluido
                              </span>
                              <span className="font-display text-xl font-bold text-[var(--accent)]">
                                {formatCrc(publishedQuote.totalCrc)}
                              </span>
                            </div>
                            {expired && (
                              <div className="pt-2">
                                <Link
                                  to="/cotizar"
                                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
                                >
                                  <span>Solicitar actualización de precio</span>
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                              </div>
                            )}
                          </div>
                        ) : (
                          !CLOSED_QUOTE_STATUSES.includes(qr.status) && (
                            <p className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                              Nuestro equipo en Desamparados está revisando tus referencias para
                              calcular el precio real en colones. No se realiza ningún cobro hasta
                              que aprobés el presupuesto.
                            </p>
                          )
                        )}
                      </div>
                    )}
                  </article>
                );
              }

              // Tarjeta de PEDIDO
              const order = entry.data;
              const badge = getOrderStatusMeta(order);
              const referencePhoto = entry.quote?.attachments?.find((file) => file.fileKind === 'PHOTO');
              const sinpeRejected = order.latestPayment?.status === 'RECHAZADO';
              const timeline = getOrderTimeline(order);
              const firstItem = order.items[0];
              const extraCount = Math.max(0, order.items.length - 1);
              const detailId = `detail-${order.orderCode}`;

              return (
                <article
                  key={entry.id}
                  id={`record-${entry.id}`}
                  className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 transition hover:border-[var(--accent)]/35"
                >
                  {/* Cabecera compacta de pedido */}
                  <div
                    className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                          <Package className="h-3 w-3 text-[var(--accent)]" />
                          <span>{entry.quote ? 'Pieza a medida' : 'Pedido'}</span>
                        </span>
                        <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                          {entry.quote?.code || order.orderCode}
                        </h2>
                        <span className="text-xs text-[var(--text-muted)]">
                          {formatDateCr(order.createdAt)}
                        </span>
                      </div>
                      <p className="truncate text-sm text-[var(--text-secondary)]">
                        {entry.quote?.description || (firstItem
                          ? `${firstItem.itemLabel}${extraCount > 0 ? ` y ${extraCount} más` : ''}`
                          : 'Pedido registrado en tienda')}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                      <span
                        className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      <div className="text-right">
                        <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                          {formatCrc(order.totalCrc)}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">IVA 13 % incluido</p>
                      </div>
                    </div>
                  </div>

                  {isDetail && entry.quote && (
                    <section className="mt-4 grid gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 sm:grid-cols-[10rem_1fr]">
                      {referencePhoto && (
                        <img
                          src={`/api/v1/me/quotes/${entry.quote.id}/attachments/${referencePhoto.id}`}
                          alt="Referencia de la pieza"
                          className="max-h-44 w-full rounded-lg object-contain"
                        />
                      )}
                      <div className={referencePhoto ? undefined : 'sm:col-span-2'}>
                        <h3 className="text-sm font-semibold">Solicitud original</h3>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{entry.quote.description}</p>
                        <p className="mt-2 text-xs text-[var(--text-muted)]">Pedido {order.orderCode}</p>
                      </div>
                    </section>
                  )}

                  {/* Aviso inmediato si el comprobante SINPE requiere re-subida */}
                  {sinpeRejected && (
                    <div className="alert-warn mt-4 rounded-xl border p-4 space-y-3">
                      <p className="text-xs">
                        Tu comprobante SINPE fue observado por el taller:{' '}
                        <strong>
                          {order.latestPayment?.rejectionReason || 'Revisá que la captura sea legible'}
                        </strong>
                        . Podés subir uno nuevo sin perder tu pedido.
                      </p>
                      {resubmitOrderId === order.id ? (
                        <form onSubmit={handleResubmitProof} className="space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
                              <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                              <span>{resubmitFile ? resubmitFile.name : 'Elegir comprobante'}</span>
                              <input
                                type="file"
                                accept=".jpg,.jpeg,.png,.webp,.pdf"
                                onChange={(e) => handleSelectResubmitFile(e.target.files?.[0] || null)}
                                className="hidden"
                              />
                            </label>
                            <input
                              type="text"
                              maxLength={80}
                              value={resubmitRef}
                              onChange={(e) => setResubmitRef(e.target.value)}
                              placeholder="Número de comprobante (opcional)"
                              className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={!resubmitFile || busyAction}
                              className="rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                            >
                              {busyAction ? 'Enviando...' : 'Enviar comprobante'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResubmitOrderId(null);
                                setResubmitFile(null);
                                setResubmitRef('');
                                setResubmitError(null);
                              }}
                              className="rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Cancelar
                            </button>
                          </div>
                          {resubmitError && (
                            <p className="text-xs font-medium text-red-600 dark:text-red-400">
                              {resubmitError}
                            </p>
                          )}
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setResubmitOrderId(order.id);
                            setResubmitFile(null);
                            setResubmitRef('');
                            setResubmitError(null);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                        >
                          <span>Subir nuevo comprobante SINPE</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Barra inferior compacta */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <Truck className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span>
                        {order.deliveryMethod === 'RETIRO_TALLER'
                          ? 'Retiro gratis en Desamparados'
                          : 'Envío por Correos de Costa Rica'}
                        {order.trackingCode ? ` · Guía ${order.trackingCode}` : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {order.status === 'PENDIENTE_PAGO' &&
                        (confirmCancelOrderId === order.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleCancelOrder(order.id, order.orderCode)}
                              className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                            >
                              Confirmar cancelación
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelOrderId(null)}
                              className="rounded-full border border-[var(--hairline)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Volver
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => setConfirmCancelOrderId(order.id)}
                            className="rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-red-500/40 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            Cancelar pedido
                          </button>
                        ))}
                      {order.status !== 'CANCELADO' && (
                        <a
                          href={`/api/v1/me/orders/${order.id}/invoice.pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent)]/50"
                        >
                          <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                          <span>Comprobante PDF</span>
                        </a>
                      )}
                      {!isDetail && (
                          <button type="button" onClick={() => openDetail(entry)} className="btn-ghost inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold">
                            Ver detalle <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Detalle expandible del pedido */}
                  {isExpanded && (
                    <div
                      id={detailId}
                      className="mt-4 space-y-4 border-t border-[var(--hairline)] pt-4"
                    >
                      {/* Historial de estados */}
                      {order.status !== 'CANCELADO' && (
                        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5 sm:grid-cols-4">
                          {timeline.map((st) => (
                            <div key={st.label} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  st.done
                                    ? 'bg-emerald-500'
                                    : st.current
                                    ? 'bg-[var(--accent)]'
                                    : 'bg-[var(--hairline)]'
                                }`}
                              />
                              <p
                                className={`text-xs font-semibold ${
                                  st.done || st.current
                                    ? 'text-[var(--text-primary)]'
                                    : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {st.label}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">{st.detail}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Artículos: tarjetas apiladas en móvil (< 640 px) */}
                      <div className="space-y-2.5 sm:hidden">
                        {order.items.map((it) => (
                          <div
                            key={it.id}
                            className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5 text-sm space-y-1.5"
                          >
                            <p className="font-semibold text-[var(--text-primary)]">{it.itemLabel}</p>
                            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                              <span>
                                {it.qty} ud(s). · {formatCrc(it.unitPriceCrc)} c/u
                              </span>
                              <span className="font-bold text-[var(--text-primary)]">
                                {formatCrc(it.unitPriceCrc * it.qty)}
                              </span>
                            </div>
                            {order.status === 'ENTREGADO' && it.itemKind !== 'CUSTOM' && (
                              <button
                                type="button"
                                onClick={() => setReviewTarget(it)}
                                className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                              >
                                <Star className="h-3.5 w-3.5" />
                                <span>Calificar producto</span>
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Artículos: tabla en escritorio (>= 640 px) */}
                      <div className="hidden overflow-x-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] sm:block">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-[var(--hairline)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                              <th className="px-4 py-2.5 font-semibold">Artículo</th>
                              <th className="px-4 py-2.5 font-semibold">Tipo</th>
                              <th className="px-4 py-2.5 text-right font-semibold">Cantidad</th>
                              <th className="px-4 py-2.5 text-right font-semibold">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--hairline)]">
                            {order.items.map((it) => (
                              <tr key={it.id}>
                                <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {it.imageUrl ? (
                                        <img
                                          src={it.imageUrl}
                                          alt={it.itemLabel}
                                          className="h-10 w-10 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                                        />
                                      ) : (
                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                                          <Package className="h-4 w-4" />
                                        </div>
                                      )}
                                      <span className="truncate">{it.itemLabel}</span>
                                    </div>
                                    {order.status === 'ENTREGADO' &&
                                      it.itemKind !== 'CUSTOM' && (
                                        <button
                                          type="button"
                                          onClick={() => setReviewTarget(it)}
                                          className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]/50 cursor-pointer"
                                        >
                                          <Star className="h-3 w-3" />
                                          <span>Calificar</span>
                                        </button>
                                      )}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                                  {it.itemKind === 'SUPPLY'
                                    ? 'Insumo en stock'
                                    : it.itemKind === 'CUSTOM'
                                    ? 'Pieza a medida'
                                    : 'Pieza 3D'}
                                </td>
                                <td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                                  {it.qty}
                                </td>
                                <td className="px-4 py-3 text-right font-semibold text-[var(--text-primary)]">
                                  {formatCrc(it.unitPriceCrc * it.qty)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Desglose de pago y envío */}
                      <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 text-xs sm:flex-row sm:items-end">
                        <div className="space-y-1 text-[var(--text-secondary)]">
                          <p>
                            Método de pago:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {order.latestPayment?.method === 'PAYPAL_SANDBOX'
                                ? 'PayPal'
                                : 'SINPE Móvil'}
                            </strong>
                          </p>
                          <p>
                            Entrega:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {order.deliveryMethod === 'RETIRO_TALLER'
                                ? 'Retiro gratis en Desamparados'
                                : `Correos de Costa Rica (${formatCrc(order.shippingCrc)})`}
                            </strong>
                          </p>
                          {order.trackingCode && (
                            <p>
                              Guía de rastreo:{' '}
                              <strong className="text-[var(--text-primary)]">
                                {order.trackingCode}
                              </strong>
                            </p>
                          )}
                        </div>

                        <div className="space-y-1 text-right">
                          <p className="text-[var(--text-secondary)]">
                            Subtotal: {formatCrc(order.subtotalCrc)}
                            {order.discountCrc > 0
                              ? ` · Descuento: -${formatCrc(order.discountCrc)}`
                              : ''}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            Envío:{' '}
                            {order.shippingCrc > 0 ? formatCrc(order.shippingCrc) : 'Gratis'}
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            IVA (13 % incluido): {formatCrc(order.taxIvaCrc)}
                          </p>
                          <p className="font-display text-base font-bold text-[var(--text-primary)]">
                            {order.status === 'PENDIENTE_PAGO' || order.status === 'CANCELADO'
                              ? 'Total del pedido: '
                              : 'Total pagado: '}
                            {formatCrc(order.totalCrc)}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal de reseña verificada (100 % compatible con tema claro y oscuro) */}
      {reviewTarget && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyAction) closeReviewModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Calificar compra verificada"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Calificar compra verificada
              </h3>
              <button
                type="button"
                aria-label="Cerrar"
                disabled={busyAction}
                onClick={closeReviewModal}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{reviewTarget.itemLabel}</p>
            {reviewModalError && (
              <div
                role="alert"
                className="alert-danger flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{reviewModalError}</span>
              </div>
            )}
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={`${star} estrellas`}
                    onClick={() => setReviewRating(star)}
                    className={`p-1 cursor-pointer ${
                      star <= reviewRating ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    <Star className="h-6 w-6 fill-current" />
                  </button>
                ))}
              </div>
              <textarea
                required
                minLength={5}
                maxLength={1000}
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Contanos cómo quedó el acabado, resistencia o entrega..."
                className="w-full resize-none rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {busyAction ? 'Publicando...' : 'Publicar reseña'}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
