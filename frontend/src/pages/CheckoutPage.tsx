import { VERSION } from '../components/LegalControls';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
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
import PayPalEmbeddedGateway from '../components/checkout/PayPalEmbeddedGateway';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import {
  capturePayPalOrder,
  createCheckoutOrder,
  createMyAddress,
  fetchCrGeo,
  fetchMyProfileDetail,
  fetchPayableQuote,
  fetchPayPalConfig,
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

export default function CheckoutPage() {
  const [searchParams] = useSearchParams();
  const quoteParam = searchParams.get('quote');
  const selectedColorParam = (searchParams.get('color') || '').trim().slice(0, 80);

  const { user, loading: authLoading } = useAuth();
  const { openDrawer, availableItems: items, subtotalCrc, deliveryEstimate, clearCart } = useCart();

  const [settings, setSettings] = useState<PublicWorkshopSettings | null>(null);
  const [provinces, setProvinces] = useState<CrProvince[]>([]);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [quoteData, setQuoteData] = useState<{
    quoteRequest: ClientQuoteRequestDto;
    quote: QuoteVersionDto;
  } | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  const DELIVERY_STORAGE_KEY = 'vertice_checkout_delivery_v1';
  const ADDRESS_STORAGE_KEY = 'vertice_checkout_addr_v1';

  const [deliveryMethod, setDeliveryMethod] = useState<'RETIRO_TALLER' | 'CORREOS_CR'>(() => {
    try {
      const saved = window.sessionStorage.getItem(DELIVERY_STORAGE_KEY);
      if (saved === 'RETIRO_TALLER' || saved === 'CORREOS_CR') return saved;
    } catch {
      // ignore storage errors
    }
    return deliveryEstimate === 'RETIRO_TALLER' ? 'RETIRO_TALLER' : 'CORREOS_CR';
  });
  const [selectedAddressId, setSelectedAddressId] = useState<string>(() => {
    try {
      const saved = window.sessionStorage.getItem(ADDRESS_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // ignore storage errors
    }
    return 'new';
  });
  const [newAddrLabel, setNewAddrLabel] = useState('Casa');
  const [saveNewAddressToProfile, setSaveNewAddressToProfile] = useState(true);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressSavedNotice, setAddressSavedNotice] = useState<string | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [phoneCr, setPhoneCr] = useState('');
  const [province, setProvince] = useState('San José');
  const [canton, setCanton] = useState('Desamparados');
  const [district, setDistrict] = useState('Desamparados');
  const [addressDetails, setAddressDetails] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [deliveryError, setDeliveryError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    recipientName?: string;
    phoneCr?: string;
    addressDetails?: string;
  }>({});
  const recipientInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const detailsInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(DELIVERY_STORAGE_KEY, deliveryMethod);
    } catch {
      // ignore
    }
  }, [deliveryMethod]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(ADDRESS_STORAGE_KEY, selectedAddressId);
    } catch {
      // ignore
    }
  }, [selectedAddressId]);

  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{
    couponCode: string;
    discountPct: number;
    discountCrc: number;
  } | null>(null);
  const [couponFeedback, setCouponFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [paymentMethod, setPaymentMethod] = useState<'SINPE' | 'PAYPAL_SANDBOX'>('PAYPAL_SANDBOX');
  const [sinpeRef, setSinpeRef] = useState('');
  const [sinpeFile, setSinpeFile] = useState<File | null>(null);
  const [sinpeError, setSinpeError] = useState<string | null>(null);

  const [paypalConfig, setPaypalConfig] = useState<{ clientId: string; currency: string } | null>(
    null
  );
  const [paypalUnavailable, setPaypalUnavailable] = useState(false);

  const [mobileSummaryOpen, setMobileSummaryOpen] = useState(false);
  const [submittingSinpe, setSubmittingSinpe] = useState(false);
  const [capturingPaypal, setCapturingPaypal] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<OrderDto | null>(null);

  const isPayPalReady = Boolean(paypalConfig?.clientId) && !paypalUnavailable;

  useEffect(() => {
    const prev = document.title;
    document.title = 'Finalizar compra · Vértice CR';
    return () => {
      document.title = prev;
    };
  }, []);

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
          const [addrRes, ppCfg, profileRes] = await Promise.all([
            listMyAddresses(),
            fetchPayPalConfig().catch(() => null),
            fetchMyProfileDetail().catch(() => null),
          ]);
          if (!active) return;

          if (profileRes?.user?.phoneCr) {
            setPhoneCr((prev) => prev || profileRes.user.phoneCr || '');
          }

          if (ppCfg && ppCfg.clientId && ppCfg.clientId.trim()) {
            setPaypalConfig({
              clientId: ppCfg.clientId.trim(),
              currency: ppCfg.currency || 'USD',
            });
            setPaypalUnavailable(false);
          } else {
            setPaypalConfig(null);
            setPaypalUnavailable(true);
            setPaymentMethod('SINPE');
          }

          const addrList = addrRes.items || [];
          setAddresses(addrList);
          const def = addrList.find((a) => a.isDefault) || addrList[0];
          setSelectedAddressId((prev) => {
            if (prev && prev !== 'new' && addrList.some((a) => a.id === prev)) {
              return prev;
            }
            return def ? def.id : 'new';
          });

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
  const [acceptedSummary, setAcceptedSummary] = useState('');
  const deliveryTime = deliveryMethod === 'CORREOS_CR' ? settings?.legal?.shippingTime : settings?.legal?.pickupTime;
  const summaryKey = JSON.stringify([deliveryTime, totalCrc, paymentMethod, deliveryMethod, selectedAddressId, recipientName,
    phoneCr, province, canton, district, addressDetails, postalCode, appliedCoupon, quoteData?.quoteRequest.code, items, sellRate]);
  const accepted = acceptedSummary === summaryKey;
  const totalUsd = sellRate > 0 ? Number((totalCrc / sellRate).toFixed(2)) : 0;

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
      setCouponFeedback({
        type: 'ok',
        text: `Cupón ${res.couponCode} aplicado (-${res.discountPct} %).`,
      });
    } catch (err) {
      setAppliedCoupon(null);
      setCouponFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Cupón no válido o expirado.',
      });
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponInput('');
    setCouponFeedback(null);
  };

  const normalizeCrPhone = (raw: string) =>
    raw.replace(/\D/g, '').replace(/^506(?=[0-9]{8}$)/, '');

  const validateDelivery = (): string | null => {
    if (deliveryMethod === 'CORREOS_CR' && selectedAddressId === 'new') {
      const nextErrors: { recipientName?: string; phoneCr?: string; addressDetails?: string } = {};
      if (!recipientName.trim() || recipientName.trim().length < 2) {
        nextErrors.recipientName = 'Escribí el nombre de quien recibe el paquete.';
      }
      if (!/^[0-9]{8}$/.test(normalizeCrPhone(phoneCr))) {
        nextErrors.phoneCr = 'Ingresá un teléfono de Costa Rica de 8 dígitos (ej. 0000-0000).';
      }
      if (addressDetails.trim().length < 5) {
        nextErrors.addressDetails = 'Escribí señas exactas más detalladas (mínimo 5 caracteres).';
      }

      setFieldErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0] as keyof typeof nextErrors | undefined;
      if (firstKey) {
        const refMap = {
          recipientName: recipientInputRef,
          phoneCr: phoneInputRef,
          addressDetails: detailsInputRef,
        };
        const target = refMap[firstKey].current;
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          target.focus();
        }
        return 'Completá los campos obligatorios marcados en rojo antes de continuar.';
      }
    }
    setFieldErrors({});
    return null;
  };

  const buildOrderInputs = () => {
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
          polymer: it.polymer || undefined,
          colorName: it.colorName || undefined,
          variantLabel: [it.polymer, it.colorName].filter(Boolean).join(' · ') || undefined,
        }));

    const shippingPayload =
      deliveryMethod === 'CORREOS_CR' && selectedAddressId === 'new'
        ? {
            recipientName: recipientName.trim(),
            phoneCr: normalizeCrPhone(phoneCr),
            province,
            canton,
            district,
            addressDetails: addressDetails.trim(),
            postalCode: postalCode.trim() || undefined,
          }
        : undefined;

    return { idempotencyKey, orderItems, shippingPayload };
  };

  const persistNewAddressIfRequested = async (): Promise<string | null> => {
    if (deliveryMethod !== 'CORREOS_CR' || selectedAddressId !== 'new' || !saveNewAddressToProfile) {
      return selectedAddressId !== 'new' ? selectedAddressId : null;
    }
    const created = await createMyAddress({
      label: newAddrLabel.trim() || 'Dirección de envío',
      recipientName: recipientName.trim(),
      phoneCr: normalizeCrPhone(phoneCr),
      province,
      canton,
      district,
      addressDetails: addressDetails.trim(),
      postalCode: postalCode.trim() || null,
      isDefault: addresses.length === 0,
    });
    setAddresses((prev) => [created.address, ...prev]);
    setSelectedAddressId(created.address.id);
    setAddressSavedNotice(`Guardamos "${created.address.label}" en tu perfil.`);
    return created.address.id;
  };

  const handleSaveNewAddressNow = async () => {
    const delErr = validateDelivery();
    if (delErr) {
      setDeliveryError(delErr);
      return;
    }
    setDeliveryError(null);
    setAddressSavedNotice(null);
    setSavingAddress(true);
    try {
      const created = await createMyAddress({
        label: newAddrLabel.trim() || 'Dirección de envío',
        recipientName: recipientName.trim(),
        phoneCr: normalizeCrPhone(phoneCr),
        province,
        canton,
        district,
        addressDetails: addressDetails.trim(),
        postalCode: postalCode.trim() || null,
        isDefault: addresses.length === 0,
      });
      setAddresses((prev) => [created.address, ...prev]);
      setSelectedAddressId(created.address.id);
      setAddressSavedNotice(`Guardamos "${created.address.label}" en Mi perfil y quedó seleccionada.`);
    } catch (err) {
      setDeliveryError(
        err instanceof ApiError ? err.message : 'No pudimos guardar esta dirección.'
      );
    } finally {
      setSavingAddress(false);
    }
  };

  // Flujo PayPal en 1 paso: la orden se crea solo desde createOrder de PayPal (sin órdenes huérfanas)
  const handleCreatePayPalOrder = async (): Promise<{ orderId: string; paypalOrderId: string }> => {
    if (!accepted) throw new Error('Aceptá las condiciones de compra.');
    const delErr = validateDelivery();
    if (delErr) {
      setDeliveryError(delErr);
      const err = new Error(delErr);
      err.name = 'DeliveryValidationError';
      throw err;
    }
    setDeliveryError(null);

    let resolvedAddressId: string | null =
      deliveryMethod === 'CORREOS_CR' && selectedAddressId !== 'new' ? selectedAddressId : null;
    if (deliveryMethod === 'CORREOS_CR' && selectedAddressId === 'new' && saveNewAddressToProfile) {
      try {
        resolvedAddressId = await persistNewAddressIfRequested();
      } catch {
        // Si falla el guardado en libreta, igual permitimos pagar enviando la dirección en el pedido
      }
    }

    const { idempotencyKey, orderItems, shippingPayload } = buildOrderInputs();
    try {
      const res = await createCheckoutOrder(
        {
          deliveryMethod,
          paymentMethod: 'PAYPAL_SANDBOX', acceptPurchase: accepted, expectedTotal: totalCrc, policyVersion: VERSION,
          addressId: resolvedAddressId,
          shippingAddress: resolvedAddressId ? null : shippingPayload || null,
          items: orderItems,
          quoteCode: quoteData ? quoteData.quoteRequest.code : null,
          couponCode: appliedCoupon ? appliedCoupon.couponCode : null,
        },
        idempotencyKey
      );
      if (!res.paypal?.id) {
        throw new Error('PayPal no está disponible ahora, podés pagar por SINPE Móvil.');
      }
      return { orderId: res.order.id, paypalOrderId: res.paypal.id };
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'PAYPAL_NOT_CONFIGURED' || err.status === 503)
      ) {
        setPaypalUnavailable(true);
        throw new Error('PayPal no está disponible ahora, podés pagar por SINPE Móvil.');
      }
      throw new Error(
        err instanceof ApiError
          ? err.message
          : 'No pudimos iniciar el pago con PayPal. Intentá de nuevo o usá SINPE Móvil.'
      );
    }
  };

  // Captura automática en onApprove → directo a pantalla de confirmación
  const handleApprovePayPalPayment = async (orderId: string, paypalOrderId: string) => {
    setCapturingPaypal(true);
    try {
      const res = await capturePayPalOrder(orderId, paypalOrderId);
      setCompletedOrder(res.order);
      if (!quoteData) clearCart(res.order.orderCode);
    } finally {
      setCapturingPaypal(false);
    }
  };

  // Flujo SINPE: crea la orden solo al pulsar "Confirmar pedido", tras validar comprobante
  const handleSubmitSinpe = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setDeliveryError(null);
    setSinpeError(null);

    const delErr = validateDelivery();
    if (delErr) {
      setDeliveryError(delErr);
      return;
    }
    if (!accepted) {
      setSinpeError('Aceptá las condiciones de compra antes de confirmar.');
      document.getElementById('purchase-terms')?.focus();
      return;
    }
    if (!sinpeFile) {
      setSinpeError('Adjuntá la captura o PDF del comprobante SINPE Móvil antes de confirmar.');
      return;
    }

    setSubmittingSinpe(true);
    try {
      let resolvedAddressId: string | null =
        deliveryMethod === 'CORREOS_CR' && selectedAddressId !== 'new' ? selectedAddressId : null;
      if (
        deliveryMethod === 'CORREOS_CR' &&
        selectedAddressId === 'new' &&
        saveNewAddressToProfile
      ) {
        try {
          resolvedAddressId = await persistNewAddressIfRequested();
        } catch {
          // Continuar con shippingAddress inline si falla guardar en libreta
        }
      }

      const { idempotencyKey, orderItems, shippingPayload } = buildOrderInputs();
      const form = new FormData();
      form.append('acceptPurchase', String(accepted));
      form.append('expectedTotal', String(totalCrc));
      form.append('policyVersion', VERSION);
      form.append('deliveryMethod', deliveryMethod);
      form.append('paymentMethod', 'SINPE');
      if (resolvedAddressId) {
        form.append('addressId', resolvedAddressId);
      } else if (shippingPayload) {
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
      form.append('proof', sinpeFile);

      const res = await createCheckoutOrder(form, idempotencyKey);
      setCompletedOrder(res.order);
      if (!quoteData) clearCart(res.order.orderCode);
    } catch (err) {
      setSinpeError(
        err instanceof ApiError
          ? err.message
          : 'No pudimos registrar el pedido. Revisá el comprobante e intentá de nuevo.'
      );
    } finally {
      setSubmittingSinpe(false);
    }
  };

  if (authLoading || loadingInit) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="h-80 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] animate-pulse" />
      </main>
    );
  }

  if (!user) {
    const nextUrl = quoteParam ? `/checkout?quote=${encodeURIComponent(quoteParam)}` : '/checkout';
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-8 text-center space-y-4">
          <ShieldCheck className="mx-auto h-10 w-10 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Iniciá sesión para finalizar tu compra
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Guardamos tu carrito intacto. Entrá a tu cuenta para generar tu comprobante y dar
            seguimiento al pedido.
          </p>
          <Link
            to={`/acceso?next=${encodeURIComponent(nextUrl)}`}
            className="inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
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
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="badge-success flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                Pedido registrado · {completedOrder.orderCode}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-[var(--text-primary)]">
                {completedOrder.status === 'PAGADO'
                  ? 'Pago aprobado con éxito'
                  : 'Comprobante SINPE recibido'}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                {completedOrder.status === 'PAGADO'
                  ? 'Tu pedido ya pasó a cola de preparación y taller en Desamparados.'
                  : 'El taller revisará tu comprobante SINPE y te avisará al iniciar la producción.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 text-sm space-y-2">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Número de pedido</span>
              <span className="font-semibold text-[var(--text-primary)]">
                {completedOrder.orderCode}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Entrega</span>
              <span className="font-medium text-[var(--text-primary)]">
                {completedOrder.deliveryMethod === 'RETIRO_TALLER'
                  ? 'Retiro en Desamparados'
                  : 'Correos de Costa Rica'}
              </span>
            </div>
            <div className="flex justify-between border-t border-[var(--hairline)] pt-2">
              <span className="text-[var(--text-secondary)]">Total pagado (IVA 13 % inc.)</span>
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
              className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              <FileText className="h-4 w-4" />
              <span>Descargar comprobante PDF</span>
            </a>
            <Link
              to="/mis-pedidos"
              className="inline-flex items-center gap-2 rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50"
            >
              Ver mis pedidos
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (initError && !quoteData) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6 text-center">
        <div className="rounded-2xl border border-red-500/35 bg-[var(--bg-surface)] p-8 space-y-4">
          <AlertCircle className="mx-auto h-10 w-10 text-red-500" />
          <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
            No pudimos cargar tu cotización
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">{initError}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <Link
              to="/mis-pedidos"
              className="inline-flex rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--accent-hover)]"
            >
              Volver a Mis pedidos
            </Link>
            <Link
              to="/tienda"
              className="inline-flex rounded-full border border-[var(--hairline)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50"
            >
              Ir a la tienda
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (!quoteData && items.length === 0) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6 text-center">
        <div className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-8 space-y-4">
          <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
            No tenés artículos para pagar
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Agregá productos desde la tienda o aprobá una cotización en Mis pedidos.
          </p>
          <Link
            to="/tienda"
            className="inline-flex rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Volver a la tienda
          </Link>
        </div>
      </main>
    );
  }

  const itemCountLabel = quoteData
    ? `1 cotización (${quoteData.quote.quantity} ud.)`
    : `${items.reduce((acc, it) => acc + it.quantity, 0)} artículo(s)`;

  const summaryInner = (
    <div className="space-y-4">
      <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
        {quoteData ? (
          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3 text-xs">
            <div className="flex items-start gap-3">
              {quoteData.quoteRequest.attachments?.find((attachment) => attachment.fileKind === 'PHOTO') ? (
                <img
                  src={`/api/v1/me/quotes/${quoteData.quoteRequest.id}/attachments/${quoteData.quoteRequest.attachments.find((attachment) => attachment.fileKind === 'PHOTO')?.id}`}
                  alt={`Referencia de la cotización ${quoteData.quoteRequest.code}`}
                  className="h-16 w-16 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-center text-[10px] text-[var(--text-muted)]">
                  {quoteData.quoteRequest.attachments?.some((attachment) => attachment.fileKind === 'MODEL_3D')
                    ? 'Modelo 3D'
                    : 'Sin imagen'}
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <p className="font-semibold text-[var(--text-primary)]">
                  Cotización {quoteData.quoteRequest.code} (x{quoteData.quote.quantity})
                </p>
                <p className="line-clamp-3 text-[var(--text-secondary)]">
                  {quoteData.quoteRequest.description}
                </p>
                <p className="text-[10px] text-[var(--text-muted)]">
                  Presupuesto de {formatCrc(quoteData.quote.totalCrc)} vinculado a esta solicitud
                </p>
                {selectedColorParam && (
                  <p className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)]/15 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]">
                    <span>Color elegido en borrador 3D: {selectedColorParam}</span>
                  </p>
                )}
              </div>
            </div>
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
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleApplyCoupon();
                }
              }}
              placeholder="Código de cupón"
              className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] pl-8 pr-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
          {appliedCoupon ? (
            <button
              type="button"
              onClick={handleRemoveCoupon}
              className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-semibold text-[var(--status-danger)] hover:border-[var(--status-danger)]/50 cursor-pointer"
            >
              Quitar
            </button>
          ) : (
            <button
              type="button"
              onClick={handleApplyCoupon}
              className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]/50 cursor-pointer"
            >
              Aplicar
            </button>
          )}
        </div>
        {couponFeedback && (
          <p
            className={`text-xs font-medium ${
              couponFeedback.type === 'ok'
                ? 'text-[var(--status-ok)]'
                : 'text-[var(--status-danger)]'
            }`}
          >
            {couponFeedback.text}
          </p>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--hairline)] pt-4 text-sm">
        <div className="flex justify-between text-[var(--text-secondary)]">
          <span>Subtotal (IVA 13 % inc.)</span>
          <span>{formatCrc(effectiveSubtotalCrc)}</span>
        </div>
        {discountCrc > 0 && (
          <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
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

      {paymentMethod === 'SINPE' ? (
        <button
          type="submit"
          form="checkout-sinpe-form"
          disabled={submittingSinpe}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
        >
          {submittingSinpe
            ? 'Confirmando pedido...'
            : `Confirmar pedido · ${formatCrc(totalCrc)}`}
        </button>
      ) : (
        <p className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-center text-xs text-[var(--text-secondary)]">
          Completá el pago con los botones de PayPal o tarjeta en el bloque de pago.
        </p>
      )}
    </div>
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 pb-32 sm:px-6 sm:py-10 lg:pb-12">
      <header className="mb-6">
        <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
          Finalizar compra
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {quoteData
            ? `Pagando cotización aprobada ${quoteData.quoteRequest.code} (precio bloqueado).`
            : 'Elegí entrega en Costa Rica y completá tu pago en un solo paso.'}
        </p>
      </header>

      {initError && (
        <div
          role="alert"
          className="alert-danger mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{initError}</span>
        </div>
      )}

      {/* Resumen colapsable arriba en móvil (< lg) */}
      <section className="mb-6 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] lg:hidden">
        <button
          type="button"
          aria-expanded={mobileSummaryOpen}
          onClick={() => setMobileSummaryOpen((o) => !o)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Resumen del pedido ({itemCountLabel})
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              {mobileSummaryOpen ? 'Tocar para ocultar' : 'Tocar para ver desglose y cupón'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-display text-base font-bold text-[var(--accent)]">
              {formatCrc(totalCrc)}
            </span>
            {mobileSummaryOpen ? (
              <ChevronUp className="h-4 w-4 text-[var(--text-secondary)]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />
            )}
          </div>
        </button>
        {mobileSummaryOpen && (
          <div className="border-t border-[var(--hairline)] px-5 py-4">{summaryInner}</div>
        )}
      </section>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* 1. Entrega */}
          <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              1. Entrega
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setDeliveryMethod('RETIRO_TALLER');
                  setDeliveryError(null);
                }}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  deliveryMethod === 'RETIRO_TALLER'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/40'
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
                onClick={() => {
                  setDeliveryMethod('CORREOS_CR');
                  setDeliveryError(null);
                }}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  deliveryMethod === 'CORREOS_CR'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/40'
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
                          onClick={() => {
                            setSelectedAddressId(addr.id);
                            setDeliveryError(null);
                          }}
                          className={`rounded-xl border p-3 text-left text-xs transition cursor-pointer ${
                            selectedAddressId === addr.id
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--hairline)] bg-[var(--bg-canvas)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                            <span>{addr.label}</span>
                            {addr.isDefault && (
                              <span className="ml-auto rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px]">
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
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        + Usar otra dirección para este envío
                      </button>
                    </div>
                  </div>
                )}

                {addressSavedNotice && (
                  <p className="alert-success rounded-xl border px-3.5 py-2 text-xs font-medium">
                    {addressSavedNotice}
                  </p>
                )}

                {selectedAddressId === 'new' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <p className="sm:col-span-2 text-xs text-[var(--text-muted)]">
                      Los campos con <span className="font-semibold text-[var(--accent)]">*</span>{' '}
                      son obligatorios para enviar tu pedido.
                    </p>
                    <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Etiqueta <span className="text-[var(--text-muted)]">(opcional)</span>
                        </label>
                        <input
                          type="text"
                          value={newAddrLabel}
                          onChange={(e) => setNewAddrLabel(e.target.value)}
                          placeholder="Ej. Casa, Trabajo"
                          className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Nombre de quien recibe{' '}
                          <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          ref={recipientInputRef}
                          type="text"
                          required
                          aria-invalid={Boolean(fieldErrors.recipientName)}
                          value={recipientName}
                          onChange={(e) => {
                            setRecipientName(e.target.value);
                            if (fieldErrors.recipientName) {
                              setFieldErrors((prev) => ({ ...prev, recipientName: undefined }));
                            }
                          }}
                          placeholder="Ej. Andrea Mora"
                          className={`w-full rounded-xl border bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none ${
                            fieldErrors.recipientName
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {fieldErrors.recipientName && (
                          <p className="mt-1 text-xs font-medium text-red-500">
                            {fieldErrors.recipientName}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Teléfono CR (8 dígitos){' '}
                          <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          ref={phoneInputRef}
                          type="tel"
                          required
                          inputMode="numeric"
                          maxLength={16}
                          aria-invalid={Boolean(fieldErrors.phoneCr)}
                          value={phoneCr}
                          onChange={(e) => {
                            const cleaned = normalizeCrPhone(e.target.value).slice(0, 8);
                            setPhoneCr(cleaned);
                            if (fieldErrors.phoneCr) {
                              setFieldErrors((prev) => ({ ...prev, phoneCr: undefined }));
                            }
                          }}
                          placeholder="00000000"
                          className={`w-full rounded-xl border bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none ${
                            fieldErrors.phoneCr
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {fieldErrors.phoneCr && (
                          <p className="mt-1 text-xs font-medium text-red-500">
                            {fieldErrors.phoneCr}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="sm:col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Provincia <span className="font-semibold text-[var(--accent)]">*</span>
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
                          Cantón <span className="font-semibold text-[var(--accent)]">*</span>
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
                          Distrito <span className="font-semibold text-[var(--accent)]">*</span>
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
                          Señas exactas (mínimo 5 caracteres){' '}
                          <span className="font-semibold text-[var(--accent)]">*</span>
                        </label>
                        <input
                          ref={detailsInputRef}
                          type="text"
                          required
                          aria-invalid={Boolean(fieldErrors.addressDetails)}
                          value={addressDetails}
                          onChange={(e) => {
                            setAddressDetails(e.target.value);
                            if (fieldErrors.addressDetails) {
                              setFieldErrors((prev) => ({ ...prev, addressDetails: undefined }));
                            }
                          }}
                          placeholder="150 m norte de la iglesia, portón gris"
                          className={`w-full rounded-xl border bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:outline-none ${
                            fieldErrors.addressDetails
                              ? 'border-red-500 ring-1 ring-red-500/40'
                              : 'border-[var(--hairline)] focus:border-[var(--accent)]'
                          }`}
                        />
                        {fieldErrors.addressDetails && (
                          <p className="mt-1 text-xs font-medium text-red-500">
                            {fieldErrors.addressDetails}
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                          Código postal <span className="text-[var(--text-muted)]">(opcional)</span>
                        </label>
                        <input
                          type="text"
                          maxLength={10}
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                          placeholder="10301"
                          className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveNewAddressToProfile}
                          onChange={(e) => setSaveNewAddressToProfile(e.target.checked)}
                          className="h-4 w-4 rounded accent-[var(--accent)]"
                        />
                        <span>Guardar esta dirección en Mi perfil para próximas compras</span>
                      </label>
                      <button
                        type="button"
                        disabled={savingAddress}
                        onClick={handleSaveNewAddressNow}
                        className="rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50 cursor-pointer"
                      >
                        {savingAddress ? 'Guardando...' : 'Guardar dirección ahora'}
                      </button>
                    </div>
                  </div>
                )}

                <p className="text-xs text-[var(--text-secondary)]">
                  Costo de envío calculado para esta dirección:{' '}
                  <strong className="text-[var(--text-primary)]">{formatCrc(shippingCrc)}</strong>
                </p>
              </div>
            )}

            {deliveryError && (
              <div
                role="alert"
                className="alert-danger flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{deliveryError}</span>
              </div>
            )}
          </section>

          {/* 2. Pago (PayPal embebido o SINPE Móvil en el mismo bloque) */}
          <section className="rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              2. Pago
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('PAYPAL_SANDBOX');
                  setSinpeError(null);
                }}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  paymentMethod === 'PAYPAL_SANDBOX'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/40'
                }`}
              >
                <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    PayPal o tarjeta
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Aprobación inmediata en dólares al tipo de cambio oficial CR.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('SINPE');
                  setSinpeError(null);
                }}
                className={`flex items-start gap-3 rounded-xl border p-4 text-left transition cursor-pointer ${
                  paymentMethod === 'SINPE'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--hairline)] bg-[var(--bg-canvas)] hover:border-[var(--accent)]/40'
                }`}
              >
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">SINPE Móvil</p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Transferí en colones y adjuntá tu comprobante aquí mismo.
                  </p>
                </div>
              </button>
            </div>

            <div className="rounded-xl border border-[var(--hairline)] p-4 space-y-3 text-sm">
              {!quoteData && <button type="button" className="underline" onClick={openDrawer}>Editar carrito</button>}
              <p className="font-bold">Total {formatCrc(totalCrc)} · IVA incluido {formatCrc(totalCrc - Math.round(totalCrc/1.13))}</p>
              <p>{deliveryMethod==='CORREOS_CR'?'Envío por Correos de Costa Rica':'Retiro en el taller'} · {formatCrc(shippingCrc)}</p>
              <p>{deliveryTime ? 'Plazo de entrega · '+deliveryTime : 'Consultá el plazo con el taller antes de pagar.'}</p>
              <label className="flex gap-2 items-start"><input required id="purchase-terms" type="checkbox" checked={accepted} aria-invalid={Boolean(!accepted && sinpeError)} onChange={e=>{setAcceptedSummary(e.target.checked?summaryKey:'');setSinpeError(null);}}/>
                <span>Revisé el pedido y acepto los <a className="underline" href="/terminos" target="_blank" rel="noreferrer">términos de compra</a> y las <a className="underline" href="/garantias" target="_blank" rel="noreferrer">condiciones de entrega, garantía y retracto</a>. <b className="text-[var(--accent)]">*</b></span></label>
            </div>
            {paymentMethod === 'PAYPAL_SANDBOX' ? (
              !accepted ? <p className="text-sm">Confirmá las condiciones para habilitar PayPal.</p> : isPayPalReady ? (
                <PayPalEmbeddedGateway
                  clientId={paypalConfig?.clientId || ''}
                  currency={paypalConfig?.currency || 'USD'}
                  totalCrc={totalCrc}
                  totalUsd={totalUsd}
                  sellRate={sellRate}
                  capturing={capturingPaypal}
                  onCreateOrder={handleCreatePayPalOrder}
                  onApprovePayment={handleApprovePayPalPayment}
                  onSwitchToSinpe={() => setPaymentMethod('SINPE')}
                />
              ) : (
                <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 space-y-3">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    PayPal no está disponible ahora, podés pagar por SINPE Móvil.
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tu pedido se registra de inmediato al adjuntar el comprobante en colones.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('SINPE')}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    Cambiar a SINPE Móvil
                  </button>
                </div>
              )
            ) : (
              <form
                id="checkout-sinpe-form"
                onSubmit={handleSubmitSinpe}
                className="space-y-4 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">Número oficial SINPE Móvil</p>
                    <p className="font-display text-lg font-bold text-[var(--accent)]">
                      {settings?.sinpePhone || 'Número no disponible. No transfirás.'}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Titular: {settings?.sinpeHolder || 'Pendiente de verificación'}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs text-[var(--text-muted)]">Monto exacto a transferir</p>
                    <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                      {formatCrc(totalCrc)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Comprobante SINPE (JPG, PNG, WEBP o PDF · máx. 5 MB){' '}
                      <span className="font-semibold text-[var(--accent)]">*</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <label
                        className={`flex flex-1 min-w-0 cursor-pointer items-center gap-2 rounded-xl border border-dashed bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] ${
                          sinpeError && !sinpeFile
                            ? 'border-red-500 ring-1 ring-red-500/40'
                            : 'border-[var(--hairline)]'
                        }`}
                      >
                        <Upload className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                        <span className="truncate">
                          {sinpeFile ? sinpeFile.name : 'Seleccionar comprobante...'}
                        </span>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            e.target.value = '';
                            if (!f) return;
                            const okType =
                              ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(
                                f.type
                              ) || /\.(jpe?g|png|webp|pdf)$/i.test(f.name);
                            if (!okType) {
                              setSinpeError('Solo se permiten comprobantes JPG, PNG, WEBP o PDF.');
                              return;
                            }
                            if (f.size > 5 * 1024 * 1024) {
                              setSinpeError('El archivo supera el límite de 5 MB.');
                              return;
                            }
                            setSinpeFile(f);
                            setSinpeError(null);
                          }}
                          className="hidden"
                        />
                      </label>
                      {sinpeFile && (
                        <button
                          type="button"
                          onClick={() => setSinpeFile(null)}
                          className="shrink-0 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-2.5 text-xs font-semibold text-[var(--status-danger)] hover:border-[var(--status-danger)]/50 cursor-pointer"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                      Número de comprobante (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={sinpeRef}
                      onChange={(e) => setSinpeRef(e.target.value)}
                      placeholder="Ej. 202612031940"
                      className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>

                {sinpeError && (
                  <div
                    role="alert"
                    className="alert-danger flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{sinpeError}</span>
                  </div>
                )}
              </form>
            )}
          </section>
        </div>

        {/* 3. Resumen fijo a la derecha en escritorio */}
        <aside className="hidden lg:sticky lg:top-24 lg:block rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Resumen del pedido
          </h2>
          {summaryInner}
        </aside>
      </div>

      {/* Botón fijo inferior en móvil para confirmar SINPE sin scrollear */}
      {paymentMethod === 'SINPE' && (
        <div className="fixed inset-x-0 bottom-16 z-30 border-t border-[var(--hairline)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <button
            type="button"
            disabled={submittingSinpe}
            onClick={() => void handleSubmitSinpe()}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
          >
            {submittingSinpe
              ? 'Confirmando pedido...'
              : `Confirmar pedido · ${formatCrc(totalCrc)}`}
          </button>
        </div>
      )}
    </main>
  );
}
