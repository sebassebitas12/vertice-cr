import { useState } from 'react';
import { ArrowRight, CheckCircle2, ExternalLink, FileText, Package, X, XCircle } from 'lucide-react';
import {
  advanceAdminOrderStatus,
  getAdminOrderInvoicePdfUrl,
  getAdminPaymentProofUrl,
  ORDER_NEXT_TRANSITIONS,
  rejectSinpePayment,
  SINPE_REJECTION_REASONS,
  verifySinpePayment,
  type AdminOrder,
} from '../../api/adminApi';
import CustomSelect from '../ui/CustomSelect';
import { formatCrc } from '../../utils/format';

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDIENTE_PAGO: 'Pago pendiente',
  PAGADO: 'Pagado',
  EN_PRODUCCION: 'En preparación',
  LISTO: 'Listo para entregar',
  ENVIADO: 'Guía Correos CR',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

export function statusBadgeClass(status: string): string {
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

export const isPendingSinpePayment = (pay: AdminOrder['latestPayment']) =>
    Boolean(
      pay &&
        pay.method === 'SINPE' &&
        (pay.status === 'PENDIENTE' || pay.status === 'PENDIENTE_VERIFICACION')
    );

interface Props {
  order: AdminOrder;
  onUpdated: () => Promise<void>;
  compact?: boolean;
}

export default function AdminOrderDetails({ order, onUpdated, compact = false }: Props) {
  const [selectedOrder, setSelectedOrder] = useState(order);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [rejectReason, setRejectReason] = useState<string>(SINPE_REJECTION_REASONS[0]);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [trackingDraft, setTrackingDraft] = useState(order.trackingCode || '');

  const handleVerifySinpe = async (paymentId: string) => {
    setBusyId(paymentId);
    setFeedback(null);
    try {
      const updated = await verifySinpePayment(paymentId);
      setSelectedOrder(updated.order);
      setFeedback({
        type: 'ok',
        text: `Pago SINPE aprobado para ${updated.order.orderCode}. El pedido pasó a "Pagado".`,
      });
      await onUpdated();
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
      setSelectedOrder((previous) => ({
        ...previous,
        latestPayment: previous.latestPayment
          ? { ...previous.latestPayment, status: 'RECHAZADO', rejectionReason: rejectReason }
          : null,
        payments: previous.payments.map((payment) =>
          payment.id === paymentId
            ? { ...payment, status: 'RECHAZADO', rejectionReason: rejectReason }
            : payment
        ),
      }));
      await onUpdated();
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
      await onUpdated();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo avanzar el estado del pedido',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <div className="mt-3 flex items-center gap-2 text-xs">
        <span className="text-[var(--text-secondary)]">Estado actual</span>
        <span className={statusBadgeClass(selectedOrder.status)}>
          {ORDER_STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
        </span>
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

      <div className={compact ? '' : 'grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]'}>
        <div className="min-w-0">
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
          if (st === 'EN_PRODUCCION') return selectedOrder.items.some((item) => item.itemKind !== 'SUPPLY') ? 'Iniciar producción 3D' : 'Preparar pedido';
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

        </div>
        <div className="min-w-0">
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
            <span>Total del cobro</span>
            <span>{formatCrc(selectedOrder.totalCrc)}</span>
          </div>
        </div>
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
    </>
  );
}
