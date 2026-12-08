import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Megaphone,
  Plus,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  createAdminCampaign,
  fetchAdminCampaigns,
  regenerateCampaignWithLucas,
  updateAdminCampaignStatus,
  type AdminCampaign,
  type AdminCampaignsResponse,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

type CampaignTab = 'active' | 'coupons' | 'ended';

const DESTINATION_OPTIONS = [
  { value: '/', label: 'Toda la tienda / Portada principal' },
  { value: '/tienda', label: 'Catálogo general (Piezas 3D y filamentos)' },
  { value: '/cotizar', label: 'Servicio de piezas a medida (Cotizador)' },
];

export default function AdminCampaignsPage() {
  const [tab, setTab] = useState<CampaignTab>('active');
  const [data, setData] = useState<AdminCampaignsResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal nueva campaña
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [destinationPath, setDestinationPath] = useState('/');
  const [objective, setObjective] = useState('Ventas en tienda web');
  const [budgetCrc, setBudgetCrc] = useState(25000);
  const [couponCode, setCouponCode] = useState('');
  const [discountPct, setDiscountPct] = useState(10);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminCampaigns(tab);
      setData(res);
      if (res.items.length > 0 && !res.items.some((c) => c.id === selectedId)) {
        setSelectedId(res.items[0].id);
      } else if (res.items.length === 0) {
        setSelectedId(null);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar las campañas',
      });
    } finally {
      setLoading(false);
    }
  }, [tab, selectedId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selected: AdminCampaign | null = useMemo(
    () => (data?.items || []).find((c) => c.id === selectedId) || null,
    [data, selectedId]
  );

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      setFeedback({ type: 'err', text: 'No pudimos copiar al portapapeles' });
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await createAdminCampaign({
        name: name.trim(),
        destinationPath,
        objective: objective.trim() || 'Ventas en tienda web',
        budgetCrc,
        couponCode: couponCode.trim() || null,
        discountPct: couponCode.trim() ? discountPct : 0,
      });
      setCreateOpen(false);
      setName('');
      setCouponCode('');
      setSelectedId(res.campaign.id);
      setFeedback({
        type: 'ok',
        text: `Campaña "${res.campaign.name}" creada con URL UTM y ficha lista para Meta Ads.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos crear la campaña',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateWithLucas = async () => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    try {
      await regenerateCampaignWithLucas(selected.id);
      setFeedback({
        type: 'ok',
        text: 'Lucas (AG-07) generó una nueva versión de anuncio lista para Meta Ads Manager.',
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lucas no pudo regenerar el anuncio',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async (c: AdminCampaign) => {
    const next = c.status === 'ACTIVA' ? 'FINALIZADA' : 'ACTIVA';
    setBusy(true);
    try {
      await updateAdminCampaignStatus(c.id, next);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos actualizar el estado',
      });
    } finally {
      setBusy(false);
    }
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      {(
        [
          ['active', 'Activas'],
          ['coupons', 'Cupones globales'],
          ['ended', 'Finalizadas'],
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
    <button
      type="button"
      onClick={() => setCreateOpen(true)}
      className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
    >
      <Plus className="h-3.5 w-3.5" />
      Nueva campaña web
    </button>
  );

  return (
    <AdminLayout title="Campañas y Meta Ads" headerCenter={headerCenter} headerRight={headerRight}>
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

      {/* 4 KPIs ROAS (Mockup 15) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="matte-card rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Invertido en Meta Ads</p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {formatCrc(data?.kpis.totalBudgetCrc ?? 0)}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Presupuesto registrado</p>
        </div>
        <div className="matte-card rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Visitas desde anuncios</p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {(data?.kpis.totalClicks ?? 0).toLocaleString('es-CR')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Atribución por enlace UTM</p>
        </div>
        <div className="matte-card rounded-2xl p-4">
          <p className="text-xs text-[var(--text-muted)]">Compras en el e-commerce</p>
          <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {data?.kpis.totalOrders ?? 0} pedidos
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Piezas 3D, filamentos y cotizaciones</p>
        </div>
        <div className="matte-card rounded-2xl border-[var(--status-ok)]/40 bg-[var(--status-ok)]/5 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--text-muted)]">Ventas generadas</span>
            <span className="font-bold text-[var(--status-ok)]">
              Retorno {data?.kpis.roas ?? 0}×
            </span>
          </div>
          <p className="mt-2 text-2xl font-bold text-[var(--status-ok)]">
            {formatCrc(data?.kpis.totalSalesCrc ?? 0)}
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Suma automática en carrito</p>
        </div>
      </section>

      {/* Split 2 columnas: Campañas + Ficha Meta Ads Manager (Lucas AG-07) */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_420px]">
        <section className="matte-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <Megaphone className="h-4 w-4 text-[var(--accent)]" />
              Campañas trayendo clientes a tu sitio web
            </h2>
            <span className="badge-success">Rastreo automático</span>
          </div>

          {loading && !data ? (
            <div className="h-32 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
          ) : (data?.items || []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--hairline)] p-8 text-center text-xs text-[var(--text-muted)]">
              Aún no tenés campañas aquí. Creá tu primera campaña web con enlace UTM y cupón opcional.
            </div>
          ) : (
            (data?.items || []).map((c) => (
              <div
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                className={`cursor-pointer rounded-xl border p-4 transition ${
                  c.id === selected?.id
                    ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/25'
                    : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/60 hover:border-[var(--accent)]/35'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[var(--text-primary)]">{c.name}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {c.objective} · Pauta: {formatCrc(c.budgetCrc)}
                    </p>
                    {c.couponCode && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        <Tag className="h-3 w-3" />
                        {c.couponCode} (−{c.discountPct} %) · {c.usesCount} usos
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-[var(--status-ok)]">
                      {formatCrc(c.attributedSalesCrc)}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {c.attributedOrdersCount} pedidos · {c.clicksCount} visitas
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleStatus(c);
                      }}
                      className="mt-2 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                    >
                      {c.status === 'ACTIVA' ? 'Finalizar' : 'Reactivar'}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </section>

        {/* Panel derecho: Ficha lista para pegar en Meta Ads Manager (AG-07 Lucas) */}
        <section className="matte-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Ficha lista para Meta Ads Manager
            </h2>
            <span className="badge-info">IG + Facebook</span>
          </div>

          {selected ? (
            <>
              {(
                [
                  ['url', '1. URL con rastreo UTM (pegala en Destino)', selected.metaKit.utmUrl],
                  ['primary', '2. Texto principal del anuncio (Lucas IA)', selected.metaKit.primaryText],
                  ['headline', '3. Título corto en negrita', selected.metaKit.headline],
                  ['desc', '4. Descripción + Botón recomendado', selected.metaKit.descriptionAndCta],
                ] as const
              ).map(([key, label, value]) => (
                <div
                  key={key}
                  className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                      {label}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(key, value)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      {copiedKey === key ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--status-ok)]" /> Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copiar
                        </>
                      )}
                    </button>
                  </div>
                  <p className="break-words text-xs leading-relaxed text-[var(--text-primary)]">
                    {value}
                  </p>
                </div>
              ))}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRegenerateWithLucas}
                  className="btn-ghost flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 py-2.5 text-xs font-semibold text-[var(--accent)]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {busy ? 'Redactando...' : 'Otra versión con Lucas'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      'all',
                      `URL: ${selected.metaKit.utmUrl}\n\nTexto principal:\n${selected.metaKit.primaryText}\n\nTítulo:\n${selected.metaKit.headline}\n\nDescripción:\n${selected.metaKit.descriptionAndCta}`
                    )
                  }
                  className="btn-accent flex-1 rounded-xl py-2.5 text-xs font-semibold"
                >
                  {copiedKey === 'all' ? 'Kit copiado' : 'Copiar todo el kit'}
                </button>
              </div>
            </>
          ) : (
            <p className="py-10 text-center text-xs text-[var(--text-muted)]">
              Seleccioná o creá una campaña para generar los 4 campos de Meta Ads con Lucas (AG-07).
            </p>
          )}
        </section>
      </div>

      {/* Modal crear campaña */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onSubmit={handleCreateCampaign}
            className="matte-card w-full max-w-md rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Nueva campaña web</h3>
              <button type="button" onClick={() => setCreateOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Nombre de la campaña *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej: Meta Ads · Repuestos 3D a medida"
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                ¿Qué vas a promocionar? *
              </label>
              <CustomSelect
                value={destinationPath}
                onChange={setDestinationPath}
                options={DESTINATION_OPTIONS}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Presupuesto Meta (₡)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={budgetCrc}
                  onChange={(e) => setBudgetCrc(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Objetivo</label>
                <input
                  type="text"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Cupón opcional
                </label>
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="Ej: BIENVENIDA10"
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Descuento (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button type="submit" disabled={busy} className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold">
                Crear campaña
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
