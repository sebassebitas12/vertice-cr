const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const env = require('../config/env');
const { AiAgentLog } = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { validateImageBuffer } = require('../utils/fileValidator');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const {
  assertCommercialAiActive,
  isMonthlyAiBudgetAvailable,
} = require('./aiGuardService');

const ALLOWED_CATEGORIES = [
  'Escritorio y Setup',
  'Hogar y Decoración',
  'Coleccionables y Gaming',
  'Organización y Taller',
  'Electrónica y Makers',
  'Ciclismo, Auto y Acción',
  'Accesorios y Llaveros',
  'Repuestos Técnicos',
];
const ALLOWED_POLYMERS = ['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'];
const ALLOWED_SUPPLY_TYPES = ['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO'];
const MAX_VISION_BYTES = 4 * 1024 * 1024;
const PROVIDER_TIMEOUT_MS = 18000;

const productPatchSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  sku: z.string().trim().min(2).max(40).optional(),
  description: z.string().trim().min(10).max(1000).optional(),
  category: z.enum(ALLOWED_CATEGORIES).optional(),
  defaultPolymer: z.enum(ALLOWED_POLYMERS).optional(),
  estHours: z.coerce.number().min(0.2).max(48).optional(),
  unitCostCrc: z.coerce.number().min(500).max(500000).optional(),
  basePriceCrc: z.coerce.number().min(1000).max(2000000).optional(),
});

const llmOutputSchema = z.object({
  reply: z.string().trim().min(2).max(600),
  patch: productPatchSchema.default({}),
});

const supplyPatchSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  sku: z.string().trim().min(2).max(40).optional(),
  supplyType: z.enum(ALLOWED_SUPPLY_TYPES).optional(),
  polymer: z.union([z.enum(ALLOWED_POLYMERS), z.null()]).optional(),
  colorName: z.union([z.string().trim().max(60), z.null()]).optional(),
  costCrc: z.coerce.number().min(200).max(500000).optional(),
  priceCrc: z.coerce.number().min(500).max(2000000).optional(),
  stockQty: z.coerce.number().int().min(0).max(10000).optional(),
  minStock: z.coerce.number().int().min(0).max(500).optional(),
});

const llmSupplyOutputSchema = z.object({
  reply: z.string().trim().min(2).max(600),
  patch: supplyPatchSchema.default({}),
});

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeCategory(raw) {
  const n = normalizeText(raw);
  if (!n) return undefined;
  const exact = ALLOWED_CATEGORIES.find((c) => normalizeText(c) === n);
  if (exact) return exact;
  if (/(escritorio|setup|headset|audifon|celular|monitor|teclado|laptop|oficina)/i.test(n)) return 'Escritorio y Setup';
  if (/(hogar|decora|maceta|lampara|florero|casa|cocina|bano)/i.test(n)) return 'Hogar y Decoración';
  if (/(gaming|coleccion|beyblade|control|consola|figura|anime|ps5|xbox|switch)/i.test(n)) return 'Coleccionables y Gaming';
  if (/(organiza|taller|herramienta|caja|bandeja|porta|soporte|rack|gancho)/i.test(n)) return 'Organización y Taller';
  if (/(electronica|maker|arduino|esp32|raspberry|sensor|circuito|pcb|carcasa)/i.test(n)) return 'Electrónica y Makers';
  if (/(ciclismo|auto|accion|moto|bici|casco|carro|vehiculo|gopro)/i.test(n)) return 'Ciclismo, Auto y Acción';
  if (/(accesorio|llavero|etiqueta|tag|identificador)/i.test(n)) return 'Accesorios y Llaveros';
  if (/(repuesto|tecnico|engrane|pieza|mecanico|acople|adaptador)/i.test(n)) return 'Repuestos Técnicos';
  return undefined;
}

function normalizePolymer(raw) {
  const n = normalizeText(raw);
  if (!n) return undefined;
  if (/\btpu\b|flex/.test(n)) return 'TPU';
  if (/\basa\b/.test(n)) return 'ASA';
  if (/\babs\b/.test(n)) return 'ABS';
  if (/\bpetg\b/.test(n)) return 'PETG';
  if (/\bpla\b/.test(n)) return 'PLA+';
  return undefined;
}

function normalizeSupplyType(raw) {
  const n = normalizeText(raw);
  if (!n) return undefined;
  const up = String(raw).trim().toUpperCase();
  if (ALLOWED_SUPPLY_TYPES.includes(up)) return up;
  if (/filamento|bobina|rollo|spool/.test(n)) return 'FILAMENTO';
  if (/boquilla|nozzle/.test(n)) return 'BOQUILLA';
  if (/cama|pei|placa/.test(n)) return 'CAMA_PEI';
  if (/adhesivo|pegamento|laca/.test(n)) return 'ADHESIVO';
  if (/repuesto|hotend|tornillo|iman|tuerca|correa|rodamiento/.test(n)) return 'REPUESTO';
  return undefined;
}

function coerceLlmProductOutput(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const rawPatch =
    parsed.patch && typeof parsed.patch === 'object' && Object.keys(parsed.patch).length > 0
      ? parsed.patch
      : parsed;
  const candidate = {};
  if (typeof rawPatch.name === 'string' && rawPatch.name.trim().length >= 2) {
    candidate.name = rawPatch.name.trim().slice(0, 140);
  }
  if (typeof rawPatch.sku === 'string' && rawPatch.sku.trim().length >= 2) {
    candidate.sku = rawPatch.sku.trim().slice(0, 40);
  }
  if (typeof rawPatch.description === 'string' && rawPatch.description.trim().length >= 10) {
    candidate.description = rawPatch.description.trim().slice(0, 1000);
  }
  const cat = normalizeCategory(rawPatch.category);
  if (cat) candidate.category = cat;
  const pol = normalizePolymer(rawPatch.defaultPolymer ?? rawPatch.polymer);
  if (pol) candidate.defaultPolymer = pol;
  const hours = Number(rawPatch.estHours);
  if (Number.isFinite(hours) && hours >= 0.2 && hours <= 48) {
    candidate.estHours = Math.round(hours * 10) / 10;
  }
  const cost = Number(rawPatch.unitCostCrc);
  if (Number.isFinite(cost) && cost >= 500 && cost <= 500000) {
    candidate.unitCostCrc = Math.round(cost);
  }
  const price = Number(rawPatch.basePriceCrc);
  if (Number.isFinite(price) && price >= 1000 && price <= 2000000) {
    candidate.basePriceCrc = Math.round(price);
  }
  const reply = String(parsed.reply || '').trim().slice(0, 600);
  if (!reply && Object.keys(candidate).length === 0) return null;
  return {
    reply: reply || 'Preparé la ficha comercial del producto con base en las fotos y datos enviados.',
    patch: candidate,
  };
}

function coerceLlmSupplyOutput(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  const rawPatch =
    parsed.patch && typeof parsed.patch === 'object' && Object.keys(parsed.patch).length > 0
      ? parsed.patch
      : parsed;
  const candidate = {};
  if (typeof rawPatch.name === 'string' && rawPatch.name.trim().length >= 2) {
    candidate.name = rawPatch.name.trim().slice(0, 140);
  }
  if (typeof rawPatch.sku === 'string' && rawPatch.sku.trim().length >= 2) {
    candidate.sku = rawPatch.sku.trim().slice(0, 40);
  }
  const sType = normalizeSupplyType(rawPatch.supplyType);
  if (sType) candidate.supplyType = sType;
  if (rawPatch.polymer === null) {
    candidate.polymer = null;
  } else {
    const pol = normalizePolymer(rawPatch.polymer);
    if (pol) candidate.polymer = pol;
  }
  if (rawPatch.colorName === null) {
    candidate.colorName = null;
  } else if (typeof rawPatch.colorName === 'string' && rawPatch.colorName.trim()) {
    candidate.colorName = rawPatch.colorName.trim().slice(0, 60);
  }
  const cost = Number(rawPatch.costCrc);
  if (Number.isFinite(cost) && cost >= 200 && cost <= 500000) {
    candidate.costCrc = Math.round(cost);
  }
  const price = Number(rawPatch.priceCrc);
  if (Number.isFinite(price) && price >= 500 && price <= 2000000) {
    candidate.priceCrc = Math.round(price);
  }
  const stock = Number(rawPatch.stockQty);
  if (Number.isFinite(stock) && stock >= 0 && stock <= 10000) {
    candidate.stockQty = Math.round(stock);
  }
  const minSt = Number(rawPatch.minStock);
  if (Number.isFinite(minSt) && minSt >= 0 && minSt <= 500) {
    candidate.minStock = Math.round(minSt);
  }
  const reply = String(parsed.reply || '').trim().slice(0, 600);
  if (!reply && Object.keys(candidate).length === 0) return null;
  return {
    reply: reply || 'Preparé la ficha del insumo para bodega y tienda.',
    patch: candidate,
  };
}

function tryParseJson(rawText) {
  if (!rawText) return null;
  const cleaned = String(rawText)
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}

function buildSkuFromName(name) {
  const base = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase()
    .slice(0, 14);
  return `P3D-${base || 'PIEZA'}-${Date.now().toString().slice(-3)}`;
}

function buildSupplySku({ supplyType, polymer, colorName, name }) {
  const prefix = supplyType === 'FILAMENTO' ? 'FIL' : 'REP';
  const polyToken = supplyType === 'FILAMENTO'
    ? String(polymer || 'PLA').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4)
    : String(supplyType || 'INS').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4);
  const colorRaw = colorName || name || 'STD';
  const colorToken = String(colorRaw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 5) || 'STD';
  return `${prefix}-${polyToken}-${colorToken}-${Date.now().toString().slice(-3)}`;
}

const COLOR_DICTIONARY = [
  [/rosad[oa]|pink|fucsia|magenta/i, 'Rosado'],
  [/negr[oa]\s*mate|matte\s*black/i, 'Negro Mate'],
  [/negr[oa]|black/i, 'Negro'],
  [/blanc[oa]\s*mate|matte\s*white/i, 'Blanco Mate'],
  [/blanc[oa]|white/i, 'Blanco'],
  [/gris|gray|grey|plata|silver/i, 'Gris'],
  [/azul\s*marino|navy/i, 'Azul Marino'],
  [/azul|blue|celeste|cyan/i, 'Azul'],
  [/roj[oa]|red|vino|carmesi/i, 'Rojo'],
  [/verde\s*oliv[oa]|olive/i, 'Verde Olivo'],
  [/verde|green|esmeralda|menta/i, 'Verde'],
  [/naranja|orange/i, 'Naranja'],
  [/amarill[oa]|yellow|dorad[oa]|gold/i, 'Amarillo'],
  [/morad[oa]|purpura|purple|violeta|lila/i, 'Morado'],
  [/cafe|marron|brown|madera|wood|nogal/i, 'Café'],
  [/transparente|clear|natural|translucid[oa]/i, 'Transparente'],
  [/beige|arena|crema|piel|skin/i, 'Beige'],
];

function extractColorFromText(text) {
  const norm = normalizeText(text);
  for (const [regex, label] of COLOR_DICTIONARY) {
    if (regex.test(norm)) return label;
  }
  return '';
}

function extractSupplyTypeAndPolymer(text) {
  const norm = normalizeText(text);
  let supplyType = 'FILAMENTO';
  if (/boquilla|nozzle|mk8|v6|0\.4\s*mm|0\.6\s*mm|0\.2\s*mm/.test(norm)) {
    supplyType = 'BOQUILLA';
  } else if (/cama\s*pei|pei|superficie\s*magnetica|build\s*plate|placa\s*flexible/.test(norm)) {
    supplyType = 'CAMA_PEI';
  } else if (/adhesivo|fijador|laca|magigoo|dimafix|pegamento/.test(norm)) {
    supplyType = 'ADHESIVO';
  } else if (/repuesto|extrusor|hotend|termistor|ventilador|correa|rodamiento|ptfe|tubo/.test(norm)) {
    supplyType = 'REPUESTO';
  }

  if (supplyType !== 'FILAMENTO') {
    return { supplyType, polymer: null };
  }

  let polymer = 'PLA+';
  if (/\basa\b/.test(norm)) polymer = 'ASA';
  else if (/\bpetg\b/.test(norm)) polymer = 'PETG';
  else if (/\btpu\b|flexible|95a/.test(norm)) polymer = 'TPU';
  else if (/\babs\b/.test(norm)) polymer = 'ABS';
  else if (/\bpla\b|\bpla\+/.test(norm)) polymer = 'PLA+';

  return { supplyType, polymer };
}

async function resolveVisionImage({ imageUrl, imageBase64, imageMimeType }) {
  if (imageBase64 && typeof imageBase64 === 'string') {
    const cleanB64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length > 0 && buf.length <= MAX_VISION_BYTES) {
      const sig = validateImageBuffer(buf, { allowPdf: false, maxBytes: MAX_VISION_BYTES });
      return { mimeType: imageMimeType || sig.mime, base64: buf.toString('base64') };
    }
  }
  if (!imageUrl || typeof imageUrl !== 'string') return null;
  const trimmed = imageUrl.trim();

  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/assets/')) {
    const publicRoot = path.resolve(__dirname, '../../public');
    const resolved = path.resolve(publicRoot, `.${trimmed}`);
    if (resolved.startsWith(publicRoot) && fs.existsSync(resolved)) {
      const buf = fs.readFileSync(resolved);
      if (buf.length > 0 && buf.length <= MAX_VISION_BYTES) {
        const sig = validateImageBuffer(buf, { allowPdf: false, maxBytes: MAX_VISION_BYTES });
        return { mimeType: sig.mime, base64: buf.toString('base64') };
      }
    }
    return null;
  }

  if (/^https:\/\//i.test(trimmed)) {
    try {
      const res = await safeExternalFetch(trimmed, { method: 'GET' }, 10000);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length === 0 || buf.length > MAX_VISION_BYTES) return null;
      const sig = validateImageBuffer(buf, { allowPdf: false, maxBytes: MAX_VISION_BYTES });
      return { mimeType: sig.mime, base64: buf.toString('base64') };
    } catch {
      return null;
    }
  }
  return null;
}

function buildDeterministicCatalogPatch({ name, notes, instruction, currentForm }) {
  const combined = `${name || ''} ${notes || ''} ${instruction || ''}`.trim();
  const norm = normalizeText(combined);
  const isInstructionEdit = Boolean(
    instruction &&
      Object.keys(currentForm || {}).length > 0 &&
      (currentForm.name || '').trim().length >= 2
  );
  const patch = {};

  if (!isInstructionEdit) {
    const cleanName = String(name || currentForm?.name || instruction || 'Pieza 3D personalizada')
      .replace(/^(quiero\s+agregar|agrega|crea|subi)\s+(una?\s+)?(pieza\s*3d|producto)\s*/i, '')
      .trim() || 'Pieza 3D personalizada';
    let category = 'Organización y Taller';
    let polymer = 'PLA+';
    if (/gamer|ps5|xbox|control|switch|beyblade|figura|coleccion|gpu|headset/.test(norm)) {
      category = 'Coleccionables y Gaming';
    } else if (/maceta|lampara|florero|hogar|decoracion|sala|cuarto/.test(norm)) {
      category = 'Hogar y Decoración';
    } else if (/escritorio|setup|monitor|laptop|cable|mouse|audifono/.test(norm)) {
      category = 'Escritorio y Setup';
      polymer = 'PETG';
    } else if (/casco|moto|bici|auto|carro|exterior/.test(norm)) {
      category = 'Ciclismo, Auto y Acción';
      polymer = 'ASA';
    } else if (/raspberry|arduino|sensor|electronica|carcasa/.test(norm)) {
      category = 'Electrónica y Makers';
      polymer = 'PETG';
    } else if (/llavero|accesorio|funda/.test(norm)) {
      category = 'Accesorios y Llaveros';
    } else if (/repuesto|engranaje|soporte|tapa|broche/.test(norm)) {
      category = 'Repuestos Técnicos';
      polymer = 'PETG';
    }

    patch.name = cleanName;
    patch.sku = currentForm?.sku || buildSkuFromName(cleanName);
    patch.category = category;
    patch.defaultPolymer = polymer;
    patch.description = `${cleanName} impreso en 3D con acabado limpio en ${polymer}. Fabricado bajo pedido en nuestro taller de Desamparados, San José, Costa Rica.`;
    patch.estHours = 2.5;
    patch.unitCostCrc = 4200;
    patch.basePriceCrc = 9500;
  }

  if (instruction) {
    const nInst = normalizeText(instruction);
    if (/\bpla\+|pla\s+plus\b/.test(nInst)) patch.defaultPolymer = 'PLA+';
    else if (/\bpetg\b/.test(nInst)) patch.defaultPolymer = 'PETG';
    else if (/\basa\b|exterior|sol\s+directo/.test(nInst)) patch.defaultPolymer = 'ASA';
    else if (/\babs\b/.test(nInst)) patch.defaultPolymer = 'ABS';
    else if (/\btpu\b|flexible/.test(nInst)) patch.defaultPolymer = 'TPU';

    const priceMatch = nInst.match(
      /(?:precio(?:\s+de\s+venta)?|dejalo\s+en|ponelo\s+en|subile\s+el\s+precio\s+a|bajale\s+el\s+precio\s+a|\ba\b)\s*(?:a|en|:)?\s*[₡¢c]?\s*(\d{4,7}(?:[.,]\d+)?)/
    );
    if (priceMatch) {
      const p = Math.ceil(Number(priceMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')) / 100) * 100;
      if (Number.isFinite(p) && p >= 1000 && p <= 2000000) patch.basePriceCrc = p;
    }

    const costMatch = nInst.match(/costo\s*(?:de\s+produccion|unitario|a|en|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (costMatch) {
      const c = Math.round(Number(costMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
      if (Number.isFinite(c) && c >= 500 && c <= 500000) patch.unitCostCrc = c;
    }

    const hoursMatch = nInst.match(
      /(?:horas?\s*(?:estimadas?|a|en|:)?\s*)(\d+(?:[.,]\d+)?)\b|\b(\d+(?:[.,]\d+)?)\s*(?:horas?|hrs?|h)\b/
    );
    if (hoursMatch) {
      const h = Number(Number(String(hoursMatch[1] || hoursMatch[2]).replace(',', '.')).toFixed(1));
      if (h >= 0.2 && h <= 48) patch.estHours = h;
    }

    for (const cat of ALLOWED_CATEGORIES) {
      if (nInst.includes(normalizeText(cat))) {
        patch.category = cat;
        break;
      }
    }

    const nameMatch = String(instruction).match(/(?:nombre|llamalo|titulalo)\s*(?::|a|como)?\s*["“]?([^"”\n]{3,100})["”]?/i);
    if (nameMatch) {
      patch.name = nameMatch[1].trim();
    }
  }

  return {
    reply: Object.keys(patch).length > 0
      ? 'Actualicé la ficha de la pieza 3D directamente en el formulario. Revisá los valores antes de guardar.'
      : 'Indicame qué campo querés ajustar (nombre, categoría, material, descripción, horas, costo o precio).',
    patch,
  };
}

function buildDeterministicSupplyPatch({ name, instruction, currentForm, forEdit = false }) {
  const combined = `${name || ''} ${instruction || ''}`.trim();
  const isInstructionEdit = Boolean(
    forEdit ||
      (instruction &&
        Object.keys(currentForm || {}).length > 0 &&
        (currentForm.name || '').trim().length >= 2)
  );
  const patch = {};

  if (!isInstructionEdit) {
    const { supplyType, polymer } = extractSupplyTypeAndPolymer(combined || currentForm?.name || '');
    const color = extractColorFromText(combined) || currentForm?.colorName || (supplyType === 'FILAMENTO' ? 'Negro Mate' : 'Estándar');
    const defaultCostByPolymer = {
      'PLA+': 9200,
      PETG: 10200,
      ABS: 9800,
      ASA: 11800,
      TPU: 13800,
    };
    const defaultPriceByPolymer = {
      'PLA+': 14500,
      PETG: 15900,
      ABS: 15200,
      ASA: 17500,
      TPU: 21900,
    };
    const baseCost = supplyType === 'FILAMENTO' ? (defaultCostByPolymer[polymer] || 9200) : 5500;
    const basePrice = supplyType === 'FILAMENTO' ? (defaultPriceByPolymer[polymer] || 14500) : 9500;

    const cleanName =
      String(name || '').trim() ||
      (supplyType === 'FILAMENTO'
        ? `Filamento ${polymer} ${color} 1 kg`
        : supplyType === 'BOQUILLA'
        ? `Boquilla 0.4 mm ${color}`
        : supplyType === 'CAMA_PEI'
        ? 'Cama PEI Magnética Texturizada'
        : supplyType === 'ADHESIVO'
        ? 'Adhesivo Fijador de Cama 3D'
        : 'Repuesto Técnico Impresora 3D');

    patch.name = cleanName;
    patch.supplyType = supplyType;
    patch.polymer = polymer;
    patch.colorName = color;
    patch.sku = currentForm?.sku || buildSupplySku({ supplyType, polymer, colorName: color, name: cleanName });
    patch.costCrc = baseCost;
    patch.priceCrc = basePrice;
    if (!forEdit) patch.stockQty = 5;
    patch.minStock = 3;
  }

  if (instruction) {
    const nInst = normalizeText(instruction);
    if (/boquilla|nozzle/.test(nInst)) {
      patch.supplyType = 'BOQUILLA';
      patch.polymer = null;
    } else if (/cama\s*pei|superficie\s*magnetica/.test(nInst)) {
      patch.supplyType = 'CAMA_PEI';
      patch.polymer = null;
    } else if (/adhesivo|fijador|laca/.test(nInst)) {
      patch.supplyType = 'ADHESIVO';
      patch.polymer = null;
    } else if (/repuesto|extrusor|hotend|correa|termistor/.test(nInst)) {
      patch.supplyType = 'REPUESTO';
      patch.polymer = null;
    } else if (/filamento|bobina|\bpla|\bpetg|\basa|\babs|\btpu/.test(nInst)) {
      patch.supplyType = 'FILAMENTO';
    }

    const effectiveType = patch.supplyType || currentForm?.supplyType || 'FILAMENTO';
    if (effectiveType === 'FILAMENTO') {
      if (/\basa\b/.test(nInst)) patch.polymer = 'ASA';
      else if (/\bpetg\b/.test(nInst)) patch.polymer = 'PETG';
      else if (/\btpu\b|flexible/.test(nInst)) patch.polymer = 'TPU';
      else if (/\babs\b/.test(nInst)) patch.polymer = 'ABS';
      else if (/\bpla\b|\bpla\+/.test(nInst)) patch.polymer = 'PLA+';
    }

    const colorFound = extractColorFromText(instruction);
    if (colorFound) patch.colorName = colorFound;

    const costMatch = nInst.match(/costo\s*(?:de\s+compra|unitario|a|en|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (costMatch) {
      const c = Math.round(Number(costMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
      if (Number.isFinite(c) && c >= 200 && c <= 500000) patch.costCrc = c;
    }

    const priceMatch = nInst.match(
      /(?:precio(?:\s+de\s+venta)?|venta|dejalo\s+en|ponelo\s+en|subile\s+(?:el\s+precio\s+)?a|bajale\s+(?:el\s+precio\s+)?a)\s*(?:a|en|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/
    );
    if (priceMatch) {
      const p = Math.ceil(Number(priceMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')) / 100) * 100;
      if (Number.isFinite(p) && p >= 500 && p <= 2000000) patch.priceCrc = p;
    }

    const minMatch = nInst.match(/minim[oa]\s*(?:de|en|a|:)?\s*(\d{1,3})\b/);
    if (minMatch) {
      patch.minStock = Math.max(0, Math.min(500, Number(minMatch[1])));
    }

    if (!forEdit) {
      const stockMatch = nInst.match(/(?:stock|existencia|cantidad|unidades|bobinas)\s*(?:inicial|de|en|a|:)?\s*(\d{1,4})\b/);
      if (stockMatch) {
        patch.stockQty = Math.max(0, Math.min(10000, Number(stockMatch[1])));
      }
    }

    const nameMatch = String(instruction).match(/(?:nombre|llamalo|titulalo)\s*(?::|a|como)?\s*["“]?([^"”\n]{3,100})["”]?/i);
    if (nameMatch) {
      patch.name = nameMatch[1].trim();
    } else if (!isInstructionEdit && (patch.polymer || patch.colorName)) {
      const p = patch.polymer || 'PLA+';
      const c = patch.colorName || 'Negro Mate';
      if ((patch.supplyType || 'FILAMENTO') === 'FILAMENTO') {
        patch.name = `Filamento ${p} ${c} 1 kg`;
      }
    }
  }

  return {
    reply: Object.keys(patch).length > 0
      ? forEdit
        ? 'Actualicé los campos del insumo en el formulario. Recordá que las existencias se ajustan desde Kardex.'
        : 'Preparé la ficha completa del insumo en el formulario. Revisá los datos antes de guardarlo en bodega.'
      : 'Indicame qué querés preparar o ajustar (nombre, tipo, polímero, color, costo, precio de venta o stock mínimo).',
    patch,
  };
}

const PRODUCT_FIELD_LABELS = {
  name: 'Nombre',
  sku: 'SKU',
  category: 'Categoría',
  defaultPolymer: 'Polímero',
  description: 'Descripción',
  estHours: 'Horas est.',
  unitCostCrc: 'Costo (₡)',
  basePriceCrc: 'Precio venta (₡)',
};

const SUPPLY_FIELD_LABELS = {
  name: 'Nombre',
  sku: 'SKU',
  supplyType: 'Tipo',
  polymer: 'Polímero',
  colorName: 'Color / variante',
  costCrc: 'Costo (₡)',
  priceCrc: 'Precio venta (₡)',
  stockQty: 'Stock inicial',
  minStock: 'Stock mínimo',
};

function sanitizeProductPatch(rawPatch) {
  const checked = productPatchSchema.safeParse(rawPatch || {});
  if (!checked.success) return {};
  const patch = { ...checked.data };
  if (patch.estHours !== undefined) patch.estHours = Number(Number(patch.estHours).toFixed(1));
  if (patch.unitCostCrc !== undefined) patch.unitCostCrc = Math.round(Number(patch.unitCostCrc));
  if (patch.basePriceCrc !== undefined) patch.basePriceCrc = Math.ceil(Number(patch.basePriceCrc) / 100) * 100;
  return patch;
}

function sanitizeSupplyPatch(rawPatch, { forEdit = false } = {}) {
  const checked = supplyPatchSchema.safeParse(rawPatch || {});
  if (!checked.success) return {};
  const patch = { ...checked.data };
  if (patch.costCrc !== undefined) patch.costCrc = Math.round(Number(patch.costCrc));
  if (patch.priceCrc !== undefined) patch.priceCrc = Math.ceil(Number(patch.priceCrc) / 100) * 100;
  if (patch.supplyType && patch.supplyType !== 'FILAMENTO') {
    patch.polymer = null;
  }
  if (forEdit) {
    delete patch.stockQty;
    delete patch.sku;
  }
  return patch;
}

async function resolveVisionImages({
  imageUrl = '',
  galleryUrls = [],
  imageBase64 = '',
  imageMimeType = '',
  imagesBase64 = [],
}) {
  const resolved = [];
  if (Array.isArray(imagesBase64) && imagesBase64.length > 0) {
    for (const item of imagesBase64.slice(0, 5)) {
      if (!item?.base64) continue;
      const img = await resolveVisionImage({
        imageBase64: item.base64,
        imageMimeType: item.mimeType || 'image/jpeg',
      });
      if (img) resolved.push(img);
    }
  } else if (imageBase64) {
    const img = await resolveVisionImage({ imageBase64, imageMimeType });
    if (img) resolved.push(img);
  }

  if (resolved.length === 0) {
    const uniqueUrls = [...new Set([imageUrl, ...(Array.isArray(galleryUrls) ? galleryUrls : [])].filter(Boolean))].slice(0, 5);
    for (const u of uniqueUrls) {
      const img = await resolveVisionImage({ imageUrl: u });
      if (img) resolved.push(img);
    }
  }
  return resolved;
}

async function generateOrPatchCatalogProduct({
  name = '',
  notes = '',
  instruction = '',
  imageUrl = '',
  galleryUrls = [],
  imageBase64 = '',
  imageMimeType = '',
  imagesBase64 = [],
  currentForm = {},
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const visionImages = await resolveVisionImages({
    imageUrl,
    galleryUrls,
    imageBase64,
    imageMimeType,
    imagesBase64,
  });
  const hasVision = visionImages.length > 0;

  if (
    !hasVision &&
    !String(name || '').trim() &&
    !String(instruction || '').trim() &&
    !String(currentForm?.name || '').trim()
  ) {
    throw new AppError(
      'Subí una foto del producto o escribí un nombre/instrucción para que la IA prepare la ficha.',
      400,
      'CATALOG_AI_INPUT_REQUIRED'
    );
  }

  let llmResult = null;
  let usedLlm = false;
  let usedVision = false;
  let usageLog = {
    provider_model: 'deterministic-catalog-draft',
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    metadata: { usageAvailable: true, usedVision: false },
  };

  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);

  if (env.geminiApiKey && aiActive && budgetOk) {
    try {
      const modelName = env.geminiModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

      const isEditMode = Boolean(instruction && (currentForm?.name || '').trim().length >= 2 && !hasVision);
      const prompt = [
        'Sos Bruno (AG-05), asistente de catálogo de Vértice CR (taller de impresión 3D en Desamparados, San José, Costa Rica).',
        hasVision
          ? `Observá cuidadosamente ${visionImages.length > 1 ? `las ${visionImages.length} fotos adjuntas (distintos ángulos/vistas)` : 'la foto adjunta'} de la pieza impresa en 3D y prepará TODA la ficha comercial del producto (nombre atractivo y preciso, SKU, descripción clara con medidas/uso si se notan, categoría exacta, polímero adecuado, horas realistas, costo real y precio de venta en colones de Costa Rica).`
          : 'Prepará o actualizá la ficha comercial del producto de catálogo 3D.',
        `Categorías válidas EXACTAS: ${ALLOWED_CATEGORIES.join(' | ')}`,
        `Polímeros válidos EXACTOS: ${ALLOWED_POLYMERS.join(' | ')}`,
        'Reglas:',
        '1. Español costarricense profesional, claro y comercial (sin emojis ni jerga vulgar).',
        '2. Precios realistas de mercado en Costa Rica (en colones): accesorios/llaveros ₡2 500–₡5 500, soportes/organizadores ₡6 500–₡16 500, piezas grandes/técnicas ₡14 000–₡32 000. El precio de venta debe cubrir el costo unitario con margen sano y terminar en múltiplo de 100.',
        `3. ${isEditMode ? 'Incluí en "patch" SOLO los campos que el operador pidió cambiar (o los dependientes).' : 'Incluí en "patch" TODOS los campos del producto: name, sku, description, category, defaultPolymer, estHours, unitCostCrc, basePriceCrc.'}`,
        `Estado actual del formulario: ${JSON.stringify(currentForm || {})}`,
        name ? `Nombre ingresado: "${name}"` : '',
        notes ? `Notas: "${notes}"` : '',
        instruction ? `Instrucción del operador: "${instruction}"` : '',
        'Devolvé EXCLUSIVAMENTE JSON válido con esta forma exacta:',
        '{"reply":"Resumen corto de lo preparado o actualizado.","patch":{"name":"...","sku":"P3D-...","description":"...","category":"...","defaultPolymer":"PLA+","estHours":2.5,"unitCostCrc":4200,"basePriceCrc":9500}}',
      ].filter(Boolean).join('\n');

      const parts = [];
      for (const vImg of visionImages) {
        parts.push({
          inline_data: {
            mime_type: vImg.mimeType,
            data: vImg.base64,
          },
        });
      }
      parts.push({ text: prompt });

      const aiRes = await safeExternalFetch(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.2,
            },
          }),
        },
        26000
      );

      if (aiRes.ok) {
        const data = await aiRes.json();
        const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
        const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
        const parsed = tryParseJson(raw);
        const coerced = coerceLlmProductOutput(parsed);
        const checked = coerced ? llmOutputSchema.safeParse(coerced) : { success: false };
        if (checked.success) {
          llmResult = checked.data;
          usedLlm = true;
          usedVision = hasVision;
          usageLog = {
            provider_model: data.modelVersion || modelName,
            tokens_in: tokensIn,
            tokens_out: tokensOut,
            cost_usd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
            metadata: { usageAvailable, usedVision, visionImagesCount: visionImages.length },
          };
        }
      }
    } catch {
      // Intenta respaldo abajo si aplica.
    }
  }

  // Respaldo con DeepSeek cuando es edición/creación por texto y Gemini no respondió
  if (!llmResult && !hasVision && env.deepseekApiKey && aiActive && budgetOk) {
    try {
      const dsRes = await safeExternalFetch(
        'https://api.deepseek.com/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.deepseekApiKey}`,
          },
          body: JSON.stringify({
            model: env.deepseekModel,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  'Sos Bruno (AG-05), especialista de catálogo de Vértice CR (Costa Rica). Devolvé EXCLUSIVAMENTE JSON válido con {"reply":"...","patch":{...}}.',
              },
              {
                role: 'user',
                content: [
                  `Categorías válidas: ${ALLOWED_CATEGORIES.join(' | ')}`,
                  `Polímeros válidos: ${ALLOWED_POLYMERS.join(' | ')}`,
                  `Estado actual: ${JSON.stringify(currentForm || {})}`,
                  name ? `Nombre: "${name}"` : '',
                  notes ? `Notas: "${notes}"` : '',
                  instruction ? `Instrucción: "${instruction}"` : '',
                ]
                  .filter(Boolean)
                  .join('\n'),
              },
            ],
          }),
        },
        PROVIDER_TIMEOUT_MS
      );
      if (dsRes.ok) {
        const data = await dsRes.json();
        const { tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data);
        const raw = String(data?.choices?.[0]?.message?.content || '').trim();
        const parsed = tryParseJson(raw);
        const coerced = coerceLlmProductOutput(parsed);
        const checked = coerced ? llmOutputSchema.safeParse(coerced) : { success: false };
        if (checked.success) {
          llmResult = checked.data;
          usedLlm = true;
          usageLog = {
            provider_model: data.model || env.deepseekModel,
            tokens_in: tokensIn,
            tokens_out: tokensOut,
            cost_usd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
            metadata: { usageAvailable, usedVision: false },
          };
        }
      }
    } catch {
      // Mantiene fallback determinístico abajo.
    }
  }

  const chosen = llmResult || buildDeterministicCatalogPatch({
    name,
    notes,
    instruction,
    currentForm,
  });
  const patch = sanitizeProductPatch(chosen.patch);
  const merged = {
    name: patch.name ?? currentForm?.name ?? (name || 'Pieza 3D'),
    sku: patch.sku ?? currentForm?.sku ?? buildSkuFromName(patch.name || name || 'Pieza'),
    category: patch.category ?? currentForm?.category ?? 'Organización y Taller',
    defaultPolymer: patch.defaultPolymer ?? currentForm?.defaultPolymer ?? 'PLA+',
    description: patch.description ?? currentForm?.description ?? '',
    estHours: patch.estHours ?? currentForm?.estHours ?? 2.5,
    unitCostCrc: patch.unitCostCrc ?? currentForm?.unitCostCrc ?? 4200,
    basePriceCrc: patch.basePriceCrc ?? currentForm?.basePriceCrc ?? 9500,
  };

  const appliedChanges = Object.entries(patch).map(([field, value]) => ({
    field,
    label: PRODUCT_FIELD_LABELS[field] || field,
    value:
      field === 'unitCostCrc' || field === 'basePriceCrc'
        ? `₡${Number(value).toLocaleString('es-CR')}`
        : field === 'estHours'
        ? `${value} h`
        : field === 'description'
        ? 'Actualizada'
        : String(value),
  }));

  await AiAgentLog.create({
    agent_code: 'AG-05',
    provider_model: usageLog.provider_model,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    session_id: 'catalogo-pieza-3d',
    input_summary: `${usedVision ? '[Visión] ' : ''}${(instruction || name || 'Foto de pieza 3D').slice(0, 120)}`,
    output_summary: `Ficha ${merged.name} · ${merged.defaultPolymer} · ₡${merged.basePriceCrc}`,
    tokens_in: usageLog.tokens_in,
    tokens_out: usageLog.tokens_out,
    cost_usd: usageLog.cost_usd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      ...usageLog.metadata,
      usedLlm,
      patchedFields: Object.keys(patch),
    },
  });

  return {
    draft: merged,
    patch,
    reply: chosen.reply,
    appliedChanges,
    usedLlm,
    usedVision,
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

async function generateOrPatchCatalogSupply({
  name = '',
  instruction = '',
  imageUrl = '',
  imageBase64 = '',
  imageMimeType = '',
  currentForm = {},
  forEdit = false,
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const visionImage = await resolveVisionImage({ imageUrl, imageBase64, imageMimeType });

  if (
    !visionImage &&
    !String(name || '').trim() &&
    !String(instruction || '').trim() &&
    !String(currentForm?.name || '').trim()
  ) {
    throw new AppError(
      'Subí una foto del insumo o escribí qué bobina/repuesto querés preparar con IA.',
      400,
      'SUPPLY_AI_INPUT_REQUIRED'
    );
  }

  let llmResult = null;
  let usedLlm = false;
  let usedVision = false;
  let usageLog = {
    provider_model: 'deterministic-supply-draft',
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    metadata: { usageAvailable: true, usedVision: false },
  };

  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);

  if (env.geminiApiKey && aiActive && budgetOk) {
    try {
      const modelName = env.geminiModel;
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName
      )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

      const isEditInstruction = Boolean(
        forEdit || (instruction && (currentForm?.name || '').trim().length >= 2 && !visionImage)
      );
      const prompt = [
        'Sos Bruno (AG-05), analista de bodega y catálogo de Vértice CR (taller de impresión 3D en Desamparados, San José, Costa Rica).',
        visionImage
          ? 'Observá cuidadosamente la foto adjunta (etiqueta de bobina de filamento 3D, caja de marca como Pritonic/Polymaker/eSUN/Bambu, boquilla, cama PEI, adhesivo o repuesto) y prepará TODA la ficha del insumo para bodega y tienda.'
          : 'Prepará o actualizá la ficha del insumo de impresión 3D.',
        `Tipos de insumo válidos EXACTOS: ${ALLOWED_SUPPLY_TYPES.join(' | ')}`,
        `Polímeros válidos EXACTOS (solo cuando supplyType es FILAMENTO; si no es FILAMENTO poné null): ${ALLOWED_POLYMERS.join(' | ')}`,
        'Reglas:',
        '1. Español costarricense profesional y claro (sin emojis).',
        '2. Precios realistas de mercado en Costa Rica (en colones): bobina PLA+ 1 kg costo ₡8 800–₡10 200 / venta ₡14 200–₡15 900; PETG 1 kg costo ₡9 500–₡11 200 / venta ₡15 500–₡16 900; ASA 1 kg costo ₡11 500–₡13 500 / venta ₡16 900–₡19 500; TPU 1 kg costo ₡12 500–₡15 000 / venta ₡21 900–₡24 900; boquillas costo ₡2 500–₡6 500 / venta ₡4 900–₡11 900; camas PEI costo ₡11 000–₡16 000 / venta ₡18 900–₡26 900.',
        '3. El precio de venta (priceCrc) siempre debe cubrir costCrc con margen comercial sano y terminar en múltiplo de 100.',
        forEdit
          ? '4. Modo edición: NO incluyás sku ni stockQty en "patch" (el stock se mueve por Kardex). Incluí solo los campos solicitados o detectados.'
          : isEditInstruction
          ? '4. Incluí en "patch" solo los campos que el operador pidió modificar.'
          : '4. Incluí en "patch" TODOS los campos: name, sku (formato FIL-PLA-NEGRO-1KG o REP-NOZ-04), supplyType, polymer, colorName, costCrc, priceCrc, stockQty, minStock.',
        `Estado actual del formulario: ${JSON.stringify(currentForm || {})}`,
        name ? `Nombre ingresado: "${name}"` : '',
        instruction ? `Instrucción del operador: "${instruction}"` : '',
        'Devolvé EXCLUSIVAMENTE JSON válido con esta forma exacta:',
        '{"reply":"Resumen corto de la ficha preparada.","patch":{"name":"Filamento PLA+ Negro Mate 1 kg","sku":"FIL-PLA-BLK-1KG","supplyType":"FILAMENTO","polymer":"PLA+","colorName":"Negro Mate","costCrc":9200,"priceCrc":14500,"stockQty":5,"minStock":3}}',
      ].filter(Boolean).join('\n');

      const parts = [];
      if (visionImage) {
        parts.push({
          inline_data: {
            mime_type: visionImage.mimeType,
            data: visionImage.base64,
          },
        });
      }
      parts.push({ text: prompt });

      const aiRes = await safeExternalFetch(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              temperature: 0.2,
            },
          }),
        },
        26000
      );

      if (aiRes.ok) {
        const data = await aiRes.json();
        const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
        const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
        const parsed = tryParseJson(raw);
        const coerced = coerceLlmSupplyOutput(parsed);
        const checked = coerced ? llmSupplyOutputSchema.safeParse(coerced) : { success: false };
        if (checked.success) {
          llmResult = checked.data;
          usedLlm = true;
          usedVision = Boolean(visionImage);
          usageLog = {
            provider_model: data.modelVersion || modelName,
            tokens_in: tokensIn,
            tokens_out: tokensOut,
            cost_usd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
            metadata: { usageAvailable, usedVision },
          };
        }
      }
    } catch {
      // Fallback determinístico limpio abajo.
    }
  }

  const chosen = llmResult || buildDeterministicSupplyPatch({
    name,
    instruction,
    currentForm,
    forEdit,
  });
  const patch = sanitizeSupplyPatch(chosen.patch, { forEdit });
  const effectiveType = patch.supplyType ?? currentForm?.supplyType ?? 'FILAMENTO';
  const effectivePolymer =
    effectiveType === 'FILAMENTO'
      ? (patch.polymer !== undefined ? patch.polymer : currentForm?.polymer || 'PLA+')
      : null;
  const merged = {
    name: patch.name ?? currentForm?.name ?? (name || 'Filamento PLA+ 1 kg'),
    sku: patch.sku ?? currentForm?.sku ?? buildSupplySku({
      supplyType: effectiveType,
      polymer: effectivePolymer,
      colorName: patch.colorName ?? currentForm?.colorName,
      name: patch.name || name,
    }),
    supplyType: effectiveType,
    polymer: effectivePolymer,
    colorName: patch.colorName !== undefined ? (patch.colorName || '') : (currentForm?.colorName || ''),
    costCrc: patch.costCrc ?? currentForm?.costCrc ?? 9200,
    priceCrc: patch.priceCrc ?? currentForm?.priceCrc ?? 14500,
    stockQty: patch.stockQty ?? currentForm?.stockQty ?? 5,
    minStock: patch.minStock ?? currentForm?.minStock ?? 3,
  };

  const appliedChanges = Object.entries(patch)
    .filter(([, v]) => v !== undefined)
    .map(([field, value]) => ({
      field,
      label: SUPPLY_FIELD_LABELS[field] || field,
      value:
        field === 'costCrc' || field === 'priceCrc'
          ? `₡${Number(value).toLocaleString('es-CR')}`
          : field === 'stockQty' || field === 'minStock'
          ? `${value} ud.`
          : value === null
          ? 'N/A'
          : String(value),
    }));

  await AiAgentLog.create({
    agent_code: 'AG-05',
    provider_model: usageLog.provider_model,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    session_id: 'catalogo-insumo',
    input_summary: `${usedVision ? '[Visión] ' : ''}${(instruction || name || 'Foto de insumo').slice(0, 120)}`,
    output_summary: `Insumo ${merged.name} · ₡${merged.priceCrc}`,
    tokens_in: usageLog.tokens_in,
    tokens_out: usageLog.tokens_out,
    cost_usd: usageLog.cost_usd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      ...usageLog.metadata,
      usedLlm,
      forEdit,
      patchedFields: Object.keys(patch),
    },
  });

  return {
    draft: merged,
    patch,
    reply: chosen.reply,
    appliedChanges,
    usedLlm,
    usedVision,
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

module.exports = {
  generateOrPatchCatalogProduct,
  generateOrPatchCatalogSupply,
  buildDeterministicCatalogPatch,
  buildDeterministicSupplyPatch,
  sanitizeProductPatch,
  sanitizeSupplyPatch,
  extractColorFromText,
  extractSupplyTypeAndPolymer,
};
