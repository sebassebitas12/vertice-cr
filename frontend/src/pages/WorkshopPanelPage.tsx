import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import {
  advanceAdminOrderStatus,
  createAdminQuoteNewVersion,
  fetchAdminOrders,
  fetchAdminProducts,
  fetchAdminQuotes,
  fetchAdminSupplies,
  fetchDashboardSummary,
  fetchKardexMovements,
  getAdminOrderInvoicePdfUrl,
  getAdminPaymentProofUrl,
  getAdminQuoteAttachmentUrl,
  getKardexExportCsvUrl,
  KARDEX_REASONS,
  ORDER_NEXT_TRANSITIONS,
  QUOTE_REJECTION_REASONS,
  recordKardexMovement,
  rejectAdminQuote,
  rejectSinpePayment,
  saveAdminQuoteDraft,
  sendAdminQuote,
  SINPE_REJECTION_REASONS,
  toggleAdminProductPublish,
  verifySinpePayment,
  type AdminOrder,
  type AdminProduct,
  type AdminQuoteRequest,
  type AdminSuppliesResponse,
  type DashboardSummary,
  type KardexMovement,
  type KardexReasonCode,
  type QuoteCalcPayload,
} from '../api/adminApi';
import CustomSelect from '../components/ui/CustomSelect';
import { useAuth } from '../context/AuthContext';
import { formatCrc } from '../utils/format';

type WorkshopTab = 'orders' | 'quotes' | 'inventory';

const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDIENTE_PAGO: 'Pendiente de pago',
  PAGADO: 'Pagado',
  EN_PRODUCCION: 'En producción',
  LISTO: 'Listo',
  ENVIADO: 'Enviado',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

const QUOTE_STATUS_LABELS: Record<string, string> = {
  RECIBIDA: 'Recibida',
  EN_REVISION: 'En revisión',
  COTIZADA: 'Cotizada',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  CANCELADA: 'Cancelada',
};

function orderStatusBadgeClass(status: string): string {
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

function quoteStatusBadgeClass(status: string): string {
  switch (status) {
    case 'APROBADA':
      return 'badge-success';
    case 'COTIZADA':
      return 'badge-info';
    case 'RECIBIDA':
    case 'EN_REVISION':
      return 'badge-warn';
    case 'RECHAZADA':
    case 'CANCELADA':
      return 'badge-danger';
    default:
      return 'badge-info';
  }
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-CR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WorkshopPanelPage() {
  const { user, loading: authLoading } = useAuth();
  const isStaff = Boolean(
    user?.roles?.some((r) => r === 'taller' || r === 'admin')
  );

  const [activeTab, setActiveTab] = useState<WorkshopTab>('orders');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Feedback global del panel
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Tab 10: Resumen y Pedidos
  const [range, setRange] = useState<'1d' | '7d' | '30d'>('7d');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [orderStage, setOrderStage] = useState<string>('all');
  const [orderQuery, setOrderQuery] = useState('');
  const [sinpeRejectReasonByPayment, setSinpeRejectReasonByPayment] = useState<
    Record<string, string>
  >({});
  const [trackingByOrder, setTrackingByOrder] = useState<Record<string, string>>({});
  const [nextStatusByOrder, setNextStatusByOrder] = useState<Record<string, string>>({});

  // Tab 11: Cotizaciones
  const [quoteTab, setQuoteTab] = useState<'pending' | 'sent' | 'accepted' | 'all'>('pending');
  const [quotes, setQuotes] = useState<AdminQuoteRequest[]>([]);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [calcWeight, setCalcWeight] = useState('85');
  const [calcHours, setCalcHours] = useState('3.5');
  const [calcWaste, setCalcWaste] = useState('12');
  const [calcCad, setCalcCad] = useState('0');
  const [calcMargin, setCalcMargin] = useState('45');
  const [calcValidity, setCalcValidity] = useState('7');
  const [calcSupplyId, setCalcSupplyId] = useState('');
  const [calcNote, setCalcNote] = useState('');
  const [quoteRejectReason, setQuoteRejectReason] = useState<string>(QUOTE_REJECTION_REASONS[0]);

  // Tab 12: Inventario y Kardex
  const [suppliesData, setSuppliesData] = useState<AdminSuppliesResponse | null>(null);
  const [supplyFilter, setSupplyFilter] = useState<string>('all');
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [kardex, setKardex] = useState<KardexMovement[]>([]);
  const [movSupplyId, setMovSupplyId] = useState('');
  const [movReason, setMovReason] = useState<KardexReasonCode>('SUPPLIER_RESTOCK');
  const [movQty, setMovQty] = useState('5');
  const [movNotes, setMovNotes] = useState('');

  useEffect(() => {
    document.title = 'Panel del taller · Vértice CR';
  }, []);

  const showOk = (text: string) => setBanner({ type: 'ok', text });
  const showErr = (err: unknown, fallback: string) => {
    const msg = err instanceof Error && err.message ? err.message : fallback;
    setBanner({ type: 'err', text: msg });
  };

  const loadOrdersSection = useCallback(async () => {
    const [sumRes, ordRes] = await Promise.all([
      fetchDashboardSummary(range),
      fetchAdminOrders({
        stage: orderStage === 'all' ? undefined : orderStage,
        q: orderQuery.trim() || undefined,
      }),
    ]);
    setSummary(sumRes);
    setOrders(ordRes.items);
  }, [range, orderStage, orderQuery]);

  const loadQuotesSection = useCallback(async () => {
    const res = await fetchAdminQuotes({ tab: quoteTab });
    setQuotes(res.items);
    setSelectedQuoteId((prev) => {
      if (prev && res.items.some((q) => q.id === prev)) return prev;
      return res.items[0]?.id ?? null;
    });
  }, [quoteTab]);

  const loadInventorySection = useCallback(async () => {
    const [supRes, prodRes, kardexRes] = await Promise.all([
      fetchAdminSupplies({ stockFilter: supplyFilter }),
      fetchAdminProducts(),
      fetchKardexMovements(40),
    ]);
    setSuppliesData(supRes);
    setProducts(prodRes.items);
    setKardex(kardexRes.items);
    if (!movSupplyId && supRes.items.length > 0) {
      setMovSupplyId(supRes.items[0].id);
    }
  }, [supplyFilter, movSupplyId]);

  useEffect(() => {
    if (!isStaff) return;
    setBanner(null);
    if (activeTab === 'orders') {
      loadOrdersSection().catch((e) => showErr(e, 'No se pudo cargar el resumen de pedidos'));
    } else if (activeTab === 'quotes') {
      Promise.all([loadQuotesSection(), suppliesData ? Promise.resolve() : loadInventorySection()]).catch(
        (e) => showErr(e, 'No se pudo cargar la cola de cotizaciones')
      );
    } else if (activeTab === 'inventory') {
      loadInventorySection().catch((e) => showErr(e, 'No se pudo cargar el inventario'));
    }
  }, [isStaff, activeTab, loadOrdersSection, loadQuotesSection, loadInventorySection, suppliesData]);

  const selectedQuote = useMemo(
    () => quotes.find((q) => q.id === selectedQuoteId) ?? null,
    [quotes, selectedQuoteId]
  );

  // Sincronizar calculadora cuando cambia la cotización seleccionada
  useEffect(() => {
    if (!selectedQuote) return;
    const params = (selectedQuote.latestQuote?.calcParams ?? {}) as Record<string, unknown>;
    setCalcWeight(String(params.weightGrams ?? 85));
    setCalcHours(String(params.printHours ?? 3.5));
    setCalcWaste(String(params.wastePct ?? 12));
    setCalcCad(String(params.cadFixedCrc ?? 0));
    setCalcMargin(String(params.marginPct ?? 45));
    setCalcValidity(String(params.validityDays ?? 7));
    setCalcSupplyId(selectedQuote.latestQuote?.supplyId ?? '');
    setCalcNote(selectedQuote.latestQuote?.clientNote ?? '');
  }, [selectedQuote]);

  const pendingSinpeOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.latestPayment &&
          o.latestPayment.method === 'SINPE' &&
          o.latestPayment.status === 'PENDIENTE'
      ),
    [orders]
  );

  // Estimado en vivo para referencia del operador (el cálculo oficial siempre ocurre en el servidor)
  const previewEstimateCrc = useMemo(() => {
    const w = Math.max(0, Number(calcWeight) || 0);
    const h = Math.max(0, Number(calcHours) || 0);
    const waste = Math.max(0, Number(calcWaste) || 0);
    const cad = Math.max(0, Number(calcCad) || 0);
    const margin = Math.max(0, Number(calcMargin) || 0);
    const qty = selectedQuote?.quantity ?? 1;
    const mat = w * 22 * (1 + waste / 100);
    const lab = h * 1500;
    const base = (mat + lab) * qty + cad;
    const subtotal = base * (1 + margin / 100);
    return Math.round(subtotal * 1.13);
  }, [calcWeight, calcHours, calcWaste, calcCad, calcMargin, selectedQuote]);

  async function handleVerifySinpe(paymentId: string, orderCode: string) {
    setBusyKey(`verify-${paymentId}`);
    setBanner(null);
    try {
      await verifySinpePayment(paymentId);
      showOk(`Pago SINPE de ${orderCode} verificado. El pedido pasó a producción.`);
      await loadOrdersSection();
    } catch (e) {
      showErr(e, 'No se pudo verificar el comprobante SINPE');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRejectSinpe(paymentId: string, orderCode: string) {
    const reason = sinpeRejectReasonByPayment[paymentId] || SINPE_REJECTION_REASONS[0];
    setBusyKey(`reject-pay-${paymentId}`);
    setBanner(null);
    try {
      await rejectSinpePayment(paymentId, reason);
      showOk(`Comprobante de ${orderCode} rechazado (${reason}). El cliente puede subir uno nuevo.`);
      await loadOrdersSection();
    } catch (e) {
      showErr(e, 'No se pudo rechazar el comprobante SINPE');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAdvanceOrder(order: AdminOrder) {
    const allowed = ORDER_NEXT_TRANSITIONS[order.status] ?? [];
    const nextStatus = nextStatusByOrder[order.id] || allowed[0];
    if (!nextStatus) return;
    setBusyKey(`adv-${order.id}`);
    setBanner(null);
    try {
      await advanceAdminOrderStatus(order.id, {
        nextStatus,
        trackingCode: trackingByOrder[order.id]?.trim() || null,
      });
      showOk(`Pedido ${order.orderCode} actualizado a ${ORDER_STATUS_LABELS[nextStatus] ?? nextStatus}.`);
      await loadOrdersSection();
    } catch (e) {
      showErr(e, 'No se pudo actualizar el estado del pedido');
    } finally {
      setBusyKey(null);
    }
  }

  function buildQuotePayload(): QuoteCalcPayload {
    return {
      polymer: (selectedQuote?.desiredPolymer as QuoteCalcPayload['polymer']) || 'PLA+',
      supplyId: calcSupplyId || null,
      quantity: selectedQuote?.quantity ?? 1,
      weightGrams: Number(calcWeight),
      wastePct: Number(calcWaste),
      printHours: Number(calcHours),
      cadFixedCrc: Number(calcCad),
      marginPct: Number(calcMargin),
      validityDays: Number(calcValidity),
      clientNote: calcNote.trim() || undefined,
    };
  }

  async function handleSaveQuote(mode: 'draft' | 'send') {
    if (!selectedQuote) return;
    setBusyKey(`quote-${mode}`);
    setBanner(null);
    try {
      const payload = buildQuotePayload();
      if (mode === 'draft') {
        await saveAdminQuoteDraft(selectedQuote.id, payload);
        showOk(`Borrador guardado para ${selectedQuote.code}.`);
      } else {
        await sendAdminQuote(selectedQuote.id, payload);
        showOk(`Cotización ${selectedQuote.code} enviada al cliente.`);
      }
      await loadQuotesSection();
    } catch (e) {
      showErr(e, 'No se pudo guardar la cotización');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleNewQuoteVersion() {
    if (!selectedQuote) return;
    setBusyKey('quote-version');
    setBanner(null);
    try {
      await createAdminQuoteNewVersion(selectedQuote.id);
      showOk(`Nueva versión abierta para ${selectedQuote.code}.`);
      await loadQuotesSection();
    } catch (e) {
      showErr(e, 'No se pudo abrir una nueva versión');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRejectQuote() {
    if (!selectedQuote) return;
    setBusyKey('quote-reject');
    setBanner(null);
    try {
      await rejectAdminQuote(selectedQuote.id, quoteRejectReason);
      showOk(`Solicitud ${selectedQuote.code} rechazada (${quoteRejectReason}).`);
      await loadQuotesSection();
    } catch (e) {
      showErr(e, 'No se pudo rechazar la solicitud');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRecordKardex(e: React.FormEvent) {
    e.preventDefault();
    if (!movSupplyId) return;
    const rule = KARDEX_REASONS.find((r) => r.value === movReason);
    const rawNum = Number.parseInt(movQty, 10);
    if (!Number.isInteger(rawNum) || rawNum === 0) {
      setBanner({ type: 'err', text: 'Ingresá una cantidad entera distinta de cero.' });
      return;
    }
    let qtyDelta = rawNum;
    if (rule && rule.sign > 0) qtyDelta = Math.abs(rawNum);
    if (rule && rule.sign < 0) qtyDelta = -Math.abs(rawNum);

    setBusyKey('kardex-submit');
    setBanner(null);
    try {
      const res = await recordKardexMovement({
        supplyId: movSupplyId,
        reasonCode: movReason,
        qtyDelta,
        notes: movNotes.trim() || undefined,
      });
      showOk(
        `Movimiento registrado en ${res.supply.sku}: stock actual ${res.supply.stockQty} uds.`
      );
      setMovNotes('');
      await loadInventorySection();
    } catch (err) {
      showErr(err, 'No se pudo registrar el movimiento de Kardex');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTogglePublish(prod: AdminProduct) {
    setBusyKey(`pub-${prod.id}`);
    setBanner(null);
    try {
      await toggleAdminProductPublish(prod.id, !prod.isPublished);
      showOk(
        `${prod.name} ahora está ${!prod.isPublished ? 'publicado en tienda' : 'oculto de la tienda'}.`
      );
      await loadInventorySection();
    } catch (e) {
      showErr(e, 'No se pudo cambiar la visibilidad del producto');
    } finally {
      setBusyKey(null);
    }
  }

  if (authLoading) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="matte-card h-64 rounded-2xl animate-pulse" />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <section className="matte-card rounded-2xl p-8 text-center">
          <Lock className="mx-auto mb-3 h-8 w-8 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Acceso del taller
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Iniciá sesión con una cuenta de taller o administración para gestionar pedidos,
            cotizaciones e inventario.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              to="/acceso?next=/taller"
              className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Iniciar sesión
            </Link>
            <Link
              to="/tienda"
              className="rounded-xl border border-[var(--hairline)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
            >
              Volver a la tienda
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (!isStaff) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 sm:px-6">
        <section className="matte-card rounded-2xl p-8 text-center">
          <Lock className="mx-auto mb-3 h-8 w-8 text-[var(--accent)]" />
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Acceso restringido
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Esta sección es exclusiva para el equipo operativo del taller. Si buscás el estado de
            tus compras o cotizaciones, podés verlo desde tu cuenta.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/mis-pedidos"
              className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Ir a mis pedidos
            </Link>
            <Link
              to="/tienda"
              className="rounded-xl border border-[var(--hairline)] px-5 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
            >
              Volver a la tienda
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const navItems: Array<{
    id: WorkshopTab;
    label: string;
    shortLabel: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    {
      id: 'orders',
      label: 'Resumen y Pedidos',
      shortLabel: 'Pedidos',
      icon: LayoutDashboard,
      badge: summary?.kpis.sinpePendingCount || undefined,
    },
    {
      id: 'quotes',
      label: 'Cotizaciones',
      shortLabel: 'Cotizaciones',
      icon: ClipboardList,
      badge: summary?.kpis.quotesPendingCount || undefined,
    },
    {
      id: 'inventory',
      label: 'Inventario y Kardex',
      shortLabel: 'Inventario',
      icon: Boxes,
      badge: summary?.kpis.lowStockCount || undefined,
    },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Sidebar colapsable escritorio */}
        <aside
          aria-label="Secciones del panel operativo"
          className={`hidden shrink-0 flex-col justify-between rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-3 transition-all lg:flex ${
            sidebarCollapsed ? 'w-[68px]' : 'w-[224px]'
          }`}
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-2 py-1.5">
              {!sidebarCollapsed && (
                <span className="font-display text-xs font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                  Taller
                </span>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed((v) => !v)}
                aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={item.label}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && (
                    <span className="flex-1 truncate text-left">{item.label}</span>
                  )}
                  {!sidebarCollapsed && item.badge ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {!sidebarCollapsed && (
            <div className="mt-6 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-secondary)]">
              <p className="font-semibold text-[var(--text-primary)] truncate">{user.fullName}</p>
              <p className="mt-0.5 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {(user.roles || []).join(' · ')}
              </p>
            </div>
          )}
        </aside>

        {/* Contenido principal */}
        <div className="min-w-0 flex-1 space-y-6">
          {/* Encabezado + tabs móviles */}
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
                Operación interna
              </p>
              <h1 className="font-display mt-1 text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
                Panel operativo del taller
              </h1>
            </div>

            <button
              type="button"
              onClick={() => {
                if (activeTab === 'orders') loadOrdersSection();
                else if (activeTab === 'quotes') loadQuotesSection();
                else loadInventorySection();
              }}
              className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] sm:self-auto cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar datos
            </button>
          </header>

          {/* Tabs móviles (< lg) */}
          <nav
            aria-label="Secciones del taller"
            className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-1.5 lg:hidden"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`rounded-xl px-2 py-2 text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </nav>

          {banner && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                banner.type === 'ok'
                  ? 'badge-success border-current/25'
                  : 'badge-danger border-current/25'
              }`}
            >
              {banner.text}
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 10: RESUMEN, SINPE Y PEDIDOS                               */}
          {/* ============================================================== */}
          {activeTab === 'orders' && (
            <div className="space-y-6">
              {/* Filtro de rango + KPIs */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Resumen operativo
                </h2>
                <div className="inline-flex rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-1">
                  {(['1d', '7d', '30d'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`rounded-lg px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                        range === r
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {r === '1d' ? 'Hoy' : r === '7d' ? '7 días' : '30 días'}
                    </button>
                  ))}
                </div>
              </div>

              <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Ventas confirmadas</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {formatCrc(summary?.kpis.salesCrc ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {summary?.kpis.paidOrdersCount ?? 0} pedidos pagados
                  </p>
                </div>
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">SINPE por validar</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--accent)]">
                    {summary?.kpis.sinpePendingCount ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Requieren revisión manual
                  </p>
                </div>
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Cotizaciones en cola</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {summary?.kpis.quotesPendingCount ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Pendientes de precio
                  </p>
                </div>
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Alertas de stock</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {summary?.kpis.lowStockCount ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    En producción: {summary?.productionQueueCount ?? 0}
                  </p>
                </div>
              </section>

              {/* Validación de comprobantes SINPE pendientes */}
              {pendingSinpeOrders.length > 0 && (
                <section className="matte-card rounded-2xl p-5">
                  <div className="mb-4 flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      Comprobantes SINPE pendientes de validar ({pendingSinpeOrders.length})
                    </h3>
                  </div>
                  <div className="space-y-3">
                    {pendingSinpeOrders.map((order) => {
                      const pay = order.latestPayment!;
                      return (
                        <div
                          key={pay.id}
                          className="flex flex-col gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-4 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <div className="space-y-1 text-sm">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-display font-bold text-[var(--text-primary)]">
                                {order.orderCode}
                              </span>
                              <span className="badge-warn rounded-full px-2.5 py-0.5 text-xs font-semibold">
                                {formatCrc(pay.amountCrc)}
                              </span>
                              {pay.externalRef && (
                                <span className="text-xs text-[var(--text-muted)]">
                                  Ref. {pay.externalRef}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {order.customer?.fullName || 'Cliente'} · {formatDateTime(pay.createdAt)}
                            </p>
                          </div>

                          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                            {pay.hasProof && (
                              <a
                                href={getAdminPaymentProofUrl(pay.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--hairline)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Ver comprobante
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={busyKey === `verify-${pay.id}`}
                              onClick={() => handleVerifySinpe(pay.id, order.orderCode)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Verificar pago
                            </button>
                            <div className="flex items-center gap-2">
                              <CustomSelect
                                ariaLabel={`Motivo de rechazo para ${order.orderCode}`}
                                className="w-48"
                                value={
                                  sinpeRejectReasonByPayment[pay.id] || SINPE_REJECTION_REASONS[0]
                                }
                                onChange={(val) =>
                                  setSinpeRejectReasonByPayment((prev) => ({
                                    ...prev,
                                    [pay.id]: val,
                                  }))
                                }
                                options={SINPE_REJECTION_REASONS.map((r) => ({
                                  value: r,
                                  label: r,
                                }))}
                              />
                              <button
                                type="button"
                                disabled={busyKey === `reject-pay-${pay.id}`}
                                onClick={() => handleRejectSinpe(pay.id, order.orderCode)}
                                className="inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Rechazar
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Lista de pedidos */}
              <section className="matte-card rounded-2xl p-5">
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Pedidos ({orders.length})
                  </h3>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="search"
                      value={orderQuery}
                      onChange={(e) => setOrderQuery(e.target.value)}
                      placeholder="Buscar por código..."
                      className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <CustomSelect
                      ariaLabel="Filtrar pedidos por etapa"
                      className="sm:w-48"
                      value={orderStage}
                      onChange={setOrderStage}
                      options={[
                        { value: 'all', label: 'Todas las etapas' },
                        { value: 'sinpe', label: 'Pendientes de pago' },
                        { value: 'production', label: 'En producción' },
                        { value: 'ready', label: 'Listos / Entregados' },
                      ]}
                    />
                  </div>
                </div>

                {orders.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                    No hay pedidos en esta etapa.
                  </p>
                ) : (
                  <>
                    {/* Tabla escritorio */}
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-[var(--hairline)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                            <th className="py-2.5 pr-3">Pedido</th>
                            <th className="py-2.5 pr-3">Cliente</th>
                            <th className="py-2.5 pr-3">Entrega</th>
                            <th className="py-2.5 pr-3">Total</th>
                            <th className="py-2.5 pr-3">Estado</th>
                            <th className="py-2.5">Avanzar / PDF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--hairline)]">
                          {orders.map((order) => {
                            const allowed = ORDER_NEXT_TRANSITIONS[order.status] ?? [];
                            const chosenNext = nextStatusByOrder[order.id] || allowed[0] || '';
                            const needsTracking =
                              order.deliveryMethod === 'CORREOS_CR' && chosenNext === 'ENVIADO';
                            return (
                              <tr key={order.id} className="align-middle">
                                <td className="py-3 pr-3">
                                  <p className="font-display font-bold text-[var(--text-primary)]">
                                    {order.orderCode}
                                  </p>
                                  <p className="text-xs text-[var(--text-muted)]">
                                    {formatDateTime(order.createdAt)}
                                  </p>
                                </td>
                                <td className="py-3 pr-3">
                                  <p className="font-medium text-[var(--text-primary)]">
                                    {order.customer?.fullName || 'Cliente'}
                                  </p>
                                  <p className="text-xs text-[var(--text-muted)]">
                                    {order.items.length} ítem(s)
                                  </p>
                                </td>
                                <td className="py-3 pr-3 text-xs text-[var(--text-secondary)]">
                                  {order.deliveryMethod === 'CORREOS_CR'
                                    ? 'Correos CR'
                                    : 'Retiro taller'}
                                  {order.trackingCode && (
                                    <p className="text-[11px] text-[var(--text-muted)]">
                                      Guía: {order.trackingCode}
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 pr-3 font-semibold text-[var(--text-primary)]">
                                  {formatCrc(order.totalCrc)}
                                </td>
                                <td className="py-3 pr-3">
                                  <span
                                    className={`${orderStatusBadgeClass(order.status)} inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold`}
                                  >
                                    {ORDER_STATUS_LABELS[order.status] ?? order.status}
                                  </span>
                                </td>
                                <td className="py-3">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {allowed.length > 0 && (
                                      <>
                                        <CustomSelect
                                          ariaLabel={`Siguiente estado para ${order.orderCode}`}
                                          className="w-36"
                                          value={chosenNext}
                                          onChange={(val) =>
                                            setNextStatusByOrder((prev) => ({
                                              ...prev,
                                              [order.id]: val,
                                            }))
                                          }
                                          options={allowed.map((s) => ({
                                            value: s,
                                            label: ORDER_STATUS_LABELS[s] ?? s,
                                          }))}
                                        />
                                        {needsTracking && (
                                          <input
                                            type="text"
                                            value={trackingByOrder[order.id] ?? ''}
                                            onChange={(e) =>
                                              setTrackingByOrder((prev) => ({
                                                ...prev,
                                                [order.id]: e.target.value,
                                              }))
                                            }
                                            placeholder="Guía Correos CR"
                                            className="w-32 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                                          />
                                        )}
                                        <button
                                          type="button"
                                          disabled={busyKey === `adv-${order.id}`}
                                          onClick={() => handleAdvanceOrder(order)}
                                          className="rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                                        >
                                          Aplicar
                                        </button>
                                      </>
                                    )}
                                    <a
                                      href={getAdminOrderInvoicePdfUrl(order.id)}
                                      target="_blank"
                                      rel="noreferrer"
                                      title="Comprobante PDF"
                                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-2.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                                    >
                                      <FileText className="h-3.5 w-3.5" />
                                      PDF
                                    </a>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Tarjetas apiladas móvil */}
                    <div className="space-y-3 md:hidden">
                      {orders.map((order) => {
                        const allowed = ORDER_NEXT_TRANSITIONS[order.status] ?? [];
                        const chosenNext = nextStatusByOrder[order.id] || allowed[0] || '';
                        const needsTracking =
                          order.deliveryMethod === 'CORREOS_CR' && chosenNext === 'ENVIADO';
                        return (
                          <article
                            key={order.id}
                            className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-display font-bold text-[var(--text-primary)]">
                                  {order.orderCode}
                                </p>
                                <p className="text-xs text-[var(--text-secondary)]">
                                  {order.customer?.fullName || 'Cliente'} ·{' '}
                                  {formatCrc(order.totalCrc)}
                                </p>
                              </div>
                              <span
                                className={`${orderStatusBadgeClass(order.status)} rounded-full px-2.5 py-0.5 text-[11px] font-semibold`}
                              >
                                {ORDER_STATUS_LABELS[order.status] ?? order.status}
                              </span>
                            </div>

                            {allowed.length > 0 && (
                              <div className="space-y-2">
                                <CustomSelect
                                  ariaLabel={`Siguiente estado para ${order.orderCode}`}
                                  value={chosenNext}
                                  onChange={(val) =>
                                    setNextStatusByOrder((prev) => ({ ...prev, [order.id]: val }))
                                  }
                                  options={allowed.map((s) => ({
                                    value: s,
                                    label: ORDER_STATUS_LABELS[s] ?? s,
                                  }))}
                                />
                                {needsTracking && (
                                  <input
                                    type="text"
                                    value={trackingByOrder[order.id] ?? ''}
                                    onChange={(e) =>
                                      setTrackingByOrder((prev) => ({
                                        ...prev,
                                        [order.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Número de guía Correos CR"
                                    className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
                                  />
                                )}
                              </div>
                            )}

                            <div className="flex items-center gap-2">
                              {allowed.length > 0 && (
                                <button
                                  type="button"
                                  disabled={busyKey === `adv-${order.id}`}
                                  onClick={() => handleAdvanceOrder(order)}
                                  className="flex-1 rounded-xl bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white"
                                >
                                  Aplicar estado
                                </button>
                              )}
                              <a
                                href={getAdminOrderInvoicePdfUrl(order.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                PDF
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 11: COTIZACIONES Y CALCULADORA                             */}
          {/* ============================================================== */}
          {activeTab === 'quotes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Bandeja de cotizaciones
                </h2>
                <div className="inline-flex flex-wrap rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-1">
                  {(
                    [
                      ['pending', 'Pendientes'],
                      ['sent', 'Enviadas'],
                      ['accepted', 'Aceptadas'],
                      ['all', 'Todas'],
                    ] as const
                  ).map(([tabKey, label]) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setQuoteTab(tabKey)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                        quoteTab === tabKey
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-5 lg:grid-cols-12">
                {/* Lista de solicitudes */}
                <section className="matte-card rounded-2xl p-4 lg:col-span-5 space-y-2.5">
                  {quotes.length === 0 ? (
                    <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                      No hay solicitudes en esta bandeja.
                    </p>
                  ) : (
                    quotes.map((q) => {
                      const active = q.id === selectedQuoteId;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setSelectedQuoteId(q.id)}
                          className={`w-full rounded-xl border p-3.5 text-left transition cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--hairline)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                              {q.code}
                            </span>
                            <span
                              className={`${quoteStatusBadgeClass(q.status)} rounded-full px-2 py-0.5 text-[11px] font-semibold`}
                            >
                              {QUOTE_STATUS_LABELS[q.status] ?? q.status}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                            {q.description}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                            <span>
                              {q.customer?.fullName || 'Cliente'} · {q.quantity} ud(s) ·{' '}
                              {q.desiredPolymer || 'PLA+'}
                            </span>
                            {q.latestQuote ? (
                              <span className="font-semibold text-[var(--text-primary)]">
                                {formatCrc(q.latestQuote.totalCrc)}
                              </span>
                            ) : (
                              <span>Sin precio</span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </section>

                {/* Detalle + Calculadora */}
                <section className="matte-card rounded-2xl p-5 lg:col-span-7">
                  {!selectedQuote ? (
                    <p className="py-12 text-center text-sm text-[var(--text-muted)]">
                      Seleccioná una solicitud de la lista para revisar adjuntos y emitir precio.
                    </p>
                  ) : (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline)] pb-4">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                              {selectedQuote.code}
                            </h3>
                            <span
                              className={`${quoteStatusBadgeClass(selectedQuote.status)} rounded-full px-2.5 py-0.5 text-xs font-semibold`}
                            >
                              {QUOTE_STATUS_LABELS[selectedQuote.status] ?? selectedQuote.status}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {selectedQuote.customer?.fullName || 'Cliente'} ·{' '}
                            {selectedQuote.customer?.email || ''} · Cantidad: {selectedQuote.quantity}{' '}
                            · Material sugerido: {selectedQuote.desiredPolymer || 'PLA+'}
                          </p>
                        </div>
                        {selectedQuote.latestQuote && (
                          <div className="text-right">
                            <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                              Versión {selectedQuote.latestQuote.versionNum}
                            </p>
                            <p className="font-display text-lg font-bold text-[var(--accent)]">
                              {formatCrc(selectedQuote.latestQuote.totalCrc)}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5 text-sm text-[var(--text-secondary)]">
                        {selectedQuote.description}
                      </div>

                      {/* Adjuntos */}
                      {selectedQuote.attachments.length > 0 && (
                        <div>
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            Archivos adjuntos ({selectedQuote.attachments.length})
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {selectedQuote.attachments.map((att) => (
                              <a
                                key={att.id}
                                href={getAdminQuoteAttachmentUrl(selectedQuote.id, att.id)}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                              >
                                <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
                                {att.originalFilename}
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Calculadora */}
                      {['RECIBIDA', 'EN_REVISION', 'COTIZADA'].includes(selectedQuote.status) && (
                        <div className="space-y-4 border-t border-[var(--hairline)] pt-4">
                          <div className="flex items-center justify-between">
                            <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                              Calculadora de costo y precio
                            </h4>
                            <span className="text-xs font-semibold text-[var(--accent)]">
                              Estimado c/IVA: {formatCrc(previewEstimateCrc)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Peso (gramos)</span>
                              <input
                                type="number"
                                step="1"
                                min="1"
                                value={calcWeight}
                                onChange={(e) => setCalcWeight(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Horas de impresión</span>
                              <input
                                type="number"
                                step="0.25"
                                min="0.25"
                                value={calcHours}
                                onChange={(e) => setCalcHours(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Desperdicio (%)</span>
                              <input
                                type="number"
                                step="1"
                                min="0"
                                max="100"
                                value={calcWaste}
                                onChange={(e) => setCalcWaste(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Diseño CAD (₡)</span>
                              <input
                                type="number"
                                step="500"
                                min="0"
                                value={calcCad}
                                onChange={(e) => setCalcCad(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Margen (%)</span>
                              <input
                                type="number"
                                step="5"
                                min="0"
                                max="500"
                                value={calcMargin}
                                onChange={(e) => setCalcMargin(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                            <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Vigencia (días)</span>
                              <input
                                type="number"
                                step="1"
                                min="1"
                                max="30"
                                value={calcValidity}
                                onChange={(e) => setCalcValidity(e.target.value)}
                                className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                              />
                            </label>
                          </div>

                          {suppliesData && suppliesData.items.length > 0 && (
                            <div className="space-y-1 text-xs text-[var(--text-secondary)]">
                              <span>Bobina / material asignado (opcional)</span>
                              <CustomSelect
                                ariaLabel="Bobina asignada"
                                value={calcSupplyId}
                                onChange={setCalcSupplyId}
                                options={[
                                  { value: '', label: 'Usar tarifa estándar del polímero' },
                                  ...suppliesData.items.map((s) => ({
                                    value: s.id,
                                    label: `${s.name} (${s.stockQty} uds)`,
                                  })),
                                ]}
                              />
                            </div>
                          )}

                          <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
                            <span>Nota visible para el cliente</span>
                            <textarea
                              rows={2}
                              value={calcNote}
                              onChange={(e) => setCalcNote(e.target.value)}
                              placeholder="Detalle de acabado, tiempo estimado de producción o recomendaciones..."
                              className="w-full resize-none rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)]"
                            />
                          </label>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busyKey === 'quote-draft'}
                              onClick={() => handleSaveQuote('draft')}
                              className="rounded-xl border border-[var(--hairline)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 cursor-pointer"
                            >
                              Guardar borrador
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === 'quote-send'}
                              onClick={() => handleSaveQuote('send')}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                            >
                              <Send className="h-3.5 w-3.5" />
                              Aprobar y enviar al cliente
                            </button>
                            {selectedQuote.status === 'COTIZADA' && (
                              <button
                                type="button"
                                disabled={busyKey === 'quote-version'}
                                onClick={handleNewQuoteVersion}
                                className="inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Nueva versión
                              </button>
                            )}
                          </div>

                          {/* Rechazo con motivo cerrado */}
                          <div className="flex flex-col gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 sm:flex-row sm:items-center">
                            <CustomSelect
                              ariaLabel="Motivo de rechazo de cotización"
                              className="flex-1"
                              value={quoteRejectReason}
                              onChange={setQuoteRejectReason}
                              options={QUOTE_REJECTION_REASONS.map((r) => ({
                                value: r,
                                label: r,
                              }))}
                            />
                            <button
                              type="button"
                              disabled={busyKey === 'quote-reject'}
                              onClick={handleRejectQuote}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)] disabled:opacity-50 cursor-pointer"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Rechazar solicitud
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 12: INVENTARIO, KARDEX Y CATÁLOGO                          */}
          {/* ============================================================== */}
          {activeTab === 'inventory' && (
            <div className="space-y-6">
              {/* Resumen de inventario */}
              <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Insumos activos</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {suppliesData?.summary.totalSkus ?? 0} SKUs
                  </p>
                </div>
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Stock bajo o crítico</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--accent)]">
                    {suppliesData?.summary.lowOrCriticalCount ?? 0}
                  </p>
                </div>
                <div className="matte-card rounded-2xl p-4">
                  <p className="text-xs text-[var(--text-muted)]">Capital en inventario</p>
                  <p className="font-display mt-1 text-xl font-bold text-[var(--text-primary)]">
                    {formatCrc(suppliesData?.summary.investedTotalCrc ?? 0)}
                  </p>
                </div>
              </section>

              {/* Registrar movimiento de Kardex */}
              <section className="matte-card rounded-2xl p-5">
                <h2 className="font-display mb-3 text-base font-bold text-[var(--text-primary)]">
                  Registrar movimiento de Kardex
                </h2>
                <form
                  onSubmit={handleRecordKardex}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
                >
                  <div className="space-y-1 text-xs text-[var(--text-secondary)] sm:col-span-2 lg:col-span-2">
                    <span>Insumo</span>
                    <CustomSelect
                      ariaLabel="Insumo para movimiento de Kardex"
                      value={movSupplyId}
                      onChange={setMovSupplyId}
                      options={(suppliesData?.items ?? []).map((s) => ({
                        value: s.id,
                        label: `${s.name} — ${s.stockQty} uds (${s.sku})`,
                      }))}
                    />
                  </div>
                  <div className="space-y-1 text-xs text-[var(--text-secondary)] lg:col-span-2">
                    <span>Motivo</span>
                    <CustomSelect
                      ariaLabel="Motivo del movimiento"
                      value={movReason}
                      onChange={(val) => setMovReason(val as KardexReasonCode)}
                      options={KARDEX_REASONS.map((r) => ({
                        value: r.value,
                        label: r.label,
                      }))}
                    />
                  </div>
                  <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                    <span>Cantidad (unidades)</span>
                    <input
                      type="number"
                      value={movQty}
                      onChange={(e) => setMovQty(e.target.value)}
                      className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-[var(--text-secondary)]">
                    <span>Nota (opcional)</span>
                    <input
                      type="text"
                      value={movNotes}
                      onChange={(e) => setMovNotes(e.target.value)}
                      placeholder="Factura o lote..."
                      className="w-full rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
                    />
                  </label>
                  <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={busyKey === 'kardex-submit' || !movSupplyId}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Registrar en Kardex
                    </button>
                    <a
                      href={getKardexExportCsvUrl()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-surface-hover)]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar Kardex CSV
                    </a>
                  </div>
                </form>
              </section>

              {/* Existencias de insumos */}
              <section className="matte-card rounded-2xl p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Existencias de filamentos e insumos
                  </h3>
                  <CustomSelect
                    ariaLabel="Filtrar insumos por nivel de stock"
                    className="w-44"
                    value={supplyFilter}
                    onChange={setSupplyFilter}
                    options={[
                      { value: 'all', label: 'Todos los insumos' },
                      { value: 'low', label: 'Stock bajo' },
                      { value: 'critical', label: 'Crítico (0-1)' },
                      { value: 'optimal', label: 'Óptimo' },
                    ]}
                  />
                </div>

                {/* Tabla escritorio */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--hairline)] text-xs uppercase tracking-wider text-[var(--text-muted)]">
                        <th className="py-2.5 pr-3">SKU</th>
                        <th className="py-2.5 pr-3">Insumo</th>
                        <th className="py-2.5 pr-3">Costo / Venta</th>
                        <th className="py-2.5 pr-3">Stock</th>
                        <th className="py-2.5">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--hairline)]">
                      {(suppliesData?.items ?? []).map((s) => {
                        const isCrit = s.stockQty <= 1;
                        const isLow = s.stockQty <= s.minStock;
                        return (
                          <tr key={s.id}>
                            <td className="py-3 pr-3 font-mono text-xs text-[var(--text-muted)]">
                              {s.sku}
                            </td>
                            <td className="py-3 pr-3">
                              <p className="font-medium text-[var(--text-primary)]">{s.name}</p>
                              <p className="text-xs text-[var(--text-muted)]">
                                {s.polymer || s.supplyType}
                                {s.colorName ? ` · ${s.colorName}` : ''}
                              </p>
                            </td>
                            <td className="py-3 pr-3 text-xs text-[var(--text-secondary)]">
                              {formatCrc(s.costCrc)} /{' '}
                              <strong className="text-[var(--text-primary)]">
                                {formatCrc(s.priceCrc)}
                              </strong>
                            </td>
                            <td className="py-3 pr-3 font-display font-bold text-[var(--text-primary)]">
                              {s.stockQty}{' '}
                              <span className="font-sans text-xs font-normal text-[var(--text-muted)]">
                                (mín. {s.minStock})
                              </span>
                            </td>
                            <td className="py-3">
                              <span
                                className={`${
                                  isCrit ? 'badge-danger' : isLow ? 'badge-warn' : 'badge-success'
                                } inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold`}
                              >
                                {isLow && <AlertTriangle className="h-3 w-3" />}
                                {isCrit ? 'Crítico' : isLow ? 'Bajo' : 'Óptimo'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Tarjetas móvil */}
                <div className="space-y-2.5 md:hidden">
                  {(suppliesData?.items ?? []).map((s) => {
                    const isCrit = s.stockQty <= 1;
                    const isLow = s.stockQty <= s.minStock;
                    return (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {s.name}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            {s.sku} · {formatCrc(s.priceCrc)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-display text-base font-bold text-[var(--text-primary)]">
                            {s.stockQty} uds
                          </p>
                          <span
                            className={`${
                              isCrit ? 'badge-danger' : isLow ? 'badge-warn' : 'badge-success'
                            } inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold`}
                          >
                            {isCrit ? 'Crítico' : isLow ? 'Bajo' : 'Óptimo'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Movimientos recientes de Kardex + Catálogo */}
              <div className="grid gap-5 lg:grid-cols-2">
                <section className="matte-card rounded-2xl p-5">
                  <h3 className="font-display mb-3 text-base font-bold text-[var(--text-primary)]">
                    Últimos movimientos de Kardex
                  </h3>
                  {kardex.length === 0 ? (
                    <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                      Sin movimientos registrados todavía.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {kardex.slice(0, 10).map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[var(--text-primary)]">
                              {m.supplyName || m.sku}
                            </p>
                            <p className="text-[var(--text-muted)]">
                              {m.actorName} · {formatDateTime(m.createdAt)}
                            </p>
                          </div>
                          <span
                            className={`${
                              m.qtyDelta > 0 ? 'badge-success' : 'badge-warn'
                            } shrink-0 rounded-full px-2.5 py-0.5 font-bold`}
                          >
                            {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="matte-card rounded-2xl p-5">
                  <h3 className="font-display mb-3 text-base font-bold text-[var(--text-primary)]">
                    Visibilidad de catálogo 3D ({products.length})
                  </h3>
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {products.slice(0, 12).map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[var(--text-primary)]">
                            {p.name}
                          </p>
                          <p className="text-[var(--text-muted)]">
                            {p.category} · {formatCrc(p.basePriceCrc)}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyKey === `pub-${p.id}`}
                          onClick={() => handleTogglePublish(p)}
                          className={`${
                            p.isPublished ? 'badge-success' : 'badge-warn'
                          } shrink-0 rounded-full px-3 py-1 font-semibold transition hover:brightness-95 cursor-pointer`}
                        >
                          {p.isPublished ? 'Publicado' : 'Oculto'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
