import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  fetchAuditLogs,
  getAuditExportCsvUrl,
  retryAdminWebhook,
  type AuditEntryItem,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { useAuth } from '../../context/AuthContext';

type AuditTab = 'all' | 'security' | 'webhooks';

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'Creó un pedido en la tienda',
  ORDER_STATUS_ADVANCED: 'Actualizó el estado de un pedido',
  PAYMENT_SINPE_VERIFIED: 'Confirmó pago SINPE y pasó a producción',
  PAYMENT_SINPE_REJECTED: 'Rechazó comprobante SINPE',
  PAYMENT_PAYPAL_CAPTURED: 'Confirmó pago PayPal',
  QUOTE_DRAFT_SAVED: 'Guardó borrador de cotización',
  QUOTE_APPROVED_AND_SENT: 'Envió cotización al cliente',
  QUOTE_NEW_VERSION_CREATED: 'Creó nueva versión de cotización',
  QUOTE_REJECTED: 'Rechazó solicitud de cotización',
  INVENTORY_KARDEX_MOVEMENT: 'Registró ajuste de stock en Kardex',
  KARDEX_EXPORTED_CSV: 'Exportó historial Kardex (CSV)',
  CATALOG_SUPPLY_CREATED: 'Agregó un insumo nuevo a bodega',
  CATALOG_SUPPLY_UPDATED: 'Actualizó datos de un insumo',
  CATALOG_PRODUCT_CREATED: 'Agregó una pieza 3D al catálogo',
  CATALOG_PRODUCT_UPDATED: 'Editó una pieza 3D del catálogo',
  CATALOG_PRODUCT_PUBLISH_TOGGLED: 'Cambió visibilidad de pieza en tienda',
  SUPPLIER_INVOICE_CONFIRMED: 'Confirmó factura de proveedor y sumó stock',
  SUPPLIER_INVOICE_DISCARDED: 'Descartó borrador de factura',
  POLYMER_RATE_UPDATED: 'Actualizó tarifa de polímero',
  WORKSHOP_SETTINGS_UPDATED: 'Actualizó configuración del taller',
  NOTIFICATION_SETTINGS_UPDATED: 'Cambió reglas de correos automáticos',
  WEEKLY_REPORT_TOGGLED: 'Cambió preferencia de resumen semanal',
  TEAM_MEMBER_INVITED: 'Invitó miembro al equipo',
  CAMPAIGN_CREATED: 'Creó nueva campaña web',
  CAMPAIGN_STATUS_UPDATED: 'Cambió estado de campaña',
  AI_COMMERCIAL_PAUSED: 'Pausó asistentes IA comerciales',
  AI_COMMERCIAL_RESUMED: 'Reactivó asistentes IA comerciales',
  SECURITY_ALERTS_TOGGLED: 'Cambió alertas de ataque de Dante',
  WEBHOOK_RETRY: 'Reintentó envío de correo/webhook',
  AUDIT_CSV_EXPORTED: 'Exportó bitácora de auditoría (CSV)',
  PRIVACY_DATA_EXPORTED: 'Descargó copia de datos personales (ARCO)',
  PRIVACY_ACCOUNT_ANONYMIZED: 'Anonimizó cuenta por solicitud ARCO',
  AUTH_REGISTER: 'Registró una cuenta nueva',
  AUTH_PASSWORD_CHANGED: 'Cambió su contraseña',
  PROFILE_UPDATED: 'Actualizó datos de su perfil',
  DANTE_BLOCKED: 'Bloqueo preventivo del escudo Dante',
};

const ENTITY_LABELS: Record<string, string> = {
  orders: 'Pedidos',
  payments: 'Pagos',
  quotes: 'Cotizaciones',
  quote_requests: 'Solicitudes',
  supplies: 'Insumos',
  products_3d: 'Piezas 3D',
  inventory_movements: 'Kardex',
  supplier_invoices: 'Facturas',
  campaigns: 'Campañas',
  workshop_settings: 'Configuración',
  team_invitations: 'Equipo',
  users: 'Cuentas',
  audit_logs: 'Auditoría',
  n8n_webhook_log: 'Correos n8n',
  account_deletion_requests: 'Privacidad ARCO',
};

function formatEventLabel(code?: string): string {
  if (!code) return 'Evento registrado';
  return EVENT_LABELS[code] || code.replace(/_/g, ' ').toLowerCase();
}

function formatEntityLabel(entity?: string): string {
  if (!entity) return 'Sistema';
  return ENTITY_LABELS[entity] || entity;
}

const RANGE_OPTIONS = [
  { value: '1d', label: 'Período: Hoy' },
  { value: '7d', label: 'Período: Últimos 7 días' },
  { value: '30d', label: 'Período: Últimos 30 días' },
  { value: '90d', label: 'Período: Últimos 90 días' },
];

export default function AdminAuditPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(user?.roles?.includes('admin'));

  const [tab, setTab] = useState<AuditTab>('all');
  const [range, setRange] = useState('30d');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<AuditEntryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailView, setDetailView] = useState<'diff' | 'json'>('diff');
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAuditLogs({ tab, range, q: search.trim() || undefined });
      setItems(res.items);
      if (res.items.length > 0 && !res.items.some((i) => i.id === selectedId)) {
        setSelectedId(res.items[0].id);
      } else if (res.items.length === 0) {
        setSelectedId(null);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar la bitácora de auditoría',
      });
    } finally {
      setLoading(false);
    }
  }, [tab, range, search, selectedId]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) || null,
    [items, selectedId]
  );

  const handleRetryWebhook = async (id: string) => {
    setRetryingId(id);
    setFeedback(null);
    try {
      const res = await retryAdminWebhook(id);
      setFeedback({
        type: res.deliveryState === 'SENT' ? 'ok' : 'err',
        text:
          res.deliveryState === 'SENT'
            ? `Webhook reenviado con éxito (HTTP ${res.httpStatus}).`
            : `El reintento falló (HTTP ${res.httpStatus || 0}). Verificá tu instancia de n8n.`,
      });
      await loadLogs();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos reenviar el webhook',
      });
    } finally {
      setRetryingId(null);
    }
  };

  const handleCopyId = async () => {
    if (!selected) return;
    await navigator.clipboard.writeText(selected.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  const handleDownloadJson = () => {
    if (!selected) return;
    const blob = new Blob([JSON.stringify(selected, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evidencia-${selected.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      {(
        [
          ['all', 'Historial total'],
          ['security', 'Seguridad y bloqueos'],
          ['webhooks', 'Correos y webhooks'],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => setTab(key)}
          className={`rounded-full px-3.5 py-1 font-semibold transition ${
            tab === key
              ? 'bg-[var(--accent)] text-white shadow-xs'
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
      <span className="badge-success inline-flex items-center gap-1">
        <ShieldCheck className="h-3.5 w-3.5" />
        Solo lectura · Registro inmutable
      </span>
      <a
        href={getAuditExportCsvUrl(range)}
        className="btn-ghost inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3.5 py-1.5 text-xs font-semibold"
      >
        <Download className="h-3.5 w-3.5" />
        Exportar CSV
      </a>
    </>
  );

  return (
    <AdminLayout title="Auditoría" headerCenter={headerCenter} headerRight={headerRight}>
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

      {/* Barra de filtros */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar usuario, pedido o evento..."
            className="input-matte w-full rounded-xl py-2 pl-8 pr-3 text-xs"
          />
        </div>
        <div className="flex items-center gap-2">
          <div className="w-52">
            <CustomSelect value={range} onChange={setRange} options={RANGE_OPTIONS} />
          </div>
          <button
            type="button"
            onClick={loadLogs}
            className="btn-ghost inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Split 2 columnas: Lista de eventos + Detalle Antes vs Después */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="matte-card rounded-2xl p-4 space-y-2">
          {loading && items.length === 0 ? (
            <div className="h-40 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
          ) : items.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-muted)]">
              No hay registros en este período o pestaña.
            </p>
          ) : (
            items.map((item) => {
              const isWebhook = tab === 'webhooks';
              const isFailedHook =
                isWebhook && item.deliveryState !== 'SENT';
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition ${
                    item.id === selected?.id
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/25'
                      : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/55 hover:border-[var(--accent)]/30'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--text-primary)]">
                        {isWebhook
                          ? `${item.workflowCode} · ${formatEventLabel(item.eventName)}`
                          : `${item.actorName || 'Sistema'} · ${formatEventLabel(item.eventCode)}`}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {isWebhook
                          ? `HTTP ${item.httpStatus ?? '—'} · Reintentos: ${item.retryCount ?? 0}`
                          : `${formatEntityLabel(item.entityType)} · Rol ${item.actorRole} · ${item.id}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isFailedHook && isAdmin && (
                        <button
                          type="button"
                          disabled={retryingId === item.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRetryWebhook(item.id);
                          }}
                          className="btn-accent rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {retryingId === item.id ? 'Reenviando...' : 'Reenviar →'}
                        </button>
                      )}
                      <span
                        className={
                          isFailedHook || item.eventCode === 'DANTE_BLOCKED'
                            ? 'badge-danger'
                            : 'badge-info'
                        }
                      >
                        {isWebhook ? item.deliveryState : formatEntityLabel(item.entityType)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <p className="pt-2 text-center text-[11px] text-[var(--text-muted)]">
            Ningún rol (ni Administrador) puede editar ni borrar registros históricos · Cumplimiento OWASP A09
          </p>
        </section>

        {/* Panel lateral de detalle */}
        <aside className="matte-card flex flex-col justify-between gap-4 rounded-2xl p-5">
          {selected ? (
            <>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-mono text-sm font-bold text-[var(--text-primary)]">
                    Detalle · {selected.id.slice(0, 14)}
                  </h2>
                  <div className="inline-flex rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setDetailView('diff')}
                      className={`rounded-full px-2.5 py-0.5 ${
                        detailView === 'diff'
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      Cambios
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailView('json')}
                      className={`rounded-full px-2.5 py-0.5 ${
                        detailView === 'json'
                          ? 'bg-[var(--accent)] text-white'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      JSON
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 text-xs">
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Quién / Origen</p>
                    <p className="font-semibold text-[var(--text-primary)]">
                      {selected.actorName || selected.workflowCode || 'Sistema'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Fecha y hora CR</p>
                    <p className="font-semibold text-[var(--text-primary)]">
                      {new Date(selected.createdAt).toLocaleString('es-CR')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">IP (protegida)</p>
                    <p className="font-mono font-semibold text-[var(--text-primary)]">
                      {selected.ipMasked || 'IP-protegida'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Integridad</p>
                    <p className="font-semibold text-[var(--status-ok)]">Sellado</p>
                  </div>
                </div>

                {detailView === 'diff' ? (
                  <div className="space-y-2 text-xs">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Comparación Antes vs Después
                    </p>
                    {selected.beforeData && (
                      <pre className="overflow-x-auto rounded-xl border border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 p-3 font-mono text-[11px] text-[var(--text-primary)]">
                        - {JSON.stringify(selected.beforeData, null, 2)}
                      </pre>
                    )}
                    <pre className="overflow-x-auto rounded-xl border border-[var(--status-ok)]/35 bg-[var(--status-ok)]/10 p-3 font-mono text-[11px] text-[var(--text-primary)]">
                      + {JSON.stringify(selected.afterData || selected.payloadMeta || {}, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <pre className="max-h-72 overflow-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 font-mono text-[11px] text-[var(--text-primary)]">
                    {JSON.stringify(selected, null, 2)}
                  </pre>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="btn-ghost flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--hairline)] py-2 text-xs font-semibold"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--status-ok)]" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" /> Copiar ID
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="btn-accent flex-1 rounded-xl py-2 text-xs font-semibold"
                >
                  Bajar evidencia JSON
                </button>
              </div>
            </>
          ) : (
            <p className="py-12 text-center text-xs text-[var(--text-muted)]">
              Seleccioná un evento de la bitácora para inspeccionar su detalle sellado.
            </p>
          )}
        </aside>
      </div>
    </AdminLayout>
  );
}
