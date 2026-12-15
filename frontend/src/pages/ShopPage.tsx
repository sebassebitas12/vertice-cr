import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchExchangeRate,
  fetchProducts,
  fetchSupplies,
} from '../api/catalogApi';
import {
  getCachedExchangeRate,
  getCachedProducts,
  getCachedSupplies,
} from '../api/catalogCache';
import AdvisorPanel from '../components/shop/AdvisorPanel';
import CustomSelect from '../components/ui/CustomSelect';
import { useCart } from '../context/CartContext';
import { usePreferences } from '../context/PreferencesContext';
import type { AdvisorSuggestedFilters, ExchangeRate, Product3D, Supply } from '../types/catalog';
import { formatCrc, formatSupplyTypeLabel, formatUsdFromCrc } from '../utils/format';
import {
  PETG_SUBTYPES,
  PLA_SUBTYPES,
  POLYMER_CATALOG,
  getPolymerFamily,
  getPolymerSearchTokens,
  matchesPolymerFilter,
  normalizePolymerValue,
} from '../constants/polymers';

type CatalogTab = 'all' | 'piezas' | 'insumos';
type SortMode = 'popular' | 'price_asc' | 'price_desc';
type AvailabilityKey = 'in_stock' | 'on_demand';

interface UnifiedItem {
  uid: string;
  kind: 'PRODUCT_3D' | 'SUPPLY';
  id: string;
  slugOrSku: string;
  href: string;
  name: string;
  description: string;
  category: string;
  polymer: string | null;
  polymerNorm: string | null;
  colorFamily: string | null;
  supplyType: string | null;
  priceCrc: number;
  isReadyStock: boolean;
  stockQty: number | null;
  minStock: number;
  estHours: number | null;
  imageUrl: string | null;
  hoverImageUrl: string | null;
  galleryCount: number;
  isFeatured: boolean;
  searchNorm: string;
  searchCompact: string;
}

const POLYMER_GUIDE = POLYMER_CATALOG.map((p) => ({
  key: p.id,
  family: p.family,
  temp: p.temp,
  tagEs: p.tagEs,
  tagEn: p.tagEn,
  descEs: p.descEs,
  descEn: p.descEn,
}));

const COLOR_SWATCH_MAP: Record<string, string> = {
  Negro: '#1f2026',
  Blanco: '#eef0f4',
  Gris: '#6e7480',
  Naranja: '#ff6a1f',
  Azul: '#2563eb',
  Verde: '#16a34a',
  Rojo: '#dc2626',
  Amarillo: '#eab308',
  Morado: '#7c3aed',
  Natural: '#d6cbb8',
  Terracota: '#c25938',
};

const PRICE_PRESETS = [
  { id: 'under10', labelEs: 'Hasta ₡10 000', min: '', max: '10000' },
  { id: '10to20', labelEs: '₡10 000 – ₡20 000', min: '10000', max: '20000' },
  { id: 'over20', labelEs: 'Más de ₡20 000', min: '20000', max: '' },
] as const;

const QUICK_SEARCH_CHIPS = [
  'PLA Silk',
  'PLA Matte',
  'PLA-CF',
  'Filamento PETG',
  'Soporte GPU',
  'Control PS5',
  'Casco moto',
];

const SYNONYMS: Record<string, string[]> = {
  carro: ['auto', 'vehiculo', 'portavasos', 'basurero'],
  auto: ['carro', 'vehiculo', 'portavasos', 'basurero'],
  moto: ['casco', 'gopro'],
  bici: ['bicicleta', 'casco', 'luz', 'gopro'],
  cel: ['celular', 'telefono', 'movil'],
  celular: ['telefono', 'movil'],
  compu: ['laptop', 'portatil'],
  laptop: ['portatil', 'elevador'],
  control: ['mando', 'dualsense', 'ps5', 'xbox', 'switch'],
  mando: ['control', 'ps5', 'xbox'],
  gpu: ['grafica', 'tarjeta', 'anti-sag', 'rtx', 'radeon'],
  grafica: ['gpu', 'tarjeta', 'anti-sag'],
  headset: ['audifonos'],
  audifonos: ['headset'],
  mouse: ['bungee'],
  rollo: ['filamento', 'bobina', 'carrete'],
  carrete: ['filamento', 'bobina'],
  posavasos: ['portavasos'],
  portavasos: ['posavasos'],
  silk: ['seda', 'sedoso', 'metalizado', 'pla silk'],
  seda: ['silk', 'sedoso', 'metalizado', 'pla silk'],
  matte: ['mate', 'opaco', 'pla matte'],
  mate: ['matte', 'opaco', 'pla matte'],
  carbono: ['cf', 'fibra', 'pla-cf', 'petg-cf', 'pa-cf'],
  cf: ['carbono', 'fibra', 'pla-cf', 'petg-cf', 'pa-cf'],
  nylon: ['pa-cf', 'ingenieria'],
  glow: ['fosforescente', 'pla especial'],
  madera: ['wood', 'pla especial'],
  marmol: ['marble', 'pla especial'],
  rapido: ['high speed', 'rapid', 'hyper'],
};

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactText(raw: string): string {
  return normalizeText(raw).replace(/[\s-]+/g, '');
}

function normalizePolymerKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return normalizePolymerValue(raw) ?? raw;
}

function resolveColorFamily(rawColor: string | null | undefined): string | null {
  if (!rawColor) return null;
  const n = normalizeText(rawColor);
  if (n.includes('negro') || n.includes('carbon')) return 'Negro';
  if (n.includes('blanco')) return 'Blanco';
  if (n.includes('gris') || n.includes('plata') || n.includes('fibra')) return 'Gris';
  if (n.includes('naranja')) return 'Naranja';
  if (n.includes('azul') || n.includes('marino') || n.includes('pacif')) return 'Azul';
  if (n.includes('verde') || n.includes('esmerald') || n.includes('oliva')) return 'Verde';
  if (n.includes('rojo') || n.includes('carmes')) return 'Rojo';
  if (n.includes('amarillo') || n.includes('oro') || n.includes('dorad')) return 'Amarillo';
  if (n.includes('morad') || n.includes('violet')) return 'Morado';
  if (n.includes('terracot') || n.includes('cobre')) return 'Terracota';
  if (n.includes('natural') || n.includes('arena') || n.includes('beige')) return 'Natural';
  return null;
}

function matchesSearch(item: UnifiedItem, rawQuery: string): boolean {
  const normQ = normalizeText(rawQuery);
  if (!normQ) return true;

  const compactQ = normQ.replace(/[\s-]+/g, '');
  if (
    item.searchNorm.includes(normQ) ||
    (compactQ.length >= 3 && item.searchCompact.includes(compactQ))
  ) {
    return true;
  }

  const tokens = normQ.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return true;

  return tokens.every((token) => {
    if (item.searchNorm.includes(token) || item.searchCompact.includes(token)) return true;
    const alts = SYNONYMS[token];
    if (alts) {
      return alts.some((alt) => item.searchNorm.includes(alt) || item.searchCompact.includes(alt));
    }
    return false;
  });
}

function buildPaginationTokens(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 5) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages = new Set<number>([1, total, current]);
  if (current - 1 >= 1) pages.add(current - 1);
  if (current + 1 <= total) pages.add(current + 1);

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const tokens: (number | 'ellipsis')[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      tokens.push('ellipsis');
    }
    tokens.push(sorted[i]);
  }
  return tokens;
}

const PAGE_SIZE = 12;

export default function ShopPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { locale } = usePreferences();
  const { addItem } = useCart();
  const isEs = locale === 'es';

  const [products, setProducts] = useState<Product3D[]>(() => getCachedProducts() ?? []);
  const [supplies, setSupplies] = useState<Supply[]>(() => getCachedSupplies() ?? []);
  const [exchangeRate, setExchangeRate] = useState<ExchangeRate | null>(() =>
    getCachedExchangeRate()
  );
  const [loading, setLoading] = useState(
    () => !(getCachedProducts() && getCachedSupplies())
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialTipo = searchParams.get('tipo');
  const initialPolimero = normalizePolymerKey(searchParams.get('polimero'));
  const initialDisp = searchParams.get('disp');
  const initialOrden = searchParams.get('orden');
  const initialPageRaw = Number.parseInt(searchParams.get('pagina') ?? '1', 10);

  const [tab, setTab] = useState<CatalogTab>(
    initialTipo === 'piezas'
      ? 'piezas'
      : initialTipo === 'insumos' || initialTipo === 'filamentos'
      ? 'insumos'
      : 'all'
  );
  const [searchText, setSearchText] = useState(searchParams.get('q') ?? '');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  // Selección exclusiva por grupo con cruce AND estricto entre grupos (sincronizada con la URL)
  const [selectedCategory, setSelectedCategory] = useState<string | null>(() => {
    const fromUrl = searchParams.get('cat');
    if (fromUrl) return fromUrl;
    return initialTipo === 'filamentos' ? 'Filamentos 1.75 mm' : null;
  });
  const [selectedPolymer, setSelectedPolymer] = useState<string | null>(() => initialPolimero);
  const [selectedColor, setSelectedColor] = useState<string | null>(() =>
    searchParams.get('color')
  );
  const [selectedAvailability, setSelectedAvailability] = useState<AvailabilityKey | null>(() =>
    initialDisp === 'in_stock' || initialDisp === 'on_demand' ? initialDisp : null
  );
  const [minPrice, setMinPrice] = useState(() => searchParams.get('min') ?? '');
  const [maxPrice, setMaxPrice] = useState(() => searchParams.get('max') ?? '');
  const [sortBy, setSortBy] = useState<SortMode>(() =>
    initialOrden === 'price_asc' || initialOrden === 'price_desc' ? initialOrden : 'popular'
  );
  const [page, setPage] = useState(() =>
    Number.isFinite(initialPageRaw) && initialPageRaw >= 1 ? initialPageRaw : 1
  );

  // Mantener página y filtros en la URL para que volver atrás regrese exactamente a la misma página
  useEffect(() => {
    const next = new URLSearchParams();
    if (tab !== 'all') next.set('tipo', tab);
    if (searchText.trim()) next.set('q', searchText.trim());
    if (selectedCategory) next.set('cat', selectedCategory);
    if (selectedPolymer) next.set('polimero', selectedPolymer);
    if (selectedColor) next.set('color', selectedColor);
    if (selectedAvailability) next.set('disp', selectedAvailability);
    if (minPrice) next.set('min', minPrice);
    if (maxPrice) next.set('max', maxPrice);
    if (sortBy !== 'popular') next.set('orden', sortBy);
    if (page > 1) next.set('pagina', String(page));

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [
    tab,
    searchText,
    selectedCategory,
    selectedPolymer,
    selectedColor,
    selectedAvailability,
    minPrice,
    maxPrice,
    sortBy,
    page,
    searchParams,
    setSearchParams,
  ]);

  // Acordeones colapsables de la barra lateral
  const [openSections, setOpenSections] = useState({
    availability: true,
    category: true,
    polymer: true,
    color: false,
    price: true,
  });

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileFiltersOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileFiltersOpen]);
  const [materialGuideOpen, setMaterialGuideOpen] = useState(false);
  const [advisorAutoPrompt, setAdvisorAutoPrompt] = useState<{ text: string; seq: number } | null>(
    null
  );

  const askAdvisorWithQuery = (rawPrompt: string) => {
    const clean = rawPrompt.trim();
    setSearchFocused(false);
    setMaterialGuideOpen(true);
    if (clean.length >= 3) {
      setAdvisorAutoPrompt((prev) => ({ text: clean, seq: (prev?.seq ?? 0) + 1 }));
    }
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (searchBoxRef.current && !searchBoxRef.current.contains(target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const hasWarmCache = Boolean(getCachedProducts() && getCachedSupplies());
      if (!hasWarmCache) setLoading(true);
      setLoadError(null);
      try {
        const [prodRes, supRes, rateRes] = await Promise.all([
          fetchProducts({ limit: 100 }),
          fetchSupplies({ limit: 100 }),
          fetchExchangeRate(),
        ]);
        if (cancelled) return;
        setProducts(prodRes.items);
        setSupplies(supRes.items);
        setExchangeRate(rateRes);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'No pudimos cargar el catálogo');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const unified = useMemo<UnifiedItem[]>(() => {
    const mappedProducts: UnifiedItem[] = products.map((p) => {
      // Búsqueda léxica directa por nombre, categoría, material y SKU; consultas conversacionales van al Asesor Vértice
      const rawHay = `${p.name} ${p.category} ${getPolymerSearchTokens(p.defaultPolymer)} ${p.slug} ${p.sku ?? ''}`;
      const isReadyStock = p.stockMode === 'STOCK' && p.stockQty > 0;
      return {
        uid: `P:${p.id}`,
        kind: 'PRODUCT_3D',
        id: p.id,
        slugOrSku: p.slug,
        href: `/producto/${p.slug}`,
        name: p.name,
        description: p.description,
        category: p.category,
        polymer: p.defaultPolymer,
        polymerNorm: normalizePolymerKey(p.defaultPolymer),
        colorFamily: null,
        supplyType: null,
        priceCrc: p.basePriceCrc,
        isReadyStock,
        stockQty: isReadyStock ? p.stockQty : null,
        minStock: 2,
        estHours: p.estHours,
        imageUrl: p.imageUrl,
        hoverImageUrl: p.galleryUrls[1] ?? null,
        galleryCount: Math.max(p.galleryUrls.length, p.imageUrl ? 1 : 0),
        isFeatured: p.isFeatured,
        searchNorm: normalizeText(rawHay),
        searchCompact: compactText(rawHay),
      };
    });

    const mappedSupplies: UnifiedItem[] = supplies.map((s) => {
      const cat =
        s.supplyType === 'FILAMENTO' ? 'Filamentos 1.75 mm' : 'Boquillas, PEI y repuestos';
      const spec = [
        s.diameterMm ? `${Number(s.diameterMm).toFixed(2)} mm` : null,
        s.colorName,
        s.supplyType === 'FILAMENTO' ? 'Bobina calibrada ±0.02 mm' : 'Repuesto verificado en planta',
      ]
        .filter(Boolean)
        .join(' · ');
      const rawHay = `${s.name} ${spec} ${cat} ${getPolymerSearchTokens(s.polymer)} ${s.supplyType} ${s.sku}`;

      return {
        uid: `S:${s.id}`,
        kind: 'SUPPLY',
        id: s.id,
        slugOrSku: s.sku,
        href: `/insumo/${s.sku}`,
        name: s.name,
        description: spec,
        category: cat,
        polymer: s.polymer,
        polymerNorm: normalizePolymerKey(s.polymer),
        colorFamily: resolveColorFamily(s.colorName),
        supplyType: s.supplyType,
        priceCrc: s.priceCrc,
        isReadyStock: s.stockQty > 0,
        stockQty: s.stockQty,
        minStock: s.minStock,
        estHours: null,
        imageUrl: s.imageUrl,
        hoverImageUrl: s.galleryUrls[1] ?? null,
        galleryCount: Math.max(s.galleryUrls.length, s.imageUrl ? 1 : 0),
        isFeatured: s.sku === 'FIL-PETG-BLK-1KG' || s.sku === 'FIL-PLA-BLK-1KG',
        searchNorm: normalizeText(rawHay),
        searchCompact: compactText(rawHay),
      };
    });

    return [...mappedProducts, ...mappedSupplies];
  }, [products, supplies]);

  // Cruce AND estricto entre grupos; conteos disyuntivos para cada sección
  const filterPool = useMemo(() => {
    const minVal = minPrice ? Number(minPrice) : null;
    const maxVal = maxPrice ? Number(maxPrice) : null;
    const query = searchText.trim();

    return (opts: {
      ignoreTab?: boolean;
      ignoreCategory?: boolean;
      ignorePolymer?: boolean;
      ignoreColor?: boolean;
      ignoreAvailability?: boolean;
    } = {}) =>
      unified.filter((item) => {
        if (!opts.ignoreTab) {
          if (tab === 'piezas' && item.kind !== 'PRODUCT_3D') return false;
          if (tab === 'insumos' && item.kind !== 'SUPPLY') return false;
        }
        if (!opts.ignoreAvailability && selectedAvailability !== null) {
          if (selectedAvailability === 'in_stock' && !item.isReadyStock) return false;
          if (selectedAvailability === 'on_demand' && (item.isReadyStock || item.kind === 'SUPPLY')) {
            return false;
          }
        }
        if (
          !opts.ignoreCategory &&
          selectedCategory !== null &&
          item.category !== selectedCategory
        ) {
          return false;
        }
        if (
          !opts.ignorePolymer &&
          selectedPolymer !== null &&
          !matchesPolymerFilter(item.polymerNorm, selectedPolymer)
        ) {
          return false;
        }
        if (
          !opts.ignoreColor &&
          selectedColor !== null &&
          item.colorFamily !== selectedColor
        ) {
          return false;
        }
        if (minVal !== null && Number.isFinite(minVal) && item.priceCrc < minVal) return false;
        if (maxVal !== null && Number.isFinite(maxVal) && item.priceCrc > maxVal) return false;
        if (query && !matchesSearch(item, query)) return false;
        return true;
      });
  }, [
    unified,
    tab,
    selectedAvailability,
    selectedCategory,
    selectedPolymer,
    selectedColor,
    minPrice,
    maxPrice,
    searchText,
  ]);

  const tabCounts = useMemo(() => {
    const pool = filterPool({ ignoreTab: true });
    let piezas = 0;
    let insumos = 0;
    for (const it of pool) {
      if (it.kind === 'PRODUCT_3D') piezas += 1;
      else insumos += 1;
    }
    return { all: pool.length, piezas, insumos };
  }, [filterPool]);

  const availabilityCounts = useMemo(() => {
    const pool = filterPool({ ignoreAvailability: true });
    let inStock = 0;
    let onDemand = 0;
    for (const it of pool) {
      if (it.isReadyStock) inStock += 1;
      else if (it.kind === 'PRODUCT_3D') onDemand += 1;
    }
    return { inStock, onDemand };
  }, [filterPool]);

  const dynamicCategories = useMemo(() => {
    const pool = filterPool({ ignoreCategory: true });
    const counts = new Map<string, number>();
    for (const item of pool) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    if (selectedCategory !== null && !counts.has(selectedCategory)) {
      counts.set(selectedCategory, 0);
    }
    return Array.from(counts.entries())
      .filter(([cat, count]) => count > 0 || cat === selectedCategory)
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0], 'es');
      });
  }, [filterPool, selectedCategory]);

  const dynamicPolymers = useMemo(() => {
    const pool = filterPool({ ignorePolymer: true });
    return POLYMER_GUIDE.map((pg) => ({
      ...pg,
      count: pool.filter((it) => it.polymerNorm === pg.key).length,
    })).filter((pg) => pg.count > 0 || pg.key === selectedPolymer);
  }, [filterPool, selectedPolymer]);

  const plaFamilySummary = useMemo(() => {
    const pool = filterPool({ ignorePolymer: true });
    const count = pool.filter((it) => getPolymerFamily(it.polymerNorm) === 'PLA').length;
    const subtypes = PLA_SUBTYPES.map((sub) => ({
      ...sub,
      count: pool.filter((it) => it.polymerNorm === sub.id).length,
    })).filter((sub) => sub.count > 0 || selectedPolymer === sub.id);
    return { count, subtypes };
  }, [filterPool, selectedPolymer]);

  const petgFamilySummary = useMemo(() => {
    const pool = filterPool({ ignorePolymer: true });
    const count = pool.filter((it) => getPolymerFamily(it.polymerNorm) === 'PETG').length;
    const subtypes = PETG_SUBTYPES.map((sub) => ({
      ...sub,
      count: pool.filter((it) => it.polymerNorm === sub.id).length,
    })).filter((sub) => sub.count > 0 || selectedPolymer === sub.id);
    return { count, subtypes };
  }, [filterPool, selectedPolymer]);

  const otherPolymers = useMemo(
    () => dynamicPolymers.filter((pg) => pg.family !== 'PLA' && pg.family !== 'PETG'),
    [dynamicPolymers]
  );

  const dynamicColors = useMemo(() => {
    const pool = filterPool({ ignoreColor: true });
    const counts = new Map<string, number>();
    for (const item of pool) {
      if (item.colorFamily) {
        counts.set(item.colorFamily, (counts.get(item.colorFamily) ?? 0) + 1);
      }
    }
    if (selectedColor !== null && !counts.has(selectedColor)) {
      counts.set(selectedColor, 0);
    }
    return Array.from(counts.entries())
      .filter(([col, count]) => count > 0 || col === selectedColor)
      .sort((a, b) => b[1] - a[1]);
  }, [filterPool, selectedColor]);

  const filteredItems = useMemo(() => {
    const result = filterPool();
    if (sortBy === 'price_asc') {
      return [...result].sort((a, b) => a.priceCrc - b.priceCrc);
    }
    if (sortBy === 'price_desc') {
      return [...result].sort((a, b) => b.priceCrc - a.priceCrc);
    }
    return [...result].sort((a, b) => {
      if (a.isFeatured !== b.isFeatured) return a.isFeatured ? -1 : 1;
      if (a.isReadyStock !== b.isReadyStock) return a.isReadyStock ? -1 : 1;
      if (a.galleryCount !== b.galleryCount) return b.galleryCount - a.galleryCount;
      return a.name.localeCompare(b.name, 'es');
    });
  }, [filterPool, sortBy]);

  const liveSearchSuggestions = useMemo(() => {
    const q = searchText.trim();
    if (!q) return [];
    return unified.filter((it) => matchesSearch(it, q)).slice(0, 5);
  }, [unified, searchText]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const paginationTokens = useMemo(
    () => buildPaginationTokens(safePage, totalPages),
    [safePage, totalPages]
  );

  const sellRate = exchangeRate?.sellRate ?? 512;

  const hasActiveFilters = Boolean(
    searchText.trim() ||
      selectedCategory !== null ||
      selectedPolymer !== null ||
      selectedColor !== null ||
      selectedAvailability !== null ||
      minPrice ||
      maxPrice ||
      tab !== 'all'
  );

  const selectCategory = (cat: string | null) => {
    setSelectedCategory((prev) => (cat === null || prev === cat ? null : cat));
    setPage(1);
  };

  const selectPolymer = (poly: string | null) => {
    setSelectedPolymer((prev) => (poly === null || prev === poly ? null : poly));
    setPage(1);
  };

  const selectColor = (col: string | null) => {
    setSelectedColor((prev) => (col === null || prev === col ? null : col));
    setPage(1);
  };

  const selectAvailability = (key: AvailabilityKey | null) => {
    setSelectedAvailability((prev) => (key === null || prev === key ? null : key));
    setPage(1);
  };

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const clearAllFilters = () => {
    setTab('all');
    setSearchText('');
    setSelectedCategory(null);
    setSelectedPolymer(null);
    setSelectedColor(null);
    setSelectedAvailability(null);
    setMinPrice('');
    setMaxPrice('');
    setSortBy('popular');
    setPage(1);
  };

  const handleTabChange = (nextTab: CatalogTab) => {
    setTab(nextTab);
    setPage(1);
  };

  const handleApplyAdvisorFilters = (suggested: AdvisorSuggestedFilters) => {
    setTab(suggested.tab);
    setSelectedCategory(suggested.category);
    setSelectedPolymer(suggested.polymer);
    setSelectedAvailability(suggested.availability);
    setSelectedColor(null);
    setSearchText('');
    setPage(1);
    setMaterialGuideOpen(false);
  };

  const advisorPolymerCards = useMemo(() => {
    const pool = filterPool({ ignorePolymer: true });
    return POLYMER_GUIDE.map((pg) => ({
      ...pg,
      count: pool.filter((it) => it.polymerNorm === pg.key).length,
    }));
  }, [filterPool]);

  const quoteBridgeHref = useMemo(() => {
    const params = new URLSearchParams();
    if (searchText.trim()) params.set('q', searchText.trim());
    if (selectedPolymer) params.set('polimero', selectedPolymer);
    const qs = params.toString();
    return qs ? `/cotizar?${qs}` : '/cotizar';
  }, [searchText, selectedPolymer]);

  const renderFiltersBody = () => (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
          {isEs ? 'Filtros' : 'Filters'}
        </h2>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
          >
            {isEs ? 'Limpiar todo' : 'Clear all'}
          </button>
        )}
      </div>

      {/* 01 · Disponibilidad (selección única con cruce estricto) */}
      <div className="border-t border-[var(--hairline)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => toggleSection('availability')}
            className="flex flex-1 items-center justify-between text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>{isEs ? 'Disponibilidad' : 'Availability'}</span>
              {selectedAvailability && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                  1
                </span>
              )}
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                openSections.availability ? 'rotate-180' : ''
              }`}
            />
          </button>
          {selectedAvailability && (
            <button
              type="button"
              onClick={() => selectAvailability(null)}
              className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              {isEs ? 'Todas' : 'All'}
            </button>
          )}
        </div>

        {openSections.availability && (
          <div className="mt-2.5 space-y-1">
            {(
              [
                {
                  key: 'in_stock' as const,
                  label: isEs ? 'Entrega inmediata' : 'Ready to ship today',
                  count: availabilityCounts.inStock,
                },
                {
                  key: 'on_demand' as const,
                  label: isEs ? 'Bajo pedido (1–2 días)' : 'Made to order (1–2 days)',
                  count: availabilityCounts.onDemand,
                },
              ]
            )
              .filter((opt) => opt.count > 0 || opt.key === selectedAvailability)
              .map((opt) => {
                const active = selectedAvailability === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectAvailability(opt.key)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                          active
                            ? 'ring-2 ring-[var(--accent)] bg-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-canvas)] ring-1 ring-[var(--hairline-strong)]'
                        }`}
                      >
                        {active && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />}
                      </span>
                      <span className="leading-snug">{opt.label}</span>
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
                      {opt.count}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* 02 · Categoría (selección exclusiva: al tocar una, aísla solo esa categoría) */}
      <div className="border-t border-[var(--hairline)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => toggleSection('category')}
            className="flex flex-1 items-center justify-between text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>{isEs ? 'Categoría' : 'Category'}</span>
              {selectedCategory && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                  1
                </span>
              )}
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                openSections.category ? 'rotate-180' : ''
              }`}
            />
          </button>
          {selectedCategory && (
            <button
              type="button"
              onClick={() => selectCategory(null)}
              className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              {isEs ? 'Todas' : 'All'}
            </button>
          )}
        </div>

        {openSections.category && (
          <div className="mt-2.5 space-y-1">
            {dynamicCategories.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Sin categorías disponibles</p>
            ) : (
              dynamicCategories.map(([cat, count]) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectCategory(cat)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                          active
                            ? 'ring-2 ring-[var(--accent)] bg-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-canvas)] ring-1 ring-[var(--hairline-strong)]'
                        }`}
                      >
                        {active && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />}
                      </span>
                      <span className="leading-snug">{cat}</span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {count}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* 03 · Material / Polímero (selección exclusiva con guía breve en 2 líneas) */}
      {dynamicPolymers.length > 0 && (
        <div className="border-t border-[var(--hairline)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => toggleSection('polymer')}
              className="flex flex-1 items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <span>{isEs ? 'Material / Polímero' : 'Material / Polymer'}</span>
                {selectedPolymer && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                    1
                  </span>
                )}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                  openSections.polymer ? 'rotate-180' : ''
                }`}
              />
            </button>
            {selectedPolymer && (
              <button
                type="button"
                onClick={() => selectPolymer(null)}
                className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {isEs ? 'Todos' : 'All'}
              </button>
            )}
          </div>

          {openSections.polymer && (
            <div className="mt-2.5 space-y-1.5">
              {/* Familia PLA con subcategorías desplegadas */}
              {(plaFamilySummary.count > 0 ||
                selectedPolymer === 'PLA_ALL' ||
                getPolymerFamily(selectedPolymer) === 'PLA') && (
                <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]/50 p-1.5 space-y-1">
                  <button
                    type="button"
                    aria-pressed={selectedPolymer === 'PLA_ALL'}
                    onClick={() => selectPolymer('PLA_ALL')}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition cursor-pointer ${
                      selectedPolymer === 'PLA_ALL' || getPolymerFamily(selectedPolymer) === 'PLA'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                          selectedPolymer === 'PLA_ALL'
                            ? 'ring-2 ring-[var(--accent)] bg-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-canvas)] ring-1 ring-[var(--hairline-strong)]'
                        }`}
                      >
                        {selectedPolymer === 'PLA_ALL' && (
                          <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </span>
                      <span className="leading-tight">
                        <span className="block font-semibold">
                          {isEs ? 'Familia PLA (todos)' : 'PLA Family (all)'}
                        </span>
                        <span className="block text-[11px] opacity-75">
                          {isEs ? 'PLA, PLA+, Silk, Matte, CF' : 'PLA, PLA+, Silk, Matte, CF'}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {plaFamilySummary.count}
                    </span>
                  </button>
                  {plaFamilySummary.subtypes.length > 0 && (
                    <div className="space-y-0.5 pl-4 pt-0.5">
                      {plaFamilySummary.subtypes.map((sub) => {
                        const active = selectedPolymer === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => selectPolymer(sub.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition cursor-pointer ${
                              active
                                ? 'bg-[var(--accent)] font-semibold text-white'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="truncate">
                              <span className="font-semibold">{sub.id}</span>
                              <span className={active ? ' opacity-90' : ' opacity-70'}>
                                {' · '}
                                {isEs ? sub.tagEs : sub.tagEn}
                              </span>
                            </span>
                            <span className={`shrink-0 text-[10px] ${active ? 'text-white/90' : 'text-[var(--text-muted)]'}`}>
                              {sub.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Familia PETG con subtipos (PETG / PETG-CF) */}
              {(petgFamilySummary.count > 0 ||
                selectedPolymer === 'PETG_ALL' ||
                getPolymerFamily(selectedPolymer) === 'PETG') && (
                <div className="rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]/50 p-1.5 space-y-1">
                  <button
                    type="button"
                    aria-pressed={selectedPolymer === 'PETG_ALL'}
                    onClick={() => selectPolymer('PETG_ALL')}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition cursor-pointer ${
                      selectedPolymer === 'PETG_ALL' || getPolymerFamily(selectedPolymer) === 'PETG'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                          selectedPolymer === 'PETG_ALL'
                            ? 'ring-2 ring-[var(--accent)] bg-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-canvas)] ring-1 ring-[var(--hairline-strong)]'
                        }`}
                      >
                        {selectedPolymer === 'PETG_ALL' && (
                          <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
                        )}
                      </span>
                      <span className="leading-tight">
                        <span className="block font-semibold">
                          {isEs ? 'Familia PETG (todos)' : 'PETG Family (all)'}
                        </span>
                        <span className="block text-[11px] opacity-75">
                          {isEs ? 'PETG técnico y PETG-CF' : 'Technical PETG & PETG-CF'}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {petgFamilySummary.count}
                    </span>
                  </button>
                  {petgFamilySummary.subtypes.length > 1 && (
                    <div className="space-y-0.5 pl-4 pt-0.5">
                      {petgFamilySummary.subtypes.map((sub) => {
                        const active = selectedPolymer === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => selectPolymer(sub.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition cursor-pointer ${
                              active
                                ? 'bg-[var(--accent)] font-semibold text-white'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="truncate">
                              <span className="font-semibold">{sub.id}</span>
                              <span className={active ? ' opacity-90' : ' opacity-70'}>
                                {' · '}
                                {isEs ? sub.tagEs : sub.tagEn}
                              </span>
                            </span>
                            <span className={`shrink-0 text-[10px] ${active ? 'text-white/90' : 'text-[var(--text-muted)]'}`}>
                              {sub.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Ingeniería y flexibles (ASA, ABS, TPU, PA-CF) */}
              {otherPolymers.map((pg) => {
                const active = selectedPolymer === pg.key;
                return (
                  <button
                    key={pg.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectPolymer(pg.key)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                          active
                            ? 'ring-2 ring-[var(--accent)] bg-[var(--bg-canvas)]'
                            : 'bg-[var(--bg-canvas)] ring-1 ring-[var(--hairline-strong)]'
                        }`}
                      >
                        {active && <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />}
                      </span>
                      <span className="leading-tight">
                        <span className="block font-semibold">{pg.key}</span>
                        <span className="block text-[11px] opacity-75">
                          {isEs ? pg.tagEs : pg.tagEn}
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 pt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {pg.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 04 · Color de filamento (selección exclusiva por familia de color) */}
      {dynamicColors.length > 0 && (
        <div className="border-t border-[var(--hairline)] pt-4">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => toggleSection('color')}
              className="flex flex-1 items-center justify-between text-left cursor-pointer"
            >
              <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <span>{isEs ? 'Color de filamento' : 'Filament color'}</span>
                {selectedColor && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                    1
                  </span>
                )}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
                  openSections.color ? 'rotate-180' : ''
                }`}
              />
            </button>
            {selectedColor && (
              <button
                type="button"
                onClick={() => selectColor(null)}
                className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
              >
                {isEs ? 'Todos' : 'All'}
              </button>
            )}
          </div>

          {openSections.color && (
            <div className="mt-3 flex flex-wrap gap-2">
              {dynamicColors.map(([col, count]) => {
                const active = selectedColor === col;
                return (
                  <button
                    key={col}
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectColor(col)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full ring-1 ring-black/20 dark:ring-white/25"
                      style={{ backgroundColor: COLOR_SWATCH_MAP[col] ?? '#6e7480' }}
                    />
                    <span>{col}</span>
                    <span className="opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 05 · Rango de precio en colones (sin flechas blancas nativas + rangos rápidos) */}
      <div className="border-t border-[var(--hairline)] pt-4">
        <button
          type="button"
          onClick={() => toggleSection('price')}
          className="flex w-full items-center justify-between text-left cursor-pointer"
        >
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {isEs ? 'Rango de precio (₡)' : 'Price range (₡)'}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform ${
              openSections.price ? 'rotate-180' : ''
            }`}
          />
        </button>

        {openSections.price && (
          <div className="mt-2.5 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={minPrice}
                onChange={(e) => {
                  setMinPrice(e.target.value.replace(/[^0-9]/g, ''));
                  setPage(1);
                }}
                placeholder="Mín ₡"
                className="w-full rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
              <input
                type="text"
                inputMode="numeric"
                value={maxPrice}
                onChange={(e) => {
                  setMaxPrice(e.target.value.replace(/[^0-9]/g, ''));
                  setPage(1);
                }}
                placeholder="Máx ₡"
                className="w-full rounded-xl bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PRICE_PRESETS.map((preset) => {
                const active = minPrice === preset.min && maxPrice === preset.max;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      if (active) {
                        setMinPrice('');
                        setMaxPrice('');
                      } else {
                        setMinPrice(preset.min);
                        setMaxPrice(preset.max);
                      }
                      setPage(1);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {preset.labelEs}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Invitación al cotizador */}
      <div className="rounded-2xl bg-[var(--bg-canvas)] p-4">
        <p className="font-display text-sm font-bold text-[var(--text-primary)]">
          {isEs ? '¿Buscás una medida exacta?' : 'Need custom dimensions?'}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
          {isEs
            ? 'Si ocupás ajustar un modelo o fabricar un repuesto nuevo, cotizalo con foto.'
            : 'If you need custom sizing or a replacement part, submit photos for a workshop quote.'}
        </p>
        <Link
          to={quoteBridgeHref}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          <span>{isEs ? 'Ir al cotizador' : 'Go to custom quote'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      {/* Encabezado abierto sobre el fondo */}
      <div data-voice-block="true" className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">
          — {isEs ? 'Catálogo verificado en planta' : 'Workshop verified catalog'}
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold text-[var(--text-primary)] sm:text-4xl">
          {isEs ? 'Tienda Vértice' : 'Vértice Store'}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
          {isEs
            ? 'Piezas 3D con stock en vitrina o bajo pedido, filamentos calibrados y repuestos con inventario real listo para retiro en Desamparados o envío a todo Costa Rica.'
            : 'Ready-to-ship and on-demand 3D prints, calibrated filaments, and printer parts with real stock for pickup or nationwide Costa Rica shipping.'}
        </p>
      </div>

      {/* Barra superior: pestañas dinámicas + buscador con autocompletado + comparador + orden */}
      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex rounded-full bg-[var(--bg-surface)] p-1 self-start">
          {(
            [
              { id: 'all', label: isEs ? 'Todo' : 'All', count: tabCounts.all },
              { id: 'piezas', label: isEs ? 'Piezas 3D' : '3D Parts', count: tabCounts.piezas },
              {
                id: 'insumos',
                label: isEs ? 'Filamentos e insumos' : 'Supplies',
                count: tabCounts.insumos,
              },
            ] as { id: CatalogTab; label: string; count: number }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleTabChange(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition cursor-pointer ${
                tab === item.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span>{item.label}</span>
              <span className="opacity-80">{item.count}</span>
            </button>
          ))}
        </div>

        {/* Buscador vivo + Comparar materiales + Orden */}
        <div className="flex flex-1 flex-wrap items-center gap-2.5 lg:justify-end">
          <div ref={searchBoxRef} className="relative flex-1 min-w-[230px] max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchText}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' || e.key === 'Enter') setSearchFocused(false);
              }}
              placeholder={
                isEs
                  ? 'Buscá por pieza, filamento, material o SKU...'
                  : 'Search by part, filament, polymer or SKU...'
              }
              className="w-full rounded-full bg-[var(--bg-surface)] py-2.5 pl-10 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
            {searchText && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => {
                  setSearchText('');
                  setPage(1);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Desplegable vivo del buscador */}
            {searchFocused && (
              <div className="absolute left-0 right-0 top-12 z-40 rounded-2xl bg-[var(--bg-dropdown)] p-3 shadow-[var(--shadow-soft)]">
                {!searchText.trim() ? (
                  <div>
                    <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {isEs ? 'Búsquedas frecuentes' : 'Popular searches'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_SEARCH_CHIPS.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => {
                            setSearchText(term);
                            setPage(1);
                            setSearchFocused(false);
                          }}
                          className="rounded-full bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          {term}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 border-t border-[var(--hairline)] pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSearchFocused(false);
                          setMaterialGuideOpen(true);
                        }}
                        className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent-soft)] cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            {isEs
                              ? '¿Buscás regalo, ocasión o recomendación de material? Abrí el Asesor'
                              : 'Looking for a gift, occasion or material advice? Open Advisor'}
                          </span>
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                      </button>
                    </div>
                  </div>
                ) : liveSearchSuggestions.length > 0 ? (
                  <div className="space-y-1">
                    <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {isEs
                        ? `Coincidencias rápidas (${filteredItems.length} en catálogo)`
                        : `Quick matches (${filteredItems.length} in store)`}
                    </p>
                    {liveSearchSuggestions.map((it) => (
                      <Link
                        key={it.uid}
                        to={it.href}
                        onClick={() => setSearchFocused(false)}
                        className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-[var(--bg-surface-hover)]"
                      >
                        <div className="h-10 w-12 shrink-0 overflow-hidden rounded-lg bg-[var(--bg-canvas)]">
                          {it.imageUrl && (
                            <img
                              src={it.imageUrl}
                              alt={it.name}
                              className="h-full w-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {it.name}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {it.category} · {it.polymer ?? formatSupplyTypeLabel(it.supplyType)}
                          </p>
                        </div>
                        <span className="shrink-0 font-display text-xs font-bold text-[var(--accent)]">
                          {formatCrc(it.priceCrc)}
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="p-2 space-y-2.5">
                    <p className="text-xs text-[var(--text-secondary)]">
                      No encontramos coincidencia directa para «{searchText.trim()}» en nombres del catálogo.
                    </p>
                    <button
                      type="button"
                      onClick={() => askAdvisorWithQuery(searchText)}
                      className="flex w-full items-center justify-between rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-left text-xs font-semibold text-[var(--accent)] transition hover:brightness-110 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>Preguntarle al Asesor Vértice sobre «{searchText.trim()}»</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                    </button>
                    <Link
                      to={quoteBridgeHref}
                      onClick={() => setSearchFocused(false)}
                      className="inline-flex items-center gap-1.5 px-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <span>O cotizar «{searchText.trim()}» a medida en el taller</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMaterialGuideOpen((prev) => !prev)}
            aria-expanded={materialGuideOpen}
            className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition cursor-pointer ${
              materialGuideOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{isEs ? 'Asesor Vértice' : 'Vértice advisor'}</span>
          </button>

          <div className="w-44">
            <CustomSelect
              value={sortBy}
              onChange={(val) => setSortBy(val as SortMode)}
              ariaLabel="Ordenar catálogo"
              options={[
                { value: 'popular', label: isEs ? 'Más populares' : 'Most popular' },
                { value: 'price_asc', label: isEs ? 'Menor precio' : 'Lowest price' },
                { value: 'price_desc', label: isEs ? 'Mayor precio' : 'Highest price' },
              ]}
            />
          </div>

          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="matte-btn inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold lg:hidden cursor-pointer"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{isEs ? 'Filtros' : 'Filters'}</span>
          </button>
        </div>
      </div>

      {/* Agente 02 · Asesor Vértice conectado en vivo al backend + comparador de materiales */}
      {materialGuideOpen && (
        <AdvisorPanel
          isEs={isEs}
          tab={tab}
          selectedCategory={selectedCategory}
          selectedPolymer={selectedPolymer}
          searchText={searchText}
          autoAskPrompt={advisorAutoPrompt}
          polymerCards={advisorPolymerCards}
          onSelectPolymer={selectPolymer}
          onApplyFilters={handleApplyAdvisorFilters}
          onClose={() => setMaterialGuideOpen(false)}
        />
      )}

      {loadError && (
        <div className="alert-danger mt-6 text-sm">
          {loadError}
        </div>
      )}

      {/* Cuerpo principal: Sidebar sticky con scrollbar oscuro + Chips directos + Grilla */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside className="hidden lg:block lg:col-span-3">
          <div className="dark-scroll sticky top-22 max-h-[calc(100vh-6.5rem)] overflow-y-auto rounded-2xl bg-[var(--bg-surface)] p-5">
            {renderFiltersBody()}
          </div>
        </aside>

        <div className="lg:col-span-9">
          {/* Chips activos limpios: máximo 1 chip claro por cada dimensión */}
          {hasActiveFilters && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              {searchText.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  <span>Texto: {searchText.trim()}</span>
                  <X className="h-3 w-3 text-[var(--text-muted)]" />
                </button>
              )}

              {selectedCategory && (
                <button
                  type="button"
                  onClick={() => selectCategory(null)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent)] cursor-pointer"
                >
                  <span>Categoría: {selectedCategory}</span>
                  <X className="h-3 w-3" />
                </button>
              )}

              {selectedPolymer && (
                <button
                  type="button"
                  onClick={() => selectPolymer(null)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent)] cursor-pointer"
                >
                  <span>
                    Material:{' '}
                    {selectedPolymer === 'PLA_ALL'
                      ? 'Familia PLA'
                      : selectedPolymer === 'PETG_ALL'
                      ? 'Familia PETG'
                      : selectedPolymer}
                  </span>
                  <X className="h-3 w-3" />
                </button>
              )}

              {selectedColor && (
                <button
                  type="button"
                  onClick={() => selectColor(null)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent)] cursor-pointer"
                >
                  <span>Color: {selectedColor}</span>
                  <X className="h-3 w-3" />
                </button>
              )}

              {selectedAvailability && (
                <button
                  type="button"
                  onClick={() => selectAvailability(null)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  <span>
                    {selectedAvailability === 'in_stock' ? 'Entrega inmediata' : 'Bajo pedido'}
                  </span>
                  <X className="h-3 w-3 text-[var(--text-muted)]" />
                </button>
              )}

              {(minPrice || maxPrice) && (
                <button
                  type="button"
                  onClick={() => {
                    setMinPrice('');
                    setMaxPrice('');
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                >
                  <span>
                    Precio: {minPrice ? `₡${minPrice}` : '₡0'} – {maxPrice ? `₡${maxPrice}` : '∞'}
                  </span>
                  <X className="h-3 w-3 text-[var(--text-muted)]" />
                </button>
              )}

              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2 py-1 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                {isEs ? 'Borrar todo' : 'Clear all'}
              </button>
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>
              {isEs
                ? `Resultados encontrados: ${filteredItems.length} (mostrando ${pageItems.length})`
                : `Results found: ${filteredItems.length} (showing ${pageItems.length})`}
            </span>
            <span>{isEs ? 'Todos los precios incluyen IVA' : 'All prices include VAT'}</span>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="matte-card h-88 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : pageItems.length === 0 ? (
            <div className="rounded-2xl bg-[var(--bg-surface)] p-10 text-center">
              <p className="font-display text-lg font-bold text-[var(--text-primary)]">
                {searchText.trim()
                  ? `No encontramos «${searchText.trim()}» con esos filtros`
                  : isEs
                  ? 'No encontramos productos con esos filtros'
                  : 'No products match those filters'}
              </p>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                {isEs
                  ? 'Probá quitar algún filtro o pedinos imprimirlo a medida directamente en el taller.'
                  : 'Try removing a filter or request a custom 3D print directly from our workshop.'}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                {searchText.trim().length >= 3 && (
                  <button
                    type="button"
                    onClick={() => askAdvisorWithQuery(searchText)}
                    className="accent-btn inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      {isEs
                        ? `Preguntarle al Asesor por «${searchText.trim()}»`
                        : `Ask Advisor about "${searchText.trim()}"`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="matte-btn rounded-full px-5 py-2.5 text-xs font-semibold cursor-pointer"
                >
                  {isEs ? 'Ver todo el catálogo' : 'View full catalog'}
                </button>
                <Link
                  to={quoteBridgeHref}
                  className="matte-btn rounded-full px-5 py-2.5 text-xs font-semibold"
                >
                  {searchText.trim()
                    ? `Cotizar «${searchText.trim()}» a medida`
                    : isEs
                    ? 'Cotizar a medida'
                    : 'Custom quote'}
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {pageItems.map((item) => {
                  const isSupply = item.kind === 'SUPPLY';
                  const lowStock =
                    item.isReadyStock &&
                    (item.stockQty ?? 0) > 0 &&
                    (item.stockQty ?? 0) <= item.minStock;
                  return (
                    <article
                      key={item.uid}
                      data-voice-block="true"
                      className="matte-card group flex flex-col overflow-hidden rounded-2xl hover:-translate-y-0.5"
                    >
                      <Link
                        to={item.href}
                        className="relative block aspect-[16/10] overflow-hidden bg-[var(--bg-canvas)]"
                      >
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            loading="lazy"
                            className={`h-full w-full object-cover transition duration-300 ${
                              item.hoverImageUrl
                                ? 'group-hover:opacity-0'
                                : 'group-hover:scale-[1.03]'
                            }`}
                          />
                        )}
                        {item.hoverImageUrl && (
                          <img
                            src={item.hoverImageUrl}
                            alt={`${item.name} vista adicional`}
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover opacity-0 transition duration-300 group-hover:opacity-100"
                          />
                        )}

                        <span className="absolute left-3 top-3 rounded-full bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                          {item.polymer ?? (item.supplyType ? formatSupplyTypeLabel(item.supplyType) : '3D')}
                        </span>

                        {isSupply && (item.stockQty ?? 0) <= 0 ? (
                          <span className="absolute right-3 top-3 rounded-full bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold text-red-300 backdrop-blur-sm">
                            Agotado
                          </span>
                        ) : item.isReadyStock && item.stockQty !== null ? (
                          <span
                            className={`absolute right-3 top-3 rounded-full bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-sm ${
                              lowStock ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            {lowStock
                              ? `${isEs ? 'Quedan' : 'Left'} ${item.stockQty}`
                              : `${item.stockQty} ${isEs ? 'en stock' : 'in stock'}`}
                          </span>
                        ) : (
                          <span className="absolute right-3 top-3 rounded-full bg-black/82 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-200 backdrop-blur-sm">
                            {isEs ? 'Bajo pedido' : 'Made to order'}
                          </span>
                        )}

                        {item.galleryCount > 1 && (
                          <span className="absolute bottom-2.5 right-3 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-medium text-zinc-200">
                            {item.galleryCount} {isEs ? 'fotos' : 'photos'}
                          </span>
                        )}
                      </Link>

                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <p className="text-[11px] text-[var(--text-muted)]">{item.category}</p>
                          <Link to={item.href}>
                            <h3 className="mt-1 font-display text-base font-bold leading-snug text-[var(--text-primary)] hover:text-[var(--accent)] transition">
                              {item.name}
                            </h3>
                          </Link>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                            {item.description}
                          </p>
                        </div>

                        <div className="mt-4 flex items-end justify-between gap-2 pt-2">
                          <div>
                            <p className="font-display text-lg font-bold text-[var(--accent)]">
                              {formatCrc(item.priceCrc)}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {formatUsdFromCrc(item.priceCrc, sellRate)}
                            </p>
                          </div>

                          {isSupply ? (
                            <button
                              type="button"
                              disabled={(item.stockQty ?? 0) <= 0}
                              onClick={() =>
                                addItem({
                                  key: `SUPPLY:${item.slugOrSku}`,
                                  kind: 'SUPPLY',
                                  id: item.id,
                                  slugOrSku: item.slugOrSku,
                                  name: item.name,
                                  imageUrl: item.imageUrl,
                                  polymer: item.polymer,
                                  unitPriceCrc: item.priceCrc,
                                  maxStock: item.stockQty,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                            >
                              {(item.stockQty ?? 0) > 0 && <Plus className="h-3.5 w-3.5" />}
                              <span>{(item.stockQty ?? 0) <= 0 ? 'Agotado' : 'Carrito'}</span>
                            </button>
                          ) : (
                            <Link
                              to={item.href}
                              className="rounded-full bg-[var(--bg-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--accent)] hover:text-white"
                            >
                              {isEs ? 'Ver producto' : 'View item'}
                            </Link>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Paginación limpia con puntos suspensivos reales y foco sin doble borde blanco */}
              {totalPages > 1 && (
                <nav
                  aria-label="Paginación de catálogo"
                  className="mt-10 flex flex-wrap items-center justify-between gap-4"
                >
                  <span className="text-xs text-[var(--text-muted)]">
                    {isEs
                      ? `Página ${safePage} de ${totalPages}`
                      : `Page ${safePage} of ${totalPages}`}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => {
                        setPage(safePage - 1);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="matte-btn inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>{isEs ? 'Anterior' : 'Prev'}</span>
                    </button>

                    {paginationTokens.map((token, idx) =>
                      token === 'ellipsis' ? (
                        <span
                          key={`el-${idx}`}
                          aria-hidden="true"
                          className="px-1.5 text-xs font-semibold text-[var(--text-muted)]"
                        >
                          …
                        </span>
                      ) : (
                        <button
                          key={token}
                          type="button"
                          aria-current={token === safePage ? 'page' : undefined}
                          onClick={() => {
                            setPage(token);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className={`h-8 min-w-8 rounded-full px-2.5 text-xs font-semibold transition cursor-pointer ${
                            token === safePage
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {token}
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => {
                        setPage(safePage + 1);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="matte-btn inline-flex items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <span>{isEs ? 'Siguiente' : 'Next'}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </nav>
              )}
            </>
          )}
        </div>
      </div>

      {/* Cajón deslizable de filtros en móvil (390 px) */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={isEs ? 'Filtrar catálogo' : 'Filter catalog'}
        >
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div className="dark-scroll relative z-10 ml-auto flex h-full w-80 max-w-[88vw] flex-col overflow-y-auto bg-[var(--bg-surface)] p-5 shadow-[var(--shadow-soft)]">
            <div className="mb-4 flex items-center justify-between">
              <span className="font-display text-base font-bold text-[var(--text-primary)]">
                {isEs ? 'Filtrar catálogo' : 'Filter catalog'}
              </span>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="rounded-full bg-[var(--bg-canvas)] p-2 text-[var(--text-secondary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderFiltersBody()}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="accent-btn mt-6 w-full rounded-full py-3 text-sm font-semibold cursor-pointer"
            >
              {isEs
                ? `Ver ${filteredItems.length} resultados`
                : `Show ${filteredItems.length} results`}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
