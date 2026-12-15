export type FdmPolymer =
  | 'PLA'
  | 'PLA+'
  | 'PLA Silk'
  | 'PLA Matte'
  | 'PLA-CF'
  | 'PLA High Speed'
  | 'PLA Especial'
  | 'PETG'
  | 'PETG-CF'
  | 'ASA'
  | 'ABS'
  | 'TPU'
  | 'PA-CF';

export type PolymerFamilyKey = 'PLA' | 'PETG' | 'ASA' | 'ABS' | 'TPU' | 'PA';

export interface PolymerDefinition {
  id: FdmPolymer;
  label: string;
  shortLabel: string;
  family: PolymerFamilyKey;
  temp: string;
  tagEs: string;
  tagEn: string;
  descEs: string;
  descEn: string;
  defaultRateCrcG: number;
  tierCostCrc: number;
  dotClass: string;
  searchAliases: string[];
}

export const POLYMER_CATALOG: readonly PolymerDefinition[] = [
  {
    id: 'PLA',
    label: 'PLA Estándar',
    shortLabel: 'PLA',
    family: 'PLA',
    temp: '55 °C',
    tagEs: 'Uso general y prototipos',
    tagEn: 'General use & prototypes',
    descEs: 'Económico, fácil de imprimir y con gran precisión para figuras, prototipos y uso diario en interior.',
    descEn: 'Cost-effective, easy to print with crisp accuracy for indoor parts and prototypes.',
    defaultRateCrcG: 18,
    tierCostCrc: 0,
    dotClass: 'bg-emerald-300',
    searchAliases: ['pla', 'pla basic', 'pla estandar', 'pla normal', 'pla comun'],
  },
  {
    id: 'PLA+',
    label: 'PLA+ (Tough)',
    shortLabel: 'PLA+',
    family: 'PLA',
    temp: '58 °C',
    tagEs: 'Mayor resistencia al impacto',
    tagEn: 'Higher impact toughness',
    descEs: 'PLA modificado con mejor resistencia mecánica y menor fragilidad que el PLA común para oficina y hogar.',
    descEn: 'Modified PLA with higher impact toughness for everyday mounts, organizers, and collectibles.',
    defaultRateCrcG: 20,
    tierCostCrc: 0,
    dotClass: 'bg-emerald-400',
    searchAliases: ['pla+', 'pla plus', 'pla pro', 'pla tough'],
  },
  {
    id: 'PLA Silk',
    label: 'PLA Silk (Seda)',
    shortLabel: 'PLA Silk',
    family: 'PLA',
    temp: '55 °C',
    tagEs: 'Brillo sedoso y metalizado',
    tagEn: 'Silky metallic sheen',
    descEs: 'Acabado satinado brillante efecto seda o metal para regalos, trofeos, figuras y piezas exhibibles.',
    descEn: 'Glossy silky-metallic finish ideal for display models, trophies, and gifts.',
    defaultRateCrcG: 22,
    tierCostCrc: 400,
    dotClass: 'bg-amber-300',
    searchAliases: ['pla silk', 'silk', 'seda', 'sedoso', 'metalizado', 'dorado', 'plateado'],
  },
  {
    id: 'PLA Matte',
    label: 'PLA Matte (Mate)',
    shortLabel: 'PLA Matte',
    family: 'PLA',
    temp: '55 °C',
    tagEs: 'Opaco y disimula capas',
    tagEn: 'Matte & hides layer lines',
    descEs: 'Superficie sin brillo de aspecto premium que oculta muy bien las líneas de capa en escritorio y decoración.',
    descEn: 'Low-glare matte finish that cleanly hides layer lines for desk and decor prints.',
    defaultRateCrcG: 21,
    tierCostCrc: 300,
    dotClass: 'bg-teal-400',
    searchAliases: ['pla matte', 'pla mate', 'matte', 'mate', 'opaco'],
  },
  {
    id: 'PLA-CF',
    label: 'PLA-CF (Fibra de carbono)',
    shortLabel: 'PLA-CF',
    family: 'PLA',
    temp: '62 °C',
    tagEs: 'Rígido y acabado técnico',
    tagEn: 'Stiff & technical carbon',
    descEs: 'Reforzado con fibra de carbono corta: alta rigidez estructural y textura mate técnica sin brillos.',
    descEn: 'Carbon-fiber reinforced PLA with high stiffness and technical matte texture.',
    defaultRateCrcG: 28,
    tierCostCrc: 1000,
    dotClass: 'bg-zinc-400',
    searchAliases: ['pla-cf', 'placf', 'pla cf', 'fibra de carbono', 'carbono', 'carbon'],
  },
  {
    id: 'PLA High Speed',
    label: 'PLA High Speed',
    shortLabel: 'PLA HS',
    family: 'PLA',
    temp: '58 °C',
    tagEs: 'Alto flujo para alta velocidad',
    tagEn: 'High-flow fast printing',
    descEs: 'Formulado para impresoras rápidas (Bambu Lab, Klipper) con excelente fusión entre capas a alta velocidad.',
    descEn: 'Formulated for high-speed printers with strong layer adhesion at high volumetric flow.',
    defaultRateCrcG: 21,
    tierCostCrc: 300,
    dotClass: 'bg-lime-400',
    searchAliases: ['pla high speed', 'pla hs', 'hyper pla', 'rapid pla', 'alta velocidad'],
  },
  {
    id: 'PLA Especial',
    label: 'PLA Especial (Glow / Madera / Mármol)',
    shortLabel: 'PLA Especial',
    family: 'PLA',
    temp: '55 °C',
    tagEs: 'Efectos glow, mármol o bicolor',
    tagEn: 'Glow, marble, wood or dual',
    descEs: 'Filamentos PLA con carga estética especial: fosforescente, efecto mármol, fibra de madera o multicolor.',
    descEn: 'Specialty aesthetic PLA blends including glow-in-the-dark, marble, wood-fill, or dual-color.',
    defaultRateCrcG: 24,
    tierCostCrc: 600,
    dotClass: 'bg-fuchsia-400',
    searchAliases: ['pla especial', 'glow', 'fosforescente', 'madera', 'wood', 'marmol', 'marble', 'bicolor', 'tricolor', 'sparkle'],
  },
  {
    id: 'PETG',
    label: 'PETG Técnico',
    shortLabel: 'PETG',
    family: 'PETG',
    temp: '78 °C',
    tagEs: 'Golpes, humedad y taller',
    tagEn: 'Impact, moisture & workshop',
    descEs: 'Tenaz y resistente a humedad y golpes para soportes funcionales, carcasas electrónicas y uso mecánico.',
    descEn: 'Tough and moisture-resistant for functional brackets, enclosures, and workshop parts.',
    defaultRateCrcG: 22,
    tierCostCrc: 800,
    dotClass: 'bg-sky-400',
    searchAliases: ['petg', 'petg hf', 'petg translucido'],
  },
  {
    id: 'PETG-CF',
    label: 'PETG-CF (Fibra de carbono)',
    shortLabel: 'PETG-CF',
    family: 'PETG',
    temp: '82 °C',
    tagEs: 'Rigidez técnica y humedad',
    tagEn: 'Stiff carbon engineering',
    descEs: 'PETG reforzado con fibra de carbono para soportes estructurales rígidos, baja deformación y acabado mate.',
    descEn: 'Carbon-fiber PETG for stiff structural mounts with low warp and matte technical look.',
    defaultRateCrcG: 30,
    tierCostCrc: 1400,
    dotClass: 'bg-cyan-400',
    searchAliases: ['petg-cf', 'petgcf', 'petg cf', 'petg carbono', 'fibra de carbono'],
  },
  {
    id: 'ASA',
    label: 'ASA Exterior UV',
    shortLabel: 'ASA',
    family: 'ASA',
    temp: '95 °C',
    tagEs: 'Sol directo, lluvia y auto',
    tagEn: 'Direct sun, rain & car',
    descEs: 'Resistente a rayos UV e intemperie; no se deforma ni amarillea dentro del carro o a la intemperie.',
    descEn: 'UV & weather resistant; holds shape inside hot vehicles and outdoor mounts.',
    defaultRateCrcG: 28,
    tierCostCrc: 1400,
    dotClass: 'bg-amber-400',
    searchAliases: ['asa', 'uv', 'exterior', 'carro', 'auto'],
  },
  {
    id: 'ABS',
    label: 'ABS Técnico',
    shortLabel: 'ABS',
    family: 'ABS',
    temp: '100 °C',
    tagEs: 'Alta temperatura en interior',
    tagEn: 'High-heat indoor parts',
    descEs: 'Alta resistencia térmica y mecánica para repuestos internos, piezas cerca de motores o carcasas calientes.',
    descEn: 'Thermal rigidity for mechanical spares and heat-exposed indoor assemblies.',
    defaultRateCrcG: 23,
    tierCostCrc: 900,
    dotClass: 'bg-rose-400',
    searchAliases: ['abs', 'alta temperatura'],
  },
  {
    id: 'TPU',
    label: 'TPU Flexible 95A',
    shortLabel: 'TPU',
    family: 'TPU',
    temp: '65 °C',
    tagEs: 'Elástico y absorción de golpes',
    tagEn: 'Flexible & shock absorbing',
    descEs: 'Elastómero flexible 95A que absorbe golpes y vibraciones para topes, fundas, sellos y protectores.',
    descEn: 'Elastic 95A filament for bumpers, gaskets, grips, and shock-absorbing protectors.',
    defaultRateCrcG: 30,
    tierCostCrc: 1500,
    dotClass: 'bg-violet-400',
    searchAliases: ['tpu', '95a', 'flexible', 'goma', 'elastico'],
  },
  {
    id: 'PA-CF',
    label: 'Nylon PA-CF (Ingeniería)',
    shortLabel: 'PA-CF',
    family: 'PA',
    temp: '120 °C',
    tagEs: 'Carga mecánica y desgaste',
    tagEn: 'Heavy mechanical load',
    descEs: 'Nylon reforzado con fibra de carbono para engranajes, soportes de alta exigencia y repuestos de ingeniería.',
    descEn: 'Carbon-reinforced nylon for high-load structural brackets, gears, and industrial spares.',
    defaultRateCrcG: 42,
    tierCostCrc: 2600,
    dotClass: 'bg-orange-400',
    searchAliases: ['pa-cf', 'pacf', 'nylon', 'pa12', 'pa6', 'ingenieria'],
  },
] as const;

export const FDM_POLYMER_IDS: readonly FdmPolymer[] = POLYMER_CATALOG.map((p) => p.id);

export const PLA_SUBTYPES: readonly PolymerDefinition[] = POLYMER_CATALOG.filter(
  (p) => p.family === 'PLA'
);

export const PETG_SUBTYPES: readonly PolymerDefinition[] = POLYMER_CATALOG.filter(
  (p) => p.family === 'PETG'
);

export const POLYMER_FAMILY_CARDS: ReadonlyArray<{
  key: PolymerFamilyKey;
  label: string;
  subtitleEs: string;
  subtitleEn: string;
  hasSubtypes: boolean;
}> = [
  {
    key: 'PLA',
    label: 'Familia PLA',
    subtitleEs: 'PLA, PLA+, Silk, Matte, CF',
    subtitleEn: 'PLA, PLA+, Silk, Matte, CF',
    hasSubtypes: true,
  },
  {
    key: 'PETG',
    label: 'PETG / CF',
    subtitleEs: 'Esfuerzo mecánico y humedad',
    subtitleEn: 'Mechanical strength & CF',
    hasSubtypes: true,
  },
  {
    key: 'ASA',
    label: 'ASA',
    subtitleEs: 'Exterior y sol UV',
    subtitleEn: 'Outdoor & UV resistant',
    hasSubtypes: false,
  },
  {
    key: 'ABS',
    label: 'ABS',
    subtitleEs: 'Alta temperatura',
    subtitleEn: 'High temperature',
    hasSubtypes: false,
  },
  {
    key: 'TPU',
    label: 'TPU',
    subtitleEs: 'Flexible 95A e impacto',
    subtitleEn: 'Flexible 95A & impact',
    hasSubtypes: false,
  },
  {
    key: 'PA',
    label: 'PA-CF',
    subtitleEs: 'Nylon ingeniería y carga',
    subtitleEn: 'Engineering carbon nylon',
    hasSubtypes: false,
  },
];

export const POLYMER_SELECT_OPTIONS: Array<{ value: FdmPolymer; label: string }> =
  POLYMER_CATALOG.map((p) => ({
    value: p.id,
    label: p.label,
  }));

export const DEFAULT_POLYMER_RATES_CRC: Record<FdmPolymer, number> = POLYMER_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item.defaultRateCrcG;
    return acc;
  },
  {} as Record<FdmPolymer, number>
);

const POLYMER_MAP = new Map<string, PolymerDefinition>(
  POLYMER_CATALOG.map((p) => [p.id.toLowerCase(), p])
);

export function getPolymerMeta(raw: string | null | undefined): PolymerDefinition | null {
  if (!raw) return null;
  const direct = POLYMER_MAP.get(raw.trim().toLowerCase());
  if (direct) return direct;
  const norm = normalizePolymerValue(raw);
  return norm ? POLYMER_MAP.get(norm.toLowerCase()) ?? null : null;
}

export function normalizePolymerValue(raw: string | null | undefined): FdmPolymer | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const direct = POLYMER_MAP.get(trimmed.toLowerCase());
  if (direct) return direct.id;

  const n = trimmed
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (/\bpa[\s-]?cf\b|\bnylon\b/.test(n)) return 'PA-CF';
  if (/\bpetg[\s-]?cf\b/.test(n)) return 'PETG-CF';
  if (/\bpetg\b/.test(n)) return 'PETG';
  if (/\basa\b/.test(n)) return 'ASA';
  if (/\btpu\b|\b95a\b|flexible/.test(n)) return 'TPU';
  if (/\babs\b/.test(n)) return 'ABS';
  if (/\bpla[\s-]?cf\b/.test(n)) return 'PLA-CF';
  if (/\bpla\b.*(silk|seda)|\bsilk\b/.test(n)) return 'PLA Silk';
  if (/\bpla\b.*(matte|mate)/.test(n)) return 'PLA Matte';
  if (/\bpla\b.*(high\s*speed|rapid|hyper|\bhs\b)/.test(n)) return 'PLA High Speed';
  if (/\bpla\b.*(glow|wood|madera|marble|marmol|especial|dual|tricolor)/.test(n)) return 'PLA Especial';
  if (/pla\s*\+|\bpla\s+(plus|pro|tough)\b/.test(n)) return 'PLA+';
  if (/\bpla\b/.test(n)) return 'PLA';
  return null;
}

export function getPolymerFamily(raw: string | null | undefined): PolymerFamilyKey | null {
  const norm = normalizePolymerValue(raw);
  if (!norm) return null;
  return POLYMER_MAP.get(norm.toLowerCase())?.family ?? null;
}

/**
 * Evalúa si un producto/insumo con polímero `itemPolymer` coincide con un filtro seleccionado.
 * - Si el filtro es una familia agregada (`PLA_ALL`, `PETG_ALL`, `PA`), coincide con todos sus subtipos.
 * - Si el filtro es un subtipo específico (`PLA`, `PLA+`, `PLA Silk`, `PLA Matte`, etc.), coincide exactamente.
 */
export function matchesPolymerFilter(
  itemPolymer: string | null | undefined,
  selectedFilter: string | null | undefined
): boolean {
  if (!selectedFilter || selectedFilter === 'Todos') return true;
  const itemNorm = normalizePolymerValue(itemPolymer);
  if (!itemNorm) return false;

  if (selectedFilter === 'PLA_ALL') return getPolymerFamily(itemNorm) === 'PLA';
  if (selectedFilter === 'PETG_ALL') return getPolymerFamily(itemNorm) === 'PETG';
  if (selectedFilter === 'PA') return getPolymerFamily(itemNorm) === 'PA';

  const filterNorm = normalizePolymerValue(selectedFilter);
  if (!filterNorm) return itemPolymer === selectedFilter;
  return itemNorm === filterNorm;
}

export function getPolymerSearchTokens(raw: string | null | undefined): string {
  const meta = getPolymerMeta(raw);
  if (!meta) return raw ?? '';
  return [meta.id, meta.label, meta.family, ...meta.searchAliases].join(' ');
}

export function getPolymerTierDeltaCrc(basePolymer: string, targetPolymer: string): number {
  const baseMeta = getPolymerMeta(basePolymer);
  const targetMeta = getPolymerMeta(targetPolymer);
  if (!baseMeta || !targetMeta) return 0;
  return Math.max(0, targetMeta.tierCostCrc - baseMeta.tierCostCrc);
}
