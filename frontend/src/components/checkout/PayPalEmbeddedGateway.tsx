import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CreditCard, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatCrc } from '../../utils/format';

interface PayPalButtonsInstance {
  render: (container: HTMLElement | string) => Promise<void>;
  close?: () => Promise<void>;
}

interface PayPalCardField {
  render: (container: HTMLElement | string) => Promise<void>;
}

interface PayPalCardFieldsInstance {
  isEligible: () => boolean;
  NameField: (opts?: Record<string, unknown>) => PayPalCardField;
  NumberField: (opts?: Record<string, unknown>) => PayPalCardField;
  ExpiryField: (opts?: Record<string, unknown>) => PayPalCardField;
  CVVField: (opts?: Record<string, unknown>) => PayPalCardField;
  submit: () => Promise<void>;
}

interface PayPalNamespace {
  Buttons?: (config: {
    style?: Record<string, unknown>;
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID?: string }) => Promise<void> | void;
    onCancel?: () => void;
    onError?: () => void;
  }) => PayPalButtonsInstance;
  CardFields?: (config: {
    createOrder: () => Promise<string>;
    onApprove: (data: { orderID?: string }) => Promise<void> | void;
    onError?: () => void;
  }) => PayPalCardFieldsInstance;
}

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

const scriptLoadPromises = new Map<string, Promise<PayPalNamespace>>();

function loadPayPalBrowserScript(clientId: string, currency = 'USD'): Promise<PayPalNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No disponible'));
  }
  if (window.paypal?.Buttons) {
    return Promise.resolve(window.paypal);
  }
  const cacheKey = `${clientId}:${currency}`;
  const existing = scriptLoadPromises.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<PayPalNamespace>((resolve, reject) => {
    const scriptId = 'vertice-paypal-gateway-script';
    const prev = document.getElementById(scriptId);
    if (prev) prev.remove();

    const script = document.createElement('script');
    script.id = scriptId;
    script.async = true;
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      clientId
    )}&currency=${encodeURIComponent(currency)}&intent=capture&components=buttons,card-fields`;

    const timer = window.setTimeout(() => {
      scriptLoadPromises.delete(cacheKey);
      reject(new Error('Tiempo de espera agotado'));
    }, 10000);

    script.onload = () => {
      window.clearTimeout(timer);
      if (window.paypal?.Buttons) {
        resolve(window.paypal);
      } else {
        scriptLoadPromises.delete(cacheKey);
        reject(new Error('Pasarela incompleta'));
      }
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      scriptLoadPromises.delete(cacheKey);
      reject(new Error('Error de conexión'));
    };

    document.head.appendChild(script);
  });

  scriptLoadPromises.set(cacheKey, promise);
  return promise;
}

interface PayPalEmbeddedGatewayProps {
  clientId: string;
  currency?: string;
  totalCrc: number;
  totalUsd: number;
  sellRate: number;
  capturing: boolean;
  onCreateOrder: () => Promise<{ orderId: string; paypalOrderId: string }>;
  onApprovePayment: (orderId: string, paypalOrderId: string) => Promise<void>;
  onSwitchToSinpe: () => void;
}

export default function PayPalEmbeddedGateway({
  clientId,
  currency = 'USD',
  totalCrc,
  totalUsd,
  sellRate,
  capturing,
  onCreateOrder,
  onApprovePayment,
  onSwitchToSinpe,
}: PayPalEmbeddedGatewayProps) {
  const buttonsRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef<HTMLDivElement | null>(null);
  const numberRef = useRef<HTMLDivElement | null>(null);
  const expiryRef = useRef<HTMLDivElement | null>(null);
  const cvvRef = useRef<HTMLDivElement | null>(null);
  const cardFieldsRef = useRef<PayPalCardFieldsInstance | null>(null);

  const onCreateRef = useRef(onCreateOrder);
  onCreateRef.current = onCreateOrder;
  const onApproveRef = useRef(onApprovePayment);
  onApproveRef.current = onApprovePayment;
  const lastCreatedOrderRef = useRef<{ orderId: string; paypalOrderId: string } | null>(null);
  const suppressNextGatewayErrorRef = useRef(false);

  const [reloadSeq, setReloadSeq] = useState(0);
  const [gatewayState, setGatewayState] = useState<
    'loading' | 'ready' | 'cancelled' | 'error' | 'unavailable'
  >('loading');
  const [cardEligible, setCardEligible] = useState(false);
  const [submittingCard, setSubmittingCard] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let buttonsInstance: PayPalButtonsInstance | null = null;

    if (!clientId.trim()) {
      setGatewayState('unavailable');
      return;
    }

    setGatewayState('loading');
    setFeedbackError(null);
    setCardEligible(false);

    const handleCreateOrder = async (): Promise<string> => {
      setFeedbackError(null);
      setGatewayState((prev) => (prev === 'cancelled' || prev === 'error' ? 'ready' : prev));
      suppressNextGatewayErrorRef.current = false;
      try {
        const created = await onCreateRef.current();
        lastCreatedOrderRef.current = created;
        return created.paypalOrderId;
      } catch (err) {
        if (err instanceof Error && err.name === 'DeliveryValidationError') {
          suppressNextGatewayErrorRef.current = true;
          throw err;
        }
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'No pudimos iniciar el pago con PayPal. Intentá de nuevo o usá SINPE Móvil.';
        if (active) {
          setFeedbackError(msg);
        }
        throw err;
      }
    };

    const handleApprove = async (data: { orderID?: string }) => {
      const created = lastCreatedOrderRef.current;
      const ppId = data.orderID || created?.paypalOrderId || '';
      if (!created?.orderId || !ppId) {
        if (active) {
          setFeedbackError('No pudimos confirmar tu pago. Intentá de nuevo o usá SINPE Móvil.');
          setGatewayState('error');
        }
        return;
      }
      setFeedbackError(null);
      try {
        await onApproveRef.current(created.orderId, ppId);
      } catch (err) {
        if (active) {
          setFeedbackError(
            err instanceof Error && err.message
              ? err.message
              : 'Hubo un problema al capturar tu pago en PayPal. Revisá Mis pedidos o intentá de nuevo.'
          );
          setGatewayState('error');
        }
      }
    };

    loadPayPalBrowserScript(clientId.trim(), currency)
      .then(async (paypal) => {
        if (!active) return;

        if (buttonsRef.current && paypal.Buttons) {
          buttonsRef.current.innerHTML = '';
          buttonsInstance = paypal.Buttons({
            style: {
              layout: 'vertical',
              shape: 'pill',
              label: 'paypal',
              height: 44,
            },
            createOrder: handleCreateOrder,
            onApprove: handleApprove,
            onCancel: () => {
              if (!active) return;
              setGatewayState('cancelled');
            },
            onError: () => {
              if (!active) return;
              if (suppressNextGatewayErrorRef.current) {
                suppressNextGatewayErrorRef.current = false;
                return;
              }
              setFeedbackError((prev) =>
                prev ||
                'No pudimos completar el pago con PayPal. Podés intentar de nuevo o pagar por SINPE Móvil.'
              );
              setGatewayState('error');
            },
          });
          await buttonsInstance.render(buttonsRef.current);
        }

        if (paypal.CardFields) {
          const cardFields = paypal.CardFields({
            createOrder: handleCreateOrder,
            onApprove: handleApprove,
            onError: () => {
              if (!active) return;
              setSubmittingCard(false);
              if (suppressNextGatewayErrorRef.current) {
                suppressNextGatewayErrorRef.current = false;
                return;
              }
              setFeedbackError(
                'Revisá los datos de tu tarjeta e intentá de nuevo, o elegí SINPE Móvil.'
              );
            },
          });

          if (cardFields.isEligible()) {
            cardFieldsRef.current = cardFields;
            if (active) setCardEligible(true);
          }
        }

        if (active) setGatewayState('ready');
      })
      .catch(() => {
        if (!active) return;
        setGatewayState('unavailable');
      });

    return () => {
      active = false;
      cardFieldsRef.current = null;
      if (buttonsInstance?.close) {
        buttonsInstance.close().catch(() => {});
      }
    };
  }, [clientId, currency, reloadSeq]);

  useEffect(() => {
    if (!cardEligible || !cardFieldsRef.current) return;
    const cardFields = cardFieldsRef.current;
    if (nameRef.current) {
      nameRef.current.innerHTML = '';
      void cardFields.NameField({ placeholder: 'Nombre en la tarjeta' }).render(nameRef.current);
    }
    if (numberRef.current) {
      numberRef.current.innerHTML = '';
      void cardFields.NumberField({ placeholder: 'Número de tarjeta' }).render(numberRef.current);
    }
    if (expiryRef.current) {
      expiryRef.current.innerHTML = '';
      void cardFields.ExpiryField({ placeholder: 'MM/AA' }).render(expiryRef.current);
    }
    if (cvvRef.current) {
      cvvRef.current.innerHTML = '';
      void cardFields.CVVField({ placeholder: 'CVV' }).render(cvvRef.current);
    }
  }, [cardEligible]);

  const handleCardSubmit = async () => {
    if (!cardFieldsRef.current) return;
    setSubmittingCard(true);
    setFeedbackError(null);
    try {
      await cardFieldsRef.current.submit();
    } catch {
      setFeedbackError('No pudimos procesar la tarjeta. Verificá los campos o usá SINPE Móvil.');
    } finally {
      setSubmittingCard(false);
    }
  };

  return (
    <div
      aria-label="Pago con PayPal o tarjeta"
      className="space-y-4 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>
          Total a cobrar:{' '}
          <strong className="text-[var(--text-primary)]">{formatCrc(totalCrc)}</strong>
          {sellRate > 0 ? ` (aprox. $${totalUsd.toFixed(2)} USD · tasa Hacienda ₡${sellRate.toFixed(2)})` : ''}
        </span>
      </div>

      {capturing && (
        <div className="alert-info flex items-center gap-2 rounded-xl border px-4 py-3 text-sm">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>Procesando y confirmando tu pago...</span>
        </div>
      )}

      {gatewayState === 'cancelled' && (
        <div className="alert-warn flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm">
          <span>Cancelaste el pago. Podés intentarlo de nuevo o pagar por SINPE Móvil.</span>
          <button
            type="button"
            onClick={onSwitchToSinpe}
            className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            Pagar con SINPE Móvil
          </button>
        </div>
      )}

      {feedbackError && (
        <div
          role="alert"
          className="alert-danger flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{feedbackError}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFeedbackError(null);
                setReloadSeq((s) => s + 1);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-current px-3 py-1 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Reintentar</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToSinpe}
              className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-semibold text-white cursor-pointer"
            >
              Usar SINPE Móvil
            </button>
          </div>
        </div>
      )}

      {gatewayState === 'loading' && (
        <div className="flex items-center gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-4 text-sm text-[var(--text-secondary)]">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
          <span>Cargando opciones de pago con PayPal y tarjeta...</span>
        </div>
      )}

      {gatewayState === 'unavailable' ? (
        <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            PayPal no está disponible ahora, podés pagar por SINPE Móvil.
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Tu pedido se registra de inmediato al adjuntar el comprobante en colones.
          </p>
          <button
            type="button"
            onClick={onSwitchToSinpe}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            Cambiar a SINPE Móvil
          </button>
        </div>
      ) : (
        <div className={gatewayState === 'loading' ? 'hidden' : 'space-y-4'}>
          <div className="rounded-xl bg-white p-3">
            <div ref={buttonsRef} className="min-h-[48px]" />
          </div>

          {cardEligible && (
            <div className="space-y-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <CreditCard className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>O ingresá tu tarjeta directamente</span>
              </p>
              <div className="space-y-2.5">
                <div ref={nameRef} className="min-h-[42px]" />
                <div ref={numberRef} className="min-h-[42px]" />
                <div className="grid grid-cols-2 gap-2.5">
                  <div ref={expiryRef} className="min-h-[42px]" />
                  <div ref={cvvRef} className="min-h-[42px]" />
                </div>
              </div>
              <button
                type="button"
                disabled={submittingCard || capturing}
                onClick={() => void handleCardSubmit()}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
              >
                {submittingCard || capturing
                  ? 'Procesando pago...'
                  : `Pagar con tarjeta · $${totalUsd.toFixed(2)} USD`}
              </button>
            </div>
          )}

          <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span>
              Los datos de tu tarjeta se procesan directamente con PayPal y nunca pasan por nuestro
              servidor.
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
