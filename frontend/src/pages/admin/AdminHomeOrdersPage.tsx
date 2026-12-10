import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  Package,
  RefreshCw,
  Search,
  Truck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  advanceAdminOrderStatus,
  fetchAdminOrders,
  fetchAdminQuotes,
  fetchDashboardSummary,
  getAdminOrderInvoicePdfUrl,
  getAdminPaymentProofUrl,
  getAdminQuoteAttachmentUrl,
  ORDER_NEXT_TRANSITIONS,
  rejectSinpePayment,
  SINPE_REJECTION_REASONS,
  verifySinpePayment,
  type AdminOrder,
  type AdminQuoteRequest,
  type DashboardSummary,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import CustomSelect from '../../components/ui/CustomSelect';
import { useAuth } from '../../context/AuthContext';
import { formatCrc } from '../../utils/format';

const QuoteModelPreview = lazy(() => import('../../components/three/QuoteModelPreview'));

interface AdminHomeOrdersPageProps {
  mode: 'overview' | 'orders';
}

type OrderStage = 'sinpe' | 'production' | 'ready' | 'all';

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDIENTE_PAGO: 'Validando pago',
  PAGADO: 'Pagado',
  EN_PRODUCCION: 'Imprimiendo 3D',
  LISTO: 'Listo para entregar',
  ENVIADO: 'Guía Correos CR',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'ENTREGADO':
    case 'PAGADO':
      return 'badge-success';
    case 'EN_PRODUCCION':
    case 'LISTO':
    case 'ENVIADO':
      return 'badge-info';
    case 'PENDIENTE_PAGO':
      return 'badge-warn';
    case 'CANCELADO':
      return 'badge-danger';
    default:
      return 'badge-info';
  }
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminHomeOrdersPage({ mode }: AdminHomeOrdersPageProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = Boolean(user?.roles?.includes('admin'));

  const initialStage = (searchParams.get('stage') as OrderStage) || (mode === 'overview' ? 'sinpe' : 'all');

  const [range, setRange] = useState<'1d' | '7d' | '30d'>('7d');
  const [stage, setStage] = useState<OrderStage>(initialStage);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get('q') || '');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [recentQuotes, setRecentQuotes] = useState<AdminQuoteRequest[]>([]);
  const [recentQuotesError, setRecentQuotesError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);
  const [rejectReason, setRejectReason] = useState<string>(SINPE_REJECTION_REASONS[0]);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [trackingDraft, setTrackingDraft] = useState('');

  const isPendingSinpePayment = (pay: AdminOrder['latestPayment']) =>
    Boolean(
      pay &&
        pay.method === 'SINPE' &&
        (pay.status === 'PENDIENTE' || pay.status === 'PENDIENTE_VERIFICACION')
    );

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const quotePromise =
        mode === 'overview' ? fetchAdminQuotes({ tab: 'pending' }).catch(() => null) : Promise.resolve(null);
      const [sumRes, ordRes, quoteRes] = await Promise.all([
        fetchDashboardSummary(range),
        fetchAdminOrders({
          stage: stage === 'all' ? undefined : stage,
          q: debouncedSearch.trim() || undefined,
        }),
        quotePromise,
      ]);
      setSummary(sumRes);
      setOrders(ordRes.items);
      setRecentQuotes(quoteRes?.items.slice(0, 4) || []);
      setRecentQuotesError(mode === 'overview' && !quoteRes);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar el resumen del taller',
      });
    } finally {
      setLoading(false);
    }
  }, [range, stage, debouncedSearch, mode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedOrder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrder(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedOrder]);

  useEffect(() => {
    if (selectedOrder) {
      setTrackingDraft(selectedOrder.trackingCode || '');
      setShowRejectBox(false);
      setConfirmCancelOpen(false);
    }
  }, [selectedOrder?.id, selectedOrder?.status]);

  const handleStageChange = (next: OrderStage) => {
    setStage(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('stage', next);
    setSearchParams(nextParams, { replace: true });
  };

  const handleVerifySinpe = async (paymentId: string) => {
    setBusyId(paymentId);
    setFeedback(null);
    try {
      const updated = await verifySinpePayment(paymentId);
      setSelectedOrder(updated.order);
      setFeedback({
        type: 'ok',
        text: `Pago SINPE aprobado para ${updated.order.orderCode}. El recibo se envió por correo y el pedido pasó a "Pagado".`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo verificar el pago SINPE',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectSinpe = async (paymentId: string) => {
    setBusyId(paymentId);
    setFeedback(null);
    try {
      await rejectSinpePayment(paymentId, rejectReason);
      setFeedback({
        type: 'ok',
        text: `Comprobante rechazado (${rejectReason}). El cliente ya puede subir uno nuevo.`,
      });
      setShowRejectBox(false);
      setSelectedOrder((prev) =>
        prev
          ? {
              ...prev,
              latestPayment: prev.latestPayment
                ? {
                    ...prev.latestPayment,
                    status: 'RECHAZADO',
                    rejectionReason: rejectReason,
                  }
                : null,
              payments: prev.payments.map((p) =>
                p.id === paymentId
                  ? { ...p, status: 'RECHAZADO', rejectionReason: rejectReason }
                  : p
              ),
            }
          : null
      );
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo rechazar el comprobante',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceStatus = async (order: AdminOrder, nextStatus: string) => {
    if (
      nextStatus === 'ENVIADO' &&
      order.deliveryMethod === 'CORREOS_CR' &&
      trackingDraft.trim().length < 6
    ) {
      setFeedback({
        type: 'err',
        text: 'Ingresá el número de guía de Correos de Costa Rica (mínimo 6 caracteres) antes de marcar Enviado.',
      });
      return;
    }

    setBusyId(order.id);
    setFeedback(null);
    try {
      const res = await advanceAdminOrderStatus(order.id, {
        nextStatus,
        trackingCode: trackingDraft.trim() || undefined,
      });
      setSelectedOrder(res.order);
      setFeedback({
        type: 'ok',
        text: `Pedido ${res.order.orderCode} actualizado a ${ORDER_STATUS_LABELS[res.order.status] || res.order.status}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo avanzar el estado del pedido',
      });
    } finally {
      setBusyId(null);
    }
  };

  const sinpePendingTotalCrc = summary?.kpis.sinpePendingTotalCrc ?? 0;

  const todayLabel = useMemo(() => {
    const raw = new Date().toLocaleDateString('es-CR', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
    });
    return `${raw.charAt(0).toUpperCase()}${raw.slice(1)} · Desamparados`;
  }, []);

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      {(
        [
          ['1d', 'Hoy'],
          ['7d', '7 días'],
          ['30d', '30 días'],
        ] as const
      ).map(([val, lbl]) => (
        <button
          key={val}
          type="button"
          onClick={() => setRange(val)}
          className={`rounded-full px-3.5 py-1 font-semibold transition ${
            range === val
              ? 'bg-[var(--accent)] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          {lbl}
        </button>
      ))}
    </div>
  );

  const headerRight = (
    <>
      <span className="hidden text-xs text-[var(--text-muted)] xl:inline">{todayLabel}</span>
      <button
        type="button"
        onClick={loadData}
        aria-label="Actualizar datos"
        className="btn-ghost inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        Actualizar
      </button>
      {mode === 'overview' && (
        <Link
          to="/panel/pedidos?stage=sinpe"
          className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
        >
          <Package className="h-3.5 w-3.5" />
          Ir a pedidos y pagos ({summary?.kpis.sinpePendingCount ?? 0})
        </Link>
      )}
    </>
  );

  const activeTotalCount =
    (summary?.kpis.sinpePendingCount ?? 0) +
    (summary?.productionQueueCount ?? 0) +
    (summary?.readyDeliveriesCount ?? 0);

  return (
    <AdminLayout
      title={mode === 'overview' ? 'Resumen del taller' : 'Pedidos y pagos'}
      headerCenter={headerCenter}
      headerRight={headerRight}
    >
      {feedback && (
        <div
          role="status"
          className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-[var(--status-ok)]/40 bg-[var(--status-ok)]/10 text-[var(--text-primary)]'
              : 'border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 text-[var(--text-primary)]'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 4 Tarjetas KPI clicables (Mockup 10) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            navigate(isAdmin ? '/panel/reportes' : '/panel/pedidos?stage=production')
          }
          className="matte-card group rounded-2xl p-4 text-left transition hover:border-[var(--accent)]/40"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Ventas confirmadas ({range === '1d' ? 'hoy' : range === '7d' ? '7 d' : '30 d'})</span>
            <Wallet className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
            {summary ? formatCrc(summary.kpis.salesCrc) : '—'}
          </p>
          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="text-[var(--text-muted)]">
              {summary?.kpis.paidOrdersCount ?? 0} pedidos pagados
            </span>
            <span className="font-semibold text-[var(--status-ok)]">
              {isAdmin ? 'Reportes →' : 'Ver →'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleStageChange('sinpe')}
          className={`matte-card rounded-2xl p-4 text-left transition ${
            (summary?.kpis.sinpePendingCount ?? 0) > 0
              ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/25'
              : 'hover:border-[var(--accent)]/40'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>SINPE por validar</span>
            <AlertTriangle className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--accent)] sm:text-2xl">
            {summary?.kpis.sinpePendingCount ?? 0} pagos
          </p>
          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="text-[var(--text-muted)]">
              {sinpePendingTotalCrc > 0
                ? `${formatCrc(sinpePendingTotalCrc)} por confirmar`
                : 'Cola al día'}
            </span>
            <span className="font-semibold text-[var(--accent)]">Revisar</span>
          </div>
        </button>

        <Link
          to="/panel/cotizaciones"
          className="matte-card rounded-2xl p-4 text-left transition hover:border-[var(--accent)]/40"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Cotizaciones pendientes</span>
            <ClipboardList className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
            {summary?.kpis.quotesPendingCount ?? 0} casos
          </p>
          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="text-[var(--text-muted)]">Solicitudes por revisar</span>
            <span className="font-semibold text-[var(--accent)]">Abrir cola →</span>
          </div>
        </Link>

        <Link
          to="/panel/catalogo?stock=low"
          className="matte-card rounded-2xl p-4 text-left transition hover:border-[var(--accent)]/40"
        >
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Stock bajo mínimo</span>
            <AlertTriangle className="h-4 w-4 text-[var(--status-danger)]" />
          </div>
          <p className="mt-2 text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
            {summary?.kpis.lowStockCount ?? 0} insumos
          </p>
          <div className="mt-1.5 flex items-center justify-between text-xs">
            <span className="truncate text-[var(--text-muted)]">
              {summary?.lowStockAlerts[0]?.name || 'Bodega saludable'}
            </span>
            <span className="shrink-0 font-semibold text-[var(--status-danger)]">Reponer</span>
          </div>
        </Link>
      </section>

      {mode === 'overview' && (
        <section className="matte-card mt-5 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Cotizaciones nuevas
              </h2>
              <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-xs font-semibold text-[var(--text-secondary)]">
                {summary?.kpis.quotesPendingCount ?? 0}
              </span>
            </div>
            <Link
              to="/panel/cotizaciones"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:text-[var(--accent-hover)]"
            >
              Abrir cola <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {recentQuotes.length > 0 ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {recentQuotes.map((quote) => {
                const photo = quote.attachments.find((file) => file.mimeType.startsWith('image/'));
                return (
                <Link
                  key={quote.id}
                  to={`/panel/cotizaciones?quote=${encodeURIComponent(quote.code)}`}
                  className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3 transition hover:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  {photo && <img src={getAdminQuoteAttachmentUrl(quote.id, photo.id)} alt="" loading="lazy" className="mb-2 aspect-video w-full rounded-lg bg-[var(--bg-elevated)] object-contain" />}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[var(--accent)]">{quote.code}</span>
                    <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                      {formatShortDate(quote.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs font-semibold text-[var(--text-primary)]">
                    {quote.description}
                  </p>
                  <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                    {quote.customer?.fullName || 'Cliente'} · {quote.attachments.length} adjunto(s)
                  </p>
                </Link>
                );
              })}
            </div>
          ) : (
            <p className="py-4 text-sm text-[var(--text-muted)]">
              {recentQuotesError
                ? 'No pudimos cargar las solicitudes recientes. Abrí la cola para revisarlas.'
                : 'No hay solicitudes nuevas esperando revisión.'}
            </p>
          )}
        </section>
      )}

      {/* Cuerpo principal */}
      <div
        className={`mt-5 grid gap-5 ${
          mode === 'overview' ? 'lg:grid-cols-[minmax(0,1fr)_330px]' : 'grid-cols-1'
        }`}
      >
        {/* Bloque principal: Pedidos y pagos activos */}
        <section className="matte-card flex flex-col rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Pedidos y pagos activos
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['sinpe', `SINPE por validar`, summary?.kpis.sinpePendingCount ?? 0],
                  ['production', `En producción`, summary?.productionQueueCount ?? 0],
                  ['ready', `Listos`, summary?.readyDeliveriesCount ?? 0],
                  ['all', `Todos`, null],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleStageChange(key)}
                  aria-pressed={stage === key}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                    stage === key
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--accent)]/40'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{label}</span>
                  {count !== null && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        stage === key && key === 'sinpe' && count > 0
                          ? 'bg-[var(--accent)] text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {mode === 'orders' && (
            <div className="mt-3.5 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar pedido, cotización, cliente o guía"
                  aria-label="Buscar pedido, cotización, cliente o guía"
                  className="input-matte w-full rounded-xl py-2 pl-9 pr-3 text-sm"
                />
              </div>
            </div>
          )}

          {/* Lista de pedidos */}
          <div className="mt-4 space-y-2.5">
            {loading && orders.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-20 animate-pulse rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60"
                  />
                ))}
              </div>
            ) : orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--hairline)] px-4 py-10 text-center">
                <p className="text-sm font-medium text-[var(--text-primary)]">
                  No hay pedidos en esta etapa
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Cambiá de pestaña arriba para ver otros pedidos o comprobantes.
                </p>
              </div>
            ) : (
              orders.map((order) => {
                const isPendingSinpe = isPendingSinpePayment(order.latestPayment);
                const itemsSummary =
                  order.items.length > 0
                    ? order.items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.itemLabel}`).join(' + ')
                    : 'Pedido personalizado';
                const deliveryLabel =
                  order.deliveryMethod === 'CORREOS_CR'
                    ? 'Correos de Costa Rica'
                    : 'Retiro en Desamparados';

                const quotePhoto = order.quoteAttachments?.find((file) => file.mimeType.startsWith('image/'));
                const firstImg = quotePhoto
                  ? getAdminQuoteAttachmentUrl(quotePhoto.requestId, quotePhoto.id)
                  : order.items.find((i) => i.imageUrl)?.imageUrl;
                const paymentMethod = order.latestPayment?.method;
                const paymentStatus = order.latestPayment?.status;
                const isPaidStatus =
                  paymentStatus === 'VERIFICADO' ||
                  paymentStatus === 'CAPTURADO' ||
                  paymentStatus === 'CONFIRMADO';
                const paymentHint = isPendingSinpe
                  ? 'SINPE por aprobar'
                  : paymentMethod === 'SINPE' && isPaidStatus
                  ? 'SINPE aprobado'
                  : paymentMethod === 'SINPE' && paymentStatus === 'RECHAZADO'
                  ? 'SINPE rechazado'
                  : (paymentMethod === 'PAYPAL' || paymentMethod === 'PAYPAL_SANDBOX') &&
                    isPaidStatus
                  ? 'PayPal confirmado'
                  : paymentMethod === 'PAYPAL' || paymentMethod === 'PAYPAL_SANDBOX'
                  ? 'PayPal pendiente'
                  : paymentStatus || 'Registrado';

                const openOrder = () => {
                  setFeedback(null);
                  setSelectedOrder(order);
                };
                return (
                  <article
                    key={order.id}
                    role="button"
                    tabIndex={0}
                    onClick={openOrder}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openOrder();
                      }
                    }}
                    className={`group flex cursor-pointer flex-col justify-between gap-3 rounded-xl border p-3.5 transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:flex-row sm:items-center ${
                      isPendingSinpe
                        ? 'border-[var(--accent)]/45 bg-[var(--bg-elevated)]/90 hover:border-[var(--accent)] hover:bg-[var(--bg-elevated)] hover:shadow-md'
                        : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/55 hover:border-[var(--accent)]/50 hover:bg-[var(--bg-elevated)] hover:shadow-md'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {firstImg ? (
                        <img
                          src={firstImg}
                          alt={itemsSummary}
                          className="h-12 w-12 shrink-0 rounded-xl border border-[var(--hairline)] object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                          <Package className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-[var(--accent)] group-hover:underline">
                          {order.orderCode}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {order.quoteCode && <span className="mr-2 font-mono">{order.quoteCode}</span>}
                          {formatShortDate(order.createdAt)}
                        </span>
                        <span className={statusBadgeClass(order.status)}>
                          {ORDER_STATUS_LABELS[order.status] || order.status}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]">
                        {order.quoteDescription || itemsSummary}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {order.customer?.fullName || 'Cliente'} · {deliveryLabel}
                        {order.trackingCode ? ` · Guía ${order.trackingCode}` : ''}
                      </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <p className="text-sm font-bold text-[var(--text-primary)]">
                          {formatCrc(order.totalCrc)}
                        </p>
                        <p
                          className={`text-[11px] font-medium ${
                            isPendingSinpe
                              ? 'text-[var(--accent)]'
                              : isPaidStatus
                              ? 'text-[var(--status-ok)]'
                              : paymentStatus === 'RECHAZADO'
                              ? 'text-[var(--status-danger)]'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {paymentHint}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openOrder();
                        }}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 ${
                          isPendingSinpe
                            ? 'btn-accent shadow-sm hover:brightness-110'
                            : 'border border-[var(--hairline-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
                        }`}
                      >
                        <span>{isPendingSinpe ? 'Revisar comprobante' : 'Gestionar'}</span>
                        <ChevronRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Barra inferior: Estado de producción y entregas activas */}
          <div className="mt-5 border-t border-[var(--hairline)] pt-4">
            <div className="mb-2.5 flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Estado de producción y entregas activas</span>
              <span>
                {activeTotalCount} en curso · PayPal se confirma al instante
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => handleStageChange('sinpe')}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-left transition hover:border-[var(--accent)]/40"
              >
                <p className="text-lg font-bold text-[var(--accent)]">
                  {summary?.kpis.sinpePendingCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Validando pago</p>
              </button>
              <button
                type="button"
                onClick={() => handleStageChange('production')}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-left transition hover:border-[var(--accent)]/40"
              >
                <p className="text-lg font-bold text-sky-600 dark:text-sky-400">
                  {summary?.productionQueueCount ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  En cola taller ({summary?.productionBreakdown.paid ?? 0} pag. ·{' '}
                  {summary?.productionBreakdown.printing ?? 0} imp.)
                </p>
              </button>
              <button
                type="button"
                onClick={() => handleStageChange('ready')}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-left transition hover:border-[var(--accent)]/40"
              >
                <p className="text-lg font-bold text-[var(--status-ok)]">
                  {summary?.todayDeliveries.pickup ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Listos Desamparados</p>
              </button>
              <button
                type="button"
                onClick={() => handleStageChange('ready')}
                className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2.5 text-left transition hover:border-[var(--accent)]/40"
              >
                <p className="text-lg font-bold text-[var(--text-primary)]">
                  {summary?.todayDeliveries.correos ?? 0}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">Guía Correos CR</p>
              </button>
            </div>
          </div>

          {mode === 'overview' && summary?.buyerSummary && (
            <div className="mt-4 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3.5">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  Resumen de actividad de compradores
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {summary.buyerSummary.uniqueBuyersCount} cliente(s) · {summary.buyerSummary.quotesRequestedCount} cotización(es)
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {summary.buyerSummary.narrative}
              </p>
              <div className="mt-2">
                <AiUsageBadge usage={summary.buyerSummary.aiUsage} />
              </div>
            </div>
          )}
        </section>

        {/* Columna derecha solo en Resumen del taller */}
        {mode === 'overview' && (
          <div className="space-y-5">
            {/* Alertas de filamento */}
            <section className="matte-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Alertas de filamento
                </h2>
                <Link
                  to="/panel/catalogo?stock=low"
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Ver inventario →
                </Link>
              </div>
              <div className="mt-3 space-y-2">
                {!summary || summary.lowStockAlerts.length === 0 ? (
                  <p className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/50 px-3 py-4 text-xs text-[var(--text-muted)]">
                    Todos los filamentos están por encima del mínimo configurado.
                  </p>
                ) : (
                  summary.lowStockAlerts.slice(0, 4).map((alert) => (
                    <Link
                      key={alert.id}
                      to={`/panel/catalogo?stock=low&q=${encodeURIComponent(alert.sku)}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 transition hover:border-[var(--accent)]/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {alert.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {alert.sku} · Mínimo {alert.minStock}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          alert.stockQty <= 1 ? 'badge-danger' : 'badge-warn'
                        }`}
                      >
                        {alert.stockQty} ud.
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </section>

            {/* Entregas de hoy */}
            <section className="matte-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">Entregas de hoy</h2>
                <button
                  type="button"
                  onClick={() => handleStageChange('ready')}
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Ver pestaña Listos →
                </button>
              </div>
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => handleStageChange('ready')}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 text-left transition hover:border-[var(--accent)]/40"
                >
                  <div className="flex items-center gap-2.5">
                    <Package className="h-4 w-4 text-[var(--accent)]" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Retiro en taller
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Desamparados, San José
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-[var(--accent)]">
                    {summary?.todayDeliveries.pickup ?? 0}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleStageChange('ready')}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 text-left transition hover:border-[var(--accent)]/40"
                >
                  <div className="flex items-center gap-2.5">
                    <Truck className="h-4 w-4 text-[var(--accent)]" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Correos de Costa Rica
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Listos para entregar en sucursal
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-bold text-[var(--text-primary)]">
                    {summary?.todayDeliveries.correos ?? 0}
                  </span>
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Ventana emergente centrada: Verificación SINPE + Avance de producción */}
      {selectedOrder && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Detalle del pedido ${selectedOrder.orderCode}`}
            className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-y-auto rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--hairline)] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[var(--accent)]">
                    {selectedOrder.orderCode}
                  </span>
                  <span className={statusBadgeClass(selectedOrder.status)}>
                    {ORDER_STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
                  </span>
                </div>
                {selectedOrder.quoteCode && (
                  <Link to={`/panel/cotizaciones?quote=${encodeURIComponent(selectedOrder.quoteCode)}`} className="mt-1 inline-flex text-xs font-semibold text-[var(--accent)] hover:underline">
                    Ver cotización {selectedOrder.quoteCode}
                  </Link>
                )}
                <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                  {selectedOrder.customer?.fullName || 'Cliente'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {selectedOrder.customer?.email}
                  {selectedOrder.customer?.phoneCr ? ` · ${selectedOrder.customer.phoneCr}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                aria-label="Cerrar panel de pedido"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[var(--hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {feedback && (
              <div
                role="status"
                className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'border-[var(--status-ok)]/40 bg-[var(--status-ok)]/10 text-[var(--text-primary)]'
                    : 'border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 text-[var(--status-danger)]'
                }`}
              >
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  aria-label="Cerrar aviso"
                  className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Barra visual de progreso del pedido (5 pasos claros) */}
            {selectedOrder.status === 'CANCELADO' ? (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-4 py-3 text-xs font-semibold text-[var(--status-danger)]">
                <XCircle className="h-4 w-4 shrink-0" />
                <span>Este pedido fue cancelado y ya no admite cambios.</span>
              </div>
            ) : (
              (() => {
                const steps = [
                  { key: 'PENDIENTE_PAGO', label: 'Validación' },
                  { key: 'PAGADO', label: 'Pagado' },
                  { key: 'EN_PRODUCCION', label: 'En taller' },
                  { key: 'LISTO', label: 'Listo' },
                  { key: 'ENTREGADO', label: selectedOrder.status === 'ENVIADO' ? 'En camino' : 'Entregado' },
                ];
                const rankMap: Record<string, number> = {
                  PENDIENTE_PAGO: 0,
                  PAGADO: 1,
                  EN_PRODUCCION: 2,
                  LISTO: 3,
                  ENVIADO: 4,
                  ENTREGADO: 4,
                };
                const currentIdx = rankMap[selectedOrder.status] ?? 0;
                return (
                  <div className="mt-4 grid grid-cols-5 gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-2.5">
                    {steps.map((st, idx) => {
                      const done = idx < currentIdx || (selectedOrder.status === 'ENTREGADO' && idx === 4);
                      const active = idx === currentIdx && selectedOrder.status !== 'ENTREGADO';
                      return (
                        <div key={st.key} className="flex flex-col items-center gap-1 text-center">
                          <div
                            className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold transition ${
                              done
                                ? 'bg-[var(--status-ok)] text-white'
                                : active
                                ? 'bg-[var(--accent)] text-white ring-4 ring-[var(--accent-soft)]'
                                : 'border border-[var(--hairline-strong)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                            }`}
                          >
                            {done ? '✓' : idx + 1}
                          </div>
                          <span
                            className={`text-[10px] font-semibold leading-tight ${
                              active
                                ? 'text-[var(--accent)]'
                                : done
                                ? 'text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}

            {/* Paso 1: Comprobante SINPE pendiente de aprobación */}
            {isPendingSinpePayment(selectedOrder.latestPayment) && selectedOrder.latestPayment && (
                <div className="mt-4 rounded-2xl border border-[var(--accent)]/45 bg-[var(--bg-elevated)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                      Paso 1 · Revisar comprobante SINPE
                    </h3>
                    <span className="text-sm font-bold text-[var(--text-primary)]">
                      {formatCrc(selectedOrder.totalCrc)}
                    </span>
                  </div>

                  {selectedOrder.latestPayment.externalRef && (
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Referencia bancaria: {selectedOrder.latestPayment.externalRef}
                    </p>
                  )}

                  {selectedOrder.latestPayment.hasProof && (
                    <div className="mt-3 overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]">
                      <img
                        src={getAdminPaymentProofUrl(selectedOrder.latestPayment.id)}
                        alt={`Comprobante SINPE ${selectedOrder.orderCode}`}
                        className="max-h-64 w-full object-contain"
                      />
                      <a
                        href={getAdminPaymentProofUrl(selectedOrder.latestPayment.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-center gap-1.5 border-t border-[var(--hairline)] py-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--bg-surface-hover)]"
                      >
                        Abrir comprobante en tamaño completo
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      disabled={busyId === selectedOrder.latestPayment.id}
                      onClick={() => handleVerifySinpe(selectedOrder.latestPayment!.id)}
                      className="btn-accent flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {busyId === selectedOrder.latestPayment.id
                        ? 'Aprobando pago...'
                        : 'Aprobar pago SINPE'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRejectBox((v) => !v)}
                      className="btn-danger rounded-xl px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <XCircle className="h-4 w-4" />
                      Rechazar comprobante
                    </button>
                  </div>

                  {showRejectBox && (
                    <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-3">
                      <label className="block text-xs font-medium text-[var(--text-secondary)]">
                        Motivo claro para el cliente *
                      </label>
                      <CustomSelect
                        value={rejectReason}
                        onChange={setRejectReason}
                        options={SINPE_REJECTION_REASONS.map((r) => ({ value: r, label: r }))}
                      />
                      <button
                        type="button"
                        disabled={busyId === selectedOrder.latestPayment.id}
                        onClick={() => handleRejectSinpe(selectedOrder.latestPayment!.id)}
                        className="w-full cursor-pointer rounded-xl bg-[var(--status-danger)] px-3 py-2 text-xs font-semibold text-white hover:opacity-90"
                      >
                        Confirmar rechazo del comprobante
                      </button>
                    </div>
                  )}
                </div>
              )}

            {/* Aviso si es PayPal pendiente de captura */}
            {selectedOrder.status === 'PENDIENTE_PAGO' &&
              selectedOrder.latestPayment?.method !== 'SINPE' && (
                <div className="mt-4 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-4 text-xs text-[var(--text-secondary)]">
                  Este pedido inició con <strong>PayPal</strong> y el cliente aún no completó el pago en la ventana de PayPal. Cuando lo complete, pasará automáticamente a <strong>Pagado</strong>.
                </div>
              )}

            {/* Siguiente acción del taller (solo pasos hacia adelante, nunca Cancelar aquí) */}
            {(() => {
              const forwardStatuses = (ORDER_NEXT_TRANSITIONS[selectedOrder.status] || []).filter(
                (st) => st !== 'CANCELADO'
              );
              const filteredForward =
                selectedOrder.deliveryMethod === 'RETIRO_TALLER'
                  ? forwardStatuses.filter((st) => st !== 'ENVIADO')
                  : forwardStatuses;

              const actionLabel = (st: string) => {
                if (st === 'EN_PRODUCCION') return 'Iniciar producción 3D';
                if (st === 'LISTO') return 'Marcar como listo para entrega';
                if (st === 'ENVIADO') return 'Despachar por Correos de Costa Rica';
                if (st === 'ENTREGADO')
                  return selectedOrder.deliveryMethod === 'RETIRO_TALLER'
                    ? 'Confirmar retiro en taller'
                    : 'Confirmar entrega al cliente';
                return `Pasar a ${ORDER_STATUS_LABELS[st] || st}`;
              };

              if (filteredForward.length === 0) {
                if (selectedOrder.status === 'ENTREGADO') {
                  return (
                    <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--status-ok)]/35 bg-[var(--status-ok)]/10 px-4 py-3 text-xs font-semibold text-[var(--status-ok)]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Pedido completado y entregado al cliente.</span>
                    </div>
                  );
                }
                return null;
              }

              return (
                <div className="mt-4 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/80 p-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Siguiente paso en taller
                  </h3>

                  {selectedOrder.deliveryMethod === 'CORREOS_CR' &&
                    filteredForward.includes('ENVIADO') && (
                      <div className="mt-3">
                        <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                          Número de guía Correos de Costa Rica *
                        </label>
                        <input
                          type="text"
                          value={trackingDraft}
                          onChange={(e) => setTrackingDraft(e.target.value)}
                          placeholder="Ej: CR-2026-884210"
                          className="input-matte w-full rounded-xl px-3 py-2 text-sm"
                        />
                      </div>
                    )}

                  <div className="mt-3 flex flex-wrap gap-2.5">
                    {filteredForward.map((nextStatus, idx) => (
                      <button
                        key={nextStatus}
                        type="button"
                        disabled={busyId === selectedOrder.id}
                        onClick={() => handleAdvanceStatus(selectedOrder, nextStatus)}
                        className={`${
                          idx === 0 ? 'btn-accent flex-1' : 'btn-ghost'
                        } inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold`}
                      >
                        <span>
                          {busyId === selectedOrder.id ? 'Actualizando...' : actionLabel(nextStatus)}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Archivos 3D e imágenes de la cotización vinculada (para imprimir en taller) */}
            {selectedOrder.quoteAttachments && selectedOrder.quoteAttachments.length > 0 && (
              <div className="mt-4 space-y-3 rounded-2xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)]/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                    Archivos de producción ({selectedOrder.quoteAttachments[0].quoteCode})
                  </h3>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {selectedOrder.quoteAttachments.length} archivo(s) listos para taller
                  </span>
                </div>

                <div className="space-y-3">
                  {selectedOrder.quoteAttachments.map((att) => {
                    const url = getAdminQuoteAttachmentUrl(att.requestId, att.id);
                    const is3d =
                      att.fileKind === 'MODEL_3D' || /\.(stl|3mf)$/i.test(att.fileName);
                    const isImg =
                      att.fileKind === 'PHOTO' ||
                      att.fileKind === 'IMAGE' ||
                      /^image\//i.test(att.mimeType);
                    return (
                      <div
                        key={att.id}
                        className="overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)]"
                      >
                        {is3d ? (
                          <Suspense
                            fallback={
                              <div className="flex h-48 items-center justify-center text-xs text-[var(--text-muted)]">
                                Cargando vista previa 3D...
                              </div>
                            }
                          >
                            <QuoteModelPreview
                              fileUrl={url}
                              fileName={att.fileName}
                              compact
                            />
                          </Suspense>
                        ) : isImg ? (
                          <a href={url} target="_blank" rel="noreferrer" className="block bg-[var(--bg-surface)]">
                            <img
                              src={url}
                              alt={att.fileName}
                              className="max-h-52 w-full object-contain"
                            />
                          </a>
                        ) : null}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline)] px-3 py-2 text-xs">
                          <span className="truncate font-mono text-[11px] text-[var(--text-primary)]">
                            {att.fileName}
                          </span>
                          <a
                            href={url}
                            download={att.fileName}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-accent inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {is3d ? 'Descargar para imprimir' : 'Abrir / descargar'}
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Detalle de ítems y montos */}
            <div className="mt-4 space-y-2 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/40 p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Productos y montos
                </h3>
                <a
                  href={getAdminOrderInvoicePdfUrl(selectedOrder.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Comprobante PDF
                </a>
              </div>
              <div className="divide-y divide-[var(--hairline)] text-xs">
                {selectedOrder.items.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.itemLabel}
                          className="h-11 w-11 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                        />
                      ) : (
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                          <Package className="h-4 w-4" />
                        </div>
                      )}
                      <span className="truncate font-medium text-[var(--text-primary)]">
                        {item.qty}× {item.itemLabel}
                      </span>
                    </div>
                    <span className="shrink-0 font-semibold text-[var(--text-primary)]">
                      {formatCrc(item.unitPriceCrc * item.qty)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-[var(--hairline)] pt-2.5 text-xs space-y-1">
                {selectedOrder.subtotalCrc > 0 && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Subtotal artículos</span>
                    <span>{formatCrc(selectedOrder.subtotalCrc)}</span>
                  </div>
                )}
                {selectedOrder.discountCrc > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>
                      Descuento{selectedOrder.couponCode ? ` (${selectedOrder.couponCode})` : ''}
                    </span>
                    <span>-{formatCrc(selectedOrder.discountCrc)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>IVA 13 % incluido</span>
                  <span>{formatCrc(selectedOrder.taxIvaCrc)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Envío</span>
                  <span>{formatCrc(selectedOrder.shippingCrc)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-[var(--text-primary)] pt-1">
                  <span>Total del pedido</span>
                  <span>{formatCrc(selectedOrder.totalCrc)}</span>
                </div>
              </div>
            </div>

            {/* Zona de cancelación separada al pie (con confirmación en 2 pasos) */}
            {(ORDER_NEXT_TRANSITIONS[selectedOrder.status] || []).includes('CANCELADO') && (
              <div className="mt-4 border-t border-[var(--hairline)] pt-3.5">
                {!confirmCancelOpen ? (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      ¿El cliente desistió o el pedido es duplicado?
                    </span>
                    <button
                      type="button"
                      onClick={() => setConfirmCancelOpen(true)}
                      className="btn-danger inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancelar pedido
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger)]/10 p-3 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      ¿Seguro que querés cancelar {selectedOrder.orderCode}? Esta acción no se puede deshacer.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOpen(false)}
                        className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        No, mantener
                      </button>
                      <button
                        type="button"
                        disabled={busyId === selectedOrder.id}
                        onClick={() => {
                          setConfirmCancelOpen(false);
                          handleAdvanceStatus(selectedOrder, 'CANCELADO');
                        }}
                        className="cursor-pointer rounded-lg bg-[var(--status-danger)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                      >
                        Sí, cancelar pedido
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </AdminLayout>
  );
}
