import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  assistSupplierInvoiceWithElena,
  confirmSupplierInvoice,
  createManualSupplierInvoice,
  deleteAdminSupplier,
  discardSupplierInvoice,
  extractSupplierInvoiceFile,
  fetchAdminSupplies,
  fetchSupplierInvoices,
  getSupplierInvoiceFileUrl,
  saveSupplierInvoiceDraft,
  uploadAdminCatalogImage,
  type AdminSupply,
  type AiUsageInfo,
  type SupplierInvoice,
  type SupplierInvoiceItem,
  type SupplierNewSupplyDraft,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import {
  POLYMER_SELECT_OPTIONS,
  normalizePolymerValue,
} from '../../constants/polymers';
import { formatCrc } from '../../utils/format';

type SupplierTab = 'draft' | 'confirmed' | 'directory';

const INVOICE_STATUS_LABELS: Record<string, string> = {
  BORRADOR: 'Borrador',
  VALIDADA: 'Validada',
  CONTABILIZADA: 'Contabilizada',
  RECHAZADA: 'Descartada',
};

export default function AdminSuppliersPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<SupplierTab>('draft');
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([]);
  const [supplies, setSupplies] = useState<AdminSupply[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editableItems, setEditableItems] = useState<SupplierInvoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [uploadingDraftIdx, setUploadingDraftIdx] = useState<number | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmDeleteSupplierKey, setConfirmDeleteSupplierKey] = useState<string | null>(null);
  const [supplierFilter, setSupplierFilter] = useState<string | null>(null);
  const [editSupplierName, setEditSupplierName] = useState('');
  const [editSupplierTaxId, setEditSupplierTaxId] = useState('');
  const [dirtyDraft, setDirtyDraft] = useState(false);

  // Copiloto interactivo Elena (AG-04)
  const [elenaInput, setElenaInput] = useState('');
  const [elenaBusy, setElenaBusy] = useState(false);
  const [elenaReply, setElenaReply] = useState<string | null>(null);
  const [elenaWarnings, setElenaWarnings] = useState<string[]>([]);
  const [elenaUsage, setElenaUsage] = useState<AiUsageInfo | null>(null);
  const [elenaPrevItems, setElenaPrevItems] = useState<SupplierInvoiceItem[] | null>(null);
  const [flashedLines, setFlashedLines] = useState<Record<number, boolean>>({});

  // Modal captura rápida manual
  const [manualOpen, setManualOpen] = useState(false);
  const [mSupplier, setMSupplier] = useState('');
  const [mTaxId, setMTaxId] = useState('');
  const [mNumber, setMNumber] = useState('');
  const [mCurrency, setMCurrency] = useState<'CRC' | 'USD'>('USD');
  const [mDesc, setMDesc] = useState('');
  const [mQty, setMQty] = useState(2);
  const [mUnitPrice, setMUnitPrice] = useState(32);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, supRes] = await Promise.all([
        fetchSupplierInvoices(),
        fetchAdminSupplies(),
      ]);
      setInvoices(invRes.items);
      setSupplies(supRes.items);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar las facturas de proveedores',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const draftInvoices = useMemo(
    () => invoices.filter((i) => i.status === 'BORRADOR'),
    [invoices]
  );
  const confirmedInvoices = useMemo(
    () => invoices.filter((i) => i.status === 'CONTABILIZADA' || i.status === 'VALIDADA'),
    [invoices]
  );

  const visibleInvoices = useMemo(() => {
    const base = tab === 'draft' ? draftInvoices : confirmedInvoices;
    if (!supplierFilter) return base;
    const normFilter = supplierFilter.trim().toLowerCase();
    return base.filter((inv) => inv.supplierName.trim().toLowerCase() === normFilter);
  }, [tab, draftInvoices, confirmedInvoices, supplierFilter]);

  useEffect(() => {
    setSelectedId((prev) => {
      if (visibleInvoices.length === 0) return null;
      if (prev && visibleInvoices.some((i) => i.id === prev)) return prev;
      return visibleInvoices[0].id;
    });
  }, [visibleInvoices]);

  const selected = useMemo(
    () => visibleInvoices.find((i) => i.id === selectedId) || null,
    [visibleInvoices, selectedId]
  );

  useEffect(() => {
    setEditableItems(selected ? selected.extractedItems.map((item) => ({ ...item })) : []);
    setEditSupplierName(selected?.supplierName || '');
    setEditSupplierTaxId(selected?.supplierTaxId || '');
    setDirtyDraft(false);
    setElenaReply(null);
    setElenaWarnings([]);
    setElenaUsage(null);
    setElenaPrevItems(null);
    setFlashedLines({});
    setConfirmDiscard(false);
    setConfirmApply(false);
  }, [selected]);

  const closeManualModal = useCallback(() => {
    setManualOpen(false);
    setModalError(null);
    setMSupplier('');
    setMTaxId('');
    setMNumber('');
    setMCurrency('USD');
    setMDesc('');
    setMQty(2);
    setMUnitPrice(32);
  }, []);

  useEffect(() => {
    if (!manualOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeManualModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manualOpen, closeManualModal]);

  const suppliersDirectory = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        taxId: string;
        count: number;
        draftCount: number;
        confirmedCount: number;
        rejectedCount: number;
        totalCrc: number;
      }
    >();
    for (const inv of invoices) {
      const key = (inv.supplierTaxId || inv.supplierName).trim().toLowerCase();
      const prev = map.get(key) || {
        key,
        name: inv.supplierName,
        taxId: inv.supplierTaxId || 'Sin cédula',
        count: 0,
        draftCount: 0,
        confirmedCount: 0,
        rejectedCount: 0,
        totalCrc: 0,
      };
      if (prev.taxId === 'Sin cédula' && inv.supplierTaxId) {
        prev.taxId = inv.supplierTaxId;
      }
      prev.count += 1;
      if (inv.status === 'BORRADOR') prev.draftCount += 1;
      else if (inv.status === 'CONTABILIZADA' || inv.status === 'VALIDADA') prev.confirmedCount += 1;
      else if (inv.status === 'RECHAZADA') prev.rejectedCount += 1;
      if (inv.status !== 'RECHAZADA') {
        prev.totalCrc += inv.totalCrc;
      }
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [invoices]);

  const handleDeleteSupplier = async (sup: { name: string; taxId: string }) => {
    setBusy(true);
    setConfirmDeleteSupplierKey(null);
    setFeedback(null);
    try {
      const res = await deleteAdminSupplier({
        supplierName: sup.name,
        supplierTaxId: sup.taxId === 'Sin cédula' ? null : sup.taxId,
      });
      if (supplierFilter && supplierFilter.trim().toLowerCase() === sup.name.trim().toLowerCase()) {
        setSupplierFilter(null);
      }
      setFeedback({
        type: 'ok',
        text: `Proveedor "${res.supplierName}" eliminado (${res.deletedCount} registro(s) sin contabilizar borrados).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos eliminar ese proveedor',
      });
    } finally {
      setBusy(false);
    }
  };

  const [isDragging, setIsDragging] = useState(false);

  const processFile = async (file: File) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await extractSupplierInvoiceFile(file);
      setTab('draft');
      setSelectedId(res.invoice.id);
      setFeedback({
        type: 'ok',
        text: `Elena (AG-04) procesó "${file.name}" (${res.invoice.extractedItems.length} líneas · ${formatCrc(res.invoice.totalCrc)}). Revisá los destinos antes de sumar a bodega.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos leer la factura',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    await processFile(file);
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (busy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await processFile(file);
    }
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mSupplier.trim() || !mDesc.trim()) {
      setModalError('Completá el nombre del proveedor y el insumo comprado.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await createManualSupplierInvoice({
        supplierName: mSupplier.trim(),
        supplierTaxId: mTaxId.trim() || undefined,
        invoiceNumber: mNumber.trim() || undefined,
        currency: mCurrency,
        lines: [
          {
            sku: `PROV-${Date.now().toString().slice(-4)}`,
            description: mDesc.trim(),
            qty: mQty,
            unitPriceOrig: mUnitPrice,
          },
        ],
      });
      closeManualModal();
      setSupplierFilter(null);
      setTab('draft');
      setSelectedId(res.invoice.id);
      setFeedback({
        type: 'ok',
        text: `Borrador de factura creado con tasa Hacienda CR. Revisalo y tocá Confirmar para sumar al stock.`,
      });
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos guardar el borrador');
    } finally {
      setBusy(false);
    }
  };

  const handleItemFieldChange = (
    idx: number,
    patch: Partial<Pick<SupplierInvoiceItem, 'description' | 'qty' | 'unitCostCrc'>>
  ) => {
    setDirtyDraft(true);
    setEditableItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nextQty = patch.qty !== undefined ? Math.max(1, Math.round(patch.qty)) : item.qty;
        const nextUnit =
          patch.unitCostCrc !== undefined
            ? Math.max(0, Math.round(patch.unitCostCrc))
            : item.unitCostCrc;
        return {
          ...item,
          ...patch,
          qty: nextQty,
          unitCostCrc: nextUnit,
          lineTotalCrc: nextQty * nextUnit,
        };
      })
    );
  };

  const liveTotals = useMemo(() => {
    if (!selected) return { subtotal: 0, tax: 0, total: 0, stockUnits: 0 };
    const subtotalFromLines = editableItems.reduce(
      (sum, it) => sum + Math.max(0, Math.round(it.qty * it.unitCostCrc)),
      0
    );
    const linesDiffer =
      selected.status === 'BORRADOR' &&
      editableItems.length > 0 &&
      Math.abs(subtotalFromLines - selected.subtotalCrc) > 1;
    const subtotal = linesDiffer ? subtotalFromLines : selected.subtotalCrc;
    const tax = linesDiffer
      ? Math.round(Math.max(0, subtotal - selected.discountCrc) * 0.13)
      : selected.taxCrc;
    const total = linesDiffer
      ? Math.max(0, subtotal - selected.discountCrc) + tax
      : selected.totalCrc;
    const stockUnits = editableItems
      .filter((it) => it.action === 'LINK_SUPPLY' || it.action === 'CREATE_SUPPLY')
      .reduce((sum, it) => sum + Math.max(1, it.qty), 0);
    return { subtotal, tax, total, stockUnits };
  }, [selected, editableItems]);

  const buildFallbackNewSupplyDraft = (item: SupplierInvoiceItem, idx: number): SupplierNewSupplyDraft => {
    const raw = item.description || 'Insumo nuevo';
    const norm = raw.toLowerCase();
    const isFilament =
      /\b(filamento|bobina|rollo|pla\+?|petg|asa|abs|tpu|silk|1\.75\s*mm)\b/.test(norm) &&
      !/\b(hotend|boquilla|nozzle|tornillo|inserto|iman|neodimio|cama\s*pei|adhesivo)\b/.test(norm);
    const supplyType: SupplierNewSupplyDraft['supplyType'] = isFilament
      ? 'FILAMENTO'
      : /\b(cama\s*pei|pei)\b/.test(norm)
      ? 'CAMA_PEI'
      : /\b(adhesivo|fijador)\b/.test(norm)
      ? 'ADHESIVO'
      : /\b(boquilla|nozzle)\b/.test(norm) && !/\bhotend\b/.test(norm)
      ? 'BOQUILLA'
      : 'REPUESTO';
    const polymer: SupplierNewSupplyDraft['polymer'] = !isFilament
      ? null
      : normalizePolymerValue(raw) ?? 'PLA';
    const cleanName = raw
      .replace(/\s*Promo\s*:\s*\d+\s*-\s*3dpaintcr/gi, '')
      .replace(/\s*-\s*3dpaintcr\b/gi, '')
      .trim()
      .slice(0, 120);
    const unitCost = Math.max(200, Number(item.unitCostCrc || 9200));
    return {
      name: cleanName,
      sku: `${(item.sku || `INS-${idx + 1}`).replace(/[^a-zA-Z0-9-]+/g, '-').toUpperCase().slice(0, 24)}-${idx + 1}`,
      supplyType,
      polymer,
      usageScope: 'SOLO_TALLER',
      imageUrl: null,
      colorName: '',
      priceCrc: Math.ceil((unitCost * 1.45) / 100) * 100,
      minStock: 3,
    };
  };

  const handleItemActionChange = (idx: number, nextValue: string) => {
    setDirtyDraft(true);
    setEditableItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (nextValue === 'EXPENSE_ONLY') {
          return { ...item, action: 'EXPENSE_ONLY', supplyId: null, newSupplyDraft: null };
        }
        if (nextValue === 'CREATE_SUPPLY' || nextValue === 'CREATE_SUPPLY_WORKSHOP' || nextValue === 'CREATE_SUPPLY_STORE') {
          const scope = nextValue === 'CREATE_SUPPLY_STORE' ? 'VENTA_Y_TALLER' : 'SOLO_TALLER';
          const baseDraft = item.newSupplyDraft || buildFallbackNewSupplyDraft(item, idx);
          return {
            ...item,
            action: 'CREATE_SUPPLY',
            supplyId: null,
            newSupplyDraft: { ...baseDraft, usageScope: scope },
          };
        }
        return { ...item, action: 'LINK_SUPPLY', supplyId: nextValue, newSupplyDraft: null };
      })
    );
  };

  const handleNewSupplyDraftChange = (
    idx: number,
    patch: Partial<SupplierNewSupplyDraft>
  ) => {
    setDirtyDraft(true);
    setEditableItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const base = item.newSupplyDraft || buildFallbackNewSupplyDraft(item, idx);
        const nextType = patch.supplyType ?? base.supplyType;
        return {
          ...item,
          newSupplyDraft: {
            ...base,
            ...patch,
            supplyType: nextType,
            polymer:
              nextType === 'FILAMENTO'
                ? (patch.polymer !== undefined ? patch.polymer : base.polymer || 'PLA+')
                : null,
          },
        };
      })
    );
  };

  const handleUploadDraftImage = async (idx: number, file: File | undefined) => {
    if (!file) return;
    setUploadingDraftIdx(idx);
    setFeedback(null);
    try {
      const res = await uploadAdminCatalogImage(file);
      handleNewSupplyDraftChange(idx, { imageUrl: res.imageUrl });
      setFeedback({ type: 'ok', text: 'Foto adjuntada al insumo nuevo.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos subir la foto del insumo',
      });
    } finally {
      setUploadingDraftIdx(null);
    }
  };

  const handleElenaAssist = async (overrideInstruction?: string) => {
    if (!selected) return;
    const inst = (overrideInstruction ?? elenaInput).trim();
    setElenaBusy(true);
    setFeedback(null);
    if (!overrideInstruction) setElenaInput('');
    try {
      const prevSnapshot = editableItems.map((it) => ({ ...it }));
      const res = await assistSupplierInvoiceWithElena(selected.id, {
        instruction: inst,
        items: editableItems,
      });
      setElenaReply(res.reply);
      setElenaWarnings(res.warnings || []);
      if (res.aiUsage) setElenaUsage(res.aiUsage);
      if (res.changedIndices.length > 0) {
        setElenaPrevItems(prevSnapshot);
        setEditableItems(res.items);
        setDirtyDraft(true);
        const flash: Record<number, boolean> = {};
        for (const idx of res.changedIndices) flash[idx] = true;
        setFlashedLines(flash);
        window.setTimeout(() => setFlashedLines({}), 3500);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Elena no pudo revisar la factura',
      });
    } finally {
      setElenaBusy(false);
    }
  };

  const handleUndoElena = () => {
    if (!elenaPrevItems) return;
    setEditableItems(elenaPrevItems);
    setElenaPrevItems(null);
    setFlashedLines({});
    setElenaReply('Se restauraron las líneas anteriores antes del ajuste de Elena.');
  };

  const handleSaveDraft = async () => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await saveSupplierInvoiceDraft(selected.id, {
        supplierName: editSupplierName.trim() || selected.supplierName,
        supplierTaxId: editSupplierTaxId.trim() || null,
        items: editableItems,
      });
      setInvoices((prev) => prev.map((inv) => (inv.id === res.invoice.id ? res.invoice : inv)));
      setDirtyDraft(false);
      setFeedback({
        type: 'ok',
        text: 'Borrador guardado con las líneas y vínculos actualizados (sin modificar el stock todavía).',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos guardar los cambios del borrador',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmInvoice = async () => {
    if (!selected) return;
    setConfirmApply(false);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await confirmSupplierInvoice(selected.id, editableItems);
      setFeedback({
        type: 'ok',
        text: `Factura contabilizada. Se sumaron +${res.unitsAdded} unidades al inventario y Kardex.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos confirmar la factura',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async () => {
    if (!selected) return;
    setConfirmDiscard(false);
    setBusy(true);
    setFeedback(null);
    try {
      await discardSupplierInvoice(selected.id);
      setFeedback({ type: 'ok', text: 'Borrador descartado sin modificar inventario.' });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos descartar el borrador',
      });
    } finally {
      setBusy(false);
    }
  };

  const activeSupplies = useMemo(
    () => supplies.filter((s) => s.isActive !== false),
    [supplies]
  );

  const destinationOptions = useMemo(
    () => [
      { value: 'EXPENSE_ONLY', label: 'Solo gasto de taller (sin sumar stock)' },
      { value: 'CREATE_SUPPLY_WORKSHOP', label: '+ Crear insumo · Solo uso interno taller (oculto en tienda)' },
      { value: 'CREATE_SUPPLY_STORE', label: '+ Crear insumo · Publicar en tienda y taller' },
      ...activeSupplies.map((s) => ({
        value: s.id,
        label: `Vincular: ${s.name} (${s.stockQty} uds.${s.usageScope === 'SOLO_TALLER' ? ' · Solo taller' : ''})`,
      })),
    ],
    [activeSupplies]
  );

  const lineBreakdown = useMemo(() => {
    let linked = 0;
    let created = 0;
    let expenses = 0;
    for (const it of editableItems) {
      if (it.action === 'LINK_SUPPLY' && it.supplyId) linked += 1;
      else if (it.action === 'CREATE_SUPPLY') created += 1;
      else expenses += 1;
    }
    return { linked, created, expenses };
  }, [editableItems]);

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => setTab('draft')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'draft'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Por revisar ({draftInvoices.length})
      </button>
      <button
        type="button"
        onClick={() => setTab('confirmed')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'confirmed'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Validadas ({confirmedInvoices.length})
      </button>
      <button
        type="button"
        onClick={() => setTab('directory')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'directory'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Proveedores ({suppliersDirectory.length})
      </button>
    </div>
  );

  const headerRight = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".xml,.pdf,image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleFileSelected}
      />
      <button
        type="button"
        onClick={() => {
          setModalError(null);
          setManualOpen(true);
        }}
        className="btn-ghost inline-flex items-center gap-1.5 rounded-full border border-[var(--hairline)] px-3.5 py-1.5 text-xs font-medium"
      >
        <Plus className="h-3.5 w-3.5" />
        Captura manual
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => fileInputRef.current?.click()}
        className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
      >
        <Upload className="h-3.5 w-3.5" />
        {busy ? 'Leyendo con Elena...' : 'Subir XML / PDF o foto'}
      </button>
    </>
  );

  return (
    <AdminLayout
      title="Proveedores y facturas"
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

      {tab === 'directory' ? (
        <section className="matte-card rounded-2xl p-5">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Directorio de proveedores CR
          </h2>
          {suppliersDirectory.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-muted)]">
              Subí tu primera Factura Electrónica (.XML) o compra manual para poblar el directorio.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {suppliersDirectory.map((sup) => {
                const canDelete = sup.confirmedCount === 0;
                const confirming = confirmDeleteSupplierKey === sup.key;
                return (
                  <div
                    key={sup.key}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-4 transition hover:border-[var(--accent)]/40"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSupplierFilter(sup.name);
                        setTab(sup.draftCount > 0 ? 'draft' : 'confirmed');
                      }}
                      className="text-left"
                    >
                      <p className="text-sm font-bold text-[var(--text-primary)]">{sup.name}</p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">Cédula: {sup.taxId}</p>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[var(--text-secondary)]">
                          {sup.draftCount > 0 && `${sup.draftCount} borrador`}
                          {sup.confirmedCount > 0 && `${sup.draftCount > 0 ? ' · ' : ''}${sup.confirmedCount} contabilizada(s)`}
                          {sup.rejectedCount > 0 &&
                            `${sup.draftCount > 0 || sup.confirmedCount > 0 ? ' · ' : ''}${sup.rejectedCount} descartada(s)`}
                        </span>
                        <strong className="text-[var(--accent)]">{formatCrc(sup.totalCrc)}</strong>
                      </div>
                    </button>

                    <div className="flex items-center justify-between border-t border-[var(--hairline)] pt-2.5">
                      {confirming ? (
                        <div className="flex w-full items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[var(--status-danger)]">¿Eliminar registro(s)?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSupplierKey(null)}
                              className="btn-ghost rounded-lg px-2 py-1 text-[11px]"
                            >
                              No
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteSupplier(sup)}
                              className="rounded-lg bg-[var(--status-danger)] px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Sí, eliminar
                            </button>
                          </div>
                        </div>
                      ) : canDelete ? (
                        <>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {sup.draftCount === 0 ? 'Solo descartadas' : 'Sin contabilizar'}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteSupplierKey(sup.key)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--status-danger)]/35 bg-[var(--status-danger)]/10 px-2.5 py-1 text-[11px] font-semibold text-[var(--status-danger)] hover:bg-[var(--status-danger)] hover:text-white"
                          >
                            <Trash2 className="h-3 w-3" />
                            Eliminar
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] text-[var(--status-ok)]">
                          Con historial en Kardex (protegido)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {/* Zona persistente de arrastrar y soltar */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDropFile}
            onClick={() => !busy && fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed px-4 py-3 text-xs transition ${
              isDragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                : 'border-[var(--hairline-strong)] bg-[var(--bg-surface)]/80 hover:border-[var(--accent)]/60'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <Upload className="h-4 w-4 text-[var(--accent)]" />
              <span className="font-medium text-[var(--text-primary)]">
                {busy
                  ? 'Elena (AG-04) está leyendo el documento...'
                  : isDragging
                  ? 'Soltá aquí la factura para procesarla con Elena'
                  : 'Arrastrá y soltá aquí una nueva factura (.XML, .PDF o foto) o hacé clic para subir'}
              </span>
            </div>
            {supplierFilter && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSupplierFilter(null);
                }}
                className="badge-info cursor-pointer"
              >
                Proveedor: {supplierFilter} ×
              </button>
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Lista izquierda de facturas */}
          <section className="matte-card rounded-2xl p-4 space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {tab === 'draft' ? 'Facturas por revisar' : 'Facturas contabilizadas'}
            </p>
            {loading && visibleInvoices.length === 0 ? (
              <div className="h-28 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
            ) : visibleInvoices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--hairline)] p-6 text-center text-xs text-[var(--text-muted)]">
                <FileSpreadsheet className="mx-auto mb-2 h-6 w-6 text-[var(--accent)]" />
                No hay facturas en esta pestaña. Subí un `.XML` de Hacienda CR v4.4 o usá Captura manual.
              </div>
            ) : (
              visibleInvoices.map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => setSelectedId(inv.id)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    inv.id === selected?.id
                      ? 'border-[var(--accent)]/60 bg-[var(--accent-soft)]/25'
                      : 'border-[var(--hairline)] bg-[var(--bg-elevated)]/60 hover:border-[var(--accent)]/30'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[var(--text-primary)]">{inv.supplierName}</span>
                    <span className="font-mono text-[11px] text-[var(--accent)]">{inv.currency}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {inv.invoiceNumber || 'Sin consecutivo'} · {inv.invoiceDate}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className={inv.status === 'CONTABILIZADA' ? 'badge-success' : 'badge-warn'}>
                      {INVOICE_STATUS_LABELS[inv.status] || inv.status}
                    </span>
                    <strong className="text-[var(--text-primary)]">{formatCrc(inv.totalCrc)}</strong>
                  </div>
                </button>
              ))
            )}
          </section>

          {/* Panel derecho: Ingreso a bodega (lectura de Elena AG-04) */}
          {selected ? (
            <section className="matte-card rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hairline)] pb-3.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    Ingreso a bodega (lectura de Elena · AG-04)
                  </h2>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selected.fileUrl && (
                    <a
                      href={getSupplierInvoiceFileUrl(selected.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-ghost inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] px-3 py-1 text-xs font-semibold text-[var(--accent)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Ver archivo original
                    </a>
                  )}
                  {selected.exchangeRateUsed && (
                    <span className="badge-info">
                      Tasa Hacienda: ₡{selected.exchangeRateUsed.toFixed(2)} / $1
                    </span>
                  )}
                  {selected.aiUsage ? (
                    <AiUsageBadge usage={selected.aiUsage} />
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">Consumo sin registro</span>
                  )}
                </div>
              </div>

              {/* Copiloto interactivo Elena (AG-04) para facturas en borrador */}
              {selected.status === 'BORRADOR' && (
                <div className="rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-elevated)]/75 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-[var(--accent)]" />
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        Copiloto Elena · Corregir vínculos y auditar líneas
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {elenaPrevItems && (
                        <button
                          type="button"
                          onClick={handleUndoElena}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Deshacer
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={elenaBusy || busy}
                        onClick={() =>
                          handleElenaAssist(
                            'Revisá y corregí los vínculos de todas las líneas respetando polímero y color exacto; creá nuevo insumo cuando el color no exista en bodega.'
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                      >
                        <Wand2 className="h-3 w-3" />
                        {elenaBusy ? 'Revisando...' : 'Corregir vínculos por color'}
                      </button>
                      <button
                        type="button"
                        disabled={elenaBusy || busy}
                        onClick={() =>
                          handleElenaAssist(
                            'Corregí los vínculos por color y limpiá las descripciones largas dejando nombres limpios de catálogo.'
                          )
                        }
                        className="btn-ghost rounded-lg border border-[var(--hairline)] px-2.5 py-1 text-[11px] font-semibold"
                      >
                        Limpiar nombres de líneas
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={elenaInput}
                      disabled={elenaBusy || busy}
                      onChange={(e) => setElenaInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleElenaAssist();
                        }
                      }}
                      placeholder='Ej: "Marcá envío como solo gasto", "Pasá todas las líneas a crear nuevo insumo" o "Auditá los totales"'
                      className="input-matte min-w-0 flex-1 rounded-xl px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={elenaBusy || busy}
                      onClick={() => handleElenaAssist()}
                      className="btn-accent inline-flex shrink-0 items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      {elenaBusy ? 'Aplicando…' : 'Aplicar'}
                    </button>
                  </div>

                  {elenaReply && (
                    <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]/80 p-2.5 text-xs space-y-2">
                      <AiMarkdownText
                        content={elenaReply}
                        className="text-xs leading-relaxed text-[var(--text-primary)]"
                      />
                      {elenaWarnings.length > 0 && (
                        <div className="space-y-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)]/20 p-2 text-[11px] text-[var(--text-secondary)]">
                          {elenaWarnings.map((w, i) => (
                            <p key={i} className="flex items-start gap-1.5">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              <span>{w}</span>
                            </p>
                          ))}
                        </div>
                      )}
                      {elenaUsage && <AiUsageBadge usage={elenaUsage} />}
                    </div>
                  )}
                </div>
              )}

              {/* Paso 1: Proveedor y cédula */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  1. Proveedor y cédula (Hacienda CR)
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">Proveedor reconocido</p>
                    {selected.status === 'BORRADOR' ? (
                      <input
                        type="text"
                        value={editSupplierName}
                        onChange={(e) => {
                          setEditSupplierName(e.target.value);
                          setDirtyDraft(true);
                        }}
                        className="input-matte mt-1 w-full rounded-lg px-2.5 py-1 text-xs font-bold"
                      />
                    ) : (
                      <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                        {selected.supplierName}
                      </p>
                    )}
                  </div>
                  <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] text-[var(--text-muted)]">Cédula Hacienda CR</p>
                      {selected.haciendaVerified && (
                        <span className="text-[11px] font-semibold text-[var(--status-ok)]">
                          Activa
                        </span>
                      )}
                    </div>
                    {selected.status === 'BORRADOR' ? (
                      <input
                        type="text"
                        value={editSupplierTaxId}
                        onChange={(e) => {
                          setEditSupplierTaxId(e.target.value);
                          setDirtyDraft(true);
                        }}
                        placeholder="Opcional (ej: 3101...)"
                        className="input-matte mt-1 w-full rounded-lg px-2.5 py-1 font-mono text-xs font-bold"
                      />
                    ) : (
                      <p className="mt-0.5 font-mono text-sm font-bold text-[var(--text-primary)]">
                        {selected.supplierTaxId || 'No indicada'}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Paso 2: Qué entra a bodega y qué es gasto */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                    2. Qué entra a bodega y qué es gasto de taller ({editableItems.length} líneas)
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="badge-success">{lineBreakdown.linked} vinculadas</span>
                    <span className="badge-info">{lineBreakdown.created} insumos nuevos</span>
                    {lineBreakdown.expenses > 0 && (
                      <span className="badge-warn">{lineBreakdown.expenses} gastos</span>
                    )}
                  </div>
                </div>
                <div className="mt-2 space-y-2.5">
                  {editableItems.map((item, idx) => {
                    const currentVal =
                      item.action === 'LINK_SUPPLY' && item.supplyId
                        ? item.supplyId
                        : item.action === 'CREATE_SUPPLY'
                        ? item.newSupplyDraft?.usageScope === 'VENTA_Y_TALLER'
                          ? 'CREATE_SUPPLY_STORE'
                          : 'CREATE_SUPPLY_WORKSHOP'
                        : item.action;
                    return (
                      <div
                        key={idx}
                        className={`rounded-xl border bg-[var(--bg-elevated)]/70 p-3.5 space-y-2.5 transition ${
                          flashedLines[idx]
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/70'
                            : 'border-[var(--hairline)]'
                        }`}
                      >
                        {selected.status === 'BORRADOR' ? (
                          <>
                            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_84px_126px]">
                              <div>
                                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                                  Descripción (SKU: {item.sku})
                                </label>
                                <input
                                  type="text"
                                  value={item.description}
                                  onChange={(e) =>
                                    handleItemFieldChange(idx, { description: e.target.value })
                                  }
                                  className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs font-medium"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                                  Cant.
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={item.qty}
                                  onChange={(e) =>
                                    handleItemFieldChange(idx, {
                                      qty: Number(e.target.value) || 1,
                                    })
                                  }
                                  className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-[10px] font-medium text-[var(--text-muted)]">
                                  Costo unit. (₡)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={item.unitCostCrc}
                                  onChange={(e) =>
                                    handleItemFieldChange(idx, {
                                      unitCostCrc: Number(e.target.value) || 0,
                                    })
                                  }
                                  className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="w-full max-w-md">
                                <CustomSelect
                                  value={currentVal}
                                  onChange={(v) => handleItemActionChange(idx, v)}
                                  options={destinationOptions}
                                />
                              </div>
                              <p className="text-xs font-bold text-[var(--status-ok)]">
                                Subtotal línea: {formatCrc(item.qty * item.unitCostCrc)}
                              </p>
                            </div>

                            {item.action === 'CREATE_SUPPLY' && (() => {
                              const draft = item.newSupplyDraft || buildFallbackNewSupplyDraft(item, idx);
                              return (
                                <div className="rounded-xl border border-[var(--accent)]/35 bg-[var(--bg-surface)]/90 p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
                                      Ficha limpia que se creará en bodega (editable)
                                    </span>
                                    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-canvas)] p-0.5 text-[10px]">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleNewSupplyDraftChange(idx, { usageScope: 'SOLO_TALLER' })
                                        }
                                        className={`rounded-full px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                                          (draft.usageScope || 'SOLO_TALLER') === 'SOLO_TALLER'
                                            ? 'bg-[var(--accent)] text-white'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        Solo taller (oculto en tienda)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleNewSupplyDraftChange(idx, { usageScope: 'VENTA_Y_TALLER' })
                                        }
                                        className={`rounded-full px-2.5 py-0.5 font-semibold transition cursor-pointer ${
                                          draft.usageScope === 'VENTA_Y_TALLER'
                                            ? 'bg-[var(--status-ok)] text-white'
                                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                        }`}
                                      >
                                        Tienda y taller
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px]">
                                    <div>
                                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                        Nombre limpio en catálogo
                                      </label>
                                      <input
                                        type="text"
                                        value={draft.name}
                                        onChange={(e) =>
                                          handleNewSupplyDraftChange(idx, { name: e.target.value })
                                        }
                                        className="input-matte w-full rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                        Tipo de insumo
                                      </label>
                                      <CustomSelect
                                        value={draft.supplyType}
                                        onChange={(v) =>
                                          handleNewSupplyDraftChange(idx, {
                                            supplyType: v as SupplierNewSupplyDraft['supplyType'],
                                          })
                                        }
                                        options={[
                                          { value: 'FILAMENTO', label: 'Filamento 3D' },
                                          { value: 'REPUESTO', label: 'Repuesto' },
                                          { value: 'BOQUILLA', label: 'Boquilla' },
                                          { value: 'CAMA_PEI', label: 'Cama PEI' },
                                          { value: 'ADHESIVO', label: 'Adhesivo' },
                                        ]}
                                      />
                                    </div>
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-4">
                                    {draft.supplyType === 'FILAMENTO' && (
                                      <div>
                                        <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                          Polímero
                                        </label>
                                        <CustomSelect
                                          value={draft.polymer || 'PLA'}
                                          onChange={(v) =>
                                            handleNewSupplyDraftChange(idx, {
                                              polymer: v as SupplierNewSupplyDraft['polymer'],
                                            })
                                          }
                                          options={POLYMER_SELECT_OPTIONS}
                                        />
                                      </div>
                                    )}
                                    <div>
                                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                        Color / variante
                                      </label>
                                      <input
                                        type="text"
                                        value={draft.colorName || ''}
                                        onChange={(e) =>
                                          handleNewSupplyDraftChange(idx, { colorName: e.target.value })
                                        }
                                        placeholder="Ej: Pure Gold / 3×6 mm"
                                        className="input-matte w-full rounded-lg px-2 py-1.5 text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                        Precio venta (₡)
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        value={draft.priceCrc}
                                        onChange={(e) =>
                                          handleNewSupplyDraftChange(idx, {
                                            priceCrc: Math.max(0, Number(e.target.value) || 0),
                                          })
                                        }
                                        className="input-matte w-full rounded-lg px-2 py-1.5 text-xs font-semibold"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">
                                        SKU nuevo
                                      </label>
                                      <input
                                        type="text"
                                        value={draft.sku}
                                        onChange={(e) =>
                                          handleNewSupplyDraftChange(idx, { sku: e.target.value })
                                        }
                                        className="input-matte w-full rounded-lg px-2 py-1.5 font-mono text-[11px]"
                                      />
                                    </div>
                                  </div>
                                  <div
                                    onDragOver={(e) => e.preventDefault()}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const f = e.dataTransfer.files?.[0];
                                      if (f) void handleUploadDraftImage(idx, f);
                                    }}
                                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-dashed border-[var(--hairline-strong)] bg-[var(--bg-canvas)]/70 p-2"
                                  >
                                    <div className="flex min-w-0 items-center gap-2.5">
                                      {draft.imageUrl ? (
                                        <img
                                          src={draft.imageUrl}
                                          alt={draft.name}
                                          className="h-11 w-11 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                                        />
                                      ) : (
                                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]">
                                          <Upload className="h-4 w-4" />
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <p className="text-[11px] font-semibold text-[var(--text-primary)]">
                                          {draft.imageUrl
                                            ? 'Foto lista para catálogo'
                                            : draft.usageScope === 'VENTA_Y_TALLER'
                                            ? 'Foto del producto (recomendada para tienda)'
                                            : 'Foto del insumo (opcional para uso interno)'}
                                        </p>
                                        <p className="text-[10px] text-[var(--text-muted)]">
                                          Arrastrá una foto aquí o subila antes de confirmar la factura.
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--hairline)] px-2.5 py-1.5 text-[11px] font-semibold">
                                        <Upload className="h-3 w-3 text-[var(--accent)]" />
                                        <span>
                                          {uploadingDraftIdx === idx
                                            ? 'Subiendo...'
                                            : draft.imageUrl
                                            ? 'Cambiar foto'
                                            : 'Subir foto'}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp"
                                          className="hidden"
                                          disabled={uploadingDraftIdx === idx}
                                          onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            e.target.value = '';
                                            void handleUploadDraftImage(idx, f);
                                          }}
                                        />
                                      </label>
                                      {draft.imageUrl && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleNewSupplyDraftChange(idx, { imageUrl: null })
                                          }
                                          className="rounded-lg border border-[var(--hairline)] p-1.5 text-[var(--text-muted)] hover:text-red-400 cursor-pointer"
                                          aria-label="Quitar foto"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </>
                        ) : (
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-[var(--text-primary)]">
                                {item.description}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                SKU: {item.sku} · Cantidad: <strong>+{item.qty} uds.</strong>
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-xs font-bold text-[var(--status-ok)]">
                                {formatCrc(item.lineTotalCrc)}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Unit: {formatCrc(item.unitCostCrc)}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Paso 3: Totales convertidos */}
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-4 text-xs space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  3. Totales en colones (Hacienda CR)
                </p>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>Subtotal</span>
                  <span>{formatCrc(liveTotals.subtotal)}</span>
                </div>
                {selected.discountCrc > 0 && (
                  <div className="flex justify-between text-[var(--status-ok)]">
                    <span>Descuento factura</span>
                    <span>−{formatCrc(selected.discountCrc)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>IVA 13 % factura</span>
                  <span>{formatCrc(liveTotals.tax)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--hairline)] pt-2 text-base font-extrabold text-[var(--accent)]">
                  <span>Total factura</span>
                  <span>{formatCrc(liveTotals.total)}</span>
                </div>
              </div>

              {selected.status === 'BORRADOR' && (
                <div className="space-y-2.5 pt-1">
                  {confirmDiscard ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--status-danger)]/45 bg-[var(--status-danger)]/10 p-3 text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        ¿Seguro que querés descartar esta factura de {selected.supplierName}? No se modificará el stock.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDiscard(false)}
                          className="btn-ghost rounded-lg px-3 py-1.5 text-xs"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleDiscard}
                          className="rounded-lg bg-[var(--status-danger)] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Sí, descartar
                        </button>
                      </div>
                    </div>
                  ) : confirmApply ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-soft)]/25 p-3 text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Se contabilizará por {formatCrc(liveTotals.total)} y se sumarán{' '}
                        <strong>+{liveTotals.stockUnits} uds.</strong> al inventario y Kardex.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmApply(false)}
                          className="btn-ghost rounded-lg px-3 py-1.5 text-xs"
                        >
                          Revisar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleConfirmInvoice}
                          className="btn-accent rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                        >
                          Confirmar ingreso
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDiscard(true)}
                          className="btn-ghost inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] px-4 py-2.5 text-xs font-medium text-[var(--status-danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Descartar
                        </button>
                        {dirtyDraft && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleSaveDraft}
                            className="btn-ghost inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/50 bg-[var(--accent-soft)]/25 px-4 py-2.5 text-xs font-semibold text-[var(--accent)]"
                          >
                            <Save className="h-3.5 w-3.5" />
                            Guardar borrador corregido
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmApply(true)}
                        className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Confirmar compra y sumar al stock →
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          ) : (
            <section
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDropFile}
              onClick={() => !busy && fileInputRef.current?.click()}
              className={`matte-card flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center transition ${
                isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                  : 'border-[var(--hairline-strong)] hover:border-[var(--accent)]/60'
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Upload className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {busy
                    ? 'Elena (AG-04) está leyendo el documento...'
                    : isDragging
                    ? 'Soltá aquí tu factura para procesarla con Elena'
                    : 'Arrastrá y soltá una factura (.XML, .PDF o foto) o hacé clic aquí'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Elena extrae proveedor, cédula, líneas y totales en colones o dólares automáticamente.
                </p>
              </div>
            </section>
          )}
          </div>
        </div>
      )}

      {/* Modal captura manual */}
      {manualOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Registrar factura de proveedor"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={closeManualModal}
        >
          <form
            onSubmit={handleManualCreate}
            className="matte-card w-full max-w-md rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Registrar factura de proveedor
              </h3>
              <button type="button" onClick={closeManualModal}>
                <X className="h-4 w-4" />
              </button>
            </div>
            {modalError && <div className="alert-danger text-xs">{modalError}</div>}
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Proveedor *</label>
              <input
                type="text"
                required
                value={mSupplier}
                onChange={(e) => setMSupplier(e.target.value)}
                placeholder="Ej: Nanow SRL (Pritonic)"
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Cédula jurídica (opcional)
                </label>
                <input
                  type="text"
                  value={mTaxId}
                  onChange={(e) => setMTaxId(e.target.value)}
                  placeholder="3102750319"
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Moneda *</label>
                <CustomSelect
                  value={mCurrency}
                  onChange={(v) => setMCurrency(v as 'CRC' | 'USD')}
                  options={[
                    { value: 'USD', label: 'Dólares (USD → CRC)' },
                    { value: 'CRC', label: 'Colones (CRC)' },
                  ]}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Número de factura (opcional)
              </label>
              <input
                type="text"
                value={mNumber}
                onChange={(e) => setMNumber(e.target.value)}
                placeholder="Ej: FAC-9184"
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                Producto / insumo comprado *
              </label>
              <input
                type="text"
                required
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Ej: Polymaker ASA 1 kg Blanco"
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Cantidad *</label>
                <input
                  type="number"
                  min={1}
                  value={mQty}
                  onChange={(e) => setMQty(Math.max(1, Number(e.target.value) || 1))}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Precio unitario ({mCurrency}) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={mUnitPrice}
                  onChange={(e) => setMUnitPrice(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeManualModal}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button type="submit" disabled={busy} className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold">
                Crear borrador
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
