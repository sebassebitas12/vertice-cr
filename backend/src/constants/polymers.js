const FDM_POLYMERS = [
  'PLA',
  'PLA+',
  'PLA Silk',
  'PLA Matte',
  'PLA-CF',
  'PLA High Speed',
  'PLA Especial',
  'PETG',
  'PETG-CF',
  'ASA',
  'ABS',
  'TPU',
  'PA-CF',
];

const ALL_ALLOWED_POLYMERS = [...FDM_POLYMERS, 'RESINA'];

const POLYMER_FAMILIES = {
  PLA: ['PLA', 'PLA+', 'PLA Silk', 'PLA Matte', 'PLA-CF', 'PLA High Speed', 'PLA Especial'],
  PETG: ['PETG', 'PETG-CF'],
  ASA: ['ASA'],
  ABS: ['ABS'],
  TPU: ['TPU'],
  PA: ['PA-CF'],
};

const DEFAULT_POLYMER_RATES = {
  PLA: 18,
  'PLA+': 20,
  'PLA Silk': 22,
  'PLA Matte': 21,
  'PLA-CF': 28,
  'PLA High Speed': 21,
  'PLA Especial': 24,
  PETG: 22,
  'PETG-CF': 30,
  ABS: 23,
  ASA: 28,
  TPU: 30,
  'PA-CF': 42,
  RESINA: 42,
};

const DEFAULT_SUPPLY_COST_CRC = {
  PLA: 8500,
  'PLA+': 9200,
  'PLA Silk': 10500,
  'PLA Matte': 9800,
  'PLA-CF': 13500,
  'PLA High Speed': 9800,
  'PLA Especial': 11500,
  PETG: 9800,
  'PETG-CF': 14800,
  ABS: 9800,
  ASA: 12200,
  TPU: 13800,
  'PA-CF': 22500,
};

const DEFAULT_SUPPLY_PRICE_CRC = {
  PLA: 11900,
  'PLA+': 13500,
  'PLA Silk': 14900,
  'PLA Matte': 14200,
  'PLA-CF': 18500,
  'PLA High Speed': 14500,
  'PLA Especial': 15900,
  PETG: 14500,
  'PETG-CF': 20900,
  ABS: 14500,
  ASA: 17500,
  TPU: 18900,
  'PA-CF': 32900,
};

const POLYMER_BY_KEY = new Map(
  ALL_ALLOWED_POLYMERS.map((p) => [p.toLowerCase(), p])
);

function stripAccents(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Resuelve cualquier texto o entrada de usuario/IA a un polímero canónico sin
 * aplanar subtipos de PLA ni de PETG.
 */
function normalizePolymer(raw, fallback = null) {
  if (raw === null || raw === undefined) return fallback;
  const trimmed = String(raw).trim();
  if (!trimmed) return fallback;

  const direct = POLYMER_BY_KEY.get(trimmed.toLowerCase());
  if (direct) return direct;

  const n = stripAccents(trimmed);
  if (!n) return fallback;

  // Nylon / PA-CF
  if (/\bpa[\s-]?cf\b|\bnylon\b|\bpa12\b|\bpa6\b/.test(n)) return 'PA-CF';

  // PETG (específico primero)
  if (/\bpetg[\s-]?cf\b|petg.*(carbon|fibra)/.test(n)) return 'PETG-CF';
  if (/\bpetg\b/.test(n)) return 'PETG';

  // ASA / ABS / TPU / Resina
  if (/\basa\b/.test(n)) return 'ASA';
  if (/\btpu\b|\b95a\b|\b85a\b|flexible/.test(n)) return 'TPU';
  if (/\babs\b/.test(n)) return 'ABS';
  if (/\bresina\b|\bresin\b/.test(n)) return 'RESINA';

  // Familia PLA — detectar subtipo exacto antes de caer en PLA+ o PLA estándar
  if (/\bpla[\s-]?cf\b|pla.*(carbon|fibra)/.test(n)) return 'PLA-CF';
  if (/\bpla\b.*(silk|seda|sedos|metaliz)|\bsilk\s+pla\b|\bseda\s+pla\b/.test(n)) return 'PLA Silk';
  if (/\bpla\b.*(matte|mate)|\bmatte\s+pla\b|\bmate\s+pla\b/.test(n)) return 'PLA Matte';
  if (/\bpla\b.*(high\s*speed|rapid|hyper|\bhs\b|\bhf\b)|(hyper|rapid|high\s*speed)\s+pla\b/.test(n)) {
    return 'PLA High Speed';
  }
  if (/\bpla\b.*(glow|fosfores|wood|madera|marble|marmol|sparkle|glitter|galaxy|dual|tricolor|rainbow|arcoiris|especial)/.test(n)) {
    return 'PLA Especial';
  }
  if (/pla\s*\+|\bpla\s+(plus|pro|tough|2\.0)\b/.test(n)) return 'PLA+';
  if (/\bpla\b/.test(n)) return 'PLA';

  return fallback;
}

function getPolymerFamily(polymer) {
  const norm = normalizePolymer(polymer);
  if (!norm) return null;
  if (norm === 'PLA' || norm.startsWith('PLA')) return 'PLA';
  if (norm === 'PETG' || norm.startsWith('PETG')) return 'PETG';
  if (norm === 'PA-CF') return 'PA';
  return norm;
}

/**
 * Expande un parámetro de filtro (familia como 'PLA'/'PETG' o subtipo exacto como 'PLA Silk')
 * a la lista de valores exactos en base de datos.
 */
function expandPolymerFilter(rawFilter) {
  if (!rawFilter) return null;
  const trimmed = String(rawFilter).trim();
  if (!trimmed) return null;

  const upper = trimmed.toUpperCase();
  if (upper === 'PLA_ALL' || upper === 'FAMILIA_PLA') return POLYMER_FAMILIES.PLA;
  if (upper === 'PETG_ALL' || upper === 'FAMILIA_PETG') return POLYMER_FAMILIES.PETG;
  if (upper === 'PA' || upper === 'NYLON') return POLYMER_FAMILIES.PA;

  const norm = normalizePolymer(trimmed);
  if (!norm) return [trimmed];
  return [norm];
}

function isFiberReinforcedPolymer(polymer) {
  return polymer === 'PLA-CF' || polymer === 'PETG-CF' || polymer === 'PA-CF';
}

function getPolymerPrintSpeedGramsPerHour(polymer) {
  const norm = normalizePolymer(polymer, 'PLA+');
  if (norm === 'TPU') return 12;
  if (norm === 'PA-CF') return 14;
  if (norm === 'ASA' || norm === 'ABS' || norm === 'PETG-CF' || norm === 'PLA-CF') return 16;
  if (norm === 'PETG' || norm === 'PLA Silk') return 19;
  if (norm === 'PLA High Speed') return 26;
  return 22;
}

function buildPolymerSkuCode(polymer) {
  const map = {
    PLA: 'PLA',
    'PLA+': 'PLAP',
    'PLA Silk': 'PLASLK',
    'PLA Matte': 'PLAMAT',
    'PLA-CF': 'PLACF',
    'PLA High Speed': 'PLAHS',
    'PLA Especial': 'PLAESP',
    PETG: 'PETG',
    'PETG-CF': 'PETGCF',
    ASA: 'ASA',
    ABS: 'ABS',
    TPU: 'TPU',
    'PA-CF': 'PACF',
  };
  return map[polymer] || String(polymer || 'PLA').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6);
}

module.exports = {
  FDM_POLYMERS,
  ALL_ALLOWED_POLYMERS,
  POLYMER_FAMILIES,
  DEFAULT_POLYMER_RATES,
  DEFAULT_SUPPLY_COST_CRC,
  DEFAULT_SUPPLY_PRICE_CRC,
  normalizePolymer,
  getPolymerFamily,
  expandPolymerFilter,
  isFiberReinforcedPolymer,
  getPolymerPrintSpeedGramsPerHour,
  buildPolymerSkuCode,
};
