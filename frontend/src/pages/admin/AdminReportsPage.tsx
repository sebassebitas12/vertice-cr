import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  applyPolymerRateChange,
  fetchFinancialReport,
  getFinancialExportCsvUrl,
  runValeriaBrief,
  setWeeklyReportPreference,
  type FinancialReportResponse,
  type ValeriaBriefResponse,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import { DonutPieChart, type DonutSlice } from '../../components/admin/ReportCharts';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

const CATEGORY_OPTIONS = [
  { value: 'all', label: 'Categoría: Todas' },
  { value: 'PRODUCT_3D', label: 'Piezas 3D catálogo' },
  { value: 'QUOTE_CUSTOM', label: 'Cotizaciones a medida' },
  { value: 'SUPPLY', label: 'Filamentos e insumos' },
];

const GATEWAY_LABELS: Record<string, string> = {
  PAYPAL_SANDBOX: 'PayPal / Tarjeta',
  PAYPAL: 'PayPal / Tarjeta',
  SINPE: 'SINPE Móvil',
};

const RATE_SOURCE_LABELS: Record<string, string> = {
  HACIENDA_API: 'Ministerio de Hacienda CR',
  HACIENDA_CR: 'Ministerio de Hacienda CR',
  CACHE_FALLBACK: 'Última tasa registrada',
  MANUAL: 'Registro manual',
};

const CATEGORY_COLORS: Record<string, string> = {
  PRODUCT_3D: '#ff6a1f',
  QUOTE_CUSTOM: '#38bdf8',
  SUPPLY: '#34d399',
};

const GATEWAY_COLORS: Record<string, string> = {
  SINPE: '#ff6a1f',
  PAYPAL: '#38bdf8',
  PAYPAL_SANDBOX: '#38bdf8',
};

const ITEM_KIND_LABELS: Record<string, string> = {
  PRODUCT_3D: 'Pieza 3D',
  QUOTE_CUSTOM: 'A medida',
  SUPPLY: 'Insumo',
};

const RANGE_OPTIONS = [
  { key: '7d', label: '7 días', title: 'Últimos 7 días', days: 7 },
  { key: '30d', label: '30 días', title: 'Últimos 30 días', days: 30 },
  { key: '90d', label: 'Trimestre', title: 'Último trimestre (90 días)', days: 90 },
  { key: '365d', label: 'Año', title: 'Último año (365 días)', days: 365 },
] as const;

function formatPeriodWindow(days: number): string {
  const end = new Date();
  const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) =>
    d.toLocaleDateString('es-CR', { day: '2-digit', month: 'short', year: days >= 365 ? 'numeric' : undefined });
  return `${fmt(start)} – ${fmt(end)}`;
}

export default function AdminReportsPage() {
  const [range, setRange] = useState<'7d' | '30d' | '90d' | '365d'>('30d');
  const [category, setCategory] = useState('all');
  const [report, setReport] = useState<FinancialReportResponse | null>(null);
  const [valeria, setValeria] = useState<ValeriaBriefResponse | null>(null);
  const [valeriaRange, setValeriaRange] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [runningAi, setRunningAi] = useState(false);
  const [confirmRateOpen, setConfirmRateOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchFinancialReport(range, category);
      setReport(data);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar el reporte financiero',
      });
    } finally {
      setLoading(false);
    }
  }, [range, category]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleRunValeria = async () => {
    setRunningAi(true);
    setFeedback(null);
    try {
      const res = await runValeriaBrief(range);
      setValeria(res);
      setValeriaRange(range);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Valeria no pudo generar el diagnóstico',
      });
    } finally {
      setRunningAi(false);
    }
  };

  const handleConfirmRate = async () => {
    if (!valeria?.suggestedRateChange || busy) return;
    const { polymer, suggestedCrcG } = valeria.suggestedRateChange;
    setBusy(true);
    try {
      await applyPolymerRateChange(polymer, suggestedCrcG);
      setConfirmRateOpen(false);
      setFeedback({
        type: 'ok',
        text: `Tarifa ${polymer} actualizada a ₡${suggestedCrcG}/g (las cotizaciones ya enviadas se mantienen intactas).`,
      });
      await loadReport();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos aplicar la tarifa',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleWeekly = async () => {
    if (!report || busy) return;
    setBusy(true);
    try {
      const res = await setWeeklyReportPreference(!report.notifyWeeklyReport);
      setReport({ ...report, notifyWeeklyReport: res.notifyWeeklyReport });
      setFeedback({
        type: 'ok',
        text: res.notifyWeeklyReport
          ? 'Resumen semanal de los lunes activado.'
          : 'Resumen semanal de los lunes pausado.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos actualizar la preferencia',
      });
    } finally {
      setBusy(false);
    }
  };

  const activeRangeMeta = RANGE_OPTIONS.find((r) => r.key === range) || RANGE_OPTIONS[1];
  const activeCategoryLabel =
    CATEGORY_OPTIONS.find((c) => c.value === category)?.label.replace(/^Categoría:\s*/i, '') || 'Todas';

  const headerCenter = (
    <div
      role="group"
      aria-label="Período del reporte"
      className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline-strong)] bg-[var(--bg-surface)] p-1 text-xs"
    >
      <span className="hidden pl-2.5 pr-1 text-[11px] font-medium text-[var(--text-muted)] sm:inline">
        Período:
      </span>
      {RANGE_OPTIONS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          aria-pressed={range === key}
          onClick={() => setRange(key)}
          className={`whitespace-nowrap rounded-full px-2.5 py-1 font-semibold transition sm:px-3.5 ${
            range === key
              ? 'bg-[var(--accent)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const headerRight = (
    <>
      <div className="w-full sm:w-48">
        <CustomSelect value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
      </div>
      <a
        href={getFinancialExportCsvUrl(range, 'summary')}
        className="btn-ghost inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3.5 py-1.5 text-xs font-medium"
      >
        <Download className="h-3.5 w-3.5" />
        CSV Ventas
      </a>
      <a
        href={getFinancialExportCsvUrl(range, 'iva')}
        className="btn-accent inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
      >
        <Download className="h-3.5 w-3.5" />
        CSV IVA 13 %
      </a>
    </>
  );

  const maxBar = Math.max(
    1,
    ...(report?.series || []).map((s) => Math.max(s.baseCrc, s.costCrc, s.profitCrc ?? 0))
  );

  const categorySlices: DonutSlice[] = (report?.categoryBreakdown || []).map((cat) => ({
    key: cat.key,
    label: cat.label,
    value: Math.max(0, cat.baseCrc),
    color: CATEGORY_COLORS[cat.key] || '#a78bfa',
    sublabel: `${cat.ordersCount} ped. · margen ${cat.marginPct} %`,
  }));

  const revenueSplitSlices: DonutSlice[] = report
    ? [
        {
          key: 'cost',
          label: 'Costos de taller',
          value: Math.max(0, report.kpis.productionCostCrc),
          color: '#f59e0b',
          sublabel: 'Filamento, máquina y mano de obra',
        },
        {
          key: 'profit',
          label: 'Ganancia neta',
          value: Math.max(0, report.kpis.netProfitCrc),
          color: '#22c55e',
          sublabel: `Margen neto real ${report.kpis.netMarginPct} %`,
        },
        {
          key: 'iva',
          label: 'IVA 13 % Hacienda',
          value: Math.max(0, report.kpis.taxIvaCrc),
          color: '#a78bfa',
          sublabel: 'Impuesto recaudado de ventas',
        },
      ]
    : [];

  const gatewaySlices: DonutSlice[] = (report?.gateways || []).map((g) => ({
    key: g.method,
    label: GATEWAY_LABELS[g.method] || g.method,
    value: Math.max(0, g.totalCrc),
    color: GATEWAY_COLORS[g.method] || '#a78bfa',
    sublabel: `${g.ordersCount} pedido(s)`,
  }));

  const totalGatewayCrc = gatewaySlices.reduce((sum, g) => sum + g.value, 0);

  return (
    <AdminLayout title="Costos y reportes" headerCenter={headerCenter} headerRight={headerRight}>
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
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Franja clara del período y categoría activos */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-[var(--accent)]" />
          <span className="font-semibold text-[var(--text-primary)]">
            {activeRangeMeta.title}
          </span>
          <span className="text-[var(--text-muted)]">
            ({formatPeriodWindow(activeRangeMeta.days)}) · Categoría: <strong className="text-[var(--text-secondary)]">{activeCategoryLabel}</strong>
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
          {loading ? (
            <>
              <RefreshCw className="h-3 w-3 animate-spin text-[var(--accent)]" />
              Actualizando cifras...
            </>
          ) : (
            `${report?.kpis.paidOrdersCount ?? 0} pedido(s) confirmado(s) en este corte`
          )}
        </span>
      </div>

      {/* 4 KPIs Financieros (Mockup 14) */}
      <section className={`grid grid-cols-2 gap-2.5 transition-opacity sm:gap-3 lg:grid-cols-4 ${loading ? 'opacity-60' : 'opacity-100'}`}>
        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <p className="text-[11px] text-[var(--text-muted)] sm:text-xs">Ingresos brutos (IVA inc.)</p>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {report ? formatCrc(report.kpis.grossCrc) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            {report?.kpis.paidOrdersCount ?? 0} pedidos · Base {report ? formatCrc(report.kpis.taxableBaseCrc) : '—'}
          </p>
        </div>

        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <p className="text-[11px] text-[var(--text-muted)] sm:text-xs">Costos de producción</p>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {report ? formatCrc(report.kpis.productionCostCrc) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            Compras proveedores: {report ? formatCrc(report.kpis.supplierSpendCrc) : '—'}
          </p>
        </div>

        <div className="matte-card min-w-0 rounded-2xl border-[var(--status-ok)]/40 bg-[var(--status-ok)]/5 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] sm:text-xs">
            <span className="text-[var(--text-muted)]">Ganancia neta real</span>
            <span className="font-bold text-[var(--status-ok)]">
              {report?.kpis.netMarginPct ?? 0} %
            </span>
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--status-ok)] sm:mt-2 sm:text-2xl">
            {report ? formatCrc(report.kpis.netProfitCrc) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            Libre de costos e IVA 13 % Hacienda CR
          </p>
        </div>

        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <p className="text-[11px] text-[var(--text-muted)] sm:text-xs">IVA 13 % recaudado</p>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {report ? formatCrc(report.kpis.taxIvaCrc) : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            Tasa venta: ₡{report?.exchangeHistory[0]?.sellRate?.toFixed(2) || '445.00'}
          </p>
        </div>
      </section>

      {/* Banner Valeria (AG-06) + Confirmación de tarifa en 1 clic */}
      <section className="mt-5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/20 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Diagnóstico de márgenes y costos con Valeria (AG-06)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleWeekly}
              className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] disabled:opacity-60"
            >
              <span
                className={`h-4 w-8 rounded-full p-0.5 transition ${
                  report?.notifyWeeklyReport ? 'bg-[var(--accent)]' : 'bg-[var(--hairline-strong)]'
                }`}
              >
                <span
                  className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                    report?.notifyWeeklyReport ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>Resumen cada lunes a mi correo</span>
            </button>

            <button
              type="button"
              disabled={runningAi}
              onClick={handleRunValeria}
              className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${runningAi ? 'animate-spin' : ''}`} />
              {runningAi ? 'Analizando...' : 'Regenerar diagnóstico'}
            </button>
          </div>
        </div>

        {valeria ? (
          <div className="mt-3 space-y-3">
            {valeriaRange && valeriaRange !== range && (
              <p className="text-[11px] font-medium text-[var(--accent)]">
                Este diagnóstico se generó para el período anterior ({RANGE_OPTIONS.find((r) => r.key === valeriaRange)?.title || valeriaRange}). Tocá Regenerar diagnóstico para actualizarlo a {activeRangeMeta.title.toLowerCase()}.
              </p>
            )}
            <AiMarkdownText
              content={valeria.summary}
              className="text-xs leading-relaxed text-[var(--text-primary)]"
            />
            <AiUsageBadge usage={valeria.aiUsage} />
            {valeria.suggestedRateChange &&
              valeria.suggestedRateChange.suggestedCrcG !== valeria.suggestedRateChange.currentCrcG && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] p-3 text-xs">
                  <div>
                    <p className="font-semibold text-[var(--text-primary)]">
                      Sugerencia de tarifa {valeria.suggestedRateChange.polymer}: ₡
                      {valeria.suggestedRateChange.currentCrcG}/g →{' '}
                      <strong className="text-[var(--accent)]">
                        ₡{valeria.suggestedRateChange.suggestedCrcG}/g
                      </strong>
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {valeria.suggestedRateChange.reason}
                    </p>
                  </div>
                  {!confirmRateOpen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRateOpen(true)}
                      className="btn-ghost rounded-lg border border-[var(--accent)]/40 px-3 py-1.5 text-xs font-semibold text-[var(--accent)]"
                    >
                      Revisar y aplicar →
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmRateOpen(false)}
                        className="btn-ghost rounded-lg px-2.5 py-1 text-xs"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleConfirmRate}
                        className="btn-accent inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmar cambio
                      </button>
                    </div>
                  )}
                </div>
              )}
          </div>
        ) : (
          <p className="mt-2 text-xs text-[var(--text-secondary)]">
            Pulsá <strong>Regenerar diagnóstico</strong> para que Valeria analice tus márgenes reales y sugiera ajustes de tarifa.
          </p>
        )}
      </section>

      {/* 3 Gráficas de pastel / dona */}
      <section className="mt-5 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <DonutPieChart
          title="Distribución por categoría"
          subtitle="Tocá una categoría para filtrar todo el reporte"
          slices={categorySlices}
          centerLabel="Base sin IVA"
          centerValue={report ? formatCrc(report.kpis.taxableBaseCrc) : '—'}
          activeKey={category === 'all' ? null : category}
          onSelectSlice={(key) => setCategory(category === key ? 'all' : key)}
        />

        <DonutPieChart
          title="¿A dónde va cada colón vendido?"
          subtitle="Desglose real entre costo, ganancia e IVA 13 %"
          slices={revenueSplitSlices}
          centerLabel="Ingresos brutos"
          centerValue={report ? formatCrc(report.kpis.grossCrc) : '—'}
        />

        <DonutPieChart
          title="Cobros por pasarela de pago"
          subtitle="Participación de SINPE Móvil vs PayPal / Tarjeta"
          slices={gatewaySlices}
          centerLabel="Total cobrado"
          centerValue={formatCrc(totalGatewayCrc)}
        />
      </section>

      {/* Gráfica evolutiva + Rentabilidad por categoría */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="matte-card min-w-0 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <TrendingUp className="h-4 w-4 text-[var(--accent)]" />
                Evolución de ingresos, costos y ganancia
              </h2>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Agrupado {report?.seriesGranularity === 'day' ? 'por día' : 'por semana'} según el corte activo
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-sky-400" /> Base sin IVA
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-400/90" /> Costo taller
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-400" /> Ganancia
              </span>
            </div>
          </div>

          {loading ? (
            <div className="mt-6 h-52 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
          ) : !report || report.series.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[var(--hairline)] p-10 text-center text-xs text-[var(--text-muted)]">
              Aún no hay pedidos pagados en este rango de fechas para graficar.
            </div>
          ) : (
            <div className="mt-6 flex h-56 items-end gap-4 overflow-x-auto pb-2">
              {report.series.map((bar) => {
                const profitVal = Math.max(0, bar.profitCrc ?? bar.baseCrc - bar.costCrc);
                return (
                  <div key={bar.label} className="flex min-w-[76px] flex-1 flex-col items-center gap-1.5">
                    <span className="rounded-full bg-[var(--status-ok)]/15 px-2 py-0.5 text-[10px] font-bold text-[var(--status-ok)]">
                      {bar.marginPct} %
                    </span>
                    <div className="flex h-36 w-full items-end justify-center gap-1.5">
                      <div
                        title={`Base sin IVA: ${formatCrc(bar.baseCrc)}`}
                        className="w-4 rounded-t-md bg-sky-400 transition-all hover:brightness-110"
                        style={{
                          height: `${bar.baseCrc <= 0 ? 2 : Math.max(8, (bar.baseCrc / maxBar) * 100)}%`,
                        }}
                      />
                      <div
                        title={`Costo taller: ${formatCrc(bar.costCrc)}`}
                        className="w-4 rounded-t-md bg-amber-400/90 transition-all hover:brightness-110"
                        style={{
                          height: `${bar.costCrc <= 0 ? 2 : Math.max(6, (bar.costCrc / maxBar) * 100)}%`,
                        }}
                      />
                      <div
                        title={`Ganancia neta: ${formatCrc(profitVal)}`}
                        className="w-4 rounded-t-md bg-emerald-400 transition-all hover:brightness-110"
                        style={{
                          height: `${profitVal <= 0 ? 2 : Math.max(6, (profitVal / maxBar) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-[var(--text-primary)]">{bar.label}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{formatCrc(bar.baseCrc)}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Top 5 productos + Histórico Hacienda */}
          <div className="mt-5 grid gap-4 border-t border-[var(--hairline)] pt-4 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Top 5 más vendidos del período
              </p>
              {report?.topItems && report.topItems.length > 0 ? (
                report.topItems.map((it) => (
                  <div
                    key={`${it.kind}-${it.label}`}
                    className="space-y-1 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-[var(--text-primary)]">
                        {it.label}
                      </span>
                      <span className="shrink-0 font-bold text-[var(--text-primary)]">
                        {formatCrc(it.baseCrc)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(6, it.sharePct))}%`,
                          backgroundColor: CATEGORY_COLORS[it.kind] || '#ff6a1f',
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                      <span>
                        {ITEM_KIND_LABELS[it.kind] || it.kind} · {it.qty} ud(s).
                      </span>
                      <span>{it.sharePct} % de ventas</span>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-[var(--text-muted)]">
                  Sin artículos confirmados en este período.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-[var(--text-primary)]">Histórico tipo de cambio Hacienda CR</p>
              {(report?.exchangeHistory || []).slice(0, 4).map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">
                      {RATE_SOURCE_LABELS[r.source] || r.source}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Compra ₡{r.buyRate.toFixed(2)} · {new Date(r.fetchedAt).toLocaleDateString('es-CR', { day: '2-digit', month: 'short' })}
                    </p>
                  </div>
                  <strong className="text-[var(--status-ok)]">₡{r.sellRate.toFixed(2)}</strong>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Rentabilidad por categoría */}
        <section className="matte-card rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Rentabilidad por categoría
          </h2>
          <div className="space-y-2.5">
            {(report?.categoryBreakdown || []).map((cat) => {
              const isSelected = category === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setCategory(isSelected ? 'all' : cat.key)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                      : 'border-transparent hover:border-[var(--hairline)] hover:bg-[var(--bg-elevated)]/60'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">{cat.label}</span>
                    <span className="font-bold text-[var(--status-ok)]">{cat.marginPct} %</span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full rounded-full bg-[var(--accent)]"
                      style={{ width: `${cat.sharePct <= 0 ? 0 : Math.min(100, Math.max(4, cat.sharePct))}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>
                      {formatCrc(cat.baseCrc)} ({cat.sharePct} %)
                    </span>
                    <span>Ganancia: {formatCrc(cat.profitCrc)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
