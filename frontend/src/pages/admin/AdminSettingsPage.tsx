import { Claims } from '../../components/LegalControls';
import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Mail,
  Save,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  fetchAdminSettings,
  inviteAdminTeamMember,
  updateAdminNotifications,
  updateAdminSettings,
  type AdminSettingsResponse,
  type AdminWorkshopSettings,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import { FDM_POLYMER_IDS, POLYMER_CATALOG } from '../../constants/polymers';
import CustomSelect from '../../components/ui/CustomSelect';
import { getInitials } from '../../utils/format';

type SettingsTab = 'general' | 'emails';

const ROLE_OPTIONS = [
  { value: 'taller', label: 'Operador de Taller (Sin acceso a finanzas)' },
  { value: 'admin', label: 'Administrador total (Finanzas y tarifas)' },
  { value: 'auditor', label: 'Auditor externo (Solo lectura en bitácora)' },
];

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  taller: 'Operador Taller',
  auditor: 'Auditor',
  cliente: 'Cliente',
};

export default function AdminSettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [data, setData] = useState<AdminSettingsResponse | null>(null);
  const [draft, setDraft] = useState<AdminWorkshopSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [confirmDisableSecAlerts, setConfirmDisableSecAlerts] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'taller' | 'admin' | 'auditor'>('taller');

  useEffect(() => {
    if (!confirmSaveOpen && !inviteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmSaveOpen(false);
        setInviteOpen(false);
        setModalError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmSaveOpen, inviteOpen]);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminSettings();
      setData(res);
      setDraft(res.settings);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar la configuración',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const openSaveConfirm = () => {
    if (!draft) return;
    const digits = String(draft.sinpePhone || '').replace(/\D/g, '');
    if (digits.length !== 8) {
      setFeedback({
        type: 'err',
        text: 'El número SINPE de Costa Rica debe tener exactamente 8 dígitos (ej: 88881234).',
      });
      return;
    }
    setModalError(null);
    setConfirmSaveOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!draft) return;
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      const cleanDraft = {
        ...draft,
        sinpePhone: String(draft.sinpePhone || '').replace(/\D/g, ''),
      };
      const res = await updateAdminSettings(cleanDraft);
      setData(res);
      setDraft(res.settings);
      setConfirmSaveOpen(false);
      setFeedback({
        type: 'ok',
        text: 'Configuración guardada y sellada en Auditoría. Las cotizaciones previas conservan su precio.',
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos guardar los cambios');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleNotification = async (
    key: 'notifyWeeklyReport' | 'notifySecurityAlerts' | 'notifyLowStock',
    confirmed = false
  ) => {
    if (!draft) return;
    if (key === 'notifySecurityAlerts' && draft.notifySecurityAlerts && !confirmed) {
      setConfirmDisableSecAlerts(true);
      return;
    }
    setConfirmDisableSecAlerts(false);
    setBusy(true);
    try {
      const res = await updateAdminNotifications({ [key]: !draft[key] });
      setData(res);
      setDraft(res.settings);
      setFeedback({ type: 'ok', text: 'Regla de correos automáticos actualizada.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos actualizar la regla',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await inviteAdminTeamMember(inviteEmail.trim(), inviteRole);
      setInviteOpen(false);
      setInviteEmail('');
      setFeedback({
        type: 'ok',
        text: res.invitation.assignedImmediately
          ? `Rol ${ROLE_LABELS[inviteRole] || inviteRole} asignado de inmediato a ${res.invitation.email}.`
          : `Invitación creada para ${res.invitation.email} (vigencia 48 h).`,
      });
      await loadSettings();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos enviar la invitación');
    } finally {
      setBusy(false);
    }
  };

  // Exactamente 2 pestañas reales según Spec Pantalla 17
  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => setTab('general')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'general'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        General del taller
      </button>
      <button
        type="button"
        onClick={() => setTab('emails')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'emails'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Correos automáticos
      </button>
    </div>
  );

  const headerRight = tab === 'general' && (
    <button
      type="button"
      disabled={busy || !draft}
      onClick={openSaveConfirm}
      className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
    >
      <Save className="h-3.5 w-3.5" />
      Guardar cambios
    </button>
  );

  const setPolyRate = (poly: string, value: number) => {
    if (!draft) return;
    setDraft({
      ...draft,
      polymerRatesCrc: {
        ...draft.polymerRatesCrc,
        [poly]: Math.max(1, value),
      },
    });
  };

  return (
    <AdminLayout title="Configuración" headerCenter={headerCenter} headerRight={headerRight}>
<details className="mb-4"><summary className="cursor-pointer font-bold py-3">Reclamos de clientes</summary><Claims admin /></details>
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

      {loading || !draft ? (
        <div className="matte-card h-72 animate-pulse rounded-2xl" />
      ) : tab === 'general' ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Izquierda: Tarifas base de impresión 3D y cotizador */}
          <section className="matte-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Tarifas base de impresión 3D y cotizador
              </h2>
              <span className="badge-info">Conecta con Cotizaciones</span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Hora impresora (₡/h)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.machineRateCrcHour}
                  onChange={(e) =>
                    setDraft({ ...draft, machineRateCrcHour: Number(e.target.value) || 0 })
                  }
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Margen sugerido (%)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.defaultMarginPct}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultMarginPct: Number(e.target.value) || 0 })
                  }
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Colchón merma (%)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.defaultWastePct}
                  onChange={(e) =>
                    setDraft({ ...draft, defaultWastePct: Number(e.target.value) || 0 })
                  }
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Vigencia cotizaciones (días)
                </label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={draft.quoteValidityDays}
                  onChange={(e) =>
                    setDraft({ ...draft, quoteValidityDays: Number(e.target.value) || 7 })
                  }
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Pedido mínimo a medida (₡)
                </label>
                <input
                  type="number"
                  min={0}
                  value={draft.minOrderCrc}
                  onChange={(e) =>
                    setDraft({ ...draft, minOrderCrc: Number(e.target.value) || 0 })
                  }
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--hairline)] pt-3">
              <p className="text-xs font-bold text-[var(--text-primary)]">
                Tarifa por gramo según material y subtipo (₡/g)
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {POLYMER_CATALOG.map((poly) => (
                  <div
                    key={poly.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <span className="block truncate text-xs font-bold text-[var(--text-primary)]">
                        {poly.id}
                      </span>
                      <span className="block truncate text-[10px] text-[var(--text-muted)]">
                        {poly.tagEs}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-xs text-[var(--text-muted)]">₡</span>
                      <input
                        type="number"
                        min={1}
                        value={draft.polymerRatesCrc[poly.id] ?? poly.defaultRateCrcG}
                        onChange={(e) => setPolyRate(poly.id, Number(e.target.value) || 1)}
                        className="input-matte w-16 rounded-lg px-2 py-1 text-right text-xs font-bold"
                      />
                      <span className="text-[11px] text-[var(--text-muted)]">/g</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Derecha: SINPE + Envíos CR + Equipo y Roles */}
          <div className="space-y-5">
            <section className="matte-card rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Cobros SINPE y logística en Costa Rica
              </h2>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Número SINPE oficial (8 dígitos) *
                  </label>
                  <input
                    type="text"
                    value={draft.sinpePhone}
                    onChange={(e) => setDraft({ ...draft, sinpePhone: e.target.value })}
                    className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Titular de la cuenta *
                  </label>
                  <input
                    type="text"
                    value={draft.sinpeHolder}
                    onChange={(e) => setDraft({ ...draft, sinpeHolder: e.target.value })}
                    className="input-matte w-full rounded-xl px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                  Retiro gratis en taller y horario
                </label>
                <input
                  type="text"
                  value={draft.workshopHours}
                  onChange={(e) => setDraft({ ...draft, workshopHours: e.target.value })}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Envío Correos CR (GAM) ₡
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.shippingGamCrc}
                    onChange={(e) =>
                      setDraft({ ...draft, shippingGamCrc: Number(e.target.value) || 0 })
                    }
                    className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Envío Correos CR (Fuera GAM) ₡
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.shippingOutsideGamCrc}
                    onChange={(e) =>
                      setDraft({ ...draft, shippingOutsideGamCrc: Number(e.target.value) || 0 })
                    }
                    className="input-matte w-full rounded-xl px-3 py-2 text-sm font-bold"
                  />
                </div>
              </div>
            </section>

            {/* Equipo y permisos por rol */}
            <section className="matte-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                  <Users className="h-4 w-4 text-[var(--accent)]" />
                  Equipo y permisos por rol
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setModalError(null);
                    setInviteOpen(true);
                  }}
                  className="btn-ghost inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-1 text-xs font-semibold"
                >
                  <UserPlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Invitar usuario
                </button>
              </div>

              <div className="space-y-2">
                {(data?.team || []).map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
                        {getInitials(member.fullName)}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[var(--text-primary)]">
                          {member.fullName}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {member.email}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {member.roles.map((r) => (
                        <span key={r} className="badge-info">
                          {ROLE_LABELS[r] || r}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {(data?.invitations || []).length > 0 && (
                <div className="border-t border-[var(--hairline)] pt-3 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Invitaciones pendientes ({data?.invitations.length})
                  </p>
                  {(data?.invitations || []).map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--hairline-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-[var(--text-primary)]">{inv.email}</p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Vence: {new Date(inv.expiresAt).toLocaleDateString('es-CR')}
                        </p>
                      </div>
                      <span className="badge-warn">{ROLE_LABELS[inv.roleCode] || inv.roleCode}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : (
        /* Pestaña 2: Correos automáticos del negocio */
        <section className="matte-card mx-auto max-w-2xl rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Correos automáticos del negocio
            </h2>
          </div>

          {(
            [
              [
                'notifyWeeklyReport',
                'Resumen diario y semanal al correo admin (07:00 CR)',
                'Envía la hoja de ruta diaria y el resumen financiero semanal de los lunes.',
              ],
              [
                'notifySecurityAlerts',
                'Alertas de ataque al correo (Dante)',
                'Notifica inmediatamente bloqueos de fuerza bruta, bots o archivos maliciosos.',
              ],
              [
                'notifyLowStock',
                'Aviso inmediato de filamento bajo mínimo',
                'Dispara alerta automática cuando una bobina cruza el mínimo configurado en Kardex.',
              ],
            ] as const
          ).map(([key, label, desc]) => (
            <div
              key={key}
              className="space-y-2.5 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-4"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold text-[var(--text-primary)]">{label}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{desc}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleToggleNotification(key, false)}
                  aria-label={`Cambiar ${label}`}
                  className={`h-5 w-9 shrink-0 rounded-full p-0.5 transition ${
                    draft[key] ? 'bg-[var(--accent)]' : 'bg-[var(--hairline-strong)]'
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                      draft[key] ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {key === 'notifySecurityAlerts' && confirmDisableSecAlerts && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-danger)]/45 bg-[var(--status-danger)]/10 p-2.5 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    ¿Seguro que querés desactivar las alertas de seguridad por correo?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDisableSecAlerts(false)}
                      className="btn-ghost rounded-lg px-2.5 py-1 text-xs"
                    >
                      Mantener
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleNotification('notifySecurityAlerts', true)}
                      className="rounded-lg bg-[var(--status-danger)] px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      Sí, desactivar
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Modal Confirmación Antes vs Después */}
      {confirmSaveOpen && data && draft && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Resumen antes de guardar cambios"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setConfirmSaveOpen(false)}
        >
          <div
            className="matte-card w-full max-w-md rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Resumen antes de guardar cambios
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Todo ajuste queda sellado en Auditoría OWASP A09 y solo aplica a cotizaciones nuevas.
            </p>
            {modalError && <div className="alert-danger text-xs">{modalError}</div>}
            {(() => {
              const cur = data.settings;
              const changes: Array<{ label: string; before: string; after: string }> = [];
              const addIfChanged = (label: string, a: string | number, b: string | number) => {
                if (String(a) !== String(b)) changes.push({ label, before: String(a), after: String(b) });
              };
              addIfChanged('Hora máquina', `₡${cur.machineRateCrcHour}`, `₡${draft.machineRateCrcHour}`);
              addIfChanged('Margen sugerido', `${cur.defaultMarginPct} %`, `${draft.defaultMarginPct} %`);
              addIfChanged('Colchón merma', `${cur.defaultWastePct} %`, `${draft.defaultWastePct} %`);
              addIfChanged('Vigencia cotizaciones', `${cur.quoteValidityDays} d`, `${draft.quoteValidityDays} d`);
              addIfChanged('Pedido mínimo', `₡${cur.minOrderCrc}`, `₡${draft.minOrderCrc}`);
              for (const poly of FDM_POLYMER_IDS) {
                addIfChanged(
                  `Tarifa ${poly}/g`,
                  `₡${cur.polymerRatesCrc[poly] ?? '—'}`,
                  `₡${draft.polymerRatesCrc[poly] ?? '—'}`
                );
              }
              addIfChanged('Teléfono SINPE', cur.sinpePhone, draft.sinpePhone);
              addIfChanged('Titular SINPE', cur.sinpeHolder, draft.sinpeHolder);
              addIfChanged('Horario taller', cur.workshopHours, draft.workshopHours);
              addIfChanged('Envío GAM', `₡${cur.shippingGamCrc}`, `₡${draft.shippingGamCrc}`);
              addIfChanged('Envío Fuera GAM', `₡${cur.shippingOutsideGamCrc}`, `₡${draft.shippingOutsideGamCrc}`);

              return (
                <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 text-xs">
                  {changes.length === 0 ? (
                    <p className="text-[var(--text-muted)]">
                      No detectamos modificaciones respecto a la configuración guardada actualmente.
                    </p>
                  ) : (
                    changes.map((c) => (
                      <div key={c.label} className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-secondary)]">{c.label}</span>
                        <strong className="text-right text-[var(--text-primary)]">
                          {c.before} → <span className="text-[var(--accent)]">{c.after}</span>
                        </strong>
                      </div>
                    ))
                  )}
                </div>
              );
            })()}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSaveOpen(false)}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmSave}
                className="btn-accent inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Confirmar ajuste
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Invitar usuario */}
      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invitar miembro al equipo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setInviteOpen(false)}
        >
          <form
            onSubmit={handleInvite}
            className="matte-card w-full max-w-md rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Invitar miembro al equipo
              </h3>
              <button type="button" onClick={() => setInviteOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && <div className="alert-danger text-xs">{modalError}</div>}
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Correo electrónico *
              </label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="ejemplo@correo.com"
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Rol *</label>
              <CustomSelect
                value={inviteRole}
                onChange={(v) => setInviteRole(v as 'taller' | 'admin' | 'auditor')}
                options={ROLE_OPTIONS}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Enviar invitación
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
