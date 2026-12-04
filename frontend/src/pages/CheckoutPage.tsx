import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  MapPin,
  ShieldCheck,
  Smartphone,
  Store,
  Tag,
  Truck,
  Upload,
} from 'lucide-react';
import CustomSelect from '../components/ui/CustomSelect';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import {
  capturePayPalOrder,
  createCheckoutOrder,
  fetchCrGeo,
  fetchPayableQuote,
  fetchPublicSettings,
  listMyAddresses,
  validateCheckoutCoupon,
  type ClientQuoteRequestDto,
  type CrProvince,
  type OrderDto,
  type PublicWorkshopSettings,
  type QuoteVersionDto,
  type UserAddress,
} from '../api/clientAreaApi';
import { ApiError } from '../api/client';
import { formatCrc, formatUsdFromCrc } from '../utils/format';

const PENDING_PAYPAL_KEY = 'vertice_pending_paypal_order';

export default function CheckoutPage() {
  const [searchParams] = useSearchParams();
  const quoteParam = searchParams.get('quote');
  const paypalReturn = searchParams.get('paypal');
  const paypalToken = searchParams.get('token');

  const { user, loading: authLoading } = useAuth();
  const { availableItems: items, subtotalCrc, deliveryEstimate, clearCart } = useCart();

  const [settings, setSettings] = useState<PublicWorkshopSettings | null>(null);
  const [provinces, setProvinces] = useState<CrProvince[]>([]);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [quoteData, setQuoteData] = useState<{
    quoteRequest: ClientQuoteRequestDto;
    quote: QuoteVersionDto;
  } | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const [deliveryMethod, setDeliveryMethod] = useState<'RETIRO_TALLER' | 'CORREOS_CR'>(
    () => (deliveryEstimate === 'RETIRO_TALLER' ? 'RETIRO_TALLER' : 'CORREOS_CR')
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string>('new');
  const [recipientName, setRecipientName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [province, setProvince] = useState('San José');
  const [canton, setCanton] = useState('Desamparados');
  const [district, setDistrict] = useState('Desamparados');
  const [addressDetails, setAddressDetails] = useState('');
  const [postalCode, setPostalCode] = useState('');

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponCode: string;
    discountPct: number;
    discountCrc: number;
  } | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<'SINPE' | 'PAYPAL_SANDBOX'>('SINPE');
  const [sinpeRef, setSinpeRef] = useState('');
  const [sinpeFile, setSinpeFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<OrderDto | null>(null);
  const [pendingPaypal, setPendingPaypal] = useState<{
    order: OrderDto;
    paypalOrderId: string;
    approveUrl: string | null;
  } | null>(null);
  const [capturingPaypal, setCapturingPaypal] = useState(false);

  // Cargar configuración pública, catálogo CR, direcciones y cotización opcional
  useEffect(() => {
    let active = true;
    async function load() {
      setLoadingInit(true);
      setInitError(null);
      try {
        const [pub, geo] = await Promise.all([fetchPublicSettings(), fetchCrGeo()]);
        if (!active) return;
        setSettings(pub);
        setProvinces(geo.provinces || []);

        if (user) {
          setRecipientName((prev) => prev || user.fullName || '');
          const addrRes = await listMyAddresses();
          if (!active) return;
          const addrList = addrRes.items || [];
          setAddresses(addrList);
          const def = addrList.find((a) => a.isDefault) || addrList[0];
          if (def) {
            setSelectedAddressId(def.id);
          }
          if (quoteParam) {
            const qRes = await fetchPayableQuote(quoteParam);
            if (!active) return;
            setQuoteData(qRes);
          }
        }
      } catch (err) {
        if (!active) return;
        setInitError(
          err instanceof ApiError ? err.message : 'No pudimos cargar la información de pago.'
        );
      } finally {
        if (active) setLoadingInit(false);
      }
    }
    if (!authLoading) {
      void load();
    }
    return () => {
      active = false;
    };
  }, [authLoading, user, quoteParam]);

  // Captura automática al volver de PayPal Sandbox (?paypal=success&token=...)
  useEffect(() => {
    if (!user || paypalReturn !== 'success') return;
    const raw = window.sessionStorage.getItem(PENDING_PAYPAL_KEY);
    if (!raw) return;
    let saved: { orderId: string; paypalOrderId: string } | null = null;
    try {
      saved = JSON.parse(raw);
    } catch {
      saved = null;
    }
    if (!saved?.orderId) return;

    let active = true;
    setCapturingPaypal(true);
    capturePayPalOrder(saved.orderId, paypalToken || saved.paypalOrderId)
      .then((res) => {
        if (!active) return;
        window.sessionStorage.removeItem(PENDING_PAYPAL_KEY);
        setCompletedOrder(res.order);
        if (!quoteParam) clearCart(res.order.orderCode);
      })
      .catch((err) => {
        if (!active) return;
        setSubmitError(
          err instanceof ApiError
            ? err.message
            : 'No se pudo confirmar el pago en PayPal Sandbox.'
        );
      })
      .finally(() => {
        if (active) setCapturingPaypal(false);
      });

    return () => {
      active = false;
    };
  }, [user, paypalReturn, paypalToken, quoteParam, clearCart]);

  const currentProvince = useMemo(
    () => provinces.find((p) => p.name === province) || provinces[0],
    [provinces, province]
  );
  const currentCanton = useMemo(
    () =>
      currentProvince?.cantons.find((c) => c.name === canton) ||
      currentProvince?.cantons[0],
    [currentProvince, canton]
  );

  const selectedAddressObj = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) || null,
    [addresses, selectedAddressId]
  );

  const effectiveSubtotalCrc = quoteData ? quoteData.quote.totalCrc : subtotalCrc;
  const discountCrc = appliedCoupon ? appliedCoupon.discountCrc : 0;

  const shippingCrc = useMemo(() => {
    if (deliveryMethod === 'RETIRO_TALLER' || !settings) return 0;
    let isGam = true;
    if (selectedAddressObj) {
      const p = provinces.find((x) => x.name === selectedAddressObj.province);
      const c = p?.cantons.find((x) => x.name === selectedAddressObj.canton);
      isGam = c ? c.isGam : false;
    } else if (currentCanton) {
      isGam = currentCanton.isGam;
    }
    return isGam ? settings.shippingGamCrc : settings.shippingOutsideGamCrc;
  }, [deliveryMethod, settings, selectedAddressObj, provinces, currentCanton]);

  const totalCrc = Math.max(0, effectiveSubtotalCrc - discountCrc + shippingCrc);
  const sellRate = settings?.exchangeRate?.sellRate || 0;

  const handleProvinceChange = (nextProv: string) => {
    setProvince(nextProv);
    const p = provinces.find((x) => x.name === nextProv);
    const firstCanton = p?.cantons[0];
    setCanton(firstCanton?.name || '');
    setDistrict(firstCanton?.districts[0] || '');
  };

  const handleCantonChange = (nextCanton: string) => {
    setCanton(nextCanton);
    const c = currentProvince?.cantons.find((x) => x.name === nextCanton);
    setDistrict(c?.districts[0] || '');
  };

  const handleApplyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCouponFeedback(null);
    try {
      const res = await validateCheckoutCoupon(code, effectiveSubtotalCrc);
      setAppliedCoupon(res);
      setCouponFeedback(`Cupón ${res.couponCode} aplicado (-${res.discountPct} %).`);
    } catch (err) {
      setAppliedCoupon(null);
      setCouponFeedback(
        err instanceof ApiError ? err.message : 'Cupón no válido o expirado.'
      );
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (deliveryMethod === 'CORREOS_CR' && selectedAddressId === 'new') {
      if (!recipientName.trim() || !/^[0-9]{8}$/.test(phoneCr.trim())) {
        setSubmitError('Indicá el nombre de quien recibe y un teléfono de 8 dígitos.');
        return;
      }
      if (addressDetails.trim().length < 10) {
        setSubmitError('Escribí señas exactas más detalladas (mínimo 10 caracteres).');
        return;
      }
    }

    if (paymentMethod === 'SINPE' && !sinpeFile) {
      setSubmitError('Adjuntá la captura o PDF del comprobante SINPE Móvil.');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `vcr-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const orderItems = quoteData
        ? undefined
        : items.map((it) => ({
            itemKind: it.kind,
            id: it.id,
            qty: it.quantity,
            variantLabel: it.polymer || undefined,
          }));

      const shippingPayload =
        deliveryMethod === 'CORREOS_CR' && selectedAddressId === 'new'
          ? {
              recipientName: recipientName.trim(),
              phoneCr: phoneCr.trim(),
              province,
              canton,
              district,
              addressDetails: addressDetails.trim(),
              postalCode: postalCode.trim() || undefined,
            }
          : undefined;

      let res;
      if (paymentMethod === 'SINPE') {
        const form = new FormData();
        form.append('deliveryMethod', deliveryMethod);
        form.append('paymentMethod', 'SINPE');
        if (deliveryMethod === 'CORREOS_CR' && selectedAddressId !== 'new') {
          form.append('addressId', selectedAddressId);
        }
        if (shippingPayload) {
          form.append('shippingAddress', JSON.stringify(shippingPayload));
        }
        if (quoteData) {
          form.append('quoteCode', quoteData.quoteRequest.code);
        } else if (orderItems) {
          form.append('items', JSON.stringify(orderItems));
        }
        if (appliedCoupon) {
          form.append('couponCode', appliedCoupon.couponCode);
        }
        if (sinpeRef.trim()) {
          form.append('sinpeRef', sinpeRef.trim());
        }
        if (sinpeFile) {
          form.append('proof', sinpeFile);
        }
        res = await createCheckoutOrder(form, idempotencyKey);
        setCompletedOrder(res.order);
        if (!quoteData) clearCart(res.order.orderCode);
      } else {
        res = await createCheckoutOrder(
          {
            deliveryMethod,
            paymentMethod: 'PAYPAL_SANDBOX',
            addressId:
              deliveryMethod === 'CORREOS_CR' && selectedAddressId !== 'new'
                ? selectedAddressId
                : null,
            shippingAddress: shippingPayload || null,
            items: orderItems,
            quoteCode: quoteData ? quoteData.quoteRequest.code : null,
            couponCode: appliedCoupon ? appliedCoupon.couponCode : null,
          },
          idempotencyKey
        );

        // El pedido ya quedó creado y con stock reservado en BD -> limpiar carrito de inmediato (cero carrito fantasma)
        if (!quoteData) clearCart(res.order.orderCode);

        if (res.paypal?.id) {
          window.sessionStorage.setItem(
            PENDING_PAYPAL_KEY,
            JSON.stringify({ orderId: res.order.id, paypalOrderId: res.paypal.id })
          );
          setPendingPaypal({
            order: res.order,
            paypalOrderId: res.paypal.id,
            approveUrl: res.paypal.approveUrl,
          });
        } else {
          setCompletedOrder(res.order);
        }
      }
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'No pudimos registrar el pedido. Intentá de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualPayPalCapture = async () => {
    if (!pendingPaypal) return;
    setCapturingPaypal(true);
    setSubmitError(null);
    try {
      const res = await capturePayPalOrder(pendingPaypal.order.id, pendingPaypal.paypalOrderId);
      window.sessionStorage.removeItem(PENDING_PAYPAL_KEY);
      setPendingPaypal(null);
      setCompletedOrder(res.order);
      if (!quoteData) clearCart(res.order.orderCode);
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Aprobá primero el pago en la ventana de PayPal Sandbox y luego confirmá.'
      );
    } finally {
      setCapturingPaypal(false);
    }
  };

  if (authLoading || loadingInit) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="matte-card h-80 rounded-2xl animate-pulse" />
      </main>
    );
  }

  if (!user) {
    const nextUrl = quoteParam ? `/checkout?quote=${encodeURIComponent(quoteParam)}` : '/checkout';
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <div className="matte-card rounded-2xl p-8 text-center space-y-4">
          <ShieldCheck className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Iniciá sesión para finalizar tu compra
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Guardamos tu carrito intacto. Entrá a tu cuenta para generar tu comprobante y dar seguimiento al pedido.
          </p>
          <Link
            to={`/acceso?next=${encodeURIComponent(nextUrl)}`}
            className="inline-flex items-center justify-center rounded-xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
          >
            Ir a iniciar sesión
          </Link>
        </div>
      </main>
    );
  }

  if (completedOrder) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
        <div className="matte-card rounded-2xl p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Pedido registrado · #{completedOrder.orderCode}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-[var(--text-primary)]">
                {completedOrder.status === 'PAGADO'
                  ? '¡Pago confirmado con éxito!'
                  : 'Comprobante SINPE recibido'}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {completedOrder.status === 'PAGADO'
                  ? 'Tu pedido ya pasó a cola de preparación y taller.'
                  : 'El taller revisará tu comprobante SINPE y te avisará al iniciar la producción.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-[var(--bg-canvas)] p-4 text-sm space-y-2 border border-[var(--hairline)]">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Entrega</span>
              <span className="font-medium">
                {completedOrder.deliveryMethod === 'RETIRO_TALLER'
                  ? 'Retiro en Desamparados'
                  : 'Correos de Costa Rica'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Total pagado (IVA incl.)</span>
              <span className="font-display text-lg font-bold text-[var(--accent)]">
                {formatCrc(completedOrder.totalCrc)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <a
              href={`/api/v1/me/orders/${completedOrder.id}/invoice.pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              <FileText className="h-4 w-4" />
              Descargar comprobante PDF
            </a>
            <Link
              to="/mis-pedidos"
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--bg-canvas)] px-5 py-3 text-sm font-semibold text-[var(--text-primary)] border border-[var(--hairline)] hover:bg-[var(--bg-surface-hover)]"
            >
              Ver mis pedidos
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!quoteData && items.length === 0) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6 text-center">
        <div className="matte-card rounded-2xl p-8 space-y-4">
          <h1 className="font-display text-xl font-bold">No tenés artículos para pagar</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Agregá productos desde la tienda o aceptá una cotización en Mis pedidos.
          </p>
          <Link
            to="/tienda"
            className="inline-flex rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Volver a la tienda
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="mb-8">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
          Finalizar compra
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {quoteData
            ? `Pagando cotización aprobada ${quoteData.quoteRequest.code} (precio bloqueado)`
            : 'Elegí entrega en Costa Rica y tu método de pago preferido.'}
        </p>
      </div>

      {initError && (
        <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{initError}</span>
        </div>
      )}

      {paypalReturn === 'cancel' && (
        <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Cancelaste el pago en PayPal. Podés intentarlo de nuevo o pagar por SINPE Móvil.
        </div>
      )}

      {capturingPaypal && (
        <div className="mb-6 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-200">
          Confirmando captura del pago en PayPal Sandbox...
        </div>
      )}

      {pendingPaypal && (
        <div className="mb-8 matte-card rounded-2xl border border-sky-500/40 p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Paso final: aprobá tu pago en PayPal Sandbox
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Orden <strong>#{pendingPaypal.order.orderCode}</strong> creada por{' '}
            <strong>${pendingPaypal.order.totalUsd.toFixed(2)} USD</strong> ({formatCrc(pendingPaypal.order.totalCrc)}).
            Abrí PayPal para aprobar y luego confirmá la captura aquí.
          </p>
          <div className="flex flex-wrap gap-3">
            {pendingPaypal.approveUrl && (
              <a
                href={pendingPaypal.approveUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-[#0070ba] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#005ea6]"
              >
                Abrir PayPal Sandbox
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
            <button
              type="button"
              disabled={capturingPaypal}
              onClick={handleManualPayPalCapture}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              {capturingPaypal ? 'Confirmando...' : 'Ya aprobé en PayPal · Confirmar pago'}
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* 1. Método de entrega */}
          <section className="matte-card rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              1. Método de entrega
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setDeliveryMethod('RETIRO_TALLER')}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  deliveryMethod === 'RETIRO_TALLER'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Store className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Retiro en taller · ₡0
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Desamparados, San José ({settings?.workshopHours || 'Lun–Sáb 9 a. m. – 6 p. m.'})
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryMethod('CORREOS_CR')}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  deliveryMethod === 'CORREOS_CR'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Correos de Costa Rica
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    GAM {formatCrc(settings?.shippingGamCrc ?? 2800)} · Fuera GAM{' '}
                    {formatCrc(settings?.shippingOutsideGamCrc ?? 3800)}
                  </p>
                </div>
              </button>
            </div>

            {deliveryMethod === 'CORREOS_CR' && (
              <div className="space-y-4 border-t border-[var(--hairline)] pt-4">
                {addresses.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Elegí una dirección guardada o ingresá otra
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {addresses.map((addr) => (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => setSelectedAddressId(addr.id)}
                          className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                            selectedAddressId === addr.id
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                              : 'border-[var(--hairline)] bg-[var(--bg-canvas)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                            <span>{addr.label}</span>
                            {addr.isDefault && (
                              <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px]">
                                Principal
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[var(--text-secondary)]">
                            {addr.province}, {addr.canton}, {addr.district}
                          </p>
                          <p className="truncate text-[var(--text-muted)]">{addr.addressDetails}</p>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedAddressId('new')}
                        className={`rounded-xl border border-dashed p-3 text-left text-xs transition cursor-pointer ${
                          selectedAddressId === 'new'
                            ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text-primary)]'
                            : 'border-[var(--hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        + Usar otra dirección para este envío
                      </button>
                    </div>
                  </div>
                )}

                {selectedAddressId === 'new' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Nombre de quien recibe
                      </label>
                      <input
                        type="text"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        placeholder="Ej. Andrea Mora"
                        className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                        Teléfono CR (8 dígitos)
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={8}
                        value={phoneCr}
                        onChange={(e) => setPhoneCr(e.target.value.replace(/\D/g, '').slice(0, 8))}
                        placeholder="88452190"
                        className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Provincia
                        </label>
                        <CustomSelect
                          value={province}
                          onChange={handleProvinceChange}
                          options={provinces.map((p) => ({ value: p.name, label: p.name }))}
                          ariaLabel="Provincia"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Cantón
                        </label>
                        <CustomSelect
                          value={canton}
                          onChange={handleCantonChange}
                          options={(currentProvince?.cantons || []).map((c) => ({
                            value: c.name,
                            label: c.name,
                          }))}
                          ariaLabel="Cantón"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Distrito
                        </label>
                        <CustomSelect
                          value={district}
                          onChange={setDistrict}
                          options={(currentCanton?.districts || []).map((d) => ({
                            value: d,
                            label: d,
                          }))}
                          ariaLabel="Distrito"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div className="sm:col-span-3">
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Señas exactas (mínimo 10 caracteres)
                        </label>
                        <input
                          type="text"
                          value={addressDetails}
                          onChange={(e) => setAddressDetails(e.target.value)}
                          placeholder="150 m norte de la iglesia, portón gris"
                          className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Código postal
                        </label>
                        <input
                          type="text"
                          maxLength={10}
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                          placeholder="10301"
                          className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 2. Método de pago */}
          <section className="matte-card rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              2. Método de pago
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('SINPE')}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  paymentMethod === 'SINPE'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">SINPE Móvil</p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Transferí en colones y adjuntá el comprobante.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPaymentMethod('PAYPAL_SANDBOX')}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  paymentMethod === 'PAYPAL_SANDBOX'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-hover)]'
                }`}
              >
                <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    PayPal / Tarjeta
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Cobro automático en dólares al tipo de cambio oficial CR.
                  </p>
                </div>
              </button>
            </div>

            {paymentMethod === 'SINPE' ? (
              <div className="space-y-4 rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">Número oficial SINPE Móvil</p>
                    <p className="font-display text-lg font-bold text-[var(--accent)]">
                      {settings?.sinpePhone || '8845-2190'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Titular: {settings?.sinpeHolder || 'Vértice CR'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-[var(--text-muted)]">Monto exacto a transferir</p>
                    <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                      {formatCrc(totalCrc)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Comprobante SINPE (JPG, PNG, WEBP o PDF · máx. 5 MB)
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[var(--hairline)] bg-[#161820] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)]">
                      <Upload className="h-4 w-4 text-[var(--accent)]" />
                      <span className="truncate">
                        {sinpeFile ? sinpeFile.name : 'Seleccionar comprobante...'}
                      </span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        onChange={(e) => setSinpeFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      N.° de comprobante (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={sinpeRef}
                      onChange={(e) => setSinpeRef(e.target.value)}
                      placeholder="Ej. 202612031940"
                      className="w-full rounded-xl bg-[#161820] px-3.5 py-2.5 text-sm text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[var(--bg-canvas)] p-4 border border-[var(--hairline)] text-sm space-y-1.5">
                <p className="font-medium text-[var(--text-primary)]">
                  Equivalente estimado: {formatUsdFromCrc(totalCrc, sellRate)}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Calculado con la tasa oficial de venta del Ministerio de Hacienda de Costa Rica (₡
                  {sellRate.toFixed(2)}). Al confirmar te llevamos a PayPal Sandbox para aprobar el pago.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Resumen lateral */}
        <aside className="h-fit matte-card rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Resumen del pedido
          </h2>

          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {quoteData ? (
              <div className="rounded-xl bg-[var(--bg-canvas)] p-3 text-xs space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">
                  Cotización {quoteData.quoteRequest.code} (x{quoteData.quote.quantity})
                </p>
                <p className="text-[var(--text-secondary)] line-clamp-2">
                  {quoteData.quoteRequest.description}
                </p>
              </div>
            ) : (
              items.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-[var(--text-secondary)]">
                    {item.quantity}× {item.name}
                  </span>
                  <span className="shrink-0 font-semibold text-[var(--text-primary)]">
                    {formatCrc(item.unitPriceCrc * item.quantity)}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Cupón */}
          <div className="space-y-1.5 border-t border-[var(--hairline)] pt-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                  placeholder="Código de cupón"
                  className="w-full rounded-xl bg-[#161820] pl-8 pr-3 py-2 text-xs text-white border border-[var(--hairline)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleApplyCoupon}
                className="rounded-xl bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] border border-[var(--hairline)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Aplicar
              </button>
            </div>
            {couponFeedback && (
              <p className="text-xs text-[var(--text-secondary)]">{couponFeedback}</p>
            )}
          </div>

          <div className="space-y-2 border-t border-[var(--hairline)] pt-4 text-sm">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Subtotal (IVA incl.)</span>
              <span>{formatCrc(effectiveSubtotalCrc)}</span>
            </div>
            {discountCrc > 0 && (
              <div className="flex justify-between text-emerald-400">
                <span>Descuento ({appliedCoupon?.couponCode})</span>
                <span>-{formatCrc(discountCrc)}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--text-secondary)]">
              <span>Envío</span>
              <span>{shippingCrc === 0 ? 'Gratis (₡0)' : formatCrc(shippingCrc)}</span>
            </div>
            <div className="flex justify-between border-t border-[var(--hairline)] pt-3 font-display text-xl font-bold text-[var(--text-primary)]">
              <span>Total</span>
              <span className="text-[var(--accent)]">{formatCrc(totalCrc)}</span>
            </div>
            {sellRate > 0 && (
              <p className="text-right text-xs text-[var(--text-muted)]">
                ≈ {formatUsdFromCrc(totalCrc, sellRate)}
              </p>
            )}
          </div>

          {submitError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? 'Procesando pedido...'
              : paymentMethod === 'SINPE'
              ? `Enviar comprobante · ${formatCrc(totalCrc)}`
              : `Continuar con PayPal · ${formatUsdFromCrc(totalCrc, sellRate)}`}
          </button>
        </aside>
      </form>
    </main>
  );
}
