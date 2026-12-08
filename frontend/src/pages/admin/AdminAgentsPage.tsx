import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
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
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import { useAuth } from '../../context/AuthContext';

type AgentsTab = 'roster' | 'activity' | 'alerts';

export default function AdminAgentsPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(user?.roles?.includes('admin'));

  const [tab, setTab] = useState<AgentsTab>('roster');
  const [data, setData] = useState<AiSecurityOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [danteQ, setDanteQ] = useState('');
  const [danteAnswer, setDanteAnswer] = useState<string | null>(null);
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

  const handleTogglePauseAll = async () => {
    if (!data || !isAdmin) return;
    setBusy(true);
    setFeedback(null);
    try {
      const next = !data.controls.commercialPaused;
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

  const handleToggleSecurityAlerts = async () => {
    if (!data || !isAdmin) return;
    setBusy(true);
    try {
      const next = !data.controls.securityAlertsEnabled;
      await setSecurityAlertsEnabled(next);
      setFeedback({
        type: 'ok',
        text: next
          ? 'Avisos de ataque al correo (Dante · WF-03) activados.'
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
      setDanteQ('');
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
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
          onClick={handleTogglePauseAll}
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

      {/* 4 KPIs (Mockup 16) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="matte-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Tareas resueltas (30 d)</span>
            <span className="font-semibold text-[var(--status-ok)]">
              {data?.kpis.activeAgentsCount ?? 8} activos
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {(data?.kpis.totalTasks30d ?? 0).toLocaleString('es-CR')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Dudas, borradores y lecturas</p>
        </div>

        <div className="matte-card rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Consumo mensual IA</span>
            <span className="font-semibold text-[var(--status-ok)]">
              {data?.kpis.budgetUsedPct ?? 0} % usado
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            ${(data?.kpis.monthlyCostUsd ?? 0).toFixed(2)} / ${data?.kpis.monthlyBudgetUsd ?? 15}
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div
              className="h-full rounded-full bg-[var(--status-ok)]"
              style={{ width: `${data?.kpis.budgetUsedPct ?? 0}%` }}
            />
          </div>
        </div>

        <div className="matte-card rounded-2xl border-[var(--accent)]/45 bg-[var(--accent-soft)]/15 p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Ataques frenados (Dante)</span>
            <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--accent)]">
            {data?.kpis.blockedCount ?? 0} bloqueos
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Alertas al correo {data?.controls.securityAlertsEnabled ? 'ON' : 'OFF'}
          </p>
        </div>

        <div className="matte-card rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Velocidad promedio</p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {data?.kpis.avgLatencySec ?? 0.4} seg
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Sesiones aisladas en paralelo</p>
        </div>
      </section>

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
                        {ag.alwaysOn ? 'Siempre ON' : ag.active ? 'Activo' : 'Pausado'}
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
                  (data?.liveActivity || []).map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <strong className="text-[var(--accent)]">{act.agentCode}</strong>
                        <span className={act.status === 'BLOCKED' ? 'badge-danger' : 'badge-success'}>
                          {act.status}
                        </span>
                      </div>
                      <p className="mt-1 text-[var(--text-primary)]">{act.outputSummary}</p>
                      <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                        {act.providerModel} · {act.latencyMs} ms ·{' '}
                        {new Date(act.createdAt).toLocaleString('es-CR')}
                      </p>
                    </div>
                  ))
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
                value={danteQ}
                onChange={(e) => setDanteQ(e.target.value)}
                placeholder="Ej: ¿Hubo intentos sospechosos esta semana?"
                className="input-matte flex-1 rounded-xl px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={danteBusy}
                className="btn-accent inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold"
              >
                <Send className="h-3.5 w-3.5" />
                {danteBusy ? '...' : 'Consultar'}
              </button>
            </form>

            {danteAnswer && (
              <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--bg-elevated)] p-3.5 text-xs leading-relaxed text-[var(--text-primary)]">
                {danteAnswer}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Avisos de ataque al correo (Dante)
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Fuerza bruta, bots, archivos falsos e inyecciones vía WF-03
                </p>
              </div>
              <button
                type="button"
                disabled={!isAdmin || busy}
                onClick={handleToggleSecurityAlerts}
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
          </div>
        </section>
      </div>
    </AdminLayout>
  );
}
