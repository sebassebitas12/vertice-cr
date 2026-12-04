import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Package,
  Star,
  Truck,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  listMyOrders,
  listMyQuotes,
  rejectMyQuote,
  resubmitSinpeProof,
  submitItemReview,
  type ClientQuoteRequestDto,
  type OrderDto,
  type OrderItemDto,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';
import { formatCrc } from '../utils/format';

const ORDER_STEPS = [
  { key: 'PAGADO', label: '1. Pagado' },
  { key: 'EN_PRODUCCION', label: '2. En taller' },
  { key: 'ENVIADO', label: '3. Listo / En camino' },
  { key: 'ENTREGADO', label: '4. Entregado' },
];

function getOrderStepIndex(status: string): number {
  switch (status) {
    case 'PENDIENTE_PAGO':
      return 0;
    case 'PAGADO':
      return 1;
    case 'EN_PRODUCCION':
      return 2;
    case 'LISTO':
    case 'ENVIADO':
      return 3;
    case 'ENTREGADO':
      return 4;
    default:
      return 0;
  }
}

function statusBadge(status: string) {
  switch (status) {
    case 'ENTREGADO':
      return { label: 'Entregado', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    case 'ENVIADO':
      return { label: 'En camino · Correos CR', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    case 'LISTO':
      return { label: 'Listo para entrega', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    case 'EN_PRODUCCION':
      return { label: 'En taller', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    case 'PAGADO':
      return { label: 'Pagado', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    case 'PENDIENTE_PAGO':
      return { label: 'Validando pago', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' };
    case 'CANCELADO':
      return { label: 'Cancelado', cls: 'bg-red-500/15 text-red-300 border-red-500/30' };
    case 'COTIZADA':
      return { label: 'Cotización lista', cls: 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/35' };
    case 'EN_REVISION':
      return { label: 'En revisión del taller', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    case 'RECIBIDA':
      return { label: 'Recibida', cls: 'bg-white/10 text-zinc-200 border-white/15' };
    case 'ACEPTADA':
      return { label: 'Aceptada', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    case 'RECHAZADA':
      return { label: 'Rechazada', cls: 'bg-red-500/15 text-red-300 border-red-500/30' };
    default:
      return { label: status, cls: 'bg-white/10 text-zinc-200 border-white/15' };
  }
}

function formatDateCr(iso: string) {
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

export default function MyOrdersPage() {
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [quotes, setQuotes] = useState<ClientQuoteRequestDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [resubmitOrderId, setResubmitOrderId] = useState<string | null>(null);
  const [resubmitFile, setResubmitFile] = useState<File | null>(null);
  const [resubmitRef, setResubmitRef] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<OrderItemDto | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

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

  const activeOrders = orders.filter((o) => !['ENTREGADO', 'CANCELADO'].includes(o.status));
  const historyOrders = orders.filter((o) => ['ENTREGADO', 'CANCELADO'].includes(o.status));
  const activeQuotes = quotes.filter((q) => ['RECIBIDA', 'EN_REVISION', 'COTIZADA'].includes(q.status));
  const historyQuotes = quotes.filter((q) => !['RECIBIDA', 'EN_REVISION', 'COTIZADA'].includes(q.status));

  const visibleOrders = tab === 'active' ? activeOrders : historyOrders;
  const visibleQuotes = tab === 'active' ? activeQuotes : historyQuotes;

  const handleResubmitProof = async (e: FormEvent) => {
    e.preventDefault();
    if (!resubmitOrderId || !resubmitFile) return;
    setBusyAction(true);
    setError(null);
    try {
      await resubmitSinpeProof(resubmitOrderId, resubmitFile, resubmitRef);
      setResubmitOrderId(null);
      setResubmitFile(null);
      setResubmitRef('');
      setNotice('Comprobante SINPE reenviado al taller para validación.');
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos subir el comprobante.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRejectQuote = async (quoteReqId: string, code: string) => {
    setBusyAction(true);
    setError(null);
    try {
      await rejectMyQuote(quoteReqId);
      setNotice(`Cotización ${code} rechazada. Ya liberaste ese cupo activo.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos rechazar la cotización.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    const itemId =
      reviewTarget.itemKind === 'PRODUCT_3D' ? reviewTarget.product3dId : reviewTarget.supplyId;
    if (!itemId || reviewTarget.itemKind === 'CUSTOM_QUOTE') return;
    setBusyAction(true);
    setError(null);
    try {
      await submitItemReview(reviewTarget.itemKind, itemId, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setReviewTarget(null);
      setReviewComment('');
      setReviewRating(5);
      setNotice('¡Gracias! Publicamos tu reseña verificada en la ficha del producto.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos publicar tu reseña.');
    } finally {
      setBusyAction(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="matte-card rounded-2xl p-8 space-y-4">
          <Package className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold">Iniciá sesión para ver tus pedidos</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Aquí podés seguir tus envíos, descargar comprobantes PDF y aprobar cotizaciones a medida.
          </p>
          <Link
            to="/acceso?next=/mis-pedidos"
            className="inline-flex rounded-xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white"
          >
            Iniciar sesión
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="relative min-h-[calc(100vh-140px)] overflow-hidden">
      <img
        src="/brand/bg-pedidos-3d.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 w-full object-cover opacity-22"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-[#161618]/65 to-[#161618]"
      />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
              Mis pedidos y cotizaciones
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Seguimiento en vivo de compras de tienda y solicitudes personalizadas de impresión 3D.
            </p>
          </div>
          <Link
            to="/cotizar"
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            + Nueva cotización a medida
          </Link>
        </div>

        {/* 2 pestañas reales */}
        <div className="mb-6 inline-flex rounded-xl bg-[var(--bg-surface)] p-1 border border-[var(--hairline)]">
          <button
            type="button"
            onClick={() => setTab('active')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              tab === 'active'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            En curso ({activeOrders.length + activeQuotes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
              tab === 'history'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            Historial ({historyOrders.length + historyQuotes.length})
          </button>
        </div>

        {error && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            <div className="matte-card h-44 rounded-2xl animate-pulse" />
            <div className="matte-card h-44 rounded-2xl animate-pulse" />
          </div>
        ) : visibleOrders.length === 0 && visibleQuotes.length === 0 ? (
          <div className="matte-card rounded-2xl p-10 text-center space-y-3">
            <Clock className="mx-auto h-9 w-9 text-[var(--text-muted)]" />
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              {tab === 'active'
                ? 'No tenés pedidos ni cotizaciones en curso'
                : 'Todavía no tenés pedidos completados en el historial'}
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <Link
                to="/tienda"
                className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white"
              >
                Explorar tienda
              </Link>
              <Link
                to="/cotizar"
                className="rounded-xl bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold border border-[var(--hairline)]"
              >
                Cotizar una pieza
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Cotizaciones personalizadas */}
            {visibleQuotes.length > 0 && (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Wrench className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Solicitudes a medida ({visibleQuotes.length})
                </h2>

                {visibleQuotes.map((qr) => {
                  const badge = statusBadge(qr.status);
                  const latest = qr.latestQuote;
                  const canAccept = qr.status === 'COTIZADA' && latest && latest.status === 'ENVIADA';

                  return (
                    <article key={qr.id} className="matte-card rounded-2xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-display text-base font-bold text-[var(--text-primary)]">
                            Cotización #{qr.code}
                          </span>
                          <span className="ml-2 text-xs text-[var(--text-muted)]">
                            {formatDateCr(qr.createdAt)} · Pieza a medida · {qr.quantity} ud(s).
                            {qr.desiredPolymer ? ` · ${qr.desiredPolymer}` : ''}
                          </span>
                        </div>
                        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      <p className="text-sm text-[var(--text-secondary)]">{qr.description}</p>

                      {qr.rejectionReason && (
                        <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                          Motivo indicado por el taller: <strong>{qr.rejectionReason}</strong>
                        </div>
                      )}

                      {latest && (
                        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)]">
                          <div className="space-y-1 text-xs">
                            <p className="font-semibold text-[var(--text-primary)]">
                              Presupuesto del taller (v{latest.versionNum})
                            </p>
                            {latest.clientNote && (
                              <p className="text-[var(--text-secondary)]">{latest.clientNote}</p>
                            )}
                            {latest.validUntil && (
                              <p className="text-[var(--text-muted)]">
                                Válido hasta {formatDateCr(latest.validUntil)}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <span className="font-display text-xl font-bold text-[var(--accent)]">
                              {formatCrc(latest.totalCrc)}
                            </span>
                            {canAccept && (
                              <>
                                <Link
                                  to={`/checkout?quote=${encodeURIComponent(qr.code)}`}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                                >
                                  Aceptar y pagar
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </Link>
                                <button
                                  type="button"
                                  disabled={busyAction}
                                  onClick={() => handleRejectQuote(qr.id, qr.code)}
                                  className="rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-red-300 cursor-pointer"
                                >
                                  Rechazar
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>
            )}

            {/* Pedidos de tienda y pagos */}
            {visibleOrders.length > 0 && (
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <Package className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Pedidos ({visibleOrders.length})
                </h2>

                {visibleOrders.map((order) => {
                  const badge = statusBadge(order.status);
                  const stepIdx = getOrderStepIndex(order.status);
                  const sinpeRejected = order.latestPayment?.status === 'RECHAZADO';
                  const isCustom = Boolean(order.quoteId);

                  return (
                    <article key={order.id} className="matte-card rounded-2xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-display text-base font-bold text-[var(--text-primary)]">
                            Pedido #{order.orderCode}
                          </span>
                          <span className="ml-2 text-xs text-[var(--text-muted)]">
                            {formatDateCr(order.createdAt)} ·{' '}
                            {isCustom ? 'Pieza a medida' : 'Compra de tienda'} ·{' '}
                            {order.latestPayment?.method === 'PAYPAL_SANDBOX'
                              ? 'PayPal'
                              : 'SINPE Móvil'}
                          </span>
                        </div>
                        <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      {order.status !== 'CANCELADO' && (
                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--bg-canvas)] p-3 sm:grid-cols-4 border border-[var(--hairline)]">
                          {ORDER_STEPS.map((st, idx) => {
                            const done = stepIdx > idx;
                            const current = stepIdx === idx + 1;
                            return (
                              <div key={st.key} className="space-y-1.5">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    done
                                      ? 'bg-emerald-400'
                                      : current
                                      ? 'bg-[var(--accent)]'
                                      : 'bg-white/10'
                                  }`}
                                />
                                <p
                                  className={`text-[11px] font-semibold ${
                                    done || current ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                                  }`}
                                >
                                  {st.label}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {sinpeRejected && (
                        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-3">
                          <p className="text-xs text-amber-100">
                            Tu comprobante SINPE fue observado por el taller:{' '}
                            <strong>{order.latestPayment?.rejectionReason || 'Revisá el comprobante'}</strong>.
                            Podés subir uno nuevo sin perder tu pedido.
                          </p>
                          {resubmitOrderId === order.id ? (
                            <form onSubmit={handleResubmitProof} className="flex flex-wrap items-center gap-2.5">
                              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#161820] px-3 py-2 text-xs text-white border border-[var(--hairline)]">
                                <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                                <span>{resubmitFile ? resubmitFile.name : 'Elegir comprobante'}</span>
                                <input
                                  type="file"
                                  accept=".jpg,.jpeg,.png,.webp,.pdf"
                                  onChange={(e) => setResubmitFile(e.target.files?.[0] || null)}
                                  className="hidden"
                                />
                              </label>
                              <input
                                type="text"
                                value={resubmitRef}
                                onChange={(e) => setResubmitRef(e.target.value)}
                                placeholder="N.° ref. (opcional)"
                                className="rounded-lg bg-[#161820] px-3 py-2 text-xs text-white border border-[var(--hairline)]"
                              />
                              <button
                                type="submit"
                                disabled={!resubmitFile || busyAction}
                                className="rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                              >
                                Enviar comprobante
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setResubmitOrderId(order.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/30 cursor-pointer"
                            >
                              Re-subir comprobante SINPE
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      <div className="space-y-2">
                        {order.items.map((it) => (
                          <div
                            key={it.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs border border-[var(--hairline)]"
                          >
                            <div>
                              <p className="font-semibold text-[var(--text-primary)]">{it.itemLabel}</p>
                              <p className="text-[var(--text-muted)]">
                                {it.qty} ud(s). ·{' '}
                                {it.itemKind === 'SUPPLY'
                                  ? 'Insumo en stock'
                                  : it.itemKind === 'CUSTOM_QUOTE'
                                  ? 'Pieza a medida'
                                  : 'Catálogo tienda'}
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-bold text-[var(--text-primary)]">
                                {formatCrc(it.unitPriceCrc * it.qty)}
                              </span>
                              {order.status === 'ENTREGADO' && it.itemKind !== 'CUSTOM_QUOTE' && (
                                <button
                                  type="button"
                                  onClick={() => setReviewTarget(it)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-white/10 cursor-pointer"
                                >
                                  <Star className="h-3 w-3" />
                                  Calificar
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--hairline)] pt-3 text-xs">
                        <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                          <Truck className="h-4 w-4 text-[var(--accent)]" />
                          <span>
                            {order.deliveryMethod === 'RETIRO_TALLER'
                              ? 'Retiro gratis en Desamparados'
                              : `Correos de CR (${formatCrc(order.shippingCrc)})`}
                            {order.trackingCode ? ` · Guía ${order.trackingCode}` : ''}
                            {' · IVA incluido'}
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-display text-lg font-bold text-[var(--accent)]">
                            {formatCrc(order.totalCrc)}
                          </span>
                          <a
                            href={`/api/v1/me/orders/${order.id}/invoice.pdf`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] border border-[var(--hairline)] hover:bg-[var(--bg-surface-hover)]"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            Comprobante PDF
                          </a>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
          </div>
        )}
      </div>

      {/* Modal de reseña verificada */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--hairline)] bg-[#1c1d22] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Calificar compra verificada
              </h3>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="text-[var(--text-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{reviewTarget.itemLabel}</p>
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setReviewRating(star)}
                    className={`p-1 cursor-pointer ${
                      star <= reviewRating ? 'text-[var(--accent)]' : 'text-zinc-600'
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
                className="w-full rounded-xl border border-[var(--hairline)] bg-[#14151a] p-3 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAction}
                className="w-full rounded-xl bg-[var(--accent)] py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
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
