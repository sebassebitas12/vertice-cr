import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import CustomSelect from '../../components/ui/CustomSelect';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  ChevronRight,
  ClipboardList,
  Package,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {
  askDashboardCopilot,
  fetchAdminOrders,
  fetchAdminQuotes,
  fetchDashboardSummary,
  getAdminQuoteAttachmentUrl,
  type AdminOrder,
  type AdminQuoteRequest,
  type DashboardCopilotResponse,
  type DashboardPriorityAction,
  type DashboardSummary,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import AdminOrderDetails, { isPendingSinpePayment, ORDER_STATUS_LABELS, statusBadgeClass } from '../../components/admin/AdminOrderDetails';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import { useAuth } from '../../context/AuthContext';
import { formatCrc } from '../../utils/format';


interface AdminHomeOrdersPageProps {
  mode: 'overview' | 'orders';
}

const SHOP_ORDER_FILTERS = [
  { value: 'all', label: 'Todos los estados' },
  { value: 'sinpe', label: 'SINPE por validar' },
  ...Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => ({ value, label })),
];
type OrderStage = 'sinpe' | 'production' | 'ready' | 'all';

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
  const [stage, setStage] = useState<string>(initialStage);
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(searchParams.get('q') || '');

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [recentQuotes, setRecentQuotes] = useState<AdminQuoteRequest[]>([]);
  const [recentQuotesError, setRecentQuotesError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<AdminOrder | null>(null);

  // Centro de Mando IA (solo en Inicio / overview)
  const [copilotData, setCopilotData] = useState<DashboardCopilotResponse | null>(null);
  const [copilotInput, setCopilotInput] = useState('');
  const [copilotBusy, setCopilotBusy] = useState(false);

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
        mode === 'overview' ? fetchDashboardSummary(range) : Promise.resolve(null),
        fetchAdminOrders({
          origin: mode === 'orders' ? 'shop' : undefined,
          stage: stage !== 'all' && !Object.hasOwn(ORDER_STATUS_LABELS, stage) ? stage : undefined,
          status: Object.hasOwn(ORDER_STATUS_LABELS, stage) ? stage : undefined,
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

  const handleStageChange = (next: string) => {
    setStage(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('stage', next);
    setSearchParams(nextParams, { replace: true });
  };

  const executeDashboardAction = useCallback(
    async (action: {
      actionType?: 'OPEN_ORDER' | 'FILTER_STAGE' | 'NAVIGATE';
      type?: 'OPEN_ORDER' | 'FILTER_STAGE' | 'NAVIGATE';
      orderId?: string;
      stage?: 'sinpe' | 'production' | 'ready' | 'all';
      href?: string;
    }) => {
      const kind = action.actionType || action.type;
      if (!kind) return;
      if (kind === 'NAVIGATE' && action.href) {
        navigate(action.href);
        return;
      }
      if (kind === 'FILTER_STAGE' && action.stage) {
        handleStageChange(action.stage);
        return;
      }
      if (kind === 'OPEN_ORDER' && action.orderId) {
        if (action.stage && stage !== action.stage) {
          handleStageChange(action.stage);
        }
        const local = orders.find((o) => o.id === action.orderId);
        if (local) {
          if (local.quoteCode) {
            navigate('/panel/cotizaciones?quote=' + encodeURIComponent(local.quoteCode));
          } else {
            setSelectedOrder(local);
          }
          return;
        }
        try {
          const allRes = await fetchAdminOrders({ stage: action.stage || 'all' });
          const found = allRes.items.find((o) => o.id === action.orderId);
          if (found) {
            if (found.quoteCode) {
              navigate('/panel/cotizaciones?quote=' + encodeURIComponent(found.quoteCode));
            } else {
              setSelectedOrder(found);
            }
          }
        } catch {
          // Si falla la carga individual, ya quedó filtrada la etapa correspondiente.
        }
      }
    },
    [navigate, orders, stage]
  );

  const handleRunCopilot = async (overrideQuestion?: string) => {
    const q = (overrideQuestion ?? copilotInput).trim();
    setCopilotBusy(true);
    if (!overrideQuestion) setCopilotInput('');
    try {
      const res = await askDashboardCopilot(q);
      setCopilotData(res);
      if (res.uiAction) {
        await executeDashboardAction(res.uiAction);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos ejecutar el Centro de Mando IA',
      });
    } finally {
      setCopilotBusy(false);
    }
  };

  const instantPriorityActions = useMemo<DashboardPriorityAction[]>(() => {
    if (copilotData?.priorityActions && copilotData.priorityActions.length > 0) {
      return copilotData.priorityActions;
    }
    const items: DashboardPriorityAction[] = [];
    const sinpeCount = summary?.kpis.sinpePendingCount ?? 0;
    if (sinpeCount > 0) {
      const firstSinpe = orders.find((o) => isPendingSinpePayment(o.latestPayment));
      items.push({
        id: 'local-sinpe',
        urgency: 'alta',
        badge: 'Cobro pendiente',
        title: `Validar ${sinpeCount} comprobante(s) SINPE`,
        detail: `${formatCrc(summary?.kpis.sinpePendingTotalCrc ?? 0)} esperando verificación para pasar a producción.`,
        ctaLabel: firstSinpe ? 'Abrir comprobante' : 'Filtrar SINPE',
        actionType: firstSinpe ? 'OPEN_ORDER' : 'FILTER_STAGE',
        orderId: firstSinpe?.id,
        stage: 'sinpe',
      });
    }
    if (recentQuotes.length > 0) {
      const firstQ = recentQuotes[0];
      items.push({
        id: `local-quote-${firstQ.id}`,
        urgency: recentQuotes.length >= 3 ? 'alta' : 'media',
        badge: `${summary?.kpis.quotesPendingCount ?? recentQuotes.length} por cotizar`,
        title: `Responder cotización ${firstQ.code}`,
        detail: `${firstQ.customer?.fullName || 'Cliente'}: ${firstQ.description.slice(0, 64)}`,
        ctaLabel: 'Cotizar con Tomás',
        actionType: 'NAVIGATE',
        href: `/panel/cotizaciones?quote=${encodeURIComponent(firstQ.code)}`,
      });
    }
    if ((summary?.lowStockAlerts.length ?? 0) > 0 && summary) {
      const sup = summary.lowStockAlerts[0];
      items.push({
        id: `local-stock-${sup.id}`,
        urgency: sup.stockQty <= 1 ? 'alta' : 'baja',
        badge: sup.stockQty <= 1 ? 'Stock crítico' : 'Bajo mínimo',
        title: `Reponer ${sup.name} (${sup.stockQty} ud.)`,
        detail: `${summary.kpis.lowStockCount} insumo(s) activo(s) requieren reposición en bodega.`,
        ctaLabel: 'Abrir bodega',
        actionType: 'NAVIGATE',
        href: `/panel/catalogo?stock=low&q=${encodeURIComponent(sup.sku)}`,
      });
    }
    return items.slice(0, 4);
  }, [copilotData, orders, recentQuotes, summary]);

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
          className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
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
          Compras de tienda ({summary?.kpis.shopSinpePendingCount ?? 0})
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
      headerCenter={mode === 'overview' ? headerCenter : undefined}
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

      {mode === 'overview' && (
      <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            navigate(isAdmin ? '/panel/reportes' : '/panel/pedidos?stage=production')
          }
          className="matte-card group min-w-0 rounded-2xl p-3.5 text-left transition hover:border-[var(--accent)]/40 sm:p-4"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span className="truncate">Ventas ({range === '1d' ? 'hoy' : range === '7d' ? '7 d' : '30 d'})</span>
            <Wallet className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {summary ? formatCrc(summary.kpis.salesCrc) : '—'}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="text-[var(--text-muted)]">
              {summary?.kpis.paidOrdersCount ?? 0} pagados
            </span>
            <span className="font-semibold text-[var(--status-ok)]">
              {isAdmin ? 'Reportes →' : 'Ver →'}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleStageChange('sinpe')}
          className={`matte-card min-w-0 rounded-2xl p-3.5 text-left transition sm:p-4 ${
            (summary?.kpis.sinpePendingCount ?? 0) > 0
              ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/25'
              : 'hover:border-[var(--accent)]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span className="truncate">SINPE por validar</span>
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--accent)] sm:mt-2 sm:text-2xl">
            {summary?.kpis.sinpePendingCount ?? 0} pagos
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="truncate text-[var(--text-muted)]">
              {sinpePendingTotalCrc > 0
                ? `${formatCrc(sinpePendingTotalCrc)}`
                : 'Cola al día'}
            </span>
            <span className="font-semibold text-[var(--accent)]">Revisar</span>
          </div>
        </button>

        <Link
          to="/panel/cotizaciones"
          className="matte-card min-w-0 rounded-2xl p-3.5 text-left transition hover:border-[var(--accent)]/40 sm:p-4"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span className="truncate">Cotizaciones</span>
            <ClipboardList className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {summary?.kpis.quotesPendingCount ?? 0} casos
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="text-[var(--text-muted)]">Por revisar</span>
            <span className="font-semibold text-[var(--accent)]">Abrir →</span>
          </div>
        </Link>

        <Link
          to="/panel/catalogo?stock=low"
          className="matte-card min-w-0 rounded-2xl p-3.5 text-left transition hover:border-[var(--accent)]/40 sm:p-4"
        >
          <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span className="truncate">Stock bajo mínimo</span>
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {summary?.kpis.lowStockCount ?? 0} insumos
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="truncate text-[var(--text-muted)]">
              {summary?.lowStockAlerts[0]?.name || 'Bodega saludable'}
            </span>
            <span className="shrink-0 font-semibold text-[var(--status-danger)]">Reponer</span>
          </div>
        </Link>
      </section>
      )}

      {mode === 'overview' && (
        <section className="matte-card mt-5 rounded-2xl border border-[var(--accent)]/40 p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                    Centro de Mando IA · Prioridades del turno
                  </h2>
                  <span className="badge-info">Operaciones en vivo</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Detecta pagos retenidos, clientes esperando cotización, facturas en borrador y cuellos de botella en taller.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={copilotBusy}
              onClick={() => handleRunCopilot('')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
            >
              <Sparkles className={`h-3.5 w-3.5 ${copilotBusy ? 'animate-spin' : ''}`} />
              {copilotBusy ? 'Analizando operación...' : 'Diagnóstico completo con IA'}
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRunCopilot();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={copilotInput}
              disabled={copilotBusy}
              onChange={(e) => setCopilotInput(e.target.value)}
              placeholder='Ej: "¿Qué urge destrabar primero?", "Abrime el SINPE pendiente", "Filtrá listos para Correos CR" o "¿Cuántas facturas borrador hay?"'
              aria-label="Instrucción para el Centro de Mando IA"
              className="input-matte min-w-0 flex-1 rounded-xl px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={copilotBusy}
              className="btn-accent inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {copilotBusy ? 'Consultando...' : 'Ejecutar'}
            </button>
          </form>

          {copilotData && (
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5 space-y-2">
              <AiMarkdownText
                content={copilotData.reply}
                className="text-xs leading-relaxed text-[var(--text-primary)]"
              />
              {copilotData.aiUsage && <AiUsageBadge usage={copilotData.aiUsage} />}
            </div>
          )}

          {instantPriorityActions.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
              {instantPriorityActions.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => executeDashboardAction(act)}
                  className="group flex flex-col justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-3 text-left transition hover:border-[var(--accent)]/60 hover:bg-[var(--bg-elevated)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={
                          act.urgency === 'alta'
                            ? 'badge-danger'
                            : act.urgency === 'media'
                            ? 'badge-warn'
                            : 'badge-info'
                        }
                      >
                        {act.badge}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-[var(--accent)] transition-transform group-hover:translate-x-0.5" />
                    </div>
                    <p className="mt-2 text-xs font-bold text-[var(--text-primary)]">
                      {act.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                      {act.detail}
                    </p>
                  </div>
                  <span className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)]">
                    {act.ctaLabel} →
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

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
                {mode === 'overview' ? 'Actividad del taller' : 'Compras de tienda'}
              </h2>
            </div>

            {mode === 'orders' ? (
              <div className="w-full sm:w-52">
                <CustomSelect value={stage} options={SHOP_ORDER_FILTERS} onChange={handleStageChange}
                  ariaLabel="Estado de la compra" />
              </div>
            ) : <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['sinpe', 'SINPE por validar', summary?.kpis.sinpePendingCount ?? null],
                  ['production', 'En producción', summary?.productionQueueCount ?? null],
                  ['ready', 'Listos', summary?.readyDeliveriesCount ?? null],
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
            </div>}
          </div>

          {mode === 'orders' && (
            <div className="mt-3.5 flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar pedido, cliente o guía"
                  aria-label="Buscar pedido, cliente o guía"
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
                  if (order.quoteCode) {
                    navigate('/panel/cotizaciones?quote=' + encodeURIComponent(order.quoteCode));
                    return;
                  }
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

          {/* Estado de producción y entregas activas */}
          {mode === 'overview' && (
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

          )}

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
            className="flex max-h-[calc(100dvh-2rem)] w-full max-w-5xl flex-col overflow-y-auto rounded-2xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 sticky -top-5 z-10 border-b border-[var(--hairline)] bg-[var(--bg-surface)] pb-4 sm:-top-6">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[var(--accent)]">
                    {selectedOrder.orderCode}
                  </span>
                </div>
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

            <AdminOrderDetails key={selectedOrder.id} order={selectedOrder} onUpdated={loadData} />
          </div>
        </div>,
        document.body
      )}
    </AdminLayout>
  );
}
