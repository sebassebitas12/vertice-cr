import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  confirmSupplierInvoice,
  createManualSupplierInvoice,
  discardSupplierInvoice,
  extractSupplierInvoiceFile,
  fetchAdminSupplies,
  fetchSupplierInvoices,
  type AdminSupply,
  type SupplierInvoice,
  type SupplierInvoiceItem,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

type SupplierTab = 'draft' | 'confirmed' | 'directory';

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

  const visibleInvoices = tab === 'draft' ? draftInvoices : confirmedInvoices;

  useEffect(() => {
    if (visibleInvoices.length > 0 && !visibleInvoices.some((i) => i.id === selectedId)) {
      setSelectedId(visibleInvoices[0].id);
    } else if (visibleInvoices.length === 0) {
      setSelectedId(null);
    }
  }, [visibleInvoices, selectedId]);

  const selected = useMemo(
    () => visibleInvoices.find((i) => i.id === selectedId) || null,
    [visibleInvoices, selectedId]
  );

  useEffect(() => {
    setEditableItems(selected ? selected.extractedItems.map((item) => ({ ...item })) : []);
  }, [selected]);

  const suppliersDirectory = useMemo(() => {
    const map = new Map<string, { name: string; taxId: string; count: number; totalCrc: number }>();
    for (const inv of invoices) {
      const key = inv.supplierTaxId || inv.supplierName;
      const prev = map.get(key) || {
        name: inv.supplierName,
        taxId: inv.supplierTaxId || 'Sin cédula',
        count: 0,
        totalCrc: 0,
      };
      prev.count += 1;
      prev.totalCrc += inv.totalCrc;
      map.set(key, prev);
    }
    return Array.from(map.values());
  }, [invoices]);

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
    if (!mSupplier.trim() || !mDesc.trim()) return;
    setBusy(true);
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
      setManualOpen(false);
      setMSupplier('');
      setMDesc('');
      setTab('draft');
      setSelectedId(res.invoice.id);
      setFeedback({
        type: 'ok',
        text: `Borrador de factura creado con tasa Hacienda CR. Revisalo y tocá Confirmar para sumar al stock.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos guardar el borrador',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleItemActionChange = (idx: number, nextValue: string) => {
    setEditableItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (nextValue === 'EXPENSE_ONLY') {
          return { ...item, action: 'EXPENSE_ONLY', supplyId: null };
        }
        if (nextValue === 'CREATE_SUPPLY') {
          return { ...item, action: 'CREATE_SUPPLY', supplyId: null };
        }
        return { ...item, action: 'LINK_SUPPLY', supplyId: nextValue };
      })
    );
  };

  const handleConfirmInvoice = async () => {
    if (!selected) return;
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

  const destinationOptions = useMemo(
    () => [
      { value: 'EXPENSE_ONLY', label: 'Solo gasto de taller (sin sumar stock)' },
      { value: 'CREATE_SUPPLY', label: '+ Crear nuevo insumo en bodega' },
      ...supplies.map((s) => ({
        value: s.id,
        label: `Vincular: ${s.name} (${s.stockQty} uds.)`,
      })),
    ],
    [supplies]
  );

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => setTab('draft')}
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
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
        onClick={() => setManualOpen(true)}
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
              {suppliersDirectory.map((sup) => (
                <div
                  key={sup.name}
                  className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-4"
                >
                  <p className="text-sm font-bold text-[var(--text-primary)]">{sup.name}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">Cédula: {sup.taxId}</p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">{sup.count} factura(s)</span>
                    <strong className="text-[var(--accent)]">{formatCrc(sup.totalCrc)}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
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
                      {inv.status}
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
                {selected.exchangeRateUsed && (
                  <span className="badge-info">
                    Tasa Hacienda: ₡{selected.exchangeRateUsed.toFixed(2)} / $1
                  </span>
                )}
              </div>

              {/* Paso 1: Proveedor y cédula */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  1. Proveedor y cédula (Hacienda CR)
                </p>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3">
                    <p className="text-[11px] text-[var(--text-muted)]">Proveedor reconocido</p>
                    <p className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                      {selected.supplierName}
                    </p>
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
                    <p className="mt-0.5 font-mono text-sm font-bold text-[var(--text-primary)]">
                      {selected.supplierTaxId || 'No indicada'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Paso 2: Qué entra a bodega y qué es gasto */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  2. Qué entra a bodega y qué es gasto de taller ({editableItems.length} líneas)
                </p>
                <div className="mt-2 space-y-2.5">
                  {editableItems.map((item, idx) => {
                    const currentVal =
                      item.action === 'LINK_SUPPLY' && item.supplyId
                        ? item.supplyId
                        : item.action;
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/70 p-3.5 space-y-2.5"
                      >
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

                        {selected.status === 'BORRADOR' && (
                          <div className="max-w-md">
                            <CustomSelect
                              value={currentVal}
                              onChange={(v) => handleItemActionChange(idx, v)}
                              options={destinationOptions}
                            />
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
                  <span>{formatCrc(selected.subtotalCrc)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>IVA 13 % factura</span>
                  <span>{formatCrc(selected.taxCrc)}</span>
                </div>
                <div className="flex justify-between border-t border-[var(--hairline)] pt-2 text-base font-extrabold text-[var(--accent)]">
                  <span>Total factura</span>
                  <span>{formatCrc(selected.totalCrc)}</span>
                </div>
              </div>

              {selected.status === 'BORRADOR' && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDiscard}
                    className="btn-ghost inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] px-4 py-2.5 text-xs font-medium text-[var(--status-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Descartar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConfirmInvoice}
                    className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Confirmar compra y sumar al stock →
                  </button>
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
      )}

      {/* Modal captura manual */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setManualOpen(false)}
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
              <button type="button" onClick={() => setManualOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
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
                onClick={() => setManualOpen(false)}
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
