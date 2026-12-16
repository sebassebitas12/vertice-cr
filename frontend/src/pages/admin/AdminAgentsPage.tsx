import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Cpu,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  askDanteSecurityChat,
  fetchAiSecurityOverview,
  setCommercialAiPaused,
  setSecurityAlertsEnabled,
  type AiSecurityOverviewResponse,
  type AiUsageInfo,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import { useAuth } from '../../context/AuthContext';

type AgentsTab = 'roster' | 'activity' | 'alerts';

const AGENT_NAMES: Record<string, string> = {
  'AG-01': 'Sofía · Guía de cotizaciones',
  'AG-02': 'Mateo · Asesor de tienda',
  'AG-03': 'Tomás · Calculador de cotizaciones',
  'AG-04': 'Elena · Lectora de facturas',
  'AG-05': 'Bruno · Analista de bodega',
  'AG-06': 'Valeria · Analista de finanzas',
  'AG-07': 'Lucas · Redactor de campañas',
  'AG-08': 'Dante · Escudo de seguridad',
  MODERATION_GUARD: 'Dante · Escudo de seguridad',
  'CATALOG-DRAFT': 'Bruno · Fichas de catálogo',
};

const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  OK: 'Correcto',
  BLOCKED: 'Bloqueado',
  ERROR: 'Error',
  FAILED: 'Fallido',
  PAUSED: 'Pausado',
};

export default function AdminAgentsPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(user?.roles?.includes('admin'));

  const [tab, setTab] = useState<AgentsTab>('roster');
  const [data, setData] = useState<AiSecurityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);
  const [confirmDisableAlerts, setConfirmDisableAlerts] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [danteQ, setDanteQ] = useState('');
  const [danteAnswer, setDanteAnswer] = useState<string | null>(null);
  const [danteUsage, setDanteUsage] = useState<AiUsageInfo | null>(null);
  const [danteBusy, setDanteBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAiSecurityOverview();
      setData(res);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar el panel de IA y Seguridad',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTogglePauseAll = async (confirmed = false) => {
    if (!data || !isAdmin) return;
    const next = !data.controls.commercialPaused;
    if (next && !confirmed) {
      setConfirmPauseOpen(true);
      return;
    }
    setConfirmPauseOpen(false);
    setBusy(true);
    setFeedback(null);
    try {
      await setCommercialAiPaused(next);
      setFeedback({
        type: 'ok',
        text: next
          ? 'Asistentes comerciales pausados. El escudo de seguridad de Dante sigue activo.'
          : 'Todos los asistentes comerciales reactivados.',
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos actualizar el estado de la IA',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSecurityAlerts = async (confirmed = false) => {
    if (!data || !isAdmin) return;
    const next = !data.controls.securityAlertsEnabled;
    if (!next && !confirmed) {
      setConfirmDisableAlerts(true);
      return;
    }
    setConfirmDisableAlerts(false);
    setBusy(true);
    try {
      await setSecurityAlertsEnabled(next);
      setFeedback({
        type: 'ok',
        text: next
          ? 'Avisos de ataque al correo activados.'
          : 'Avisos de ataque al correo pausados.',
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos guardar el ajuste',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAskDante = async (e: React.FormEvent) => {
    e.preventDefault();
    setDanteBusy(true);
    try {
      const res = await askDanteSecurityChat(danteQ);
      setDanteAnswer(res.answer);
      setDanteUsage(res.aiUsage || null);
      setDanteQ('');
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Dante no pudo analizar la consulta',
      });
    } finally {
      setDanteBusy(false);
    }
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => setTab('roster')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'roster'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Mi equipo IA (8)
      </button>
      <button
        type="button"
        onClick={() => setTab('activity')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'activity'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Actividad en vivo
      </button>
      <button
        type="button"
        onClick={() => setTab('alerts')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'alerts'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Alertas de ataque ({data?.kpis.blockedCount ?? 0})
      </button>
    </div>
  );

  const headerRight = (
    <>
      <button
        type="button"
        onClick={loadData}
        className="btn-ghost inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3 py-1.5 text-xs"
      >
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        Actualizar
      </button>
      {isAdmin && data && (
        <button
          type="button"
          disabled={busy}
          onClick={() => handleTogglePauseAll(false)}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
            data.controls.commercialPaused
              ? 'btn-accent'
              : 'border border-[var(--status-danger)]/50 bg-[var(--status-danger)]/10 text-[var(--status-danger)] hover:bg-[var(--status-danger)] hover:text-white'
          }`}
        >
          {data.controls.commercialPaused ? (
            <>
              <PlayCircle className="h-3.5 w-3.5" /> Reanudar IA comercial
            </>
          ) : (
            <>
              <PauseCircle className="h-3.5 w-3.5" /> Pausar toda la IA
            </>
          )}
        </button>
      )}
    </>
  );

  return (
    <AdminLayout
      title="Agentes IA y Seguridad"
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
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {confirmPauseOpen && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger)]/10 px-4 py-3 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            ¿Confirmás pausar todos los asistentes comerciales (Sofía, Mateo, Tomás, Elena, Bruno, Valeria y Lucas)? El escudo de seguridad de Dante seguirá activo.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmPauseOpen(false)}
              className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleTogglePauseAll(true)}
              className="rounded-lg bg-[var(--status-danger)] px-3 py-1.5 text-xs font-semibold text-white"
            >
              Sí, pausar IA comercial
            </button>
          </div>
        </div>
      )}

      {/* 4 KPIs (Mockup 16) */}
      <section className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span>Tareas resueltas (30 d)</span>
            <span className="font-semibold text-[var(--status-ok)]">
              {data?.kpis.activeAgentsCount ?? 8} activos
            </span>
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {(data?.kpis.totalTasks30d ?? 0).toLocaleString('es-CR')}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">Dudas, borradores y lecturas</p>
        </div>

        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span>Consumo mensual IA</span>
            <span className="font-semibold text-[var(--status-ok)]">
              {data?.kpis.budgetUsedPct ?? 0} % usado
            </span>
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            ${(data?.kpis.monthlyCostUsd ?? 0).toFixed(2)} / ${data?.kpis.monthlyBudgetUsd ?? 15}
          </p>
          <p className="mt-1 break-words font-mono text-[10px] text-[var(--text-muted)] sm:text-[11px]">
            {(data?.kpis.totalTokens30d ?? 0).toLocaleString('es-CR')} tokens (
            {(data?.kpis.totalTokensIn30d ?? 0).toLocaleString('es-CR')} in ·{' '}
            {(data?.kpis.totalTokensOut30d ?? 0).toLocaleString('es-CR')} out)
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--status-ok)]"
              style={{ width: `${data?.kpis.budgetUsedPct ?? 0}%` }}
            />
          </div>
        </div>

        <div className="matte-card min-w-0 rounded-2xl border-[var(--accent)]/45 bg-[var(--accent-soft)]/15 p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            <span>Ataques frenados (Dante)</span>
            <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--accent)]" />
          </div>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--accent)] sm:mt-2 sm:text-2xl">
            {data?.kpis.blockedCount ?? 0} bloqueos
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">
            Alertas al correo {data?.controls.securityAlertsEnabled ? 'activas' : 'desactivadas'}
          </p>
        </div>

        <div className="matte-card min-w-0 rounded-2xl p-3.5 sm:p-4">
          <p className="text-[11px] text-[var(--text-muted)] sm:text-xs">Velocidad promedio</p>
          <p className="mt-1.5 break-words text-lg font-bold text-[var(--text-primary)] sm:mt-2 sm:text-2xl">
            {data?.kpis.avgLatencySec ?? 0.4} seg
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-muted)] sm:text-xs">Sesiones aisladas en paralelo</p>
        </div>
      </section>

      {/* Gráficos de consumo de tokens por agente y tendencia diaria */}
      {data && (
        <section className="mt-5 grid gap-5 lg:grid-cols-2">
          <div className="matte-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <BarChart3 className="h-4 w-4 text-[var(--accent)]" />
                Tokens consumidos por agente (30 días)
              </h2>
              <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                  Entrada (in)
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                  Salida (out)
                </span>
              </div>
            </div>

            {(() => {
              const maxTokens = Math.max(1, ...data.roster.map((r) => r.totalTokens30d || 0));
              return (
                <div className="mt-4 space-y-2.5">
                  {data.roster.map((ag) => {
                    const inPct = Math.round(((ag.tokensIn30d || 0) / maxTokens) * 100);
                    const outPct = Math.round(((ag.tokensOut30d || 0) / maxTokens) * 100);
                    const [shortName, ...roleParts] = ag.name.split('·');
                    const roleLabel = roleParts.join('·').trim();
                    const modelLabel =
                      ag.lastModel ??
                      (ag.alwaysOn
                        ? `${ag.configuredModel || 'deepseek-chat'} · Escudo OWASP`
                        : ag.configuredModel || 'deepseek-chat');
                    return (
                      <div key={ag.code} className="space-y-1">
                        <div className="flex items-start justify-between gap-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {ag.code} · {shortName.trim()}
                            </span>
                            {roleLabel && (
                              <span className="ml-1.5 text-[var(--text-secondary)]">
                                — {roleLabel}
                              </span>
                            )}
                            <span className="ml-1.5 wrap-anywhere font-mono text-[10px] font-normal text-[var(--text-muted)]">
                              ({modelLabel})
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[var(--text-secondary)]">
                            {(ag.totalTokens30d || 0).toLocaleString('es-CR')} tok · ${ag.costUsdMonth.toFixed(4)}
                          </span>
                        </div>
                        <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                          {inPct > 0 && (
                            <div
                              className="h-full bg-[var(--accent)] transition-all"
                              style={{ width: `${inPct}%` }}
                              title={`Entrada: ${ag.tokensIn30d.toLocaleString('es-CR')} tokens`}
                            />
                          )}
                          {outPct > 0 && (
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{ width: `${outPct}%` }}
                              title={`Salida: ${ag.tokensOut30d.toLocaleString('es-CR')} tokens`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          <div className="matte-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Activity className="h-4 w-4 text-[var(--accent)]" />
                Tendencia diaria de tokens (últimos 14 días)
              </h2>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                Total: {(data.kpis.totalTokens30d ?? 0).toLocaleString('es-CR')} tokens
              </span>
            </div>

            {(() => {
              const series = data.dailyTokenSeries || [];
              const maxDay = Math.max(1, ...series.map((d) => d.totalTokens || 0));
              return (
                <div className="mt-4">
                  <div className="flex h-44 items-end gap-1.5 border-b border-[var(--hairline)] pb-2">
                    {series.map((d) => {
                      const heightPct = d.totalTokens > 0 ? Math.max(6, Math.round((d.totalTokens / maxDay) * 100)) : 2;
                      return (
                        <div
                          key={d.date}
                          className="group relative flex h-full flex-1 flex-col items-center justify-end"
                          title={`${d.label}: ${d.totalTokens.toLocaleString('es-CR')} tokens (${d.tokensIn} in / ${d.tokensOut} out) · ${d.tasks} tareas · $${d.costUsd.toFixed(4)}`}
                        >
                          <div
                            className={`w-full max-w-[22px] rounded-t-md transition-all ${
                              d.totalTokens > 0
                                ? 'bg-[var(--accent)] group-hover:brightness-110'
                                : 'bg-[var(--hairline)]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                    <span>{series[0]?.label || ''}</span>
                    <span>{series[Math.floor(series.length / 2)]?.label || ''}</span>
                    <span>{series[series.length - 1]?.label || ''}</span>
                  </div>
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* Split 2 columnas: 8 Asistentes + Escudo Dante en vivo */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
        <section className="matte-card rounded-2xl p-5 space-y-3">
          {tab === 'roster' && (
            <>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Bot className="h-4 w-4 text-[var(--accent)]" />
                  Tus 8 asistentes (operación + agente de seguridad)
                </h2>
                <span className="text-xs text-[var(--text-muted)]">
                  Suma mes: ${(data?.kpis.monthlyCostUsd ?? 0).toFixed(2)} USD
                </span>
              </div>

              <div className="space-y-2">
                {(data?.roster || []).map((ag) => (
                  <div
                    key={ag.code}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                      ag.alwaysOn
                        ? 'border-[var(--accent)]/45 bg-[var(--accent-soft)]/15'
                        : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/60'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                          ag.alwaysOn
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--hairline)]'
                        }`}
                      >
                        {ag.shortCode}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[var(--text-primary)]">
                          {ag.name}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {ag.roleDesc}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                            <Cpu className="h-3 w-3" />
                            {ag.lastModel ?? (ag.alwaysOn ? `${ag.configuredModel || 'deepseek-chat'} · Escudo OWASP` : ag.configuredModel || 'deepseek-chat')}
                          </span>
                          <span>·</span>
                          <span>
                            {(ag.totalTokens30d || 0).toLocaleString('es-CR')} tokens ({(ag.tokensIn30d || 0).toLocaleString('es-CR')} in / {(ag.tokensOut30d || 0).toLocaleString('es-CR')} out)
                          </span>
                          <span>·</span>
                          <span>{ag.tasks30d} tareas</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="hidden rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] sm:inline">
                        {ag.badge}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        ${ag.costUsdMonth.toFixed(2)}
                      </span>
                      <span className={ag.active ? 'badge-success' : 'badge-warn'}>
                        {ag.alwaysOn ? 'Siempre activo' : ag.active ? 'Activo' : 'Pausado'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'activity' && (
            <>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Activity className="h-4 w-4 text-[var(--accent)]" />
                Actividad reciente de los agentes
              </h2>
              <div className="space-y-2">
                {(data?.liveActivity || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                    Aún no hay ejecuciones registradas en los últimos 30 días.
                  </p>
                ) : (
                  (data?.liveActivity || []).map((act) => {
                    const st = String(act.status || '').toUpperCase();
                    const badgeCls =
                      st === 'BLOCKED' || st === 'ERROR' || st === 'FAILED'
                        ? 'badge-danger'
                        : st === 'OK'
                        ? 'badge-success'
                        : 'badge-warn';
                    return (
                      <div
                        key={act.id}
                        className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-[var(--accent)]">
                            {AGENT_NAMES[act.agentCode] || act.agentCode}
                          </strong>
                          <span className={badgeCls}>
                            {ACTIVITY_STATUS_LABELS[st] || act.status}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--text-primary)]">{act.outputSummary}</p>
                        <p className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                          {act.providerModel ?? 'Sin IA'} · {act.usageAvailable === false
                            ? 'Consumo no informado'
                            : `${act.totalTokens.toLocaleString('es-CR')} tokens (${act.tokensIn.toLocaleString('es-CR')} entrada / ${act.tokensOut.toLocaleString('es-CR')} salida) · $${act.costUsd.toFixed(4)}`}
                          {' · '}{act.latencyMs} ms ·{' '}
                          {new Date(act.createdAt).toLocaleString('es-CR')}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {tab === 'alerts' && (
            <>
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <ShieldAlert className="h-4 w-4 text-[var(--status-danger)]" />
                Alertas de ataque y bloqueos de Dante
              </h2>
              <div className="space-y-2">
                {(data?.attackAlerts || []).length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                    Sin intentos maliciosos bloqueados en los últimos 30 días.
                  </p>
                ) : (
                  (data?.attackAlerts || []).map((al) => (
                    <div
                      key={al.id}
                      className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/5 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-[var(--status-danger)]">{al.outputSummary}</strong>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {new Date(al.createdAt).toLocaleString('es-CR')}
                        </span>
                      </div>
                      <p className="mt-1 text-[var(--text-secondary)]">{al.inputSummary}</p>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>

        {/* Columna derecha: Escudo Dante + Chat de solo lectura */}
        <section className="matte-card flex flex-col justify-between gap-4 rounded-2xl p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--status-ok)]" />
                Escudo activo y consulta a Dante
              </h2>
              <span className="badge-success">Solo lectura</span>
            </div>

            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Preguntale a Dante (AG-08) sobre bloqueos recientes, estado de auditoría OWASP A09 o fallos de webhooks. Jamás modifica datos ni expone credenciales.
            </p>

            <form onSubmit={handleAskDante} className="flex gap-2">
              <input
                type="text"
                required
                value={danteQ}
                onChange={(e) => setDanteQ(e.target.value)}
                placeholder="Ej: ¿Hubo intentos sospechosos esta semana?"
                className="input-matte flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={danteBusy || !danteQ.trim()}
                className="btn-accent inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {danteBusy ? '...' : 'Consultar'}
              </button>
            </form>

            {danteAnswer && (
              <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-elevated)] p-3.5 space-y-2">
                <AiMarkdownText
                  content={danteAnswer}
                  className="text-xs leading-relaxed text-[var(--text-primary)]"
                />
                <AiUsageBadge usage={danteUsage} />
              </div>
            )}
          </div>

          <div className="space-y-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Avisos de ataque al correo (Dante)
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Fuerza bruta, bots, archivos falsos e inyecciones detectadas
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin || busy}
                onClick={() => handleToggleSecurityAlerts(false)}
                aria-label="Activar o pausar avisos de ataque al correo"
                className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition ${
                  data?.controls.securityAlertsEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--hairline-strong)]'
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                    data?.controls.securityAlertsEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {confirmDisableAlerts && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-danger)]/45 bg-[var(--status-danger)]/10 p-2.5 text-[11px]">
                <span className="font-semibold text-[var(--text-primary)]">
                  ¿Pausar avisos de ataques al correo?
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDisableAlerts(false)}
                    className="btn-ghost rounded px-2 py-1 text-[11px]"
                  >
                    Mantener
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleSecurityAlerts(true)}
                    className="rounded bg-[var(--status-danger)] px-2 py-1 text-[11px] font-semibold text-white"
                  >
                    Sí, pausar
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
