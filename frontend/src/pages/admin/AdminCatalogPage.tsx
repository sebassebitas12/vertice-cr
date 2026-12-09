import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AiMarkdownText from '../../components/ui/AiMarkdownText';
import AiUsageBadge from '../../components/ui/AiUsageBadge';
import {
  Bot,
  Boxes,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  askInventoryAssistant,
  createAdminProduct,
  createAdminSupply,
  fetchAdminProducts,
  fetchAdminSupplies,
  fetchKardexMovements,
  generateAdminProductAiDraft,
  getKardexExportCsvUrl,
  KARDEX_REASONS,
  PRODUCT_CATEGORIES,
  recordKardexMovement,
  toggleAdminProductPublish,
  updateAdminProduct,
  updateAdminSupply,
  uploadAdminCatalogImage,
  type AiUsageInfo,
  type AdminProduct,
  type AdminSuppliesResponse,
  type AdminSupply,
  type InventoryAssistantResponse,
  type KardexMovement,
  type KardexReasonCode,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';

type CatalogTab = 'supplies' | 'products' | 'kardex';
type StockFilter = 'all' | 'low' | 'critical' | 'ok';

const POLYMER_CHIPS = ['Todos', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'Repuestos'] as const;

const SUPPLY_TYPE_OPTIONS = [
  { value: 'FILAMENTO', label: 'Filamento 3D' },
  { value: 'BOQUILLA', label: 'Boquilla' },
  { value: 'CAMA_PEI', label: 'Cama PEI / Superficie' },
  { value: 'ADHESIVO', label: 'Adhesivo / Fijador' },
  { value: 'REPUESTO', label: 'Repuesto de impresora' },
] as const;

const SUPPLY_TYPE_LABELS: Record<string, string> = {
  FILAMENTO: 'Filamento',
  BOQUILLA: 'Boquilla',
  CAMA_PEI: 'Cama PEI',
  ADHESIVO: 'Adhesivo',
  REPUESTO: 'Repuesto',
};

type SupplyTypeKey = (typeof SUPPLY_TYPE_OPTIONS)[number]['value'];

const KARDEX_REASON_LABELS: Record<string, string> = {
  SUPPLIER_RESTOCK: 'Reposición de proveedor',
  PRODUCTION_CONSUMPTION: 'Consumo en producción',
  DAMAGED_SPOILED: 'Merma o bobina dañada',
  CUSTOMER_RETURN: 'Devolución de cliente',
  PHYSICAL_COUNT: 'Conteo físico de bodega',
  INTERNAL_CALIBRATION: 'Calibración interna',
  ORDER_SALE: 'Venta en tienda',
  ORDER_CANCEL_RESTORE: 'Reintegro por cancelación',
};

const STOCK_FILTER_OPTIONS = [
  { value: 'all', label: 'Todos los estados' },
  { value: 'low', label: 'Bajo mínimo y críticos' },
  { value: 'critical', label: 'Solo críticos (≤ 1 ud.)' },
  { value: 'ok', label: 'Óptimos' },
];

export default function AdminCatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as CatalogTab) || 'supplies';
  const initialStock = (searchParams.get('stock') as StockFilter) || 'all';

  const [tab, setTab] = useState<CatalogTab>(initialTab);
  const [stockFilter, setStockFilter] = useState<StockFilter>(initialStock);
  const [polymerChip, setPolymerChip] = useState<string>('Todos');
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [sortByInvested, setSortByInvested] = useState(false);

  const [suppliesData, setSuppliesData] = useState<AdminSuppliesResponse | null>(null);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [kardex, setKardex] = useState<KardexMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmHideId, setConfirmHideId] = useState<string | null>(null);

  // Modal Ajustar Stock (Kardex)
  const [adjustSupply, setAdjustSupply] = useState<AdminSupply | null>(null);
  const [adjustReason, setAdjustReason] = useState<KardexReasonCode>('SUPPLIER_RESTOCK');
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'sub'>('add');
  const [adjustQtyDraft, setAdjustQtyDraft] = useState<string>('5');
  const [adjustNotes, setAdjustNotes] = useState<string>('');

  // Modal Editar Insumo (sin stock_qty directo)
  const [editSupply, setEditSupply] = useState<AdminSupply | null>(null);
  const [editName, setEditName] = useState('');
  const [editSupplyType, setEditSupplyType] = useState<SupplyTypeKey>('FILAMENTO');
  const [editPolymer, setEditPolymer] = useState<string>('PLA+');
  const [editColorName, setEditColorName] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editCost, setEditCost] = useState(0);
  const [editPrice, setEditPrice] = useState(0);
  const [editMinStock, setEditMinStock] = useState(3);

  // Modal Editar Pieza 3D
  const [editProduct, setEditProduct] = useState<AdminProduct | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [editProdDesc, setEditProdDesc] = useState('');
  const [editProdCategory, setEditProdCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [editProdPolymer, setEditProdPolymer] = useState<'PLA+' | 'PETG' | 'ASA' | 'ABS' | 'TPU'>('PLA+');
  const [editProdPrice, setEditProdPrice] = useState(9500);
  const [editProdCost, setEditProdCost] = useState(4500);
  const [editProdHours, setEditProdHours] = useState(2);
  const [editProdImageUrl, setEditProdImageUrl] = useState('');
  const [editProdFeatured, setEditProdFeatured] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Modal Crear Nuevo (Insumo o Pieza 3D)
  const [createOpen, setCreateOpen] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newSupplyType, setNewSupplyType] = useState<SupplyTypeKey>('FILAMENTO');
  const [newColorName, setNewColorName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newPolymer, setNewPolymer] = useState<'PLA+' | 'PETG' | 'ASA' | 'ABS' | 'TPU'>('PLA+');
  const [newCost, setNewCost] = useState(4500);
  const [newPrice, setNewPrice] = useState(9500);
  const [newStock, setNewStock] = useState(5);
  const [newMinStock, setNewMinStock] = useState(3);
  const [newCategory, setNewCategory] = useState<string>(PRODUCT_CATEGORIES[3]);
  const [newEstHours, setNewEstHours] = useState(2);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [draftUsage, setDraftUsage] = useState<AiUsageInfo | null>(null);

  // Panel AG-05 Bruno (Analista de Bodega)
  const [brunoOpen, setBrunoOpen] = useState(false);
  const [brunoQuestion, setBrunoQuestion] = useState('');
  const [brunoLoading, setBrunoLoading] = useState(false);
  const [brunoData, setBrunoData] = useState<InventoryAssistantResponse | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, pRes, kRes] = await Promise.all([
        fetchAdminSupplies(),
        fetchAdminProducts(),
        fetchKardexMovements(60),
      ]);
      setSuppliesData(sRes);
      setProducts(pRes.items);
      setKardex(kRes.items);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cargar el inventario',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const closeCreateModal = useCallback(() => {
    setCreateOpen(false);
    setDraftUsage(null);
    setModalError(null);
    setNewSku('');
    setNewName('');
    setNewSupplyType('FILAMENTO');
    setNewColorName('');
    setNewDescription('');
    setNewImageUrl('');
    setNewCost(4500);
    setNewPrice(9500);
    setNewStock(5);
    setNewMinStock(3);
    setNewEstHours(2);
  }, []);

  useEffect(() => {
    if (!adjustSupply && !editSupply && !editProduct && !createOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAdjustSupply(null);
        setEditSupply(null);
        setEditProduct(null);
        if (createOpen) closeCreateModal();
        setModalError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adjustSupply, editSupply, editProduct, createOpen, closeCreateModal]);

  const handleTabChange = (next: CatalogTab) => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  const supplies = useMemo(() => suppliesData?.items || [], [suppliesData]);

  const totalUnits = useMemo(
    () => supplies.reduce((acc, s) => acc + Number(s.stockQty || 0), 0),
    [supplies]
  );

  const filteredSupplies = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = supplies.filter((s) => {
      if (q && !s.name.toLowerCase().includes(q) && !s.sku.toLowerCase().includes(q)) {
        return false;
      }
      if (polymerChip === 'Repuestos') {
        if (s.supplyType === 'FILAMENTO') return false;
      } else if (polymerChip !== 'Todos') {
        if (String(s.polymer || '').toUpperCase() !== polymerChip.toUpperCase()) return false;
      }
      if (stockFilter === 'critical') return s.stockQty <= 1;
      if (stockFilter === 'low') return s.stockQty <= s.minStock;
      if (stockFilter === 'ok') return s.stockQty > s.minStock;
      return true;
    });

    if (sortByInvested) {
      return [...list].sort((a, b) => b.stockQty * b.costCrc - a.stockQty * a.costCrc);
    }
    return list;
  }, [supplies, search, polymerChip, stockFilter, sortByInvested]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, search]);

  const openAdjustModal = (supply: AdminSupply, defaultDelta = 5) => {
    setModalError(null);
    setAdjustSupply(supply);
    setAdjustReason(defaultDelta > 0 ? 'SUPPLIER_RESTOCK' : 'PRODUCTION_CONSUMPTION');
    setAdjustDirection(defaultDelta >= 0 ? 'add' : 'sub');
    setAdjustQtyDraft(String(Math.max(1, Math.abs(defaultDelta))));
    setAdjustNotes('');
  };

  const selectedReasonMeta = useMemo(
    () => KARDEX_REASONS.find((r) => r.value === adjustReason) || KARDEX_REASONS[0],
    [adjustReason]
  );

  const adjustMagnitude = Math.max(0, Math.round(Math.abs(Number(adjustQtyDraft) || 0)));
  const computedDelta =
    selectedReasonMeta.sign === -1
      ? -adjustMagnitude
      : selectedReasonMeta.sign === 1
      ? adjustMagnitude
      : adjustDirection === 'sub'
      ? -adjustMagnitude
      : adjustMagnitude;

  const handleApplyMovement = async () => {
    if (!adjustSupply) return;
    if (computedDelta === 0) {
      setModalError('La cantidad del ajuste debe ser distinta de 0.');
      return;
    }
    if (adjustSupply.stockQty + computedDelta < 0) {
      setModalError('El nuevo saldo no puede quedar negativo. Revisá la cantidad.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      await recordKardexMovement({
        supplyId: adjustSupply.id,
        reasonCode: adjustReason,
        qtyDelta: computedDelta,
        notes: adjustNotes.trim() || undefined,
      });
      setFeedback({
        type: 'ok',
        text: `Kardex actualizado para ${adjustSupply.name} (${computedDelta > 0 ? '+' : ''}${computedDelta} ud.).`,
      });
      setAdjustSupply(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos registrar el movimiento');
    } finally {
      setBusy(false);
    }
  };

  const openEditModal = (s: AdminSupply) => {
    setModalError(null);
    setEditSupply(s);
    setEditName(s.name);
    const validType: SupplyTypeKey = SUPPLY_TYPE_OPTIONS.some((o) => o.value === s.supplyType)
      ? (s.supplyType as SupplyTypeKey)
      : 'FILAMENTO';
    setEditSupplyType(validType);
    setEditPolymer(s.polymer || 'PLA+');
    setEditColorName(s.colorName || '');
    setEditImageUrl(s.imageUrl || '');
    setEditIsActive(s.isActive !== false);
    setEditCost(s.costCrc);
    setEditPrice(s.priceCrc);
    setEditMinStock(s.minStock);
  };

  const handleSaveEdit = async () => {
    if (!editSupply) return;
    if (editName.trim().length < 2) {
      setModalError('El nombre del insumo debe tener al menos 2 caracteres.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      await updateAdminSupply(editSupply.id, {
        name: editName.trim(),
        supplyType: editSupplyType,
        polymer: editSupplyType === 'FILAMENTO' ? editPolymer : null,
        colorName: editColorName.trim() || null,
        imageUrl: editImageUrl.trim() || null,
        isActive: editIsActive,
        costCrc: editCost,
        priceCrc: editPrice,
        minStock: editMinStock,
      });
      setFeedback({ type: 'ok', text: `Datos de ${editName.trim()} actualizados.` });
      setEditSupply(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos actualizar el insumo');
    } finally {
      setBusy(false);
    }
  };

  const openEditProductModal = (p: AdminProduct) => {
    setModalError(null);
    setEditProduct(p);
    setEditProdName(p.name);
    setEditProdDesc(p.description || '');
    setEditProdCategory(
      (PRODUCT_CATEGORIES as readonly string[]).includes(p.category)
        ? p.category
        : PRODUCT_CATEGORIES[3]
    );
    const poly = (['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'].includes(p.defaultPolymer)
      ? p.defaultPolymer
      : 'PLA+') as 'PLA+' | 'PETG' | 'ASA' | 'ABS' | 'TPU';
    setEditProdPolymer(poly);
    setEditProdPrice(p.basePriceCrc);
    setEditProdCost(p.unitCostCrc || 0);
    setEditProdHours(p.estHours || 2);
    setEditProdImageUrl(p.imageUrl || '');
    setEditProdFeatured(Boolean(p.isFeatured));
  };

  const handleSaveEditProduct = async () => {
    if (!editProduct) return;
    if (editProdName.trim().length < 2) {
      setModalError('El nombre de la pieza debe tener al menos 2 caracteres.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      await updateAdminProduct(editProduct.id, {
        name: editProdName.trim(),
        description: editProdDesc.trim(),
        category: editProdCategory,
        defaultPolymer: editProdPolymer,
        basePriceCrc: editProdPrice,
        unitCostCrc: editProdCost,
        estHours: editProdHours,
        imageUrl: editProdImageUrl.trim() || null,
        isFeatured: editProdFeatured,
      });
      setFeedback({ type: 'ok', text: `Pieza 3D "${editProdName.trim()}" actualizada.` });
      setEditProduct(null);
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos actualizar la pieza 3D');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadImageFile = async (
    file: File | undefined,
    onUrl: (url: string) => void
  ) => {
    if (!file) return;
    setUploadingImage(true);
    setModalError(null);
    try {
      const res = await uploadAdminCatalogImage(file);
      onUrl(res.imageUrl);
      setFeedback({ type: 'ok', text: 'Imagen subida correctamente.' });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos subir la imagen');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAiFillProduct = async () => {
    if (newName.trim().length < 2) {
      setModalError(
        'Escribí primero el nombre de la pieza 3D para que la IA complete los detalles.'
      );
      return;
    }
    setAiDrafting(true);
    setModalError(null);
    try {
      const { draft, aiUsage } = await generateAdminProductAiDraft({
        name: newName.trim(),
        notes: newDescription.trim() || undefined,
      });
      setDraftUsage(aiUsage);
      if (!newSku.trim()) setNewSku(draft.sku);
      setNewCategory(draft.category);
      setNewPolymer(draft.defaultPolymer);
      setNewDescription(draft.description);
      setNewEstHours(draft.estHours);
      setNewCost(draft.unitCostCrc);
      setNewPrice(draft.basePriceCrc);
      setFeedback({
        type: 'ok',
        text: 'Ficha técnica completada. Revisá el precio y subí una foto si deseás.',
      });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos generar la sugerencia con IA');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setModalError('Indicá el nombre del registro.');
      return;
    }
    if (tab !== 'products' && !newSku.trim()) {
      setModalError('Completá el código SKU del insumo.');
      return;
    }
    setBusy(true);
    setModalError(null);
    setFeedback(null);
    try {
      if (tab === 'products') {
        const slug = newName
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const resolvedSku =
          newSku.trim() || `P3D-${slug.slice(0, 12).toUpperCase()}-${Date.now().toString().slice(-3)}`;
        await createAdminProduct({
          slug: `${slug}-${Date.now().toString().slice(-4)}`,
          sku: resolvedSku,
          name: newName.trim(),
          description: newDescription.trim() || undefined,
          category: newCategory,
          defaultPolymer: newPolymer,
          basePriceCrc: newPrice,
          unitCostCrc: newCost,
          estHours: newEstHours,
          imageUrl: newImageUrl.trim() || null,
          isPublished: false,
        });
        setFeedback({ type: 'ok', text: `Pieza 3D "${newName.trim()}" creada en borrador.` });
      } else {
        await createAdminSupply({
          sku: newSku.trim(),
          name: newName.trim(),
          supplyType: newSupplyType,
          polymer: newSupplyType === 'FILAMENTO' ? newPolymer : null,
          colorName: newColorName.trim() || null,
          costCrc: newCost,
          priceCrc: newPrice,
          stockQty: newStock,
          minStock: newMinStock,
          imageUrl: newImageUrl.trim() || null,
        });
        setFeedback({ type: 'ok', text: `Insumo "${newName.trim()}" agregado a bodega.` });
      }
      closeCreateModal();
      await loadData();
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos crear el registro');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublish = async (p: AdminProduct) => {
    setBusy(true);
    setConfirmHideId(null);
    try {
      await toggleAdminProductPublish(p.id, !p.isPublished);
      setFeedback({
        type: 'ok',
        text: `"${p.name}" ${!p.isPublished ? 'publicada en /tienda' : 'ocultada de la tienda'}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos cambiar la visibilidad',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAskBruno = async (customQ?: string) => {
    const qToSend = (customQ ?? brunoQuestion).trim();
    setBrunoOpen(true);
    setBrunoLoading(true);
    if (customQ === undefined || customQ === brunoQuestion) {
      setBrunoQuestion('');
    }
    try {
      const res = await askInventoryAssistant(qToSend);
      setBrunoData(res);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bruno no pudo analizar el inventario',
      });
    } finally {
      setBrunoLoading(false);
    }
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => handleTabChange('supplies')}
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
          tab === 'supplies'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Filamentos e insumos ({supplies.length})
      </button>
      <button
        type="button"
        onClick={() => handleTabChange('products')}
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
          tab === 'products'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Piezas 3D ({products.length})
      </button>
      <button
        type="button"
        onClick={() => handleTabChange('kardex')}
        className={`rounded-full px-3.5 py-1 font-semibold transition ${
          tab === 'kardex'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Kardex
      </button>
    </div>
  );

  const headerRight = (
    <>
      <button
        type="button"
        onClick={() => handleAskBruno('')}
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
      >
        <Bot className="h-3.5 w-3.5" />
        Bruno IA (bodega)
      </button>
      <button
        type="button"
        onClick={() => {
          setModalError(null);
          setCreateOpen(true);
        }}
        className="btn-accent inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold"
      >
        <Plus className="h-3.5 w-3.5" />
        {tab === 'products' ? 'Nueva pieza 3D' : 'Nuevo insumo'}
      </button>
    </>
  );

  return (
    <AdminLayout
      title="Catálogo e inventario"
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

      {/* Panel desplegable de AG-05 Bruno (Analista de Bodega) */}
      {brunoOpen && (
        <section className="mb-5 rounded-2xl border border-[var(--accent)]/45 bg-[var(--bg-surface)] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Bruno · Analista de Bodega (AG-05)
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Consultá reposición sugerida y rotación sobre el Kardex real.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBrunoOpen(false)}
              aria-label="Cerrar panel de Bruno"
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskBruno(brunoQuestion);
            }}
            className="mt-3 flex gap-2"
          >
            <input
              type="text"
              value={brunoQuestion}
              onChange={(e) => setBrunoQuestion(e.target.value)}
              placeholder="Ej: ¿Cuánto necesito invertir para reponer los filamentos críticos?"
              className="input-matte flex-1 rounded-xl px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={brunoLoading}
              className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Send className="h-3.5 w-3.5" />
              {brunoLoading ? 'Analizando...' : 'Consultar'}
            </button>
          </form>

          {brunoData && (
            <div className="mt-3.5 space-y-3">
              <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 space-y-2">
                <AiMarkdownText
                  content={brunoData.answer}
                  className="text-xs leading-relaxed text-[var(--text-primary)]"
                />
                <AiUsageBadge usage={brunoData.aiUsage} />
              </div>
              {brunoData.reorderPlan.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {brunoData.reorderPlan.slice(0, 6).map((item) => (
                    <div
                      key={item.supplyId}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--text-primary)]">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Stock {item.stockQty} · Pedir +{item.recommendedOrderQty} (
                          {formatCrc(item.estimatedCostCrc)})
                        </p>
                      </div>
                      <span
                        className={item.urgency === 'CRITICO' ? 'badge-danger' : 'badge-warn'}
                      >
                        {item.urgency === 'CRITICO' ? 'Crítico' : 'Bajo'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 3 Tarjetas KPI clicables (Mockup 12) */}
      {tab === 'supplies' && (
        <section className="mb-5 grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => {
              setStockFilter('all');
              setSortByInvested(false);
            }}
            className="matte-card rounded-2xl p-4 text-left transition hover:border-[var(--accent)]/40"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Stock disponible en bodega</span>
              <span className="font-semibold text-[var(--status-ok)]">
                {suppliesData?.summary.totalSkus ?? 0} productos
              </span>
            </div>
            <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {totalUnits} unidades
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Total de bobinas y repuestos listos para vender o imprimir
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStockFilter('low');
              setSortByInvested(false);
            }}
            className={`matte-card rounded-2xl p-4 text-left transition ${
              (suppliesData?.summary.lowOrCriticalCount ?? 0) > 0
                ? 'border-[var(--accent)]/50 bg-[var(--accent-soft)]/20'
                : 'hover:border-[var(--accent)]/40'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Por agotarse (pedir pronto)</span>
              <span className="font-semibold text-[var(--status-danger)]">Bajo mínimo</span>
            </div>
            <p className="mt-2 text-2xl font-bold text-[var(--accent)]">
              {suppliesData?.summary.lowOrCriticalCount ?? 0} productos
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Clic para filtrar solo los insumos que requieren reposición
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setStockFilter('all');
              setSortByInvested((v) => !v);
            }}
            className="matte-card rounded-2xl p-4 text-left transition hover:border-[var(--accent)]/40"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Dinero invertido en stock</span>
              <span className="text-[var(--text-muted)]">Costo compra</span>
            </div>
            <p className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
              {formatCrc(suppliesData?.summary.investedTotalCrc ?? 0)}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {sortByInvested
                ? 'Ordenado de mayor a menor valor invertido'
                : 'Valor total actual de tu inventario en bodega'}
            </p>
          </button>
        </section>
      )}

      {/* Pestaña 1: Filamentos e insumos */}
      {tab === 'supplies' && (
        <section className="matte-card rounded-2xl p-4 sm:p-5">
          {/* Barra FILTRAR */}
          <div className="flex flex-col gap-3 border-b border-[var(--hairline)] pb-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar producto o código..."
                  className="input-matte w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {POLYMER_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setPolymerChip(chip)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      polymerChip === chip
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                        : 'border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <div className="w-full sm:w-56">
              <CustomSelect
                value={stockFilter}
                onChange={(v) => setStockFilter(v as StockFilter)}
                options={STOCK_FILTER_OPTIONS}
              />
            </div>
          </div>

          {/* Tabla escritorio */}
          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--hairline)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="pb-2.5 pr-3">Insumo / SKU</th>
                  <th className="pb-2.5 px-3">Polímero</th>
                  <th className="pb-2.5 px-3">Precio</th>
                  <th className="pb-2.5 px-3">Existencia</th>
                  <th className="pb-2.5 px-3">Estado</th>
                  <th className="pb-2.5 pl-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--hairline)]">
                {loading && filteredSupplies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      Cargando inventario...
                    </td>
                  </tr>
                ) : filteredSupplies.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      No hay insumos que coincidan con este filtro.
                    </td>
                  </tr>
                ) : (
                  filteredSupplies.map((s) => {
                    const isCritical = s.stockQty <= 1;
                    const isLow = !isCritical && s.stockQty <= s.minStock;
                    return (
                      <tr
                        key={s.id}
                        onClick={() => openEditModal(s)}
                        className="cursor-pointer transition hover:bg-[var(--bg-elevated)]/60"
                      >
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-3">
                            {s.imageUrl ? (
                              <img
                                src={s.imageUrl}
                                alt={s.name}
                                className="h-10 w-10 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                                <Boxes className="h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--text-primary)]">{s.name}</p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {s.sku}
                                {s.diameterMm ? ` · ${s.diameterMm} mm` : ''}
                                {!s.isActive ? ' · Archivado' : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[var(--text-secondary)]">
                          {s.polymer || SUPPLY_TYPE_LABELS[s.supplyType] || s.supplyType}
                        </td>
                        <td className="py-3 px-3 font-semibold text-[var(--text-primary)]">
                          {formatCrc(s.priceCrc)}
                        </td>
                        <td className="py-3 px-3">
                          <p
                            className={`font-bold ${
                              isCritical
                                ? 'text-[var(--status-danger)]'
                                : isLow
                                ? 'text-[var(--accent)]'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {s.stockQty} uds.
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Mínimo: {s.minStock}
                          </p>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={
                              isCritical
                                ? 'badge-danger'
                                : isLow
                                ? 'badge-warn'
                                : 'badge-success'
                            }
                          >
                            {isCritical ? 'Crítico · Reponer' : isLow ? 'Bajo mínimo' : 'Óptimo'}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openAdjustModal(s, 5)}
                              className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)]/30 px-2.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
                            >
                              Ajustar stock
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(s)}
                              className="btn-ghost inline-flex items-center gap-1 rounded-lg border border-[var(--hairline)] px-2.5 py-1.5 text-xs"
                            >
                              <Edit3 className="h-3 w-3" />
                              Editar
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Tarjetas rápidas móvil (390 px · Mockup 12) */}
          <div className="mt-4 space-y-2.5 md:hidden">
            {filteredSupplies.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--hairline)] py-8 text-center text-xs text-[var(--text-muted)]">
                No hay insumos que coincidan con este filtro.
              </p>
            ) : (
              filteredSupplies.map((s) => {
              const isCritical = s.stockQty <= 1;
              const isLow = !isCritical && s.stockQty <= s.minStock;
              return (
                <div
                  key={s.id}
                  className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {s.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {s.sku} · {formatCrc(s.priceCrc)} · Mín. {s.minStock}
                      </p>
                    </div>
                    <span
                      className={
                        isCritical ? 'badge-danger' : isLow ? 'badge-warn' : 'badge-success'
                      }
                    >
                      {s.stockQty} ud.
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(s)}
                      className="btn-ghost rounded-lg border border-[var(--hairline)] px-3 py-1.5 text-xs"
                    >
                      Editar
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openAdjustModal(s, -1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-sm font-bold"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => openAdjustModal(s, 1)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] text-sm font-bold text-[var(--accent)]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              );
              })
            )}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-[var(--hairline)] pt-3 text-[11px] text-[var(--text-muted)]">
            <span>
              Mostrando {filteredSupplies.length} de {supplies.length} insumos
            </span>
            <span>Cada cambio genera un registro inmutable en el Kardex</span>
          </div>
        </section>
      )}

      {/* Pestaña 2: Piezas 3D */}
      {tab === 'products' && (
        <section className="matte-card rounded-2xl p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar pieza 3D o categoría..."
                className="input-matte w-full rounded-xl py-2 pl-8 pr-3 text-xs"
              />
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Publicar u ocultar refleja al instante en la tienda pública.
            </p>
          </div>

          <div className="space-y-2">
            {filteredProducts.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[var(--hairline)] py-8 text-center text-xs text-[var(--text-muted)]">
                No hay piezas 3D que coincidan con la búsqueda.
              </p>
            ) : (
              filteredProducts.map((p) => (
                <div
                  key={p.id}
                  onClick={() => openEditProductModal(p)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3.5 transition hover:border-[var(--accent)]/45 hover:bg-[var(--bg-elevated)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        className="h-12 w-12 shrink-0 rounded-xl border border-[var(--hairline)] object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                        <Boxes className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </p>
                        {p.isFeatured && <span className="badge-info">Portada</span>}
                      </div>
                      <p className="text-xs text-[var(--text-muted)]">
                        {p.category} · {p.defaultPolymer} · {formatCrc(p.basePriceCrc)} · {p.estHours} h
                      </p>
                    </div>
                  </div>
                  <div
                    className="flex flex-wrap items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className={p.isPublished ? 'badge-success' : 'badge-warn'}>
                      {p.isPublished ? 'Publicada' : 'Oculta'}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditProductModal(p)}
                      className="btn-ghost inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </button>
                    {confirmHideId === p.id ? (
                      <div className="flex items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-2.5 py-1 text-xs">
                        <span className="font-medium text-[var(--text-primary)]">¿Ocultar?</span>
                        <button
                          type="button"
                          onClick={() => setConfirmHideId(null)}
                          className="btn-ghost rounded-lg px-2 py-0.5 text-[11px]"
                        >
                          No
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleTogglePublish(p)}
                          className="rounded-lg bg-[var(--status-danger)] px-2 py-0.5 text-[11px] font-semibold text-white"
                        >
                          Sí, ocultar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          p.isPublished ? setConfirmHideId(p.id) : handleTogglePublish(p)
                        }
                        className="btn-ghost rounded-xl px-3 py-1.5 text-xs font-semibold"
                      >
                        {p.isPublished ? 'Ocultar' : 'Publicar'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Pestaña 3: Kardex inmutable (solo lectura) */}
      {tab === 'kardex' && (
        <section className="matte-card rounded-2xl p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Historial de Kardex (solo lectura)
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Trazabilidad inmutable de entradas, salidas y conteos de bodega.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadData}
                className="btn-ghost inline-flex items-center gap-1.5 rounded-xl border border-[var(--hairline)] px-3 py-1.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Actualizar
              </button>
              <a
                href={getKardexExportCsvUrl()}
                className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar Kardex CSV
              </a>
            </div>
          </div>

          <div className="space-y-2">
            {kardex.length === 0 ? (
              <p className="py-8 text-center text-xs text-[var(--text-muted)]">
                Aún no hay movimientos registrados en el Kardex.
              </p>
            ) : (
              kardex.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/55 p-3 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {m.supplyImageUrl ? (
                      <img
                        src={m.supplyImageUrl}
                        alt={m.supplyName || 'Insumo'}
                        className="h-10 w-10 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                        <Boxes className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {m.supplyName || m.sku || 'Insumo'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {KARDEX_REASON_LABELS[m.reasonCode] || m.reasonCode} · {m.actorName}
                        {m.notes ? ` · ${m.notes}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className={m.qtyDelta > 0 ? 'badge-success' : 'badge-danger'}>
                      {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta} ud.
                    </span>
                    <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                      {new Date(m.createdAt).toLocaleString('es-CR', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* Modal Ajustar stock (Kardex controlado) */}
      {adjustSupply && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setAdjustSupply(null)}
        >
          <div
            role="dialog"
            aria-label={`Ajustar stock de ${adjustSupply.name}`}
            className="matte-card w-full max-w-md rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Ajustar stock en Kardex
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {adjustSupply.name} (actual: {adjustSupply.stockQty} uds.)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustSupply(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {modalError && <div className="alert-danger text-xs">{modalError}</div>}
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Motivo predefinido *
                </label>
                <CustomSelect
                  value={adjustReason}
                  onChange={(v) => setAdjustReason(v as KardexReasonCode)}
                  options={KARDEX_REASONS.map((r) => ({ value: r.value, label: r.label }))}
                />
              </div>

              {selectedReasonMeta.sign === 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Dirección del conteo físico *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAdjustDirection('add')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        adjustDirection === 'add'
                          ? 'border-[var(--status-ok)] bg-[var(--status-ok)]/15 text-[var(--status-ok)]'
                          : 'border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      + Sumar sobrante
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustDirection('sub')}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        adjustDirection === 'sub'
                          ? 'border-[var(--status-danger)] bg-[var(--status-danger)]/15 text-[var(--status-danger)]'
                          : 'border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      }`}
                    >
                      − Restar faltante
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Cantidad (unidades) *
                </label>
                <input
                  type="number"
                  min={1}
                  value={adjustQtyDraft}
                  onChange={(e) => setAdjustQtyDraft(e.target.value)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm font-semibold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Nota o factura (opcional)
                </label>
                <input
                  type="text"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder="Ej: Factura #4082 o conteo de viernes"
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-2.5 text-xs">
                <span className="text-[var(--text-muted)]">Nuevo saldo calculado:</span>
                <strong
                  className={
                    adjustSupply.stockQty + computedDelta < 0
                      ? 'text-[var(--status-danger)]'
                      : 'text-[var(--text-primary)]'
                  }
                >
                  {adjustSupply.stockQty + computedDelta} uds.
                </strong>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustSupply(null)}
                  className="btn-ghost rounded-xl px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleApplyMovement}
                  className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Aplicar movimiento
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Insumo (bloquea stock_qty directo) */}
      {editSupply && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setEditSupply(null)}
        >
          <div
            role="dialog"
            aria-label={`Editar ${editSupply.name}`}
            className="matte-card w-full max-w-md rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Editar datos de {editSupply.sku}
              </h3>
              <button
                type="button"
                onClick={() => setEditSupply(null)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Las existencias solo se modifican desde Ajustar stock para proteger el Kardex.
            </p>
            <div className="mt-4 space-y-3">
              {modalError && <div className="alert-danger text-xs">{modalError}</div>}
              <div className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-2.5">
                {editImageUrl ? (
                  <img
                    src={editImageUrl}
                    alt={editName}
                    className="h-14 w-14 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                    <Boxes className="h-5 w-5" />
                  </div>
                )}
                <div className="flex-1 space-y-1">
                  <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold">
                    <Upload className="h-3 w-3 text-[var(--accent)]" />
                    {uploadingImage ? 'Subiendo...' : 'Cambiar / subir foto'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingImage}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        handleUploadImageFile(f, setEditImageUrl);
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    placeholder="O pegá una URL de imagen..."
                    className="input-matte w-full rounded-lg px-2 py-1 text-[11px]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Nombre *</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Tipo *</label>
                  <CustomSelect
                    value={editSupplyType}
                    onChange={(v) => setEditSupplyType(v as SupplyTypeKey)}
                    options={SUPPLY_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                  />
                </div>
                {editSupplyType === 'FILAMENTO' ? (
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">Polímero</label>
                    <CustomSelect
                      value={editPolymer}
                      onChange={setEditPolymer}
                      options={[
                        { value: 'PLA+', label: 'PLA+' },
                        { value: 'PETG', label: 'PETG' },
                        { value: 'ASA', label: 'ASA' },
                        { value: 'ABS', label: 'ABS' },
                        { value: 'TPU', label: 'TPU' },
                      ]}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">Color / variante</label>
                    <input
                      type="text"
                      value={editColorName}
                      onChange={(e) => setEditColorName(e.target.value)}
                      placeholder="Ej: 0.4 mm latón"
                      className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>
              {editSupplyType === 'FILAMENTO' && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Color de bobina</label>
                  <input
                    type="text"
                    value={editColorName}
                    onChange={(e) => setEditColorName(e.target.value)}
                    placeholder="Ej: Negro mate"
                    className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Costo (₡)</label>
                  <input
                    type="number"
                    min={0}
                    value={editCost}
                    onChange={(e) => setEditCost(Number(e.target.value) || 0)}
                    className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Precio (₡)</label>
                  <input
                    type="number"
                    min={0}
                    value={editPrice}
                    onChange={(e) => setEditPrice(Number(e.target.value) || 0)}
                    className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Mínimo</label>
                  <input
                    type="number"
                    min={0}
                    value={editMinStock}
                    onChange={(e) => setEditMinStock(Number(e.target.value) || 0)}
                    className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Insumo activo y visible en tienda/bodega</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditSupply(null)}
                  className="btn-ghost rounded-xl px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveEdit}
                  className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  Guardar cambios
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Pieza 3D */}
      {editProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar pieza 3D"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={() => setEditProduct(null)}
        >
          <div
            className="matte-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Edit3 className="h-4 w-4 text-[var(--accent)]" />
                Editar pieza 3D
              </h3>
              <button
                type="button"
                onClick={() => setEditProduct(null)}
                className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && <div className="alert-danger text-xs">{modalError}</div>}

            <div className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3">
              {editProdImageUrl ? (
                <img
                  src={editProdImageUrl}
                  alt={editProdName}
                  className="h-16 w-16 shrink-0 rounded-xl border border-[var(--hairline)] object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-[var(--hairline)] bg-[var(--bg-surface)] text-[var(--accent)]">
                  <Boxes className="h-6 w-6" />
                </div>
              )}
              <div className="flex-1 space-y-1.5">
                <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold">
                  <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {uploadingImage ? 'Subiendo foto...' : 'Cambiar / subir foto'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleUploadImageFile(f, setEditProdImageUrl);
                    }}
                  />
                </label>
                <input
                  type="text"
                  value={editProdImageUrl}
                  onChange={(e) => setEditProdImageUrl(e.target.value)}
                  placeholder="O pegá una URL de imagen..."
                  className="input-matte w-full rounded-lg px-2.5 py-1.5 text-[11px]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Nombre *</label>
              <input
                type="text"
                value={editProdName}
                onChange={(e) => setEditProdName(e.target.value)}
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Categoría *</label>
                <CustomSelect
                  value={editProdCategory}
                  onChange={setEditProdCategory}
                  options={PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Polímero *</label>
                <CustomSelect
                  value={editProdPolymer}
                  onChange={(v) => setEditProdPolymer(v as typeof editProdPolymer)}
                  options={[
                    { value: 'PLA+', label: 'PLA+' },
                    { value: 'PETG', label: 'PETG' },
                    { value: 'ASA', label: 'ASA' },
                    { value: 'ABS', label: 'ABS' },
                    { value: 'TPU', label: 'TPU' },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Descripción y detalles</label>
              <textarea
                rows={3}
                maxLength={1000}
                value={editProdDesc}
                onChange={(e) => setEditProdDesc(e.target.value)}
                placeholder="Dimensiones, uso recomendado y acabado de la pieza..."
                className="input-matte w-full resize-none rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Costo (₡)</label>
                <input
                  type="number"
                  min={0}
                  value={editProdCost}
                  onChange={(e) => setEditProdCost(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Precio venta (₡)</label>
                <input
                  type="number"
                  min={0}
                  value={editProdPrice}
                  onChange={(e) => setEditProdPrice(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Horas est.</label>
                <input
                  type="number"
                  min={0.2}
                  step={0.1}
                  value={editProdHours}
                  onChange={(e) => setEditProdHours(Number(e.target.value) || 1)}
                  className="input-matte w-full rounded-xl px-2.5 py-2 text-xs"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={editProdFeatured}
                onChange={(e) => setEditProdFeatured(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>Destacar esta pieza en la portada principal</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditProduct(null)}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || uploadingImage}
                onClick={handleSaveEditProduct}
                className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold"
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Crear Nuevo Insumo / Pieza 3D */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Crear nuevo artículo de catálogo"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          onClick={closeCreateModal}
        >
          <form
            onSubmit={handleCreateItem}
            className="matte-card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <Boxes className="h-4 w-4 text-[var(--accent)]" />
                {tab === 'products' ? 'Nueva pieza 3D de catálogo' : 'Nuevo filamento o insumo'}
              </h3>
              <button
                type="button"
                onClick={closeCreateModal}
                className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && <div className="alert-danger text-xs">{modalError}</div>}

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs text-[var(--text-secondary)]">Nombre *</label>
                {tab === 'products' && (
                  <button
                    type="button"
                    disabled={aiDrafting}
                    onClick={handleAiFillProduct}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
                  >
                    <Sparkles className={`h-3 w-3 ${aiDrafting ? 'animate-spin' : ''}`} />
                    {aiDrafting ? 'Completando...' : 'Completar con IA'}
                  </button>
                )}
              </div>
              {draftUsage && tab === 'products' && (
                <div className="mb-2"><AiUsageBadge usage={draftUsage} /></div>
              )}
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  tab === 'products'
                    ? 'Ej: Soporte de pared para controles PS5'
                    : 'Ej: PETG Verde Olivo 1 kg'
                }
                className="input-matte w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-2.5">
              {newImageUrl ? (
                <img
                  src={newImageUrl}
                  alt={newName || 'Vista previa'}
                  className="h-14 w-14 shrink-0 rounded-lg border border-[var(--hairline)] object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-[var(--hairline-strong)] bg-[var(--bg-surface)] text-[var(--accent)]">
                  <Upload className="h-4 w-4" />
                </div>
              )}
              <div className="flex-1 space-y-1">
                <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold">
                  <Upload className="h-3 w-3 text-[var(--accent)]" />
                  {uploadingImage
                    ? 'Subiendo...'
                    : tab === 'products'
                    ? 'Subir foto de la pieza'
                    : 'Subir foto del insumo'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={uploadingImage}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleUploadImageFile(f, setNewImageUrl);
                    }}
                  />
                </label>
                <p className="text-[10px] text-[var(--text-muted)]">
                  JPG, PNG o WEBP (se guarda en el catálogo público).
                </p>
              </div>
            </div>

            {tab === 'products' ? (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Descripción y detalles
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Escribí los detalles o tocá 'Completar con IA' arriba..."
                  className="input-matte w-full resize-none rounded-xl px-3 py-2 text-xs"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Tipo de insumo *</label>
                  <CustomSelect
                    value={newSupplyType}
                    onChange={(v) => setNewSupplyType(v as SupplyTypeKey)}
                    options={SUPPLY_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Color / variante</label>
                  <input
                    type="text"
                    value={newColorName}
                    onChange={(e) => setNewColorName(e.target.value)}
                    placeholder="Ej: Verde Olivo / 0.4 mm"
                    className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  {tab === 'products' ? 'Código SKU (auto si queda vacío)' : 'Código SKU *'}
                </label>
                <input
                  type="text"
                  required={tab !== 'products'}
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value)}
                  placeholder={tab === 'products' ? 'Auto-generado' : 'Ej: FIL-PETG-GRN'}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              {(tab === 'products' || newSupplyType === 'FILAMENTO') && (
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Polímero *</label>
                  <CustomSelect
                    value={newPolymer}
                    onChange={(v) => setNewPolymer(v as typeof newPolymer)}
                    options={[
                      { value: 'PLA+', label: 'PLA+' },
                      { value: 'PETG', label: 'PETG' },
                      { value: 'ASA', label: 'ASA' },
                      { value: 'ABS', label: 'ABS' },
                      { value: 'TPU', label: 'TPU' },
                    ]}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Costo producción (₡) *</label>
                <input
                  type="number"
                  min={0}
                  value={newCost}
                  onChange={(e) => setNewCost(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Precio venta (₡) *</label>
                <input
                  type="number"
                  min={0}
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value) || 0)}
                  className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            {tab === 'products' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Categoría *</label>
                  <CustomSelect
                    value={newCategory}
                    onChange={setNewCategory}
                    options={PRODUCT_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Horas estimadas *</label>
                  <input
                    type="number"
                    min={0.2}
                    step={0.1}
                    value={newEstHours}
                    onChange={(e) => setNewEstHours(Number(e.target.value) || 1)}
                    className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Stock inicial</label>
                  <input
                    type="number"
                    min={0}
                    value={newStock}
                    onChange={(e) => setNewStock(Number(e.target.value) || 0)}
                    className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Stock mínimo</label>
                  <input
                    type="number"
                    min={0}
                    value={newMinStock}
                    onChange={(e) => setNewMinStock(Number(e.target.value) || 0)}
                    className="input-matte w-full rounded-xl px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeCreateModal}
                className="btn-ghost rounded-xl px-4 py-2 text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || uploadingImage}
                className="btn-accent rounded-xl px-4 py-2 text-xs font-semibold"
              >
                {tab === 'products' ? 'Crear pieza 3D' : 'Crear insumo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminLayout>
  );
}
