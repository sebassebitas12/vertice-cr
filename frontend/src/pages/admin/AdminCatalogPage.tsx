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
  RotateCcw,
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
  fetchAdminQuestions,
  fetchAdminSupplies,
  fetchKardexMovements,
  generateAdminProductAiDraft,
  generateAdminSupplyAiDraft,
  getKardexExportCsvUrl,
  KARDEX_REASONS,
  moderateAdminQuestion,
  PRODUCT_CATEGORIES,
  recordKardexMovement,
  toggleAdminProductPublish,
  updateAdminProduct,
  updateAdminSupply,
  uploadAdminCatalogImage,
  type AiUsageInfo,
  type AdminProduct,
  type AdminProductQuestion,
  type AdminSuppliesResponse,
  type AdminSupply,
  type BrunoUiAction,
  type InventoryAssistantResponse,
  type KardexMovement,
  type KardexReasonCode,
  type ProductFormSnapshot,
  type SupplyFormSnapshot,
  type SupplyUsageScope,
} from '../../api/adminApi';
import AdminLayout from '../../components/admin/AdminLayout';
import CustomSelect from '../../components/ui/CustomSelect';
import { formatCrc } from '../../utils/format';
import {
  PETG_SUBTYPES,
  PLA_SUBTYPES,
  POLYMER_SELECT_OPTIONS,
  getPolymerFamily,
  getPolymerSearchTokens,
  matchesPolymerFilter,
  normalizePolymerValue,
  type FdmPolymer,
} from '../../constants/polymers';

type CatalogTab = 'supplies' | 'products' | 'kardex' | 'questions';
type StockFilter = 'all' | 'low' | 'critical' | 'ok' | 'archived' | 'workshop_only' | 'store_visible';

const POLYMER_CHIPS: ReadonlyArray<{ value: string; label: string; supplyOnly?: boolean }> = [
  { value: 'Todos', label: 'Todos' },
  { value: 'PLA_ALL', label: 'Familia PLA' },
  { value: 'PETG_ALL', label: 'PETG / CF' },
  { value: 'ASA', label: 'ASA' },
  { value: 'ABS', label: 'ABS' },
  { value: 'TPU', label: 'TPU' },
  { value: 'PA-CF', label: 'PA-CF' },
  { value: 'Repuestos', label: 'Repuestos', supplyOnly: true },
];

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
  { value: 'store_visible', label: 'Visibles en tienda y taller' },
  { value: 'workshop_only', label: 'Solo uso interno taller (ocultos en tienda)' },
  { value: 'low', label: 'Bajo mínimo y críticos (activos)' },
  { value: 'critical', label: 'Solo críticos (≤ 1 ud. activos)' },
  { value: 'ok', label: 'Óptimos (activos)' },
  { value: 'archived', label: 'Solo archivados' },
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
  const [questions, setQuestions] = useState<AdminProductQuestion[]>([]);
  const [questionFilter, setQuestionFilter] = useState<'pending' | 'all'>('pending');
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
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

  // Modal Editar Insumo (sin stock_qty directo) + IA
  const [editSupply, setEditSupply] = useState<AdminSupply | null>(null);
  const [editName, setEditName] = useState('');
  const [editSupplyType, setEditSupplyType] = useState<SupplyTypeKey>('FILAMENTO');
  const [editPolymer, setEditPolymer] = useState<string>('PLA+');
  const [editColorName, setEditColorName] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editImageBase64, setEditImageBase64] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editUsageScope, setEditUsageScope] = useState<SupplyUsageScope>('VENTA_Y_TALLER');
  const [editCost, setEditCost] = useState(0);
  const [editPrice, setEditPrice] = useState(0);
  const [editMinStock, setEditMinStock] = useState(3);
  const [editSupplyAiInput, setEditSupplyAiInput] = useState('');
  const [editSupplyAiReply, setEditSupplyAiReply] = useState<string | null>(null);
  const [editSupplyUsage, setEditSupplyUsage] = useState<AiUsageInfo | null>(null);
  const [editSupplyPrev, setEditSupplyPrev] = useState<Partial<SupplyFormSnapshot> | null>(null);

  // Modal Editar Pieza 3D + IA
  const [editProduct, setEditProduct] = useState<AdminProduct | null>(null);
  const [editProdName, setEditProdName] = useState('');
  const [editProdDesc, setEditProdDesc] = useState('');
  const [editProdCategory, setEditProdCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [editProdPolymer, setEditProdPolymer] = useState<FdmPolymer>('PLA+');
  const [editProdPrice, setEditProdPrice] = useState(9500);
  const [editProdCost, setEditProdCost] = useState(4500);
  const [editProdHours, setEditProdHours] = useState(2);
  const [editProdImageUrl, setEditProdImageUrl] = useState('');
  const [editProdImageBase64, setEditProdImageBase64] = useState('');
  const [editProdPhotos, setEditProdPhotos] = useState<Array<{ url: string; base64?: string }>>([]);
  const [editProdFeatured, setEditProdFeatured] = useState(false);
  const [editProdAiInput, setEditProdAiInput] = useState('');
  const [editProdAiReply, setEditProdAiReply] = useState<string | null>(null);
  const [editProdUsage, setEditProdUsage] = useState<AiUsageInfo | null>(null);
  const [editProdPrev, setEditProdPrev] = useState<ProductFormSnapshot | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Modal Crear Nuevo (Insumo o Pieza 3D)
  const [createOpen, setCreateOpen] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newSupplyType, setNewSupplyType] = useState<SupplyTypeKey>('FILAMENTO');
  const [newColorName, setNewColorName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newPolymer, setNewPolymer] = useState<FdmPolymer>('PLA+');
  const [newCost, setNewCost] = useState(4500);
  const [newPrice, setNewPrice] = useState(9500);
  const [newStock, setNewStock] = useState(5);
  const [newMinStock, setNewMinStock] = useState(3);
  const [newUsageScope, setNewUsageScope] = useState<SupplyUsageScope>('VENTA_Y_TALLER');
  const [newCategory, setNewCategory] = useState<string>(PRODUCT_CATEGORIES[3]);
  const [newEstHours, setNewEstHours] = useState(2);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [draftUsage, setDraftUsage] = useState<AiUsageInfo | null>(null);
  const [newImageBase64, setNewImageBase64] = useState('');
  const [newImageMime, setNewImageMime] = useState<'image/jpeg' | 'image/png' | 'image/webp' | undefined>(undefined);
  const [newProductPhotos, setNewProductPhotos] = useState<Array<{ url: string; base64?: string }>>([]);
  const [photoDragActive, setPhotoDragActive] = useState(false);
  const [productAiInput, setProductAiInput] = useState('');
  const [productAiReply, setProductAiReply] = useState<string | null>(null);
  const [productAiChanges, setProductAiChanges] = useState<Array<{ field: string; label: string; value: string }>>([]);
  const [productPrevForm, setProductPrevForm] = useState<ProductFormSnapshot | null>(null);
  const [supplyPrevForm, setSupplyPrevForm] = useState<SupplyFormSnapshot | null>(null);
  const [productFlash, setProductFlash] = useState<Record<string, boolean>>({});

  // Panel Global AG-05 Bruno (Copiloto de Catálogo y Bodega)
  const [brunoOpen, setBrunoOpen] = useState(false);
  const [brunoQuestion, setBrunoQuestion] = useState('');
  const [brunoLoading, setBrunoLoading] = useState(false);
  const [brunoData, setBrunoData] = useState<InventoryAssistantResponse | null>(null);
  const [brunoConversation, setBrunoConversation] = useState<
    Array<{ role: 'user' | 'assistant'; content: string }>
  >([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, pRes, kRes, qRes] = await Promise.all([
        fetchAdminSupplies(),
        fetchAdminProducts(),
        fetchKardexMovements(60),
        fetchAdminQuestions(false).catch(() => ({ items: [] as AdminProductQuestion[] })),
      ]);
      setSuppliesData(sRes);
      setProducts(pRes.items);
      setKardex(kRes.items);
      setQuestions(qRes.items);
      setAnswerDrafts((prev) => {
        const next = { ...prev };
        for (const q of qRes.items) {
          if (next[q.id] === undefined && q.answerText) {
            next[q.id] = q.answerText;
          }
        }
        return next;
      });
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
    setNewImageBase64('');
    setNewImageMime(undefined);
    setNewProductPhotos([]);
    setPhotoDragActive(false);
    setProductAiInput('');
    setProductAiReply(null);
    setProductAiChanges([]);
    setProductPrevForm(null);
    setSupplyPrevForm(null);
    setProductFlash({});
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
    () =>
      supplies
        .filter((s) => s.isActive !== false)
        .reduce((acc, s) => acc + Number(s.stockQty || 0), 0),
    [supplies]
  );

  const isPlaFamilyFilter = polymerChip === 'PLA_ALL' || getPolymerFamily(polymerChip) === 'PLA';
  const isPetgFamilyFilter = polymerChip === 'PETG_ALL' || getPolymerFamily(polymerChip) === 'PETG';

  const filteredSupplies = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = supplies.filter((s) => {
      if (q) {
        const hay = `${s.name} ${s.sku} ${s.colorName || ''} ${getPolymerSearchTokens(s.polymer)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (polymerChip === 'Repuestos') {
        if (s.supplyType === 'FILAMENTO') return false;
      } else if (polymerChip !== 'Todos') {
        if (!matchesPolymerFilter(s.polymer, polymerChip)) return false;
      }
      if (stockFilter === 'archived') return s.isActive === false;
      if (stockFilter === 'workshop_only') return s.isActive !== false && s.usageScope === 'SOLO_TALLER';
      if (stockFilter === 'store_visible') return s.isActive !== false && s.usageScope !== 'SOLO_TALLER';
      if (stockFilter === 'critical') return s.isActive !== false && s.stockQty <= 1;
      if (stockFilter === 'low') return s.isActive !== false && s.stockQty <= s.minStock;
      if (stockFilter === 'ok') return s.isActive !== false && s.stockQty > s.minStock;
      return true;
    });

    if (sortByInvested) {
      return [...list].sort((a, b) => b.stockQty * b.costCrc - a.stockQty * a.costCrc);
    }
    return list;
  }, [supplies, search, polymerChip, stockFilter, sortByInvested]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (polymerChip !== 'Todos' && polymerChip !== 'Repuestos') {
        if (!matchesPolymerFilter(p.defaultPolymer, polymerChip)) return false;
      }
      if (!q) return true;
      const hay = `${p.name} ${p.sku || ''} ${p.category} ${getPolymerSearchTokens(p.defaultPolymer)}`.toLowerCase();
      return hay.includes(q);
    });
  }, [products, search, polymerChip]);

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
    setEditImageBase64('');
    setEditIsActive(s.isActive !== false);
    setEditUsageScope(s.usageScope === 'SOLO_TALLER' ? 'SOLO_TALLER' : 'VENTA_Y_TALLER');
    setEditCost(s.costCrc);
    setEditPrice(s.priceCrc);
    setEditMinStock(s.minStock);
    setEditSupplyAiInput('');
    setEditSupplyAiReply(null);
    setEditSupplyUsage(null);
    setEditSupplyPrev(null);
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
        usageScope: editUsageScope,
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
    const poly: FdmPolymer = normalizePolymerValue(p.defaultPolymer) ?? 'PLA+';
    setEditProdPolymer(poly);
    setEditProdPrice(p.basePriceCrc);
    setEditProdCost(p.unitCostCrc || 0);
    setEditProdHours(p.estHours || 2);
    setEditProdImageUrl(p.imageUrl || '');
    setEditProdImageBase64('');
    const existingGallery = Array.from(
      new Set([p.imageUrl, ...(p.galleryUrls || [])].filter((u): u is string => Boolean(u && u.trim())))
    ).slice(0, 5);
    setEditProdPhotos(existingGallery.map((url) => ({ url })));
    setEditProdFeatured(Boolean(p.isFeatured));
    setEditProdAiInput('');
    setEditProdAiReply(null);
    setEditProdUsage(null);
    setEditProdPrev(null);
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
      const finalPhotos = editProdPhotos.map((ph) => ph.url).filter(Boolean);
      const primaryImg = finalPhotos[0] || editProdImageUrl.trim() || null;
      await updateAdminProduct(editProduct.id, {
        name: editProdName.trim(),
        description: editProdDesc.trim(),
        category: editProdCategory,
        defaultPolymer: editProdPolymer,
        basePriceCrc: editProdPrice,
        unitCostCrc: editProdCost,
        estHours: editProdHours,
        imageUrl: primaryImg,
        galleryUrls: finalPhotos.length > 0 ? finalPhotos : primaryImg ? [primaryImg] : [],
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

  const resizeImageToJpegBase64 = async (file: File): Promise<string | undefined> => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return undefined;
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('No pudimos leer la imagen'));
        el.src = objectUrl;
      });
      const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No pudimos procesar la imagen');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.82);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleUploadMultipleProductPhotos = async (
    filesInput: FileList | File[] | null | undefined,
    mode: 'create' | 'edit'
  ) => {
    const rawFiles = Array.from(filesInput || []);
    if (rawFiles.length === 0) return;
    const files = rawFiles.filter(
      (f) =>
        ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes((f.type || '').toLowerCase()) ||
        /\.(jpe?g|png|webp)$/i.test(f.name || '')
    );
    if (files.length === 0) {
      setModalError('Solo se permiten fotos en formato JPG, PNG o WEBP.');
      return;
    }

    const currentList = mode === 'create' ? newProductPhotos : editProdPhotos;
    const slotsLeft = Math.max(0, 5 - currentList.length);
    if (slotsLeft === 0) {
      setModalError('Podés subir hasta 5 fotos por pieza 3D. Quitá una para agregar otra.');
      return;
    }
    const batch = files.slice(0, slotsLeft);
    setUploadingImage(true);
    setModalError(null);
    let autoFillPhotos: Array<{ url: string; base64?: string }> | null = null;
    try {
      const uploaded: Array<{ url: string; base64?: string }> = [];
      for (const file of batch) {
        const [b64, res] = await Promise.all([
          resizeImageToJpegBase64(file),
          uploadAdminCatalogImage(file),
        ]);
        uploaded.push({ url: res.imageUrl, base64: b64 });
      }
      if (mode === 'create') {
        const merged = [...currentList, ...uploaded].slice(0, 5);
        setNewProductPhotos(merged);
        if (merged[0]) {
          setNewImageUrl(merged[0].url);
          if (merged[0].base64) {
            setNewImageBase64(merged[0].base64);
            setNewImageMime('image/jpeg');
          }
        }
        if (newName.trim().length < 2 && newDescription.trim().length < 2) {
          autoFillPhotos = merged;
        }
      } else {
        const merged = [...currentList, ...uploaded].slice(0, 5);
        setEditProdPhotos(merged);
        if (merged[0]) {
          setEditProdImageUrl(merged[0].url);
          if (merged[0].base64) setEditProdImageBase64(merged[0].base64);
        }
      }
      if (!autoFillPhotos) {
        setFeedback({
          type: 'ok',
          text: `${uploaded.length} foto(s) subida(s). Tocá "Preparar todo desde fotos" para que Bruno las analice juntas.`,
        });
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos subir las fotos');
    } finally {
      setUploadingImage(false);
    }

    if (autoFillPhotos) {
      await handleAiFillCreateModal(
        'Analizá todas las fotos adjuntas de la pieza 3D y prepará la ficha comercial completa (nombre preciso, SKU, descripción, categoría, polímero, horas, costo y precio realista para Costa Rica).',
        autoFillPhotos
      );
    }
  };

  const handleUploadImageFile = async (
    file: File | undefined,
    onUrl: (url: string) => void,
    onBase64?: (b64: string) => void
  ) => {
    if (!file) return;
    setUploadingImage(true);
    setModalError(null);
    try {
      if (onBase64) {
        const b64 = await resizeImageToJpegBase64(file);
        if (b64) {
          onBase64(b64);
          setNewImageMime('image/jpeg');
        }
      }
      const res = await uploadAdminCatalogImage(file);
      onUrl(res.imageUrl);
      setFeedback({ type: 'ok', text: 'Imagen subida correctamente.' });
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos subir la imagen');
    } finally {
      setUploadingImage(false);
    }
  };

  const buildProductFormSnapshot = (): ProductFormSnapshot => ({
    name: newName,
    sku: newSku,
    category: newCategory,
    defaultPolymer: newPolymer,
    description: newDescription,
    estHours: newEstHours,
    unitCostCrc: newCost,
    basePriceCrc: newPrice,
  });

  const buildSupplyFormSnapshot = (): SupplyFormSnapshot => ({
    name: newName,
    sku: newSku,
    supplyType: newSupplyType,
    polymer: newSupplyType === 'FILAMENTO' ? newPolymer : null,
    colorName: newColorName,
    costCrc: newCost,
    priceCrc: newPrice,
    stockQty: newStock,
    minStock: newMinStock,
  });

  const flashFields = (keys: string[]) => {
    const flash: Record<string, boolean> = {};
    for (const k of keys) flash[k] = true;
    setProductFlash(flash);
    window.setTimeout(() => setProductFlash({}), 3000);
  };

  const handleUndoCreateAi = () => {
    if (tab === 'products' && productPrevForm) {
      setNewName(productPrevForm.name);
      setNewSku(productPrevForm.sku);
      setNewCategory(productPrevForm.category);
      setNewPolymer(productPrevForm.defaultPolymer);
      setNewDescription(productPrevForm.description);
      setNewEstHours(productPrevForm.estHours);
      setNewCost(productPrevForm.unitCostCrc);
      setNewPrice(productPrevForm.basePriceCrc);
      setProductPrevForm(null);
    } else if (tab !== 'products' && supplyPrevForm) {
      setNewName(supplyPrevForm.name);
      setNewSku(supplyPrevForm.sku);
      setNewSupplyType(supplyPrevForm.supplyType);
      if (supplyPrevForm.polymer) setNewPolymer(supplyPrevForm.polymer);
      setNewColorName(supplyPrevForm.colorName);
      setNewCost(supplyPrevForm.costCrc);
      setNewPrice(supplyPrevForm.priceCrc);
      setNewStock(supplyPrevForm.stockQty);
      setNewMinStock(supplyPrevForm.minStock);
      setSupplyPrevForm(null);
    }
    setProductAiChanges([]);
    setProductAiReply('Se restauraron los datos anteriores del formulario.');
    setProductFlash({});
  };

  const handleAiFillCreateModal = async (
    overrideInstruction?: string,
    overridePhotos?: Array<{ url: string; base64?: string }>
  ) => {
    const instruction = (overrideInstruction ?? productAiInput).trim();
    const activePhotos = overridePhotos ?? newProductPhotos;
    const hasPhoto =
      tab === 'products'
        ? activePhotos.length > 0 || Boolean(newImageBase64 || newImageUrl.trim())
        : Boolean(newImageBase64 || newImageUrl.trim());
    if (!hasPhoto && newName.trim().length < 2 && instruction.length < 2) {
      setModalError(
        tab === 'products'
          ? 'Subí una o más fotos de la pieza (hasta 5) o escribí un nombre o instrucción para que la IA prepare la ficha.'
          : 'Subí una foto del insumo o escribí qué bobina o repuesto querés que Bruno prepare.'
      );
      return;
    }
    setAiDrafting(true);
    setModalError(null);
    if (!overrideInstruction) setProductAiInput('');
    try {
      if (tab === 'products') {
        const prev = buildProductFormSnapshot();
        const batchBase64 = activePhotos
          .filter((ph) => Boolean(ph.base64))
          .map((ph) => ({ base64: ph.base64 as string, mimeType: 'image/jpeg' as const }));
        const gallery = activePhotos.map((ph) => ph.url).filter(Boolean);
        const res = await generateAdminProductAiDraft({
          name: newName.trim() || undefined,
          notes: newDescription.trim() || undefined,
          instruction: instruction || undefined,
          imageUrl: gallery[0] || newImageUrl.trim() || undefined,
          galleryUrls: gallery,
          imageBase64: batchBase64.length === 0 ? newImageBase64 || undefined : undefined,
          imageMimeType: newImageMime,
          imagesBase64: batchBase64.length > 0 ? batchBase64 : undefined,
          currentForm: prev,
        });
        setDraftUsage(res.aiUsage);
        setProductAiReply(res.reply);
        setProductAiChanges(res.appliedChanges || []);
        const p = res.patch || {};
        const keys = Object.keys(p);
        if (keys.length > 0) {
          setProductPrevForm(prev);
          if (p.name !== undefined) setNewName(p.name);
          if (p.sku !== undefined) setNewSku(p.sku);
          if (p.category !== undefined) setNewCategory(p.category);
          if (p.defaultPolymer !== undefined) setNewPolymer(p.defaultPolymer);
          if (p.description !== undefined) setNewDescription(p.description);
          if (p.estHours !== undefined) setNewEstHours(p.estHours);
          if (p.unitCostCrc !== undefined) setNewCost(p.unitCostCrc);
          if (p.basePriceCrc !== undefined) setNewPrice(p.basePriceCrc);
          flashFields(keys);
        }
        setFeedback({
          type: 'ok',
          text: res.usedVision
            ? 'Bruno analizó la foto y preparó toda la ficha de la pieza 3D.'
            : 'Ficha de pieza 3D actualizada con IA.',
        });
      } else {
        const prev = buildSupplyFormSnapshot();
        const res = await generateAdminSupplyAiDraft({
          name: newName.trim() || undefined,
          instruction: instruction || undefined,
          imageUrl: newImageUrl.trim() || undefined,
          imageBase64: newImageBase64 || undefined,
          imageMimeType: newImageMime,
          forEdit: false,
          currentForm: prev,
        });
        setDraftUsage(res.aiUsage);
        setProductAiReply(res.reply);
        setProductAiChanges(res.appliedChanges || []);
        const p = res.patch || {};
        const keys = Object.keys(p);
        if (keys.length > 0) {
          setSupplyPrevForm(prev);
          if (p.name !== undefined) setNewName(p.name);
          if (p.sku !== undefined) setNewSku(p.sku);
          if (p.supplyType !== undefined) setNewSupplyType(p.supplyType);
          if (p.polymer) setNewPolymer(p.polymer);
          if (p.colorName !== undefined) setNewColorName(p.colorName || '');
          if (p.costCrc !== undefined) setNewCost(p.costCrc);
          if (p.priceCrc !== undefined) setNewPrice(p.priceCrc);
          if (p.stockQty !== undefined) setNewStock(p.stockQty);
          if (p.minStock !== undefined) setNewMinStock(p.minStock);
          flashFields(keys);
        }
        setFeedback({
          type: 'ok',
          text: res.usedVision
            ? 'Bruno leyó la foto del insumo y completó toda la ficha de bodega.'
            : 'Ficha del insumo preparada con Bruno IA.',
        });
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'No pudimos generar la sugerencia con IA');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleAiPatchEditSupply = async (overrideInstruction?: string) => {
    if (!editSupply) return;
    const instruction = (overrideInstruction ?? editSupplyAiInput).trim();
    const hasPhoto = Boolean(editImageBase64 || editImageUrl.trim());
    if (!instruction && !hasPhoto) return;
    setAiDrafting(true);
    setModalError(null);
    if (!overrideInstruction) setEditSupplyAiInput('');
    try {
      const prev: Partial<SupplyFormSnapshot> = {
        name: editName,
        supplyType: editSupplyType,
        polymer: editSupplyType === 'FILAMENTO' ? (editPolymer as SupplyFormSnapshot['polymer']) : null,
        colorName: editColorName,
        costCrc: editCost,
        priceCrc: editPrice,
        minStock: editMinStock,
      };
      const res = await generateAdminSupplyAiDraft({
        name: editName,
        instruction: instruction || 'Analizá la foto y actualizá nombre, tipo, polímero, color y precio.',
        imageUrl: editImageUrl.trim() || undefined,
        imageBase64: editImageBase64 || undefined,
        imageMimeType: 'image/jpeg',
        forEdit: true,
        currentForm: prev,
      });
      setEditSupplyUsage(res.aiUsage);
      setEditSupplyAiReply(res.reply);
      const p = res.patch || {};
      const keys = Object.keys(p);
      if (keys.length > 0) {
        setEditSupplyPrev(prev);
        if (p.name !== undefined) setEditName(p.name);
        if (p.supplyType !== undefined) setEditSupplyType(p.supplyType);
        if (p.polymer) setEditPolymer(p.polymer);
        if (p.colorName !== undefined) setEditColorName(p.colorName || '');
        if (p.costCrc !== undefined) setEditCost(p.costCrc);
        if (p.priceCrc !== undefined) setEditPrice(p.priceCrc);
        if (p.minStock !== undefined) setEditMinStock(p.minStock);
        flashFields(keys);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Bruno no pudo actualizar el insumo');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleUndoEditSupplyAi = () => {
    if (!editSupplyPrev) return;
    if (editSupplyPrev.name !== undefined) setEditName(editSupplyPrev.name);
    if (editSupplyPrev.supplyType !== undefined) setEditSupplyType(editSupplyPrev.supplyType);
    if (editSupplyPrev.polymer) setEditPolymer(editSupplyPrev.polymer);
    if (editSupplyPrev.colorName !== undefined) setEditColorName(editSupplyPrev.colorName);
    if (editSupplyPrev.costCrc !== undefined) setEditCost(editSupplyPrev.costCrc);
    if (editSupplyPrev.priceCrc !== undefined) setEditPrice(editSupplyPrev.priceCrc);
    if (editSupplyPrev.minStock !== undefined) setEditMinStock(editSupplyPrev.minStock);
    setEditSupplyPrev(null);
    setEditSupplyAiReply('Se restauraron los datos previos del insumo.');
  };

  const handleAiPatchEditProduct = async (overrideInstruction?: string) => {
    if (!editProduct) return;
    const instruction = (overrideInstruction ?? editProdAiInput).trim();
    const hasPhoto = editProdPhotos.length > 0 || Boolean(editProdImageBase64 || editProdImageUrl.trim());
    if (!instruction && !hasPhoto) return;
    setAiDrafting(true);
    setModalError(null);
    if (!overrideInstruction) setEditProdAiInput('');
    try {
      const prev: ProductFormSnapshot = {
        name: editProdName,
        sku: editProduct.sku || '',
        category: editProdCategory,
        defaultPolymer: editProdPolymer,
        description: editProdDesc,
        estHours: editProdHours,
        unitCostCrc: editProdCost,
        basePriceCrc: editProdPrice,
      };
      const batchBase64 = editProdPhotos
        .filter((ph) => Boolean(ph.base64))
        .map((ph) => ({ base64: ph.base64 as string, mimeType: 'image/jpeg' as const }));
      const gallery = editProdPhotos.map((ph) => ph.url).filter(Boolean);
      const res = await generateAdminProductAiDraft({
        name: editProdName,
        instruction: instruction || 'Analizá las fotos de esta pieza 3D y mejorá la ficha comercial y precio.',
        imageUrl: gallery[0] || editProdImageUrl.trim() || undefined,
        galleryUrls: gallery,
        imageBase64: batchBase64.length === 0 ? editProdImageBase64 || undefined : undefined,
        imageMimeType: 'image/jpeg',
        imagesBase64: batchBase64.length > 0 ? batchBase64 : undefined,
        currentForm: prev,
      });
      setEditProdUsage(res.aiUsage);
      setEditProdAiReply(res.reply);
      const p = res.patch || {};
      const keys = Object.keys(p);
      if (keys.length > 0) {
        setEditProdPrev(prev);
        if (p.name !== undefined) setEditProdName(p.name);
        if (p.category !== undefined) setEditProdCategory(p.category);
        if (p.defaultPolymer !== undefined) setEditProdPolymer(p.defaultPolymer);
        if (p.description !== undefined) setEditProdDesc(p.description);
        if (p.estHours !== undefined) setEditProdHours(p.estHours);
        if (p.unitCostCrc !== undefined) setEditProdCost(p.unitCostCrc);
        if (p.basePriceCrc !== undefined) setEditProdPrice(p.basePriceCrc);
        flashFields(keys);
      }
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'La IA no pudo ajustar la pieza 3D');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleUndoEditProductAi = () => {
    if (!editProdPrev) return;
    setEditProdName(editProdPrev.name);
    setEditProdCategory(editProdPrev.category);
    setEditProdPolymer(editProdPrev.defaultPolymer);
    setEditProdDesc(editProdPrev.description);
    setEditProdHours(editProdPrev.estHours);
    setEditProdCost(editProdPrev.unitCostCrc);
    setEditProdPrice(editProdPrev.basePriceCrc);
    setEditProdPrev(null);
    setEditProdAiReply('Se restauraron los datos previos de la pieza 3D.');
  };

  const pRing = (key: string) =>
    productFlash[key] ? 'ring-2 ring-[var(--accent)]/80 border-[var(--accent)]' : '';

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
        const allPhotos = newProductPhotos.map((ph) => ph.url).filter(Boolean);
        const primaryPhoto = allPhotos[0] || newImageUrl.trim() || null;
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
          imageUrl: primaryPhoto,
          galleryUrls: allPhotos.length > 0 ? allPhotos : primaryPhoto ? [primaryPhoto] : [],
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
          usageScope: newUsageScope,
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

  const executeBrunoUiAction = useCallback(
    (action: BrunoUiAction | null | undefined, answerText?: string) => {
      if (!action) return;
      if (action.type === 'OPEN_CREATE_SUPPLY') {
        closeCreateModal();
        handleTabChange('supplies');
        const d = action.supplyDraft || {};
        setNewCost(d.costCrc ?? 9200);
        setNewPrice(d.priceCrc ?? 14500);
        setNewStock(d.stockQty ?? 5);
        setNewMinStock(d.minStock ?? 3);
        if (d.name) setNewName(d.name);
        if (d.sku) setNewSku(d.sku);
        if (d.supplyType) setNewSupplyType(d.supplyType);
        if (d.polymer) setNewPolymer(d.polymer);
        if (d.colorName) setNewColorName(d.colorName);
        if (Object.keys(d).length > 0 && answerText) setProductAiReply(answerText);
        setCreateOpen(true);
        if (Object.keys(d).length > 0) flashFields(Object.keys(d));
      } else if (action.type === 'OPEN_CREATE_PRODUCT') {
        closeCreateModal();
        handleTabChange('products');
        const d = action.productDraft || {};
        setNewCost(d.unitCostCrc ?? 4200);
        setNewPrice(d.basePriceCrc ?? 9500);
        setNewEstHours(d.estHours ?? 2.5);
        if (d.name) setNewName(d.name);
        if (d.sku) setNewSku(d.sku);
        if (d.category) setNewCategory(d.category);
        if (d.defaultPolymer) setNewPolymer(d.defaultPolymer);
        if (d.description) setNewDescription(d.description);
        if (Object.keys(d).length > 0 && answerText) setProductAiReply(answerText);
        setCreateOpen(true);
        if (Object.keys(d).length > 0) flashFields(Object.keys(d));
      } else if (action.type === 'OPEN_EDIT_SUPPLY' && action.targetId) {
        const found = supplies.find((s) => s.id === action.targetId);
        if (found) {
          handleTabChange('supplies');
          openEditModal(found);
          const d = action.supplyDraft || {};
          const keys = Object.keys(d);
          if (keys.length > 0) {
            setEditSupplyPrev({
              name: found.name,
              supplyType: found.supplyType as SupplyTypeKey,
              polymer: (found.polymer as SupplyFormSnapshot['polymer']) || null,
              colorName: found.colorName || '',
              costCrc: found.costCrc,
              priceCrc: found.priceCrc,
              minStock: found.minStock,
            });
            if (d.name !== undefined) setEditName(d.name);
            if (d.supplyType !== undefined) setEditSupplyType(d.supplyType);
            if (d.polymer) setEditPolymer(d.polymer);
            if (d.colorName !== undefined) setEditColorName(d.colorName);
            if (d.costCrc !== undefined) setEditCost(d.costCrc);
            if (d.priceCrc !== undefined) setEditPrice(d.priceCrc);
            if (d.minStock !== undefined) setEditMinStock(d.minStock);
            if (answerText) setEditSupplyAiReply(answerText);
            flashFields(keys);
          }
        }
      } else if (action.type === 'OPEN_EDIT_PRODUCT' && action.targetId) {
        const found = products.find((p) => p.id === action.targetId);
        if (found) {
          handleTabChange('products');
          openEditProductModal(found);
          const d = action.productDraft || {};
          const keys = Object.keys(d);
          if (keys.length > 0) {
            setEditProdPrev({
              name: found.name,
              sku: found.sku || '',
              category: found.category,
              defaultPolymer: (found.defaultPolymer as ProductFormSnapshot['defaultPolymer']) || 'PLA+',
              description: found.description || '',
              estHours: found.estHours || 2,
              unitCostCrc: found.unitCostCrc || 0,
              basePriceCrc: found.basePriceCrc,
            });
            if (d.name !== undefined) setEditProdName(d.name);
            if (d.category !== undefined) setEditProdCategory(d.category);
            if (d.defaultPolymer !== undefined) setEditProdPolymer(d.defaultPolymer);
            if (d.description !== undefined) setEditProdDesc(d.description);
            if (d.estHours !== undefined) setEditProdHours(d.estHours);
            if (d.unitCostCrc !== undefined) setEditProdCost(d.unitCostCrc);
            if (d.basePriceCrc !== undefined) setEditProdPrice(d.basePriceCrc);
            if (answerText) setEditProdAiReply(answerText);
            flashFields(keys);
          }
        }
      } else if (action.type === 'OPEN_KARDEX_ADJUST' && action.kardexAdjust) {
        const found = supplies.find((s) => s.id === action.kardexAdjust?.supplyId);
        if (found) {
          handleTabChange('supplies');
          setModalError(null);
          setAdjustSupply(found);
          setAdjustReason(action.kardexAdjust.reasonCode);
          setAdjustDirection(action.kardexAdjust.qtyDelta >= 0 ? 'add' : 'sub');
          setAdjustQtyDraft(String(Math.max(1, Math.abs(action.kardexAdjust.qtyDelta))));
          setAdjustNotes(action.kardexAdjust.notes || '');
        }
      } else if (action.type === 'FILTER_CATALOG') {
        if (action.tab) handleTabChange(action.tab);
        if (action.stockFilter) setStockFilter(action.stockFilter);
        if (action.polymerChip) setPolymerChip(action.polymerChip);
        if (action.searchQuery !== undefined && action.searchQuery !== null) {
          setSearch(action.searchQuery);
        }
      }
    },
    [closeCreateModal, products, supplies]
  );

  const handleAskBruno = async (customQ?: string) => {
    const qToSend = (customQ ?? brunoQuestion).trim();
    setBrunoOpen(true);
    setBrunoLoading(true);
    if (customQ === undefined || customQ === brunoQuestion) {
      setBrunoQuestion('');
    }
    try {
      const res = await askInventoryAssistant(qToSend, brunoConversation);
      setBrunoData(res);
      if (qToSend) {
        setBrunoConversation((prev) => [
          ...prev.slice(-6),
          { role: 'user', content: qToSend },
          { role: 'assistant', content: res.answer },
        ]);
      } else if (brunoConversation.length === 0) {
        setBrunoConversation([{ role: 'assistant', content: res.answer }]);
      }
      if (res.uiAction && res.uiAction.type !== 'ASK_ITEM_KIND') {
        executeBrunoUiAction(res.uiAction, res.answer);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bruno no pudo analizar el catálogo',
      });
    } finally {
      setBrunoLoading(false);
    }
  };

  const pendingQuestionsCount = useMemo(
    () => questions.filter((q) => !q.isPublished).length,
    [questions]
  );

  const visibleQuestions = useMemo(
    () => (questionFilter === 'pending' ? questions.filter((q) => !q.isPublished) : questions),
    [questions, questionFilter]
  );

  const handleModerateQuestion = async (q: AdminProductQuestion, publish: boolean) => {
    const answerText = (answerDrafts[q.id] ?? q.answerText ?? '').trim();
    if (answerText.length < 3) {
      setFeedback({
        type: 'err',
        text: 'Escribí una respuesta de al menos 3 caracteres antes de guardar.',
      });
      return;
    }
    setSavingQuestionId(q.id);
    setFeedback(null);
    try {
      await moderateAdminQuestion(q.id, { answerText, isPublished: publish });
      setFeedback({
        type: 'ok',
        text: publish
          ? 'Respuesta guardada y publicada en la ficha del producto.'
          : 'Respuesta guardada en borrador sin publicar.',
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No pudimos guardar la respuesta.',
      });
    } finally {
      setSavingQuestionId(null);
    }
  };

  const headerCenter = (
    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
      <button
        type="button"
        onClick={() => handleTabChange('supplies')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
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
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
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
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'kardex'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Kardex
      </button>
      <button
        type="button"
        onClick={() => handleTabChange('questions')}
        className={`whitespace-nowrap rounded-full px-3 py-1 font-semibold transition sm:px-3.5 ${
          tab === 'questions'
            ? 'bg-[var(--accent)] text-white shadow-xs'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        Preguntas ({pendingQuestionsCount})
      </button>
    </div>
  );

  const headerRight = (
    <>
      <button
        type="button"
        onClick={() => {
          if (brunoOpen) setBrunoOpen(false);
          else if (brunoData) setBrunoOpen(true);
          else handleAskBruno('');
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white"
      >
        <Bot className="h-3.5 w-3.5" />
        Bruno IA · Catálogo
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

      {/* Panel Global AG-05 Bruno (Copiloto de Catálogo y Bodega) */}
      {brunoOpen && (
        <section className="mb-5 rounded-2xl border border-[var(--accent)]/45 bg-[var(--bg-surface)] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Bruno · Copiloto Global de Catálogo y Bodega (AG-05)
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Pedile crear un producto o insumo, ajustar precios, abrir un movimiento de Kardex o calcular reposición.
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

          <div className="mt-3 flex flex-wrap gap-1.5">
            {[
              'Quiero agregar un producto',
              '¿Qué insumos activos urge reponer?',
              'Crear una bobina nueva con IA',
              'Crear una pieza 3D nueva con IA',
            ].map((chip) => (
              <button
                key={chip}
                type="button"
                disabled={brunoLoading}
                onClick={() => handleAskBruno(chip)}
                className="rounded-full border border-[var(--hairline)] bg-[var(--bg-elevated)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)]/50 hover:text-[var(--text-primary)]"
              >
                {chip}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAskBruno(brunoQuestion);
            }}
            className="mt-2.5 flex gap-2"
          >
            <input
              type="text"
              value={brunoQuestion}
              onChange={(e) => setBrunoQuestion(e.target.value)}
              placeholder='Ej: "Quiero agregar un producto", "Agregá bobina PETG Azul 1 kg a 15900" o "Sumale 5 al ASA Gris"'
              className="input-matte flex-1 rounded-xl px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={brunoLoading}
              className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
            >
              <Send className="h-3.5 w-3.5" />
              {brunoLoading ? 'Ejecutando...' : 'Enviar'}
            </button>
          </form>

          {brunoData && (
            <div className="mt-3.5 min-w-0 space-y-3">
              <div className="min-w-0 overflow-hidden rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)] p-3 space-y-2.5">
                <AiMarkdownText
                  content={brunoData.answer}
                  className="break-words text-xs leading-relaxed text-[var(--text-primary)]"
                />
                {brunoData.uiAction?.type === 'ASK_ITEM_KIND' && brunoData.uiAction.quickChoices && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {brunoData.uiAction.quickChoices.map((choice) => (
                      <button
                        key={choice.actionType}
                        type="button"
                        onClick={() =>
                          executeBrunoUiAction({
                            type: choice.actionType,
                            supplyDraft: {},
                            productDraft: {},
                          })
                        }
                        className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {choice.label}
                      </button>
                    ))}
                  </div>
                )}
                <AiUsageBadge usage={brunoData.aiUsage} />
              </div>
              {brunoData.reorderPlan.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {brunoData.reorderPlan.slice(0, 6).map((item) => {
                    const targetSupply = supplies.find((s) => s.id === item.supplyId);
                    return (
                      <button
                        key={item.supplyId}
                        type="button"
                        onClick={() => targetSupply && openAdjustModal(targetSupply, item.recommendedOrderQty)}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-2.5 text-left text-xs transition hover:border-[var(--accent)]/50"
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
                      </button>
                    );
                  })}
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
                {POLYMER_CHIPS.map((chip) => {
                  const active =
                    polymerChip === chip.value ||
                    (chip.value === 'PLA_ALL' && isPlaFamilyFilter) ||
                    (chip.value === 'PETG_ALL' && isPetgFamilyFilter);
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      onClick={() => setPolymerChip(chip.value)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                          : 'border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              {isPlaFamilyFilter && (
                <div className="flex w-full flex-wrap items-center gap-1 pt-1">
                  <span className="mr-1 text-[11px] font-semibold text-[var(--text-muted)]">
                    Subtipo PLA:
                  </span>
                  <button
                    type="button"
                    onClick={() => setPolymerChip('PLA_ALL')}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                      polymerChip === 'PLA_ALL'
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Todos los PLA
                  </button>
                  {PLA_SUBTYPES.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setPolymerChip(sub.id)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                        polymerChip === sub.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {sub.id}
                    </button>
                  ))}
                </div>
              )}
              {isPetgFamilyFilter && (
                <div className="flex w-full flex-wrap items-center gap-1 pt-1">
                  <span className="mr-1 text-[11px] font-semibold text-[var(--text-muted)]">
                    Subtipo PETG:
                  </span>
                  <button
                    type="button"
                    onClick={() => setPolymerChip('PETG_ALL')}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                      polymerChip === 'PETG_ALL'
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Todos los PETG
                  </button>
                  {PETG_SUBTYPES.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setPolymerChip(sub.id)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                        polymerChip === sub.id
                          ? 'bg-[var(--accent)] text-white'
                          : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {sub.id}
                    </button>
                  ))}
                </div>
              )}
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
                    const isArchived = s.isActive === false;
                    const isCritical = !isArchived && s.stockQty <= 1;
                    const isLow = !isArchived && !isCritical && s.stockQty <= s.minStock;
                    return (
                      <tr
                        key={s.id}
                        onClick={() => openEditModal(s)}
                        className={`cursor-pointer transition hover:bg-[var(--bg-elevated)]/60 ${
                          isArchived ? 'opacity-65' : ''
                        }`}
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
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-semibold text-[var(--text-primary)]">{s.name}</p>
                                {s.usageScope === 'SOLO_TALLER' && (
                                  <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                    Solo taller
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {s.sku}
                                {s.diameterMm ? ` · ${s.diameterMm} mm` : ''}
                                {s.usageScope === 'SOLO_TALLER' ? ' · Oculto en tienda' : ''}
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
                              isArchived
                                ? 'text-[var(--text-muted)]'
                                : isCritical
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
                              isArchived
                                ? 'badge-info'
                                : isCritical
                                ? 'badge-danger'
                                : isLow
                                ? 'badge-warn'
                                : 'badge-success'
                            }
                          >
                            {isArchived
                              ? 'Archivado'
                              : isCritical
                              ? 'Crítico · Reponer'
                              : isLow
                              ? 'Bajo mínimo'
                              : 'Óptimo'}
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
              const isArchived = s.isActive === false;
              const isCritical = !isArchived && s.stockQty <= 1;
              const isLow = !isArchived && !isCritical && s.stockQty <= s.minStock;
              return (
                <div
                  key={s.id}
                  className={`rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-3 ${
                    isArchived ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {s.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {s.sku} · {formatCrc(s.priceCrc)} · Mín. {s.minStock}
                        {isArchived ? ' · Archivado' : ''}
                      </p>
                    </div>
                    <span
                      className={
                        isArchived
                          ? 'badge-info'
                          : isCritical
                          ? 'badge-danger'
                          : isLow
                          ? 'badge-warn'
                          : 'badge-success'
                      }
                    >
                      {isArchived ? 'Archivado' : `${s.stockQty} ud.`}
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
          <div className="mb-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar pieza 3D, categoría o filamento (PLA Silk, Matte, CF)..."
                    className="input-matte w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {POLYMER_CHIPS.filter((c) => !c.supplyOnly).map((chip) => {
                    const active =
                      polymerChip === chip.value ||
                      (chip.value === 'PLA_ALL' && isPlaFamilyFilter) ||
                      (chip.value === 'PETG_ALL' && isPetgFamilyFilter);
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => setPolymerChip(chip.value)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                            : 'border border-[var(--hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Publicar u ocultar refleja al instante en la tienda pública.
              </p>
            </div>
            {isPlaFamilyFilter && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  Subtipo PLA:
                </span>
                <button
                  type="button"
                  onClick={() => setPolymerChip('PLA_ALL')}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                    polymerChip === 'PLA_ALL'
                      ? 'bg-[var(--accent)] text-white'
                      : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Todos los PLA
                </button>
                {PLA_SUBTYPES.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setPolymerChip(sub.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                      polymerChip === sub.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {sub.id}
                  </button>
                ))}
              </div>
            )}
            {isPetgFamilyFilter && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  Subtipo PETG:
                </span>
                <button
                  type="button"
                  onClick={() => setPolymerChip('PETG_ALL')}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                    polymerChip === 'PETG_ALL'
                      ? 'bg-[var(--accent)] text-white'
                      : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Todos los PETG
                </button>
                {PETG_SUBTYPES.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setPolymerChip(sub.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                      polymerChip === sub.id
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {sub.id}
                  </button>
                ))}
              </div>
            )}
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

      {tab === 'questions' && (
        <section className="matte-card rounded-2xl p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Preguntas de clientes en fichas de producto
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Toda consulta entra oculta hasta que el taller la responda y apruebe su publicación.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-full border border-[var(--hairline)] bg-[var(--bg-surface)] p-1 text-xs">
              <button
                type="button"
                onClick={() => setQuestionFilter('pending')}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  questionFilter === 'pending'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Pendientes ({pendingQuestionsCount})
              </button>
              <button
                type="button"
                onClick={() => setQuestionFilter('all')}
                className={`rounded-full px-3 py-1 font-semibold transition ${
                  questionFilter === 'all'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Todas ({questions.length})
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {loading ? (
              <div className="h-24 animate-pulse rounded-xl bg-[var(--bg-elevated)]" />
            ) : visibleQuestions.length === 0 ? (
              <p className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                {questionFilter === 'pending'
                  ? 'No hay preguntas pendientes de moderación.'
                  : 'Todavía no hay preguntas registradas en el catálogo.'}
              </p>
            ) : (
              visibleQuestions.map((q) => {
                const draft = answerDrafts[q.id] ?? q.answerText ?? '';
                const saving = savingQuestionId === q.id;
                return (
                  <article
                    key={q.id}
                    className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {q.targetName || 'Producto del catálogo'}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {q.authorName} ·{' '}
                          {new Date(q.createdAt).toLocaleString('es-CR', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <span className={q.isPublished ? 'badge-success' : 'badge-warn'}>
                        {q.isPublished ? 'Publicada' : 'Pendiente'}
                      </span>
                    </div>

                    <p className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]">
                      {q.questionText}
                    </p>

                    <div className="space-y-2">
                      <label
                        htmlFor={`answer-${q.id}`}
                        className="block text-[11px] font-semibold text-[var(--text-secondary)]"
                      >
                        Respuesta del taller <span className="text-[var(--accent)]">*</span>
                      </label>
                      <textarea
                        id={`answer-${q.id}`}
                        rows={2}
                        maxLength={1200}
                        value={draft}
                        onChange={(e) =>
                          setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Escribí una respuesta clara para publicar en la ficha..."
                        className="input-matte w-full resize-none rounded-xl px-3 py-2 text-xs"
                      />
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleModerateQuestion(q, false)}
                          className="btn-ghost rounded-xl border border-[var(--hairline)] px-3 py-1.5 text-xs font-semibold"
                        >
                          Guardar oculta
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleModerateQuestion(q, true)}
                          className="btn-accent rounded-xl px-3.5 py-1.5 text-xs font-semibold"
                        >
                          {saving
                            ? 'Guardando...'
                            : q.isPublished
                            ? 'Actualizar publicada'
                            : 'Responder y publicar'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* Modal Ajustar stock (Kardex controlado) */}
      {adjustSupply && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setEditSupply(null)}
        >
          <div
            role="dialog"
            aria-label={`Editar ${editSupply.name}`}
            className="matte-card max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl p-5 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-[var(--text-primary)]">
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
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Las existencias solo se modifican desde Ajustar stock para proteger el Kardex.
            </p>
            {modalError && <div className="alert-danger mt-3 text-xs">{modalError}</div>}
            <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3.5 lg:col-span-5">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleUploadImageFile(f, setEditImageUrl, setEditImageBase64);
                }}
                className="flex items-center gap-3 rounded-xl border border-dashed border-[var(--hairline-strong)] bg-[var(--bg-elevated)] p-2.5"
              >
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
                  <div className="flex flex-wrap items-center gap-1.5">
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
                          handleUploadImageFile(f, setEditImageUrl, setEditImageBase64);
                        }}
                      />
                    </label>
                    {(editImageUrl || editImageBase64) && (
                      <button
                        type="button"
                        disabled={aiDrafting || uploadingImage}
                        onClick={() => handleAiPatchEditSupply('Analizá la foto del insumo y actualizá nombre, polímero, color y precio realista CR.')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        {aiDrafting ? 'Analizando...' : 'Leer foto con IA'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editImageUrl}
                    onChange={(e) => setEditImageUrl(e.target.value)}
                    placeholder="O pegá una URL de imagen..."
                    className="input-matte w-full rounded-lg px-2 py-1 text-[11px]"
                  />
                </div>
              </div>
              <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-elevated)]/70 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-primary)]">
                    <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                    Pedile ajustes a Bruno IA
                  </span>
                  {editSupplyPrev && (
                    <button
                      type="button"
                      onClick={handleUndoEditSupplyAi}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      Deshacer
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editSupplyAiInput}
                    disabled={aiDrafting}
                    onChange={(e) => setEditSupplyAiInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAiPatchEditSupply();
                      }
                    }}
                    placeholder="Ej: Subile el precio a 16500 y poné mínimo 4"
                    className="input-matte min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={aiDrafting || !editSupplyAiInput.trim()}
                    onClick={() => handleAiPatchEditSupply()}
                    className="btn-accent shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    {aiDrafting ? 'Aplicando…' : 'Aplicar'}
                  </button>
                </div>
                {editSupplyAiReply && (
                  <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)]/70 p-2 text-[11px] text-[var(--text-secondary)] space-y-1.5">
                    <AiMarkdownText content={editSupplyAiReply} />
                    {editSupplyUsage && <AiUsageBadge usage={editSupplyUsage} />}
                  </div>
                )}
              </div>
              </div>
              <div className="space-y-3.5 lg:col-span-7">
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
                      options={POLYMER_SELECT_OPTIONS}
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
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Destino en tienda y taller</label>
                <CustomSelect
                  value={editUsageScope}
                  onChange={(v) => setEditUsageScope(v as SupplyUsageScope)}
                  options={[
                    { value: 'VENTA_Y_TALLER', label: 'Tienda y taller (visible para compra web)' },
                    { value: 'SOLO_TALLER', label: 'Solo uso interno taller (oculto en tienda)' },
                  ]}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--hairline)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Insumo activo en inventario (desmarcar para archivar)</span>
              </label>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2.5 border-t border-[var(--hairline)] pt-4">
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
                className="btn-accent rounded-xl px-5 py-2 text-xs font-semibold"
              >
                Guardar cambios
              </button>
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setEditProduct(null)}
        >
          <div
            className="matte-card max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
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

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3.5 lg:col-span-5">

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setPhotoDragActive(true);
              }}
              onDragLeave={() => setPhotoDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setPhotoDragActive(false);
                if (!uploadingImage) void handleUploadMultipleProductPhotos(e.dataTransfer.files, 'edit');
              }}
              className={`rounded-xl border p-3 space-y-2.5 transition ${
                photoDragActive
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25'
                  : 'border-[var(--hairline)] bg-[var(--bg-elevated)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--text-primary)]">
                  Galería de la pieza ({editProdPhotos.length}/5 fotos)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold">
                    <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {uploadingImage ? 'Subiendo...' : 'Agregar fotos (hasta 5)'}
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      disabled={uploadingImage || editProdPhotos.length >= 5}
                      onChange={(e) => {
                        const selectedFiles = Array.from(e.target.files || []);
                        e.target.value = '';
                        void handleUploadMultipleProductPhotos(selectedFiles, 'edit');
                      }}
                    />
                  </label>
                  {(editProdPhotos.length > 0 || editProdImageUrl) && (
                    <button
                      type="button"
                      disabled={aiDrafting || uploadingImage}
                      onClick={() =>
                        handleAiPatchEditProduct(
                          'Analizá todas las fotos de esta pieza 3D y mejorá la ficha comercial y precio.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3" />
                      {aiDrafting ? 'Analizando...' : `Analizar ${Math.max(1, editProdPhotos.length)} foto(s)`}
                    </button>
                  )}
                </div>
              </div>
              {editProdPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 lg:grid-cols-3">
                  {editProdPhotos.map((ph, idx) => (
                    <div
                      key={`${ph.url}-${idx}`}
                      className={`group relative aspect-square overflow-hidden rounded-lg border ${
                        idx === 0 ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/60' : 'border-[var(--hairline)]'
                      }`}
                    >
                      <img
                        src={ph.url}
                        alt={`Foto ${idx + 1}`}
                        onClick={() => {
                          if (idx === 0) return;
                          const reordered = [ph, ...editProdPhotos.filter((_, i) => i !== idx)];
                          setEditProdPhotos(reordered);
                          setEditProdImageUrl(reordered[0].url);
                        }}
                        title={idx === 0 ? 'Foto principal' : 'Clic para poner como principal'}
                        className="h-full w-full cursor-pointer object-cover"
                      />
                      {idx === 0 && (
                        <span className="absolute bottom-1 left-1 rounded bg-[var(--accent)] px-1 py-0.5 text-[9px] font-bold text-white">
                          Portada
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label="Quitar foto"
                        onClick={() => {
                          const next = editProdPhotos.filter((_, i) => i !== idx);
                          setEditProdPhotos(next);
                          setEditProdImageUrl(next[0]?.url || '');
                        }}
                        className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[var(--status-danger)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[10px] text-[var(--text-muted)]">
                Podés arrastrar varias fotos a la vez (máx. 5). Tocá cualquier foto para marcarla como portada.
              </p>
            </div>

            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-elevated)]/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                  Pedile ajustes directos a Bruno IA
                </span>
                {editProdPrev && (
                  <button
                    type="button"
                    onClick={handleUndoEditProductAi}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Deshacer
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editProdAiInput}
                  disabled={aiDrafting}
                  onChange={(e) => setEditProdAiInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAiPatchEditProduct();
                    }
                  }}
                  placeholder="Ej: Mejorá la descripción comercial y pasalo a PETG en 12900"
                  className="input-matte min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={aiDrafting || !editProdAiInput.trim()}
                  onClick={() => handleAiPatchEditProduct()}
                  className="btn-accent shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  {aiDrafting ? 'Aplicando…' : 'Aplicar'}
                </button>
              </div>
              {editProdAiReply && (
                <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)]/70 p-2.5 text-xs text-[var(--text-secondary)] space-y-1.5">
                  <AiMarkdownText content={editProdAiReply} />
                  {editProdUsage && <AiUsageBadge usage={editProdUsage} />}
                </div>
              )}
            </div>
              </div>

              <div className="space-y-3.5 lg:col-span-7">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Nombre *</label>
              <input
                type="text"
                value={editProdName}
                onChange={(e) => setEditProdName(e.target.value)}
                className="input-matte w-full rounded-xl px-3.5 py-2.5 text-sm"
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
                  onChange={(v) => setEditProdPolymer(v as FdmPolymer)}
                  options={POLYMER_SELECT_OPTIONS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Descripción y detalles</label>
              <textarea
                rows={5}
                maxLength={1000}
                value={editProdDesc}
                onChange={(e) => setEditProdDesc(e.target.value)}
                placeholder="Dimensiones, uso recomendado y acabado de la pieza..."
                className="input-matte w-full resize-y rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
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
              </div>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-[var(--hairline)] pt-4">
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
                className="btn-accent rounded-xl px-5 py-2 text-xs font-semibold"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={closeCreateModal}
        >
          <form
            onSubmit={handleCreateItem}
            className="matte-card max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-[var(--text-primary)]">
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

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3.5 lg:col-span-5">

            {tab === 'products' ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setPhotoDragActive(true);
                }}
                onDragLeave={() => setPhotoDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setPhotoDragActive(false);
                  if (!uploadingImage) void handleUploadMultipleProductPhotos(e.dataTransfer.files, 'create');
                }}
                className={`rounded-xl border p-3 space-y-2.5 transition ${
                  photoDragActive
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/25'
                    : 'border-[var(--hairline)] bg-[var(--bg-elevated)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[var(--text-primary)]">
                    Fotos reales de la pieza ({newProductPhotos.length}/5)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold">
                      <Upload className="h-3 w-3 text-[var(--accent)]" />
                      {uploadingImage ? 'Subiendo...' : 'Subir fotos (hasta 5)'}
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingImage || newProductPhotos.length >= 5}
                        onChange={(e) => {
                          const selectedFiles = Array.from(e.target.files || []);
                          e.target.value = '';
                          void handleUploadMultipleProductPhotos(selectedFiles, 'create');
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={aiDrafting || uploadingImage}
                      onClick={() =>
                        handleAiFillCreateModal(
                          'Analizá todas las fotos adjuntas de la pieza 3D y prepará la ficha comercial completa con precio realista para Costa Rica.'
                        )
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                    >
                      <Sparkles className={`h-3 w-3 ${aiDrafting ? 'animate-spin' : ''}`} />
                      {aiDrafting
                        ? 'Preparando...'
                        : newProductPhotos.length > 0
                        ? `Preparar todo desde ${newProductPhotos.length} foto(s)`
                        : 'Completar con Bruno IA'}
                    </button>
                  </div>
                </div>

                {newProductPhotos.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 lg:grid-cols-3">
                    {newProductPhotos.map((ph, idx) => (
                      <div
                        key={`${ph.url}-${idx}`}
                        className={`relative aspect-square overflow-hidden rounded-lg border ${
                          idx === 0 ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/60' : 'border-[var(--hairline)]'
                        }`}
                      >
                        <img
                          src={ph.url}
                          alt={`Foto ${idx + 1}`}
                          onClick={() => {
                            if (idx === 0) return;
                            const reordered = [ph, ...newProductPhotos.filter((_, i) => i !== idx)];
                            setNewProductPhotos(reordered);
                            setNewImageUrl(reordered[0].url);
                          }}
                          title={idx === 0 ? 'Portada principal' : 'Clic para marcar como portada'}
                          className="h-full w-full cursor-pointer object-cover"
                        />
                        {idx === 0 && (
                          <span className="absolute bottom-1 left-1 rounded bg-[var(--accent)] px-1 py-0.5 text-[9px] font-bold text-white">
                            Portada
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label="Quitar foto"
                          onClick={() => {
                            const next = newProductPhotos.filter((_, i) => i !== idx);
                            setNewProductPhotos(next);
                            setNewImageUrl(next[0]?.url || '');
                            setNewImageBase64(next[0]?.base64 || '');
                          }}
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[var(--status-danger)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-lg border border-dashed border-[var(--hairline-strong)] px-3 py-3 text-center text-[11px] text-[var(--text-muted)]">
                    Arrastrá hasta 5 fotos aquí o tocá "Subir fotos (hasta 5)". Bruno analiza todos los ángulos juntos y rellena toda la ficha.
                  </p>
                )}
              </div>
            ) : (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleUploadImageFile(f, setNewImageUrl, setNewImageBase64);
                }}
                className="flex items-center gap-3 rounded-xl border border-dashed border-[var(--hairline-strong)] bg-[var(--bg-elevated)] p-2.5"
              >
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
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="btn-ghost inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold">
                      <Upload className="h-3 w-3 text-[var(--accent)]" />
                      {uploadingImage ? 'Subiendo...' : 'Subir foto del insumo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        disabled={uploadingImage}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          handleUploadImageFile(f, setNewImageUrl, setNewImageBase64);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={aiDrafting || uploadingImage}
                      onClick={() =>
                        handleAiFillCreateModal(
                          'Analizá la foto del insumo y completá nombre, SKU, tipo, polímero, color, costo y precio de venta realista para Costa Rica.'
                        )
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                    >
                      <Sparkles className={`h-3 w-3 ${aiDrafting ? 'animate-spin' : ''}`} />
                      {aiDrafting
                        ? 'Preparando...'
                        : newImageUrl || newImageBase64
                        ? 'Preparar todo desde foto'
                        : 'Completar con Bruno IA'}
                    </button>
                  </div>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Subí foto de la bobina o repuesto y tocá "Preparar todo desde foto": Bruno rellena SKU, polímero, color y precios.
                  </p>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-[var(--accent)]/30 bg-[var(--bg-elevated)]/70 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-primary)]">
                  <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                  {tab === 'products'
                    ? 'Pedile ajustes directos a Bruno IA (pieza 3D)'
                    : 'Pedile a Bruno IA que prepare o ajuste el insumo'}
                </span>
                {(productPrevForm || supplyPrevForm) && (
                  <button
                    type="button"
                    onClick={handleUndoCreateAi}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Deshacer
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={600}
                  disabled={aiDrafting}
                  value={productAiInput}
                  onChange={(e) => setProductAiInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAiFillCreateModal();
                    }
                  }}
                  placeholder={
                    tab === 'products'
                      ? 'Ej: Pasalo a ASA para exterior y dejalo en 13500'
                      : 'Ej: Bobina PETG Azul Marino 1 kg costo 9800 venta 15900 stock 6'
                  }
                  aria-label="Instrucción para Bruno IA"
                  className="input-matte min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={
                    aiDrafting ||
                    (!productAiInput.trim() && !newImageUrl && !newImageBase64 && newName.trim().length < 2)
                  }
                  onClick={() => handleAiFillCreateModal()}
                  className="btn-accent shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50"
                >
                  {aiDrafting ? 'Aplicando…' : 'Aplicar'}
                </button>
              </div>
              {productAiReply && (
                <div className="rounded-lg border border-[var(--hairline)] bg-[var(--bg-canvas)]/70 p-2 text-[11px] text-[var(--text-secondary)] space-y-1.5">
                  <AiMarkdownText content={productAiReply} />
                  {productAiChanges.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {productAiChanges.map((ch) => (
                        <span
                          key={`${ch.field}-${ch.value}`}
                          className="inline-flex items-center rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)]/30 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]"
                        >
                          {ch.label}: {ch.value}
                        </span>
                      ))}
                    </div>
                  )}
                  {draftUsage && <AiUsageBadge usage={draftUsage} />}
                </div>
              )}
            </div>
              </div>

              <div className="space-y-3.5 lg:col-span-7">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Nombre *</label>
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
                className={`input-matte w-full rounded-xl px-3.5 py-2.5 text-sm ${pRing('name')}`}
              />
            </div>

            {tab === 'products' ? (
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  Descripción y detalles
                </label>
                <textarea
                  rows={5}
                  maxLength={1000}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Subí la foto arriba o escribí los detalles aquí..."
                  className={`input-matte w-full resize-y rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${pRing('description')}`}
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div className={`rounded-xl ${pRing('supplyType')}`}>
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
                    className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('colorName')}`}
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
                  className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('sku')}`}
                />
              </div>
              {(tab === 'products' || newSupplyType === 'FILAMENTO') && (
                <div className={`rounded-xl ${pRing('defaultPolymer')} ${pRing('polymer')}`}>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Polímero *</label>
                  <CustomSelect
                    value={newPolymer}
                    onChange={(v) => setNewPolymer(v as FdmPolymer)}
                    options={POLYMER_SELECT_OPTIONS}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                  {tab === 'products' ? 'Costo producción (₡) *' : 'Costo compra (₡) *'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCost}
                  onChange={(e) => setNewCost(Number(e.target.value) || 0)}
                  className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('unitCostCrc')} ${pRing('costCrc')}`}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Precio venta (₡) *</label>
                <input
                  type="number"
                  min={0}
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value) || 0)}
                  className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('basePriceCrc')} ${pRing('priceCrc')}`}
                />
              </div>
            </div>

            {tab === 'products' ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className={`rounded-xl ${pRing('category')}`}>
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
                    className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('estHours')}`}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">Stock inicial</label>
                    <input
                      type="number"
                      min={0}
                      value={newStock}
                      onChange={(e) => setNewStock(Number(e.target.value) || 0)}
                      className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('stockQty')}`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[var(--text-secondary)]">Stock mínimo</label>
                    <input
                      type="number"
                      min={0}
                      value={newMinStock}
                      onChange={(e) => setNewMinStock(Number(e.target.value) || 0)}
                      className={`input-matte w-full rounded-xl px-3 py-2 text-xs ${pRing('minStock')}`}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">Destino en tienda y taller</label>
                  <CustomSelect
                    value={newUsageScope}
                    onChange={(v) => setNewUsageScope(v as SupplyUsageScope)}
                    options={[
                      { value: 'VENTA_Y_TALLER', label: 'Tienda y taller (se vende en web)' },
                      { value: 'SOLO_TALLER', label: 'Solo uso interno taller (oculto en tienda)' },
                    ]}
                  />
                </div>
              </div>
            )}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-[var(--hairline)] pt-4">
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
                className="btn-accent rounded-xl px-5 py-2 text-xs font-semibold"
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
