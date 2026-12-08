import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileBox,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  createAdminQuoteNewVersion,
  estimateAdminQuoteWithAi,
  fetchAdminQuotes,
  fetchAdminSupplies,
  getAdminQuoteAttachmentUrl,
  QUOTE_REJECTION_REASONS,
  refreshAdminExchangeRate,
  rejectAdminQuote,
  saveAdminQuoteDraft,
  sendAdminQuote,
  type AdminQuoteRequest,
  type AdminSupply,
  type QuoteAiEstimateResponse,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

const QuoteModelPreview = lazy(() => import('../../components/three/QuoteModelPreview'));

type QuoteTab = 'pending' | 'sent' | 'accepted' | 'all';
type PolymerKey = 'PLA+' | 'PETG' | 'ASA' | 'TPU' | 'ABS';

const POLYMER_OPTIONS: Array<{ key: PolymerKey; rate: number; dotClass: string }> = [
  { key: 'PLA+', rate: 14, dotClass: 'bg-emerald-400' },
  { key: 'PETG', rate: 18, dotClass: 'bg-sky-400' },
  { key: 'ASA', rate: 24, dotClass: 'bg-amber-400' },
  { key: 'TPU', rate: 28, dotClass: 'bg-violet-400' },
];

const QUOTE_STATUS_LABELS: Record<string, string> = {
  RECIBIDA: 'Recibida',
  EN_REVISION: 'En revisión',
  COTIZADA: 'Cotizada',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
  CANCELADA: 'Cancelada',
};

function quoteStatusClass(status: string): string {
  switch (status) {
    case 'APROBADA':
      return 'badge-success';
    case 'COTIZADA':
      return 'badge-info';
    case 'RECIBIDA':
    case 'EN_REVISION':
      return 'badge-warn';
    default:
      return 'badge-danger';
  }
}

function ceilTo100(n: number): number {
  return Math.ceil(n / 100) * 100;
}

export default function AdminQuotesPage() {
  const [tab, setTab] = useState<QuoteTab>('pending');
  const [search, setSearch] = useState('');
  const [quotes, setQuotes] = useState<AdminQuoteRequest[]>([]);
  const [supplies, setSupplies] = useState<AdminSupply[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [polymer, setPolymer] = useState<PolymerKey>('PETG');
  const [supplyId, setSupplyId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [weightGrams, setWeightGrams] = useState<number>(58);
  const [printHours, setPrintHours] = useState<number>(2.4);
  const [wastePct, setWastePct] = useState<number>(8);
  const [cadFixedCrc, setCadFixedCrc] = useState<number>(0);
  const [marginPct, setMarginPct] = useState<number>(55);
  const [validityDays, setValidityDays] = useState<number>(7);
  const [manualTotalInput, setManualTotalInput] = useState<string>('');
  const [clientNote, setClientNote] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState<number>(512);

  const [aiEstimate, setAiEstimate] = useState<QuoteAiEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const [rejectReason, setRejectReason] = useState<string>(QUOTE_REJECTION_REASONS[0]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, sRes] = await Promise.all([
        fetchAdminQuotes({ tab, q: search.trim() || undefined }),
        fetchAdminSupplies(),
      ]);
      setQuotes(qRes.items);
      setSupplies(sRes.items.filter((s) => s.supplyType === 'FILAMENTO' && s.isActive));
      if (qRes.items.length > 0 && !qRes.items.some((q) => q.id === selectedId)) {
        setSelectedId(qRes.items[0].id);
      } else if (qRes.items.length === 0) {
        setSelectedId(null);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar las cotizaciones',
      });
    } finally {
      setLoading(false);
    }
  }, [tab, search, selectedId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selected = useMemo(
    () => quotes.find((q) => q.id === selectedId) || null,
    [quotes, selectedId]
  );

  // Hidratar calculadora al cambiar de solicitud
  useEffect(() => {
    if (!selected) return;
    setAiEstimate(null);
    setShowReject(false);

    const latest = selected.latestQuote;
    const params = (latest?.calcParams || {}) as Record<string, unknown>;
    const rawPoly = String(params.polymer || selected.desiredPolymer || 'PETG').toUpperCase();
    const validPoly: PolymerKey =
      rawPoly === 'PLA+' || rawPoly === 'PETG' || rawPoly === 'ASA' || rawPoly === 'TPU' || rawPoly === 'ABS'
        ? (rawPoly as PolymerKey)
        : 'PETG';

    setPolymer(validPoly);
    setQuantity(Number(latest?.quantity || selected.quantity || 1));
    setWeightGrams(Number(params.weightGrams || 55));
    setPrintHours(Number(params.printHours || 2.2));
    setWastePct(Number(params.wastePct ?? 8));
    setCadFixedCrc(Number(params.cadFixedCrc ?? (selected.attachments.some((a) => a.fileKind === 'MODEL_3D') ? 0 : 4500)));
    setMarginPct(Number(params.marginPct ?? 55));
    setValidityDays(Number(params.validityDays ?? 7));
    setManualTotalInput(
      params.manualTotalCrc && Number(params.manualTotalCrc) >= 500
        ? String(Math.round(Number(params.manualTotalCrc)))
        : ''
    );
    setClientNote(latest?.clientNote || '');
    if (latest?.rateUsed && latest.rateUsed > 300) {
      setExchangeRate(latest.rateUsed);
    }

    if (latest?.supplyId) {
      setSupplyId(latest.supplyId);
    } else {
      const matching = supplies.find(
        (s) => String(s.polymer || '').toUpperCase() === validPoly && s.stockQty > 0
      );
      setSupplyId(matching?.id || supplies[0]?.id || '');
    }
  }, [selected, supplies]);

  // Fórmula contable exacta (alineada al colón con backend/src/services/quoteFormula.js)
  const polyRate =
    POLYMER_OPTIONS.find((p) => p.key === polymer)?.rate ?? (polymer === 'ABS' ? 22 : 18);
  const machineRate = 1150;

  const calc = useMemo(() => {
    const qty = Math.max(1, Math.min(999, quantity || 1));
    const matUnit = weightGrams * (1 + wastePct / 100) * polyRate;
    const machUnit = printHours * machineRate;
    const variableLot = Math.round((matUnit + machUnit) * qty);
    const realCost = variableLot + cadFixedCrc;
    const targetSubtotal = realCost * (1 + marginPct / 100);
    const autoTotal = ceilTo100(targetSubtotal * 1.13);
    const manualNum = Number(manualTotalInput);
    const hasManual =
      manualTotalInput.trim() !== '' && Number.isFinite(manualNum) && manualNum >= 500;
    const totalClient = hasManual ? Math.round(manualNum) : autoTotal;
    const taxableBase = Math.round(totalClient / 1.13);
    const taxIva = totalClient - taxableBase;
    const netProfit = taxableBase - realCost;
    const refUsd = Math.round((totalClient / exchangeRate) * 100) / 100;
    const realMarginPct = realCost > 0 ? Math.round((netProfit / realCost) * 100) : 0;

    return {
      variableLot,
      realCost,
      taxIva,
      netProfit,
      totalClient,
      autoTotal,
      hasManual,
      refUsd,
      realMarginPct,
    };
  }, [polyRate, quantity, weightGrams, wastePct, printHours, cadFixedCrc, marginPct, exchangeRate, manualTotalInput]);

  const handleEstimateWithAi = async () => {
    if (!selected) return;
    setEstimating(true);
    setFeedback(null);
    try {
      const res = await estimateAdminQuoteWithAi(selected.id);
      setAiEstimate(res);
      const s = res.suggestion;
      setPolymer(s.suggestedPolymer);
      setWeightGrams(s.weightGrams);
      setPrintHours(s.printHours);
      setWastePct(s.wastePct);
      setCadFixedCrc(s.cadFixedCrc);
      setMarginPct(s.marginPct);
      setValidityDays(s.validityDays);
      if (s.suggestedSupplyId) setSupplyId(s.suggestedSupplyId);
      if (s.clientNoteDraft && !clientNote.trim()) setClientNote(s.clientNoteDraft);
      setFeedback({
        type: 'ok',
        text: 'Estimación de Tomás (AG-03) cargada en la calculadora. Revisá los números antes de enviar.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos ejecutar la estimación asistida',
      });
    } finally {
      setEstimating(false);
    }
  };

  const buildPayload = () => {
    const manualNum = Number(manualTotalInput);
    const manualTotalCrc =
      manualTotalInput.trim() !== '' && Number.isFinite(manualNum) && manualNum >= 500
        ? Math.round(manualNum)
        : null;
    return {
      polymer,
      supplyId: supplyId || null,
      quantity,
      weightGrams,
      polymerRateCrcG: polyRate,
      wastePct,
      printHours,
      machineRateCrcHour: machineRate,
      cadFixedCrc,
      marginPct,
      validityDays,
      manualTotalCrc,
      clientNote: clientNote.trim() || undefined,
    };
  };

  const handleSaveDraft = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await saveAdminQuoteDraft(selected.id, buildPayload());
      setFeedback({
        type: 'ok',
        text: `Borrador guardado para ${selected.code} por ${formatCrc(res.quote.totalCrc)}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos guardar el borrador',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendQuote = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await sendAdminQuote(selected.id, buildPayload());
      setFeedback({
        type: 'ok',
        text: `Cotización ${selected.code} enviada al cliente por ${formatCrc(res.quote.totalCrc)}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos enviar la cotización',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleNewVersion = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      await createAdminQuoteNewVersion(selected.id);
      setFeedback({ type: 'ok', text: `Nueva versión creada para ${selected.code}.` });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos crear la nueva versión',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRejectQuote = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      await rejectAdminQuote(selected.id, rejectReason);
      setShowReject(false);
      setFeedback({
        type: 'ok',
        text: `Solicitud ${selected.code} rechazada con motivo claro. Se liberó el cupo del cliente.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos rechazar la solicitud',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshRate = async () => {
    try {
      const res = await refreshAdminExchangeRate();
      if (res.sellRate) {
        setExchangeRate(res.sellRate);
        setFeedback({
          type: 'ok',
          text: `Tasa Hacienda CR actualizada: ₡${res.sellRate.toFixed(2)} (${res.source}).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos consultar Hacienda CR',
      });
    }
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      {(
        [
          ['pending', 'Pendientes'],
          ['sent', 'Enviadas'],
          ['accepted', 'Aceptadas'],
          ['all', 'Todas'],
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
      onClick={loadData}
      className="btn-ghost inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
      Actualizar cola
    </button>
  );

  const supplyOptions = useMemo(
    () =>
      supplies.map((s) => ({
        value: s.id,
        label: `${s.name} — ${s.stockQty} en stock (${s.polymer || 'Filamento'})`,
      })),
    [supplies]
  );

  return (
    <AdminLayout title="Cotizaciones" headerCenter={headerCenter} headerRight={headerRight}>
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

      {/* Mesa de trabajo 3 columnas (Mockup 11) */}
      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)_390px]">
        {/* Columna 1: Cola de solicitudes */}
        <section className="matte-card flex flex-col rounded-2xl p-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar COT-... o cliente..."
              className="input-matte w-full rounded-xl py-2 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="mt-3 max-h-[68vh] space-y-2 overflow-y-auto pr-0.5">
            {loading && quotes.length === 0 ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
                ))}
              </div>
            ) : quotes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--hairline)] px-3 py-8 text-center text-xs text-[var(--text-muted)]">
                No hay solicitudes en esta pestaña.
              </div>
            ) : (
              quotes.map((q) => {
                const isSelected = q.id === selected?.id;
                const photoCount = q.attachments.filter(
                  (a) => a.fileKind === 'PHOTO' || a.fileKind === 'IMAGE' || /^image\//i.test(a.mimeType)
                ).length;
                const has3d = q.attachments.some((a) => a.fileKind === 'MODEL_3D');
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setSelectedId(q.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/30'
                        : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/60 hover:border-[var(--accent)]/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[var(--accent)]">{q.code}</span>
                      <span className="text-[var(--text-muted)]">×{q.quantity || 1}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs font-semibold text-[var(--text-primary)]">
                      {q.description}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                      {q.customer?.fullName || 'Cliente'} · {photoCount} foto(s)
                      {has3d ? ' · Archivo 3D' : ''}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className={quoteStatusClass(q.status)}>
                        {QUOTE_STATUS_LABELS[q.status] || q.status}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {q.latestQuote ? `v${q.latestQuote.versionNum}` : 'Sin cotizar'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Columna 2: Referencia y contexto del cliente */}
        {selected ? (
          <section className="matte-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-mono text-base font-bold text-[var(--text-primary)]">
                    {selected.code}
                  </h2>
                  {selected.latestQuote && (
                    <span className="rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      v{selected.latestQuote.versionNum} · {selected.latestQuote.status}
                    </span>
                  )}
                  <span className={quoteStatusClass(selected.status)}>
                    {QUOTE_STATUS_LABELS[selected.status] || selected.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Cliente: <strong className="text-[var(--text-primary)]">{selected.customer?.fullName}</strong>{' '}
                  ({selected.customer?.email})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowReject((v) => !v)}
                  className="btn-ghost inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Rechazar
                </button>
                <button
                  type="button"
                  disabled={estimating}
                  onClick={handleEstimateWithAi}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${estimating ? 'animate-spin' : ''}`} />
                  {estimating ? 'Calculando...' : 'Estimar con IA'}
                </button>
              </div>
            </div>

            {showReject && (
              <div className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/5 p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Rechazar solicitud con motivo claro al cliente
                </p>
                <CustomSelect
                  value={rejectReason}
                  onChange={setRejectReason}
                  options={QUOTE_REJECTION_REASONS.map((r) => ({ value: r, label: r }))}
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReject(false)}
                    className="btn-ghost rounded-lg px-3 py-1.5 text-xs"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleRejectQuote}
                    className="rounded-lg bg-[var(--status-danger)] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Confirmar rechazo
                  </button>
                </div>
              </div>
            )}

            {/* Adjuntos (fotos y modelos 3D) */}
            <div>
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Referencia y adjuntos ({selected.attachments.length})
              </p>
              {selected.attachments.length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-[var(--hairline)] p-4 text-xs text-[var(--text-muted)]">
                  El cliente no adjuntó archivos en esta solicitud.
                </p>
              ) : (
                <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                  {selected.attachments.map((att) => {
                    const url = getAdminQuoteAttachmentUrl(selected.id, att.id);
                    const isImage =
                      att.fileKind === 'PHOTO' ||
                      att.fileKind === 'IMAGE' ||
                      /^image\//i.test(att.mimeType);
                    const meta = att.parsedMeta || {};
                    const vol = Number(meta.volumeCm3 || 0);
                    return (
                      <div
                        key={att.id}
                        className={`overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] ${
                          isImage ? '' : 'sm:col-span-2'
                        }`}
                      >
                        {isImage ? (
                          <img
                            src={url}
                            alt={att.originalFilename}
                            className="h-36 w-full object-cover"
                          />
                        ) : (
                          <div className="p-2.5">
                            <Suspense
                              fallback={
                                <div className="flex h-44 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-muted)]">
                                  Cargando visor 3D...
                                </div>
                              }
                            >
                              <QuoteModelPreview
                                fileUrl={url}
                                fileName={att.originalFilename}
                                fileSize={att.sizeBytes}
                                compact
                              />
                            </Suspense>
                            {vol > 0 && (
                              <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                                Volumen calculado en servidor: <strong>{vol.toFixed(1)} cm³</strong>
                              </p>
                            )}
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-[var(--text-secondary)]">
                            {isImage ? (
                              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <FileBox className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span className="truncate">{att.originalFilename}</span>
                          </span>
                          <a
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Abrir
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Descripción enviada por el cliente */}
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Descripción enviada por el cliente
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">
                {selected.description}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
                <span>Cantidad: {selected.quantity || 1} ud.</span>
                {selected.desiredPolymer && <span>· Material sugerido: {selected.desiredPolymer}</span>}
              </div>
            </div>

            {/* Sugerencia del asistente IA (AG-03 Tomás) */}
            {aiEstimate && (
              <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/25 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    Sugerencia de {aiEstimate.agentName}
                  </span>
                  <span className="badge-success">Aplicada al formulario</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  {aiEstimate.suggestion.rationale}
                </p>
                <p className="mt-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>La IA nunca publica ni envía precios sola.</span>
                  <span className="font-semibold text-[var(--accent)]">Validación humana</span>
                </p>
              </div>
            )}

            {/* Historial de versiones */}
            {selected.quotes.length > 0 && (
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/40 p-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[var(--text-secondary)]">
                    Historial de versiones ({selected.quotes.length})
                  </p>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleNewVersion}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Nueva versión
                  </button>
                </div>
                <div className="mt-2 space-y-1.5">
                  {selected.quotes.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                    >
                      <span>
                        <strong>v{v.versionNum}</strong> · {v.status}
                      </span>
                      <span className="font-bold text-[var(--text-primary)]">
                        {formatCrc(v.totalCrc)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        ) : (
          <section className="matte-card flex items-center justify-center rounded-2xl p-10 text-center text-sm text-[var(--text-muted)] xl:col-span-2">
            Seleccioná una solicitud de la cola para abrir la mesa de cotización.
          </section>
        )}

        {/* Columna 3: Calculadora de producción */}
        {selected && (
          <section className="matte-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Cálculo de producción</h3>
              <span className="text-[11px] text-[var(--text-muted)]">Máquina: ₡1 150/h</span>
            </div>

            {/* Selector visual de polímero */}
            <div className="grid grid-cols-4 gap-1.5">
              {POLYMER_OPTIONS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setPolymer(p.key)}
                  className={`rounded-xl border px-2 py-2 text-left transition ${
                    polymer === p.key
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35'
                      : 'border-[var(--hairline)] bg-[var(--bg-elevated)] hover:border-[var(--accent)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">{p.key}</span>
                    <span className={`h-2 w-2 rounded-full ${p.dotClass}`} />
                  </div>
                  <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">₡{p.rate}/g</p>
                </button>
              ))}
            </div>

            {/* Filamento en bodega + Cantidad */}
            <div className="grid grid-cols-[minmax(0,1fr)_110px] gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Filamento en bodega
                </label>
                <CustomSelect
                  value={supplyId}
                  onChange={setSupplyId}
                  options={
                    supplyOptions.length > 0
                      ? supplyOptions
                      : [{ value: '', label: 'Sin filamentos activos' }]
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Cantidad
                </label>
                <div className="flex h-[38px] items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-2">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="px-1.5 text-sm font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    −
                  </button>
                  <span className="text-sm font-bold text-[var(--text-primary)]">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                    className="px-1.5 text-sm font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Campos numéricos de producción */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Peso / ud. (g)</label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(Math.max(1, Number(e.target.value) || 0))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Horas máq.</label>
                <input
                  type="number"
                  min={0.1}
                  step={0.1}
                  value={printHours}
                  onChange={(e) => setPrintHours(Math.max(0.1, Number(e.target.value) || 0.1))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Merma (%)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={wastePct}
                  onChange={(e) => setWastePct(Math.max(0, Number(e.target.value) || 0))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">CAD fijo (₡)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={cadFixedCrc}
                  onChange={(e) => setCadFixedCrc(Math.max(0, Number(e.target.value) || 0))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Margen (%)</label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={marginPct}
                  onChange={(e) => setMarginPct(Math.max(0, Number(e.target.value) || 0))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Vigencia (d)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={validityDays}
                  onChange={(e) => setValidityDays(Math.max(1, Number(e.target.value) || 7))}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold"
                />
              </div>
            </div>

            {/* Precio final manual opcional */}
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Fijar precio final manual (₡ · opcional)
                </label>
                {calc.hasManual && (
                  <button
                    type="button"
                    onClick={() => setManualTotalInput('')}
                    className="cursor-pointer text-[11px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    Volver al cálculo automático ({formatCrc(calc.autoTotal)})
                  </button>
                )}
              </div>
              <input
                type="number"
                min={500}
                step={100}
                value={manualTotalInput}
                onChange={(e) => setManualTotalInput(e.target.value)}
                placeholder={`Automático: ${calc.autoTotal} (dejá vacío para calcular por fórmula)`}
                className="input-matte mt-1.5 w-full rounded-xl px-3 py-2 text-sm font-semibold"
              />
            </div>

            {/* Desglose financiero en vivo */}
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Costo real taller ({quantity} ud.): <strong>{formatCrc(calc.realCost)}</strong>
                </span>
                <span className="font-semibold text-[var(--status-ok)]">
                  Ganancia: +{formatCrc(calc.netProfit)} ({calc.realMarginPct} %)
                </span>
              </div>

              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                <div
                  title={`Material y máquina: ${formatCrc(calc.variableLot)}`}
                  className="bg-sky-400 transition-all"
                  style={{ width: `${Math.min(100, (calc.variableLot / Math.max(1, calc.totalClient)) * 100)}%` }}
                />
                <div
                  title={`Diseño CAD: ${formatCrc(cadFixedCrc)}`}
                  className="bg-amber-400 transition-all"
                  style={{ width: `${Math.min(100, (cadFixedCrc / Math.max(1, calc.totalClient)) * 100)}%` }}
                />
                <div
                  title={`Ganancia neta: ${formatCrc(Math.max(0, calc.netProfit))}`}
                  className="bg-emerald-400 transition-all"
                  style={{ width: `${Math.min(100, (Math.max(0, calc.netProfit) / Math.max(1, calc.totalClient)) * 100)}%` }}
                />
                <div
                  title={`IVA 13 %: ${formatCrc(calc.taxIva)}`}
                  className="bg-violet-400 transition-all"
                  style={{ width: `${Math.min(100, (calc.taxIva / Math.max(1, calc.totalClient)) * 100)}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-[var(--text-secondary)]">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-sky-400" />
                    Mat. y máq.
                  </span>
                  <strong className="font-semibold text-[var(--text-primary)]">{formatCrc(calc.variableLot)}</strong>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
                    Diseño CAD
                  </span>
                  <strong className="font-semibold text-[var(--text-primary)]">{formatCrc(cadFixedCrc)}</strong>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                    Ganancia neta
                  </span>
                  <strong className="font-semibold text-[var(--status-ok)]">{formatCrc(calc.netProfit)}</strong>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-violet-400" />
                    IVA 13 %
                  </span>
                  <strong className="font-semibold text-[var(--text-primary)]">{formatCrc(calc.taxIva)}</strong>
                </div>
              </div>

              <div className="flex items-end justify-between border-t border-[var(--hairline)] pt-2.5">
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    Total cotización cliente ({quantity} ud.)
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    IVA 13 % incluido · Ref. USD: ${calc.refUsd.toFixed(2)}
                  </p>
                </div>
                <p className="text-2xl font-extrabold text-[var(--accent)]">
                  {formatCrc(calc.totalClient)}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>Tasa Hacienda CR: ₡{exchangeRate.toFixed(2)}</span>
                <button
                  type="button"
                  onClick={handleRefreshRate}
                  className="font-semibold text-[var(--accent)] hover:underline"
                >
                  Actualizar tasa
                </button>
              </div>
            </div>

            {/* Nota para el cliente */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Nota para el cliente (opcional)
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                value={clientNote}
                onChange={(e) => setClientNote(e.target.value)}
                placeholder="Ej: Incluye impresión en PETG negro mate. Producción en 2 días hábiles tras aprobar."
                className="input-matte min-h-[76px] max-h-40 w-full resize-y rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDraft}
                className="btn-ghost flex-1 rounded-xl border border-[var(--hairline)] py-2.5 text-xs font-semibold"
              >
                Guardar borrador
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSendQuote}
                className="btn-accent flex-[1.5] rounded-xl py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Send className="h-3.5 w-3.5" />
                Aprobar y enviar →
              </button>
            </div>
          </section>
        )}
      </div>
    </AdminLayout>
  );
}
