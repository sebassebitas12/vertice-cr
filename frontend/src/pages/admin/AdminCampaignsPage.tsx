import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Megaphone,
  Plus,
  RotateCcw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  campaignImageUrl,
  createAdminCampaign,
  draftAdminCampaignWithLucas,
  fetchAdminCampaigns,
  regenerateCampaignWithLucas,
  updateAdminCampaignStatus,
  type AdminCampaign,
  type AdminCampaignsResponse,
  type AiUsageInfo,
  type CampaignBrief,
  type CampaignCreativeStudio,
  type CampaignFormSnapshot,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CampaignStudio from '../../components/admin/CampaignStudio';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

type CampaignTab = 'active' | 'coupons' | 'ended';

const DESTINATION_OPTIONS = [
  { value: '/', label: 'Toda la tienda / Portada principal' },
  { value: '/tienda', label: 'Catálogo general (Piezas 3D y filamentos)' },
  { value: '/cotizar', label: 'Servicio de piezas a medida (Cotizador)' },
];

const OBJECTIVE_OPTIONS = [
  { value: 'Ventas en tienda web', label: 'Ventas en tienda web' },
  { value: 'Cotizaciones a medida', label: 'Cotizaciones a medida' },
  { value: 'Promoción de temporada', label: 'Promoción de temporada' },
  { value: 'Reconocimiento de marca', label: 'Reconocimiento de marca' },
];

const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  ACTIVA: 'Activa',
  PAUSADA: 'Pausada',
  BORRADOR: 'Borrador',
  FINALIZADA: 'Finalizada',
};

export default function AdminCampaignsPage() {
  const [tab, setTab] = useState<CampaignTab>('active');
  const [data, setData] = useState<AdminCampaignsResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [studioOpen, setStudioOpen] = useState(false);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmEndId, setConfirmEndId] = useState<string | null>(null);

  // Modal nueva campaña
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [destinationPath, setDestinationPath] = useState('/');
  const [objective, setObjective] = useState('Ventas en tienda web');
  const [budgetCrc, setBudgetCrc] = useState(25000);
  const [couponCode, setCouponCode] = useState('');
  const [discountPct, setDiscountPct] = useState(10);
  const [maxUses, setMaxUses] = useState('');
  const [lucasInput, setLucasInput] = useState('');
  const [lucasBusy, setLucasBusy] = useState(false);
  const [lucasReply, setLucasReply] = useState<string | null>(null);
  const [lucasChanges, setLucasChanges] = useState<Array<{ field: string; label: string; value: string }>>([]);
  const [lucasUsage, setLucasUsage] = useState<AiUsageInfo | null>(null);
  const [lucasPrevForm, setLucasPrevForm] = useState<CampaignFormSnapshot | null>(null);
  const [campaignFlash, setCampaignFlash] = useState<Record<string, boolean>>({});

  const closeCreateModal = useCallback(() => {
    setCreateOpen(false);
    setModalError(null);
    setName('');
    setDestinationPath('/');
    setObjective('Ventas en tienda web');
    setBudgetCrc(25000);
    setCouponCode('');
    setDiscountPct(10);
    setMaxUses('');
    setLucasInput('');
    setLucasReply(null);
    setLucasChanges([]);
    setLucasUsage(null);
    setLucasPrevForm(null);
    setCampaignFlash({});
  }, []);

  const buildCampaignSnapshot = (): CampaignFormSnapshot => ({
    name,
    destinationPath,
    objective,
    budgetCrc,
    couponCode: couponCode.trim() || null,
    discountPct,
    maxUses: maxUses.trim() !== '' && Number(maxUses) >= 1 ? Math.round(Number(maxUses)) : null,
  });

  const handleUndoLucasDraft = () => {
    if (!lucasPrevForm) return;
    setName(lucasPrevForm.name);
    setDestinationPath(lucasPrevForm.destinationPath);
    setObjective(lucasPrevForm.objective);
    setBudgetCrc(lucasPrevForm.budgetCrc);
    setCouponCode(lucasPrevForm.couponCode || '');
    setDiscountPct(lucasPrevForm.discountPct);
    setMaxUses(lucasPrevForm.maxUses === null ? '' : String(lucasPrevForm.maxUses));
    setLucasPrevForm(null);
    setLucasChanges([]);
    setLucasReply('Se restauraron los valores anteriores de la campaña.');
    setCampaignFlash({});
  };

  const handleAskLucasDraft = async (overrideMessage?: string) => {
    const msg = (overrideMessage ?? lucasInput).trim();
    if (msg.length < 2 || lucasBusy) return;
    setLucasBusy(true);
    setModalError(null);
    if (!overrideMessage) setLucasInput('');
    try {
      const prev = buildCampaignSnapshot();
      const res = await draftAdminCampaignWithLucas({
        message: msg,
        currentForm: prev,
      });
      setLucasReply(res.reply);
      setLucasChanges(res.appliedChanges || []);
      setLucasUsage(res.aiUsage || null);
      const p = res.patch || {};
      const keys = Object.keys(p);
      if (keys.length > 0) {
        setLucasPrevForm(prev);
        if (p.name !== undefined) setName(p.name);
        if (p.destinationPath !== undefined) setDestinationPath(p.destinationPath);
        if (p.objective !== undefined) setObjective(p.objective);
        if (p.budgetCrc !== undefined) setBudgetCrc(p.budgetCrc);
        if (p.couponCode !== undefined) setCouponCode(p.couponCode || '');
        if (p.discountPct !== undefined) setDiscountPct(p.discountPct);
        if (p.maxUses !== undefined) setMaxUses(p.maxUses === null ? '' : String(p.maxUses));
        const flash: Record<string, boolean> = {};
        for (const k of keys) flash[k] = true;
        setCampaignFlash(flash);
        window.setTimeout(() => setCampaignFlash({}), 3000);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Lucas no pudo armar la campaña en este momento.');
    } finally {
      setLucasBusy(false);
    }
  };

  const cRing = (key: string) =>
    campaignFlash[key] ? 'ring-2 ring-[var(--accent)]/80 border-[var(--accent)]' : '';

  useEffect(() => {
    if (!createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCreateModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createOpen, closeCreateModal]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAdminCampaigns(tab);
      setData(res);
      setLoadFailed(false);
      setSelectedId((prev) => {
        if (res.items.length === 0) return null;
        if (prev && res.items.some((c) => c.id === prev)) return prev;
        return res.items[0].id;
      });
    } catch (err) {
      setLoadFailed(true);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar las campañas',
      });
    } finally {
      setLoading(false);
    }
  }, [tab]);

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
    if (name.trim().length < 2) {
      setModalError('Escribí un nombre de campaña de al menos 2 caracteres.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      const parsedMaxUses =
        maxUses.trim() !== '' && Number(maxUses) >= 1 ? Math.round(Number(maxUses)) : null;
      const res = await createAdminCampaign({
        name: name.trim(),
        destinationPath,
        objective: objective.trim() || 'Ventas en tienda web',
        budgetCrc,
        couponCode: couponCode.trim() || null,
        discountPct: couponCode.trim() ? discountPct : 0,
        maxUses: couponCode.trim() ? parsedMaxUses : null,
      });
      closeCreateModal();
      setSelectedId(res.campaign.id);
      setStudioOpen(true);
      setFeedback({
        type: 'ok',
        text: `Campaña "${res.campaign.name}" creada con URL UTM y ficha lista para Meta Ads.`,
      });
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos crear la campaña');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateWithLucas = async (brief: CampaignBrief) => {
    if (!selected) return;
    setWriting(true);
    setFeedback(null);
    try {
      const result = await regenerateCampaignWithLucas(selected.id, brief);
      setData((previous) => previous && ({
        ...previous,
        items: previous.items.map((campaign) => campaign.id === selected.id
          ? {
              ...campaign,
              metaKit: result.campaign.metaKit,
              aiUsage: result.aiUsage,
              creativeStudio: result.campaign.creativeStudio,
              tokensUsed: result.campaign.tokensUsed,
              costUsd: result.campaign.costUsd,
            }
          : campaign),
      }));
      setFeedback({
        type: 'ok',
        text: result.aiUsage.model ? 'Lucas actualizó el texto. Revisalo en la vista previa.' : 'El texto base está listo. Lucas no generó una versión con IA.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Lucas no pudo regenerar el anuncio',
      });
    } finally {
      setWriting(false);
    }
  };

  const updateStudio = (campaignId: string, creativeStudio: CampaignCreativeStudio) => {
    setData((previous) => previous && ({
      ...previous,
      items: previous.items.map((campaign) => campaign.id === campaignId ? { ...campaign, creativeStudio } : campaign),
    }));
  };

  const handleStatusChange = async (
    c: AdminCampaign,
    next: 'ACTIVA' | 'PAUSADA' | 'FINALIZADA'
  ) => {
    setConfirmEndId(null);
    setBusy(true);
    setFeedback(null);
    try {
      await updateAdminCampaignStatus(c.id, next);
      setFeedback({
        type: 'ok',
        text: `Campaña "${c.name}" actualizada a ${CAMPAIGN_STATUS_LABELS[next] || next}.`,
      });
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
          className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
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
      onClick={() => {
        setModalError(null);
        setCreateOpen(true);
      }}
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

      {loadFailed && !data && (
        <div className="matte-card rounded-xl p-4">
          <p className="mb-3 text-sm">No pudimos cargar las campañas ni sus cifras.</p>
          <button type="button" onClick={() => void loadData()} disabled={loading} className="btn-ghost rounded-lg px-3 py-2 text-sm font-semibold">Reintentar</button>
        </div>
      )}
      {(!loadFailed || data) && <>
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
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(240px,.65fr)_minmax(0,1.35fr)]">
        <section className={`matte-card min-w-0 space-y-3 rounded-2xl p-4 sm:p-5 ${studioOpen && selected ? 'hidden lg:block' : ''}`}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
              <Megaphone className="h-4 w-4 text-[var(--accent)]" />
              Tus campañas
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
                role="button"
                tabIndex={0}
                onClick={() => { setSelectedId(c.id); setStudioOpen(true); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(c.id);
                    setStudioOpen(true);
                  }
                }}
                className={`cursor-pointer rounded-xl border p-4 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  c.id === selected?.id
                    ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/25'
                    : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/60 hover:border-[var(--accent)]/35'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.creativeStudio.selectedId && (
                        <img src={campaignImageUrl(c.id, c.creativeStudio.selectedId)} alt="" loading="lazy" className="h-11 w-11 rounded-lg object-cover" />
                      )}
                      <p className="min-w-0 break-words text-sm font-bold text-[var(--text-primary)]">{c.name}</p>
                      <span
                        className={
                          c.status === 'ACTIVA'
                            ? 'badge-success'
                            : c.status === 'FINALIZADA'
                            ? 'badge-danger'
                            : 'badge-warn'
                        }
                      >
                        {CAMPAIGN_STATUS_LABELS[c.status] || c.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {c.objective} · Pauta: {formatCrc(c.budgetCrc)}
                    </p>
                    {c.couponCode && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                        <Tag className="h-3 w-3" />
                        {c.couponCode} (−{c.discountPct} %) · {c.usesCount}
                        {c.maxUses ? `/${c.maxUses}` : ''} usos
                      </span>
                    )}
                  </div>
                  <div className="text-right" onClick={(e) => e.stopPropagation()}>
                    <p className="text-sm font-bold text-[var(--status-ok)]">
                      {formatCrc(c.attributedSalesCrc)}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {c.attributedOrdersCount} pedidos · {c.clicksCount} visitas
                    </p>
                    {confirmEndId === c.id ? (
                      <div className="mt-2 flex items-center justify-end gap-1.5 text-[11px]">
                        <span className="text-[var(--text-secondary)]">¿Finalizar?</span>
                        <button
                          type="button"
                          onClick={() => setConfirmEndId(null)}
                          className="btn-ghost rounded px-2 py-0.5"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatusChange(c, 'FINALIZADA')}
                          className="rounded bg-[var(--status-danger)] px-2 py-0.5 font-semibold text-white"
                        >
                          Sí
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2 flex items-center justify-end gap-3">
                        {c.status === 'ACTIVA' ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleStatusChange(c, 'PAUSADA')}
                              className="text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                            >
                              Pausar
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmEndId(c.id)}
                              className="text-[11px] font-semibold text-[var(--status-danger)] hover:underline"
                            >
                              Finalizar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleStatusChange(c, 'ACTIVA')}
                            className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
                          >
                            Reactivar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </section>

        <div className={studioOpen ? 'min-w-0 space-y-4' : 'hidden min-w-0 space-y-4 lg:block'}>
          {selected && (
            <>
              <button type="button" onClick={() => setStudioOpen(false)} className="btn-ghost inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm lg:hidden">
                <ArrowLeft className="h-4 w-4" /> Volver a campañas
              </button>
              <CampaignStudio
                key={selected.id}
                campaign={selected}
                imageGenerationEnabled={Boolean(data?.imageGenerationEnabled)}
                writing={writing}
                onWrite={handleRegenerateWithLucas}
                onStudioChange={(studio) => updateStudio(selected.id, studio)}
              />
            </>
          )}
        <details className="matte-card min-w-0 space-y-4 rounded-2xl p-4 sm:p-5">
          <summary className="cursor-pointer text-sm font-bold">Campos para copiar en Meta Ads</summary>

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
                  {key === 'url' ? (
                    <p className="break-words text-xs leading-relaxed text-[var(--text-primary)]">
                      {value}
                    </p>
                  ) : (
                    <AiMarkdownText
                      content={value}
                      className="break-words text-xs leading-relaxed text-[var(--text-primary)]"
                    />
                  )}
                </div>
              ))}

              <div className="flex flex-wrap gap-2 pt-1">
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
        </details>
        </div>
      </div>

      {/* Modal crear campaña */}
      </>}

      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nueva campaña web"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={closeCreateModal}
        >
          <form
            onSubmit={handleCreateCampaign}
            className="matte-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Nueva campaña web</h3>
              <button type="button" onClick={closeCreateModal}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && <div className="alert-danger text-xs">{modalError}</div>}

            {/* Bot Lucas (AG-07) — rellena todas las casillas del modal */}
            <div className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)]/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Lucas IA · Armar campaña desde tu idea
                </span>
                {lucasPrevForm && (
                  <button
                    type="button"
                    onClick={handleUndoLucasDraft}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Deshacer
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  ['Promo 15 % tienda', 'Armá una campaña de ventas en tienda con 15 % de descuento, cupón TIENDA15, tope de 30 usos y presupuesto 25 mil.'],
                  ['Piezas a medida', 'Armá una campaña para cotizaciones 3D a medida sin cupón y presupuesto 30 mil.'],
                ].map(([label, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={lucasBusy}
                    onClick={() => handleAskLucasDraft(prompt)}
                    className="rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]/60 hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={600}
                  disabled={lucasBusy}
                  value={lucasInput}
                  onChange={(e) => setLucasInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAskLucasDraft();
                    }
                  }}
                  placeholder="Ej: Promo Día del Padre en organizadores, 15%, cupón PAPA15, 40 usos"
                  aria-label="Instrucción para Lucas IA"
                  className="input-matte min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={lucasBusy || lucasInput.trim().length < 2}
                  onClick={() => handleAskLucasDraft()}
                  className="btn-accent shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  {lucasBusy ? 'Armando…' : 'Aplicar'}
                </button>
              </div>
              {lucasReply && (
                <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)]/70 p-2 text-[11px] text-[var(--text-secondary)] space-y-1.5">
                  <AiMarkdownText content={lucasReply} />
                  {lucasChanges.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {lucasChanges.map((ch) => (
                        <span
                          key={`${ch.field}-${ch.value}`}
                          className="inline-flex items-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]"
                        >
                          {ch.label}: {ch.value}
                        </span>
                      ))}
                    </div>
                  )}
                  {lucasUsage && <AiUsageBadge usage={lucasUsage} />}
                </div>
              )}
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
                className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${cRing('name')}`}
              />
            </div>
            <div className={`rounded-xl ${cRing('destinationPath')}`}>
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
                  className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${cRing('budgetCrc')}`}
                />
              </div>
              <div className={`rounded-xl ${cRing('objective')}`}>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Objetivo</label>
                <CustomSelect
                  value={objective}
                  onChange={setObjective}
                  options={OBJECTIVE_OPTIONS}
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Cupón opcional
                </label>
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="BIENVENIDA10"
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-xs font-mono ${cRing('couponCode')}`}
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
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-xs ${cRing('discountPct')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Tope usos
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  placeholder="Sin límite"
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-xs ${cRing('maxUses')}`}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeCreateModal}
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
