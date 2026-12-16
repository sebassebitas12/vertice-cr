import { Link, useSearchParams } from 'react-router-dom';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import {
  Download,
  FileBox,
  ArrowLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  chatAdminQuoteCalculatorWithAi,
  fetchAdminOrders,
  estimateAdminQuoteWithAi,
  fetchAdminQuotes,
  QUOTE_QUEUE_FILTERS,
  type QuoteAiChatResponse,
  type QuoteFormPatch,
  type QuoteFormSnapshot,
  type QuoteQueueTab,
  fetchAdminSupplies,
  getAdminQuoteAttachmentUrl,
  QUOTE_REJECTION_REASONS,
  refreshAdminExchangeRate,
  rejectAdminQuote,
  resendAdminQuoteEmail,
  saveAdminQuoteDraft,
  sendAdminQuote,
  uploadAdminQuotePreview,
  type AdminOrder,
  type AdminQuoteRequest,
  type AdminSupply,
  type AiUsageInfo,
  type QuoteAiEstimateResponse,
  type QuoteWorkshopRates,
} from '../../api/adminApi';
import QuoteModelTools from '../../components/admin/QuoteModelTools';
import AdminLayout from '../../components/admin/AdminLayout';
import AdminOrderDetails, { ORDER_STATUS_LABELS, statusBadgeClass } from '../../components/admin/AdminOrderDetails';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import {
  DEFAULT_POLYMER_RATES_CRC,
  POLYMER_CATALOG,
  getPolymerFamily,
  normalizePolymerValue,
  type FdmPolymer,
} from '../../constants/polymers';

import type { QuoteModelMetrics } from '../../components/three/QuoteModelPreview';

const QuoteModelPreview = lazyWithRetry(() => import('../../components/three/QuoteModelPreview'));

type PolymerKey = FdmPolymer;

const DEFAULT_POLYMER_RATES: Record<PolymerKey, number> = DEFAULT_POLYMER_RATES_CRC;

const POLYMER_META: Array<{ key: PolymerKey; dotClass: string }> = POLYMER_CATALOG.map((p) => ({
  key: p.id,
  dotClass: p.dotClass,
}));

function getMatchingSuppliesForPolymer(suppliesList: AdminSupply[], targetPolymer: PolymerKey) {
  const inStock = suppliesList
    .filter((s) => s.stockQty > 0)
    .sort((a, b) => b.stockQty - a.stockQty || a.name.localeCompare(b.name, 'es'));
  const exact = inStock.filter((s) => normalizePolymerValue(s.polymer) === targetPolymer);
  const targetFamily = getPolymerFamily(targetPolymer);
  const compatible =
    exact.length === 0 && targetFamily
      ? inStock.filter((s) => getPolymerFamily(s.polymer) === targetFamily)
      : [];
  return { exact, compatible };
}

function pickBestSupplyForPolymer(suppliesList: AdminSupply[], targetPolymer: PolymerKey): string {
  const { exact } = getMatchingSuppliesForPolymer(suppliesList, targetPolymer);
  if (exact.length === 0) return '';
  if (targetPolymer === 'PLA' || targetPolymer === 'PLA+') {
    const specialty = /carbono|\bCF\b|silk|metali|madera|compuesto/i;
    return (exact.find((s) => !specialty.test(s.name)) || exact[0]).id;
  }
  return exact[0].id;
}

const QUOTE_VERSION_STATUS_LABELS: Record<string, string> = {
  BORRADOR: 'Borrador',
  ENVIADA: 'Publicada',
  ACEPTADA: 'Aceptada',
  RECHAZADA: 'Rechazada',
  VENCIDA: 'Vencida',
};

function canPublishQuote(quote: AdminQuoteRequest | null) {
  return Boolean(quote && ['RECIBIDA', 'EN_REVISION'].includes(quote.status) &&
    !quote.quotes.some((version) => ['ENVIADA', 'ACEPTADA', 'VENCIDA'].includes(version.status)));
}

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
  const [params, setParams] = useSearchParams();
  const directCode = params.get('quote');
  const requestedTab = params.get('tab');
  const tab = QUOTE_QUEUE_FILTERS.find(([key]) => key === requestedTab)?.[0] || 'pending';
  const queueUrl = '/panel/cotizaciones?tab=' + tab;
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [quotes, setQuotes] = useState<AdminQuoteRequest[]>([]);
  const [supplies, setSupplies] = useState<AdminSupply[]>([]);
  const [workshopRates, setWorkshopRates] = useState<QuoteWorkshopRates | null>(null);
  const [loading, setLoading] = useState(true);
  const [trackingOrder, setTrackingOrder] = useState<AdminOrder | null>(null);
  const [trackingError, setTrackingError] = useState(false);
  const [attachmentId, setAttachmentId] = useState<string | null>(null);
  const [viewerModelMetrics, setViewerModelMetrics] = useState<QuoteModelMetrics | null>(null);

  const [polymer, setPolymer] = useState<PolymerKey>('PETG');
  const [supplyId, setSupplyId] = useState<string>('');
  const [quantityDraft, setQuantityDraft] = useState<string>('1');
  const [weightDraft, setWeightDraft] = useState<string>('58');
  const [hoursDraft, setHoursDraft] = useState<string>('2.4');
  const [wasteDraft, setWasteDraft] = useState<string>('10');
  const [cadDraft, setCadDraft] = useState<string>('0');
  const [marginDraft, setMarginDraft] = useState<string>('35');
  const [validityDraft, setValidityDraft] = useState<string>('7');
  const [manualTotalInput, setManualTotalInput] = useState<string>('');
  const [clientNote, setClientNote] = useState<string>('');
  const [exchangeRate, setExchangeRate] = useState<number>(512);
  const [confirmLossOpen, setConfirmLossOpen] = useState(false);

  const [aiEstimate, setAiEstimate] = useState<QuoteAiEstimateResponse | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [aiChatInput, setAiChatInput] = useState('');
  const [aiChatBusy, setAiChatBusy] = useState(false);
  const [aiChatTurns, setAiChatTurns] = useState<Array<{
    role: 'user' | 'assistant';
    content: string;
    appliedChanges?: QuoteAiChatResponse['appliedChanges'];
    aiUsage?: AiUsageInfo;
  }>>([]);
  const [aiPreviousForm, setAiPreviousForm] = useState<QuoteFormSnapshot | null>(null);
  const [highlightedFields, setHighlightedFields] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingPreview, setUploadingPreview] = useState(false);
  const [draggingGlb, setDraggingGlb] = useState(false);
  const [showReject, setShowReject] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handlePreviewUpload(requestId: string, file: File) {
    setUploadingPreview(true);
    setFeedback(null);
    try {
      const { preview3d } = await uploadAdminQuotePreview(requestId, file);
      setQuotes((rows) => rows.map((row) => row.id === requestId ? { ...row, preview3d } : row));
      setFeedback({ type: 'ok', text: 'Vista 3D guardada para revisión del taller.' });
    } catch (error) {
      setFeedback({ type: 'err', text: error instanceof Error ? error.message : 'No pudimos guardar la vista 3D.' });
    } finally {
      setUploadingPreview(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, sRes] = await Promise.all([
        fetchAdminQuotes({ tab: directCode ? 'all' : tab, q: directCode || debouncedSearch.trim() || undefined }),
        directCode ? fetchAdminSupplies() : Promise.resolve({ items: [] }),
      ]);
      const items = directCode ? qRes.items.filter((q) => q.code === directCode) : qRes.items;
      setQuotes(items);
      if (qRes.workshopRates) {
        setWorkshopRates(qRes.workshopRates);
        if (qRes.workshopRates.exchangeRateSell && qRes.workshopRates.exchangeRateSell > 0) {
          setExchangeRate(qRes.workshopRates.exchangeRateSell);
        }
      }
      setSupplies(sRes.items.filter((s) => s.supplyType === 'FILAMENTO' && s.isActive));
      setTrackingError(false);
      const request = directCode ? items[0] : null;
      if (request?.fulfillmentStatus) {
        try {
          const { items: linkedOrders } = await fetchAdminOrders({ quoteRequestId: request.id });
          setTrackingOrder(linkedOrders.find((order) => order.status !== 'CANCELADO') || (request.status === 'APROBADA' ? linkedOrders[0] : null) || null);
        } catch {
          setTrackingOrder(null);
          setTrackingError(true);
        }
      } else {
        setTrackingOrder(null);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar las cotizaciones',
      });
    } finally {
      setLoading(false);
    }
  }, [tab, debouncedSearch, directCode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selected = directCode ? quotes.find((quote) => quote.code === directCode) || null : null;
  const canEdit = canPublishQuote(selected);
  const activeAttachment = selected?.attachments.find((file) => file.id === attachmentId) ?? selected?.attachments[0];
  const isTerminal = Boolean(selected && ['APROBADA', 'RECHAZADA', 'CANCELADA'].includes(selected.status));
  const published = selected?.quotes.find((version) => version.status === 'ACEPTADA')
    ?? selected?.quotes.find((version) => ['ENVIADA', 'VENCIDA'].includes(version.status));
  const selectedOrder = trackingOrder && selected?.quotes.some((version) => version.id === trackingOrder.quoteId)
    ? trackingOrder
    : null;

  const quantity = Math.max(1, Math.min(99, Math.round(Number(quantityDraft) || 1)));
  const weightGrams = Math.max(1, Number(weightDraft) || 1);
  const printHours = Math.max(0.1, Number(hoursDraft) || 0.1);
  const wastePct = Math.max(0, Math.min(100, Number(wasteDraft) || 0));
  const cadFixedCrc = Math.max(0, Math.round(Number(cadDraft) || 0));
  const marginPct = Math.max(0, Math.min(500, Number(marginDraft) || 0));
  const validityDays = Math.max(1, Math.min(30, Math.round(Number(validityDraft) || 7)));

  // Hidratar calculadora al cambiar de solicitud
  useEffect(() => {
    if (!selected) return;
    setAiEstimate(null);
    setAiChatTurns([]);
    setAiChatInput('');
    setAiPreviousForm(null);
    setHighlightedFields({});
    setViewerModelMetrics(null);
    setShowReject(false);
    setRejectReason('');
    setConfirmLossOpen(false);

    const latest = selected.latestQuote;
    const params = (latest?.calcParams || {}) as Record<string, unknown>;
    const rawPoly = String(params.polymer || selected.desiredPolymer || 'PETG');
    const validPoly: PolymerKey = normalizePolymerValue(rawPoly) ?? 'PETG';

    setPolymer(validPoly);
    setQuantityDraft(String(Math.min(99, Math.max(1, Number(latest?.quantity || selected.quantity || 1)))));
    setWeightDraft(String(Number(params.weightGrams || 55)));
    setHoursDraft(String(Number(params.printHours || 2.2)));
    setWasteDraft(String(Number(params.wastePct ?? workshopRates?.defaultWastePct ?? 10)));
    setCadDraft(
      String(
        Number(
          params.cadFixedCrc ?? (selected.attachments.some((a) => a.fileKind === 'MODEL_3D') ? 0 : 4500)
        )
      )
    );
    setMarginDraft(String(Number(params.marginPct ?? workshopRates?.defaultMarginPct ?? 35)));
    setValidityDraft(String(Number(params.validityDays ?? workshopRates?.quoteValidityDays ?? 7)));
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
      setSupplyId(pickBestSupplyForPolymer(supplies, validPoly));
    }
  }, [selected?.id, selected?.updatedAt, supplies, workshopRates]);

  // Fórmula contable exacta (alineada al colón con backend/src/services/quoteFormula.js)
  const polymerOptions = useMemo(
    () =>
      POLYMER_META.map((p) => ({
        ...p,
        rate: Number(workshopRates?.polymerRatesCrc?.[p.key]) || DEFAULT_POLYMER_RATES[p.key],
      })),
    [workshopRates]
  );

  const polyRate =
    polymerOptions.find((p) => p.key === polymer)?.rate ?? DEFAULT_POLYMER_RATES[polymer] ?? 18;
  const machineRate = Number(workshopRates?.machineRateCrcHour) || 1800;

  const calc = useMemo(() => {
    const qty = Math.max(1, Math.min(99, quantity || 1));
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
  }, [polyRate, machineRate, quantity, weightGrams, wastePct, printHours, cadFixedCrc, marginPct, exchangeRate, manualTotalInput]);

  const buildCurrentFormSnapshot = (): QuoteFormSnapshot => {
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
      printHours,
      wastePct,
      cadFixedCrc,
      marginPct,
      validityDays,
      manualTotalCrc,
      clientNote,
    };
  };

  const applyAiFormPatch = (patch: QuoteFormPatch) => {
    const keys = Object.keys(patch);
    if (keys.length === 0) return;
    setAiPreviousForm(buildCurrentFormSnapshot());
    if (patch.polymer !== undefined) {
      setPolymer(patch.polymer);
      if (patch.supplyId === undefined) {
        const currentSupply = supplies.find((s) => s.id === supplyId);
        if (normalizePolymerValue(currentSupply?.polymer) !== patch.polymer) {
          setSupplyId(pickBestSupplyForPolymer(supplies, patch.polymer));
        }
      }
    }
    if (patch.supplyId !== undefined) setSupplyId(patch.supplyId || '');
    if (patch.quantity !== undefined) setQuantityDraft(String(patch.quantity));
    if (patch.weightGrams !== undefined) setWeightDraft(String(patch.weightGrams));
    if (patch.printHours !== undefined) setHoursDraft(String(patch.printHours));
    if (patch.wastePct !== undefined) setWasteDraft(String(patch.wastePct));
    if (patch.cadFixedCrc !== undefined) setCadDraft(String(patch.cadFixedCrc));
    if (patch.marginPct !== undefined) setMarginDraft(String(patch.marginPct));
    if (patch.validityDays !== undefined) setValidityDraft(String(patch.validityDays));
    if (patch.manualTotalCrc !== undefined) {
      setManualTotalInput(patch.manualTotalCrc === null ? '' : String(Math.round(patch.manualTotalCrc)));
    }
    if (patch.clientNote !== undefined) setClientNote(patch.clientNote);

    const flash: Record<string, boolean> = {};
    for (const k of keys) flash[k] = true;
    setHighlightedFields(flash);
    window.setTimeout(() => setHighlightedFields({}), 3000);
  };

  const handleUndoAiPatch = () => {
    if (!aiPreviousForm) return;
    const prev = aiPreviousForm;
    setPolymer(prev.polymer);
    setSupplyId(prev.supplyId || '');
    setQuantityDraft(String(prev.quantity));
    setWeightDraft(String(prev.weightGrams));
    setHoursDraft(String(prev.printHours));
    setWasteDraft(String(prev.wastePct));
    setCadDraft(String(prev.cadFixedCrc));
    setMarginDraft(String(prev.marginPct));
    setValidityDraft(String(prev.validityDays));
    setManualTotalInput(prev.manualTotalCrc === null ? '' : String(prev.manualTotalCrc));
    setClientNote(prev.clientNote);
    setAiPreviousForm(null);
    setHighlightedFields({});
    setFeedback({ type: 'ok', text: 'Se restauraron los valores anteriores de la calculadora.' });
  };

  const handleAskTomasChat = async (overrideMessage?: string) => {
    if (!selected || !canEdit || aiChatBusy) return;
    const text = (overrideMessage ?? aiChatInput).trim();
    if (text.length < 2) return;
    setAiChatBusy(true);
    setFeedback(null);
    if (!overrideMessage) setAiChatInput('');
    const historyForApi = aiChatTurns.slice(-6).map((t) => ({ role: t.role, content: t.content }));
    setAiChatTurns((prev) => [...prev, { role: 'user', content: text }]);
    try {
      const res = await chatAdminQuoteCalculatorWithAi(selected.id, {
        message: text,
        currentForm: buildCurrentFormSnapshot(),
        conversation: historyForApi,
        modelMetrics: viewerModelMetrics,
      });
      if (res.patch && Object.keys(res.patch).length > 0) {
        applyAiFormPatch(res.patch);
      }
      setAiChatTurns((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.reply,
          appliedChanges: res.appliedChanges,
          aiUsage: res.aiUsage,
        },
      ]);
      if (res.appliedChanges.length > 0) {
        setFeedback({
          type: 'ok',
          text: `Tomás actualizó ${res.appliedChanges.length} campo(s) en el cálculo de producción.`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No pudimos consultar a Tomás en este momento.';
      setAiChatTurns((prev) => [...prev, { role: 'assistant', content: msg }]);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setAiChatBusy(false);
    }
  };

  const fieldRing = (key: string) =>
    highlightedFields[key] ? 'ring-2 ring-[var(--accent)]/80 border-[var(--accent)]' : '';

  const handleEstimateWithAi = async () => {
    if (!selected || !canEdit) return;
    setEstimating(true);
    setFeedback(null);
    try {
      const res = await estimateAdminQuoteWithAi(selected.id, viewerModelMetrics);
      setAiEstimate(res);
      const s = res.suggestion;
      setPolymer(s.suggestedPolymer);
      setWeightDraft(String(s.weightGrams));
      setHoursDraft(String(s.printHours));
      setWasteDraft(String(s.wastePct));
      setCadDraft(String(s.cadFixedCrc));
      setMarginDraft(String(s.marginPct));
      setValidityDraft(String(s.validityDays));
      const suggestedSupply = s.suggestedSupplyId
        ? supplies.find((item) => item.id === s.suggestedSupplyId && item.stockQty > 0)
        : null;
      const resolvedSupplyId =
        suggestedSupply && normalizePolymerValue(suggestedSupply.polymer) === s.suggestedPolymer
          ? suggestedSupply.id
          : pickBestSupplyForPolymer(supplies, s.suggestedPolymer);
      setSupplyId(resolvedSupplyId);
      if (s.clientNoteDraft && (!clientNote.trim() || clientNote === aiEstimate?.suggestion.clientNoteDraft)) {
        setClientNote(s.clientNoteDraft);
      }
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
    if (!selected || !canEdit) return;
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

  const handleSendQuote = async (forceLoss = false) => {
    if (!selected || !canEdit) return;
    if (calc.netProfit < 0 && !forceLoss) {
      setConfirmLossOpen(true);
      return;
    }
    setConfirmLossOpen(false);
    setSaving(true);
    setFeedback(null);
    try {
      const res = await sendAdminQuote(selected.id, buildPayload());
      setFeedback({
        type: res.notification.sent ? 'ok' : 'err',
        text: res.notification.sent
          ? `Cotización ${selected.code} por ${formatCrc(res.quote.totalCrc)}. Gmail confirmó el envío al cliente.`
          : `Cotización ${selected.code} lista para pagar. No se confirmó el correo. Podés reenviarlo desde Cotizadas.`,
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

  const handleResendQuoteEmail = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { notification } = await resendAdminQuoteEmail(selected.id);
      setFeedback({
        type: notification.sent ? 'ok' : 'err',
        text: notification.sent
          ? `Gmail confirmó el envío de la cotización ${selected.code}.`
          : 'No se confirmó el correo de la cotización. Revisá la bitácora de webhooks antes de reintentar.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'No pudimos reenviar el correo.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRejectQuote = async () => {
    if (!selected || !rejectReason || isTerminal || selected.fulfillmentStatus) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { notification } = await rejectAdminQuote(selected.id, rejectReason);
      setShowReject(false);
      setFeedback({
        type: notification.sent ? 'ok' : 'err',
        text: notification.sent
          ? `${selected.code} rechazada. Gmail confirmó el envío al cliente.`
          : `${selected.code} rechazada. El correo quedó sin confirmar. Revisá Auditoría → Correos y webhooks.`,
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
        const srcLabel =
          res.source === 'HACIENDA_API'
            ? 'Ministerio de Hacienda CR'
            : res.source === 'CACHE_FALLBACK'
            ? 'Caché local'
            : res.source;
        setFeedback({
          type: 'ok',
          text: `Tipo de cambio actualizado: ₡${res.sellRate.toFixed(2)} (${srcLabel}).`,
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
    <div className="w-full min-w-44 sm:w-56">
      <CustomSelect value={tab} onChange={(value) => setParams({ tab: value as QuoteQueueTab })}
        options={QUOTE_QUEUE_FILTERS.map(([value, label]) => ({ value, label }))} ariaLabel="Estado de cotización" />
    </div>
  );

  const headerRight = (
    <button
      type="button"
      onClick={loadData}
      aria-label={directCode ? 'Actualizar cotización' : 'Actualizar cola'}
      className="btn-ghost inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium"
    >
      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
      <span className={directCode ? 'hidden sm:inline' : undefined}>{directCode ? 'Actualizar' : 'Actualizar cola'}</span>
    </button>
  );

  const matchedSupplies = useMemo(
    () => getMatchingSuppliesForPolymer(supplies, polymer),
    [polymer, supplies]
  );

  const supplyOptions = useMemo(() => {
    const family = getPolymerFamily(polymer);
    const exactOpts = matchedSupplies.exact.map((s) => ({
      value: s.id,
      label: `${s.name} — ${s.stockQty} en stock (${s.polymer || 'Filamento'})`,
    }));
    const compatibleOpts = matchedSupplies.compatible.map((s) => ({
      value: s.id,
      label: `${s.name} — ${s.stockQty} en stock (${s.polymer || 'Filamento'} · familia ${family})`,
    }));
    const emptyLabel =
      exactOpts.length === 0 && compatibleOpts.length === 0
        ? `Sin bobina de ${polymer} en bodega (por encargo)`
        : 'Sin bobina asignada';
    return [{ value: '', label: emptyLabel }, ...exactOpts, ...compatibleOpts];
  }, [matchedSupplies, polymer]);

  return (
    <AdminLayout title={directCode ? 'Cotización ' + directCode : 'Cotizaciones'} headerCenter={directCode ? undefined : headerCenter} headerRight={headerRight}>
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

      {directCode && (
        <Link to={queueUrl} className="btn-ghost mb-4 inline-flex items-center gap-2 rounded-lg px-4 py-2">
          <ArrowLeft className="h-4 w-4" /> Volver a cotizaciones
        </Link>
      )}
      {/* Mesa de trabajo 3 columnas (Mockup 11) */}
      <div className={directCode && selected ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "grid gap-4"}>
        {/* Columna 1: Cola de solicitudes */}
        {!directCode && (
        <section className="matte-card rounded-2xl p-4 sm:p-5">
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

          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
                const preview = q.attachments.find((file) => file.mimeType.startsWith('image/'));
                const photoCount = q.attachments.filter(
                  (a) => a.fileKind === 'PHOTO' || a.fileKind === 'IMAGE' || /^image\//i.test(a.mimeType)
                ).length;
                const has3d = q.attachments.some((a) => a.fileKind === 'MODEL_3D');
                return (
                  <Link
                    key={q.id}
                    to={queueUrl + '&quote=' + encodeURIComponent(q.code)}
                    className="group flex min-w-0 flex-col gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4 transition hover:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    {preview && (
                      <img src={getAdminQuoteAttachmentUrl(q.id, preview.id)} alt="" loading="lazy" className="h-28 w-full rounded-lg bg-[var(--bg-elevated)] object-contain" />
                    )}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-[var(--accent)]">{q.code}</span>
                      <span className="text-[var(--text-muted)]">×{q.quantity || 1}</span>
                    </div>
                    <p className="line-clamp-2 text-sm font-semibold text-[var(--text-primary)]">
                      {q.description}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                      {q.customer?.fullName || 'Cliente'} · {photoCount} foto(s)
                      {has3d ? ' · Archivo 3D' : ''}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className={quoteStatusClass(q.status)}>
                        {q.fulfillmentStatus ? ORDER_STATUS_LABELS[q.fulfillmentStatus] || q.fulfillmentStatus : QUOTE_STATUS_LABELS[q.status] || q.status}
                      </span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 text-[var(--text-muted)] group-hover:text-[var(--accent)]" />
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </section>
        )}

        {/* Columna 2: Referencia y contexto del cliente */}
        {directCode && (selected ? (
          <section className="matte-card flex min-w-0 flex-col gap-4 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--hairline)] pb-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-[var(--text-primary)]">
                    Solicitud del cliente
                  </h2>
                  <span className={selected.fulfillmentStatus ? statusBadgeClass(selected.fulfillmentStatus) : quoteStatusClass(selected.status)}>
                    {selected.fulfillmentStatus ? ORDER_STATUS_LABELS[selected.fulfillmentStatus] || selected.fulfillmentStatus : QUOTE_STATUS_LABELS[selected.status] || selected.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Cliente: <strong className="text-[var(--text-primary)]">{selected.customer?.fullName}</strong>{' '}
                  ({selected.customer?.email})
                </p>
              </div>

              {!isTerminal && !selected.fulfillmentStatus && (
                <div className="flex flex-wrap items-center gap-2">
                  {selected.status === 'COTIZADA' && selected.latestQuote?.status === 'ENVIADA' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleResendQuoteEmail}
                      className="btn-ghost inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Reenviar el mismo presupuesto
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowReject((v) => !v)}
                    className="btn-ghost inline-flex items-center gap-1 rounded-xl border border-[var(--hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Rechazar
                  </button>
                  {canEdit && <button
                    type="button"
                    disabled={estimating}
                    onClick={handleEstimateWithAi}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${estimating ? 'animate-spin' : ''}`} />
                    {estimating ? 'Calculando...' : 'Estimar con IA'}
                  </button>}
                </div>
              )}
            </div>

            {showReject && (
              <div className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/5 p-3.5 space-y-2.5">
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Motivo que verá el cliente
                </p>
                <CustomSelect
                  value={rejectReason}
                  onChange={setRejectReason}
                  placeholder="Seleccioná un motivo"
                  ariaLabel="Motivo de rechazo"
                  options={QUOTE_REJECTION_REASONS.map((r) => ({ value: r, label: r }))}
                />
                {rejectReason && <p className="rounded-lg bg-[var(--bg-surface)] p-3 text-sm">El correo incluirá este motivo: {rejectReason}.</p>}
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
                    disabled={saving || !rejectReason}
                    onClick={handleRejectQuote}
                    className="rounded-lg bg-[var(--status-danger)] px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Rechazar y avisar
                  </button>
                </div>
              </div>
            )}

            {selected.status === 'RECHAZADA' && selected.rejectionReason && (
              <div className="rounded-xl border border-[var(--status-danger)]/35 bg-[var(--bg-canvas)] p-3.5">
                <p className="text-xs font-semibold">Motivo del rechazo</p>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{selected.rejectionReason}</p>
              </div>
            )}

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

            <div>
              <h3 className="text-sm font-semibold">Referencias ({selected.attachments.length})</h3>
              {activeAttachment ? (
                <>
                  {selected.attachments.length > 1 && (
                    <div className="my-3 flex flex-wrap gap-2" role="group" aria-label="Seleccionar referencia">
                      {selected.attachments.map((file, index) => (
                        <button
                          key={file.id}
                          type="button"
                          aria-pressed={file.id === activeAttachment.id}
                          onClick={() => setAttachmentId(file.id)}
                          className={'flex min-h-11 items-center gap-1.5 rounded-lg border px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-[var(--accent)] ' +
                            (file.id === activeAttachment.id
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold'
                              : 'border-[var(--hairline)] bg-[var(--bg-canvas)]')}
                        >
                          {file.mimeType.startsWith('image/') ? (
                            <img src={getAdminQuoteAttachmentUrl(selected.id, file.id)} alt="" className="h-8 w-8 rounded object-cover" />
                          ) : <FileBox className="h-4 w-4" />}
                          {file.mimeType.startsWith('image/') ? 'Foto' : 'Modelo'} {index + 1}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-2">
                    {activeAttachment.mimeType.startsWith('image/') ? (
                      <img src={getAdminQuoteAttachmentUrl(selected.id, activeAttachment.id)} alt="Referencia de la solicitud" className="h-56 w-full rounded-lg object-contain sm:h-64" />
                    ) : (
                      <Suspense fallback={<p className="p-6 text-sm text-[var(--text-secondary)]">Cargando visor 3D…</p>}>
                        <QuoteModelPreview
                          key={activeAttachment.id}
                          fileUrl={getAdminQuoteAttachmentUrl(selected.id, activeAttachment.id)}
                          fileName={activeAttachment.originalFilename}
                          fileSize={activeAttachment.sizeBytes}
                          compact
                          onMetricsReady={setViewerModelMetrics}
                        />
                      </Suspense>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs">
                      <span className="min-w-0 break-all text-[var(--text-secondary)]">{activeAttachment.originalFilename}</span>
                      <a href={getAdminQuoteAttachmentUrl(selected.id, activeAttachment.id)} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--accent)] hover:underline">
                        <Download className="h-4 w-4" /> Abrir archivo
                      </a>
                    </div>
                  </div>
                </>
              ) : (
                <p className="mt-2 rounded-xl border border-dashed border-[var(--hairline)] p-4 text-sm text-[var(--text-secondary)]">El cliente no adjuntó archivos.</p>
              )}
            </div>

            {(selected.preview3d || (canEdit && !selected.attachments.some((file) => file.fileKind === 'MODEL_3D'))) && (
              <section className="space-y-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">Vista 3D del taller</h3>
                  {selected.preview3d && canEdit && <span className="badge-warn">Solo taller</span>}
                </div>
                {selected.preview3d && (
                  <Suspense fallback={<p className="text-sm">Cargando visor 3D…</p>}>
                    <QuoteModelPreview key={selected.preview3d.id}
                      fileUrl={getAdminQuoteAttachmentUrl(selected.id, selected.preview3d.id)}
                      fileName={selected.preview3d.originalFilename} fileSize={selected.preview3d.sizeBytes} compact />
                  </Suspense>
                )}
                {canEdit && (
                  <div className="space-y-2">
                    <p className="text-xs text-[var(--text-secondary)]">Revisá la forma antes de enviar el presupuesto. El cliente verá el modelo en esta misma cotización.</p>
                    <QuoteModelTools key={selected.id} requestId={selected.id} attachments={selected.attachments}
                      onGenerated={(preview3d) => {
                        setQuotes((rows) => rows.map((row) => row.id === selected.id ? { ...row, preview3d } : row));
                      }} />
                    <div
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (!saving && !uploadingPreview) setDraggingGlb(true);
                      }}
                      onDragLeave={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                          setDraggingGlb(false);
                        }
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDraggingGlb(false);
                        if (saving || uploadingPreview) return;
                        const file = event.dataTransfer.files?.[0];
                        if (!file) return;
                        if (!file.name.toLowerCase().endsWith('.glb')) {
                          setFeedback({ type: 'err', text: 'Solo se admiten archivos .GLB para la vista 3D del taller.' });
                          return;
                        }
                        void handlePreviewUpload(selected.id, file);
                      }}
                      className={`rounded-xl border-2 border-dashed p-3.5 text-center transition ${
                        draggingGlb
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                          : 'border-[var(--hairline-strong)] bg-[var(--bg-elevated)]/60 hover:border-[var(--accent)]/60'
                      } ${saving || uploadingPreview ? 'opacity-60' : ''}`}
                    >
                      <label className="flex cursor-pointer flex-col items-center gap-1.5">
                        <Upload className="h-5 w-5 text-[var(--accent)]" />
                        <span className="text-xs font-semibold text-[var(--text-primary)]">
                          {selected.preview3d ? 'Reemplazar modelo GLB' : 'Adjuntar modelo GLB'}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {draggingGlb
                            ? 'Soltá el archivo .GLB aquí para subirlo'
                            : 'Arrastrá tu archivo .GLB aquí o hacé clic para buscarlo (máx. 50 MB)'}
                        </span>
                        <input
                          type="file"
                          accept=".glb,model/gltf-binary"
                          disabled={saving || uploadingPreview}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = '';
                            if (file) void handlePreviewUpload(selected.id, file);
                          }}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    {uploadingPreview && <p role="status" className="text-xs">Guardando vista previa…</p>}
                  </div>
                )}
              </section>
            )}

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
                <div className="mt-1.5">
                  <AiMarkdownText
                    content={aiEstimate.suggestion.rationale}
                    className="text-xs leading-relaxed text-[var(--text-primary)]"
                  />
                </div>
                <div className="mt-2">
                  <AiUsageBadge usage={aiEstimate.aiUsage} />
                </div>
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
                </div>
                <div className="mt-2 space-y-1.5">
                  {selected.quotes.map((v) => (
                    <div
                      key={v.id}
                      className="flex items-center justify-between rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                    >
                      <span>
                        <strong>v{v.versionNum}</strong> ·{' '}
                        {QUOTE_VERSION_STATUS_LABELS[v.status] || v.status}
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
          <section className={directCode ? 'matte-card rounded-2xl p-6 text-center' : 'matte-card hidden items-center justify-center rounded-2xl p-10 text-center text-sm text-[var(--text-muted)] xl:col-span-2 xl:flex'}>
            {directCode ? (loading ? 'Cargando solicitud…' : 'No encontramos esta solicitud.') : 'Seleccioná una solicitud de la cola.'}
          </section>
        ))}

        {directCode && selected && !canEdit && (
          <section className="matte-card order-first min-w-0 rounded-2xl p-4 sm:p-5 lg:order-none">
            <h2 className="text-lg font-bold">Presupuesto y seguimiento</h2>
            {published && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)] p-4">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Presupuesto publicado</p>
                  <p className="font-display text-2xl font-bold">{formatCrc(published.totalCrc)}</p>
                </div>
                <p className="text-sm text-[var(--text-secondary)]">{published.quantity} ud. · IVA incluido</p>
              </div>
            )}
            {published?.clientNote && <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{published.clientNote}</p>}
            {selectedOrder ? (
              <AdminOrderDetails
                key={selectedOrder.id + ':' + selectedOrder.updatedAt}
                order={selectedOrder}
                onUpdated={loadData}
                compact
              />
            ) : trackingError ? (
              <p role="alert" className="mt-4 text-sm text-[var(--status-danger)]">No pudimos cargar el seguimiento. Actualizá la solicitud para reintentar.</p>
            ) : (
              <p className="mt-4 text-sm text-[var(--text-secondary)]">
                {loading && selected.fulfillmentStatus ? 'Cargando seguimiento…' :
                  selected.status === 'COTIZADA' ? 'El taller puede continuar cuando el cliente registre el pago.' :
                  selected.status === 'APROBADA' ? 'No encontramos un movimiento de pago activo para esta solicitud.' :
                  'Esta solicitud está cerrada.'}
              </p>
            )}
          </section>
        )}

        {/* Columna 3: Calculadora de producción */}
        {selected && canEdit && (
          <section className={`matte-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5 ${directCode ? '' : 'max-xl:hidden'}`}>
            <div className="flex items-center justify-between border-b border-[var(--hairline)] pb-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">Cálculo de producción</h3>
              <span className="text-[11px] text-[var(--text-muted)]">
                Máquina: {formatCrc(machineRate)}/h
              </span>
            </div>

            {/* Asistente IA Tomás (AG-03) — editor directo de campos JSON */}
            <div className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-elevated)]/85 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Tomás IA · Editor de parámetros</span>
                </div>
                {aiPreviousForm && (
                  <button
                    type="button"
                    onClick={handleUndoAiPatch}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Deshacer cambio
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  ['Recalcular pieza', 'Recalculá toda esta pieza con polímero, bobina estándar, peso, horas, CAD y nota según la descripción y medidas.'],
                  ['Quitar CAD', 'Quitá el costo de diseño CAD fijo (dejalo en 0).'],
                  ['Margen 40 %', 'Cambiá el margen de ganancia a 40 % y dejá el cálculo automático.'],
                ].map(([label, prompt]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={aiChatBusy || isTerminal}
                    onClick={() => handleAskTomasChat(prompt)}
                    className="rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/60 hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>

              {aiChatTurns.length > 0 && (
                <div className="max-h-44 space-y-2 overflow-y-auto rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)]/70 p-2.5">
                  {aiChatTurns.map((turn, idx) => (
                    <div
                      key={idx}
                      className={`rounded-lg px-2.5 py-2 text-xs ${
                        turn.role === 'user'
                          ? 'ml-6 bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                          : 'mr-2 border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <AiMarkdownText content={turn.content} />
                      {turn.appliedChanges && turn.appliedChanges.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {turn.appliedChanges.map((ch) => (
                            <span
                              key={`${ch.field}-${ch.value}`}
                              className="inline-flex items-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]"
                            >
                              {ch.label}: {ch.value}
                            </span>
                          ))}
                        </div>
                      )}
                      {turn.aiUsage && (
                        <div className="mt-1.5">
                          <AiUsageBadge usage={turn.aiUsage} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskTomasChat();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  maxLength={600}
                  disabled={aiChatBusy || isTerminal}
                  value={aiChatInput}
                  onChange={(e) => setAiChatInput(e.target.value)}
                  placeholder="Ej: Pasalo a PETG, 3 uds, 120 g, 4.5 h, sin CAD y nota de 3 días"
                  aria-label="Instrucción para Tomás IA"
                  className="input-matte min-w-0 flex-1 rounded-xl px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={aiChatBusy || isTerminal || aiChatInput.trim().length < 2}
                  className="btn-accent shrink-0 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {aiChatBusy ? 'Aplicando…' : 'Aplicar'}
                </button>
              </form>
            </div>

            <div className={`grid grid-cols-3 gap-1.5 rounded-xl sm:grid-cols-5 ${fieldRing('polymer')}`}>
              {polymerOptions.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  disabled={isTerminal}
                  onClick={() => {
                    setPolymer(p.key);
                    const currentSupply = supplies.find((supply) => supply.id === supplyId);
                    if (normalizePolymerValue(currentSupply?.polymer) !== p.key) {
                      setSupplyId(pickBestSupplyForPolymer(supplies, p.key));
                    }
                  }}
                  className={`rounded-xl border px-2 py-2 text-left transition disabled:opacity-60 ${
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
            <div className="grid grid-cols-[minmax(0,1fr)_118px] gap-2.5">
              <div className={`rounded-xl ${fieldRing('supplyId')}`}>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-medium text-[var(--text-muted)]">
                    Filamento en bodega
                  </label>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {matchedSupplies.exact.length > 0
                      ? `${matchedSupplies.exact.length} bobina${matchedSupplies.exact.length === 1 ? '' : 's'} de ${polymer}`
                      : matchedSupplies.compatible.length > 0
                      ? `Sin ${polymer} exacto · ${matchedSupplies.compatible.length} alternativa${matchedSupplies.compatible.length === 1 ? '' : 's'}`
                      : `Sin stock de ${polymer}`}
                  </span>
                </div>
                <CustomSelect
                  value={supplyId}
                  onChange={setSupplyId}
                  options={supplyOptions}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">
                  Cantidad (máx. 99)
                </label>
                <div className={`flex h-[38px] items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-1.5 ${fieldRing('quantity')}`}>
                  <button
                    type="button"
                    disabled={isTerminal}
                    onClick={() => setQuantityDraft(String(Math.max(1, quantity - 1)))}
                    className="px-1.5 text-sm font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    disabled={isTerminal}
                    value={quantityDraft}
                    onChange={(e) => setQuantityDraft(e.target.value)}
                    onBlur={() => setQuantityDraft(String(quantity))}
                    aria-label="Cantidad de unidades"
                    className="w-10 bg-transparent text-center text-sm font-bold text-[var(--text-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isTerminal}
                    onClick={() => setQuantityDraft(String(Math.min(99, quantity + 1)))}
                    className="px-1.5 text-sm font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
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
                  disabled={isTerminal}
                  value={weightDraft}
                  onChange={(e) => setWeightDraft(e.target.value)}
                  onBlur={() => setWeightDraft(String(weightGrams))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('weightGrams')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Horas máq.</label>
                <input
                  type="number"
                  min={0.1}
                  step={0.1}
                  disabled={isTerminal}
                  value={hoursDraft}
                  onChange={(e) => setHoursDraft(e.target.value)}
                  onBlur={() => setHoursDraft(String(printHours))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('printHours')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Merma (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={isTerminal}
                  value={wasteDraft}
                  onChange={(e) => setWasteDraft(e.target.value)}
                  onBlur={() => setWasteDraft(String(wastePct))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('wastePct')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">CAD fijo (₡)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  disabled={isTerminal}
                  value={cadDraft}
                  onChange={(e) => setCadDraft(e.target.value)}
                  onBlur={() => setCadDraft(String(cadFixedCrc))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('cadFixedCrc')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Margen (%)</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  disabled={isTerminal}
                  value={marginDraft}
                  onChange={(e) => setMarginDraft(e.target.value)}
                  onBlur={() => setMarginDraft(String(marginPct))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('marginPct')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-muted)]">Vigencia (d)</label>
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={isTerminal}
                  value={validityDraft}
                  onChange={(e) => setValidityDraft(e.target.value)}
                  onBlur={() => setValidityDraft(String(validityDays))}
                  className={`input-matte w-full rounded-xl px-2.5 py-2 text-sm font-semibold ${fieldRing('validityDays')}`}
                />
              </div>
            </div>

            {/* Precio final manual opcional */}
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Fijar precio final manual (₡ · opcional)
                </label>
                {calc.hasManual && !isTerminal && (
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
                disabled={isTerminal}
                value={manualTotalInput}
                onChange={(e) => setManualTotalInput(e.target.value)}
                placeholder={`Automático: ${calc.autoTotal} (dejá vacío para calcular por fórmula)`}
                className={`input-matte mt-1.5 w-full rounded-xl px-3 py-2 text-sm font-semibold ${fieldRing('manualTotalCrc')}`}
              />
            </div>

            {/* Desglose financiero en vivo */}
            <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">
                  Costo real taller ({quantity} ud.): <strong>{formatCrc(calc.realCost)}</strong>
                </span>
                <span
                  className={`font-semibold ${
                    calc.netProfit < 0 ? 'text-[var(--status-danger)]' : 'text-[var(--status-ok)]'
                  }`}
                >
                  {calc.netProfit < 0
                    ? `Pérdida: -${formatCrc(Math.abs(calc.netProfit))} (${calc.realMarginPct} %)`
                    : `Ganancia: +${formatCrc(calc.netProfit)} (${calc.realMarginPct} %)`}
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

              <div className="grid grid-cols-1 gap-x-3 gap-y-1.5 text-[11px] text-[var(--text-secondary)] sm:grid-cols-2">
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
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        calc.netProfit < 0 ? 'bg-red-500' : 'bg-emerald-400'
                      }`}
                    />
                    {calc.netProfit < 0 ? 'Pérdida neta' : 'Ganancia neta'}
                  </span>
                  <strong
                    className={`font-semibold ${
                      calc.netProfit < 0 ? 'text-[var(--status-danger)]' : 'text-[var(--status-ok)]'
                    }`}
                  >
                    {calc.netProfit < 0
                      ? `-${formatCrc(Math.abs(calc.netProfit))}`
                      : formatCrc(calc.netProfit)}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-violet-400" />
                    IVA 13 %
                  </span>
                  <strong className="font-semibold text-[var(--text-primary)]">{formatCrc(calc.taxIva)}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-2 border-t border-[var(--hairline)] pt-2.5">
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

            {calc.netProfit < 0 && !isTerminal && (
              <div className="alert-danger text-xs">
                El precio fijado está por debajo del costo real del taller (pérdida estimada de{' '}
                <strong>{formatCrc(Math.abs(calc.netProfit))}</strong>). Revisá el precio manual antes de enviar.
              </div>
            )}

            {/* Nota para el cliente */}
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Nota para el cliente (opcional)
              </label>
              <textarea
                rows={3}
                maxLength={1000}
                disabled={isTerminal}
                value={clientNote}
                onChange={(e) => setClientNote(e.target.value)}
                placeholder="Ej: Incluye impresión en PETG negro mate. Producción en 2 días hábiles tras aprobar."
                className={`input-matte h-24 w-full resize-none rounded-xl px-3 py-2 text-xs ${fieldRing('clientNote')}`}
              />
            </div>

            {confirmLossOpen && !isTerminal ? (
              <div className="space-y-2 rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger)]/10 p-3 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">
                  ¿Confirmás enviar esta cotización con pérdida de {formatCrc(Math.abs(calc.netProfit))}?
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmLossOpen(false)}
                    className="btn-ghost rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    Revisar precio
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSendQuote(true)}
                    className="rounded-lg bg-[var(--status-danger)] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Sí, enviar igual
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving || uploadingPreview || isTerminal}
                  onClick={handleSaveDraft}
                  className="btn-ghost flex-1 rounded-xl border border-[var(--hairline)] py-2.5 text-xs font-semibold disabled:opacity-50"
                >
                  Guardar borrador
                </button>
                <button
                  type="button"
                  disabled={saving || uploadingPreview || isTerminal}
                  onClick={() => handleSendQuote(false)}
                  className="btn-accent flex-[1.5] rounded-xl py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar presupuesto
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </AdminLayout>
  );
}
