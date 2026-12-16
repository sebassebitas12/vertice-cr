const { Op } = require('sequelize');
const env = require('../config/env');
const {
  sequelize,
  AiAgentLog,
  InventoryMovement,
  SupplierInvoice,
  Supply,
} = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const { getLatestAiUsageByEntity } = require('./aiUsageHistoryService');
const { validateImageBuffer } = require('../utils/fileValidator');
const { recordAudit } = require('./auditService');
const haciendaService = require('./haciendaService');
const storageService = require('./storageService');
const {
  FDM_POLYMERS,
  normalizePolymer,
  buildPolymerSkuCode,
} = require('../constants/polymers');

const AGENT_CODE = 'AG-04';
const ELENA_TIMEOUT_MS = 22000;

function tryParseJsonBlock(rawText) {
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

async function extractInvoiceWithGemini(file) {
  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);
  if (!env.geminiApiKey || !file?.buffer || !aiActive || !budgetOk) return null;
  const ext = (file.originalname || '').split('.').pop()?.toLowerCase() || '';
  const mime =
    file.mimetype && /^(application\/pdf|image\/(jpeg|jpg|png|webp))$/i.test(file.mimetype)
      ? file.mimetype
      : ext === 'pdf'
      ? 'application/pdf'
      : ext === 'png'
      ? 'image/png'
      : ext === 'webp'
      ? 'image/webp'
      : 'image/jpeg';

  const modelName = env.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

  const prompt = `Sos Elena (AG-04), asistente contable de Vértice CR (Costa Rica).
Leé el documento adjunto (factura, comprobante o recibo en PDF o imagen) y devolvé EXCLUSIVAMENTE un JSON válido sin texto extra ni markdown con este formato exacto:
{
  "supplierName": "Nombre del proveedor o emisor",
  "supplierTaxId": "Cédula física o jurídica solo dígitos (o vacío si no aparece)",
  "invoiceNumber": "Número de factura, consecutivo o código de comprobante",
  "invoiceDate": "YYYY-MM-DD",
  "currency": "CRC o USD",
  "subtotalOrig": 0,
  "discountOrig": 0,
  "taxOrig": 0,
  "totalOrig": 0,
  "lines": [
    {
      "sku": "código o referencia corta",
      "description": "nombre del producto o servicio",
      "qty": 1,
      "unitPriceOrig": 0,
      "lineTotalOrig": 0
    }
  ]
}
Reglas:
- Convertí montos como "₡764 400" o "110,500.00" a número puro (ej. 764400).
- Si hay varias líneas de productos, incluí todas con su cantidad real y precio unitario.
- Si el subtotal no aparece explícito pero sí el total y el IVA, calculá subtotalOrig = totalOrig - taxOrig.
- Nunca inventés montos que no estén visibles en el documento.`;

  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mime,
                  data: file.buffer.toString('base64'),
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1 },
      }),
    },
    ELENA_TIMEOUT_MS
  );
  if (!res.ok) return null;
  const data = await res.json();
  const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
  const usage = {
    modelName: data.modelVersion || modelName,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const raw = parts.map((p) => p.text || '').join('\n').trim();
  const obj = tryParseJsonBlock(raw);
  if (!obj || typeof obj !== 'object') return usage;

  const lines = Array.isArray(obj.lines)
    ? obj.lines
        .filter((l) => l && (l.description || Number(l.lineTotalOrig) > 0))
        .map((l, idx) => {
          const qty = Math.max(1, Math.round(Number(l.qty || 1)));
          const lineTotal = Math.max(0, Number(l.lineTotalOrig || 0));
          const unitPrice =
            Number(l.unitPriceOrig || 0) > 0
              ? Number(l.unitPriceOrig)
              : qty > 0 && lineTotal > 0
              ? Math.round(lineTotal / qty)
              : 0;
          return {
            sku: String(l.sku || `DOC-${idx + 1}`).slice(0, 40),
            description: String(l.description || 'Insumo de factura').slice(0, 160),
            qty,
            unitPriceOrig: unitPrice,
            lineTotalOrig: lineTotal > 0 ? lineTotal : unitPrice * qty,
          };
        })
    : [];

  const sumLines = lines.reduce((a, b) => a + b.lineTotalOrig, 0);
  const totalOrig = Number(obj.totalOrig || 0) || sumLines;
  const taxOrig = Number(obj.taxOrig || 0);
  const discountOrig = Number(obj.discountOrig || 0);
  const subtotalOrig =
    Number(obj.subtotalOrig || 0) || Math.max(0, totalOrig - taxOrig + discountOrig);

  if (totalOrig <= 0 && lines.length === 0) return usage;

  return {
    parsed: {
      supplierName: String(obj.supplierName || file.originalname.replace(/\.[^.]+$/, '')).slice(0, 140),
      supplierTaxId: String(obj.supplierTaxId || '').replace(/[^\d-]/g, '').slice(0, 30),
      invoiceNumber: String(obj.invoiceNumber || `DOC-${Date.now().toString().slice(-5)}`).slice(0, 60),
      invoiceDate: /^\d{4}-\d{2}-\d{2}$/.test(String(obj.invoiceDate || ''))
        ? String(obj.invoiceDate)
        : new Date().toISOString().slice(0, 10),
      currency: String(obj.currency || 'CRC').toUpperCase() === 'USD' ? 'USD' : 'CRC',
      xmlRate: null,
      subtotalOrig,
      discountOrig,
      taxOrig,
      totalOrig,
      lines:
        lines.length > 0
          ? lines
          : [
              {
                sku: 'DOC-1',
                description: `Compra según ${file.originalname}`.slice(0, 160),
                qty: 1,
                unitPriceOrig: subtotalOrig,
                lineTotalOrig: subtotalOrig,
              },
            ],
    },
    ...usage,
  };
}

function extractXmlTag(xml, tagName) {
  const re = new RegExp(`<[^>]*:?${tagName}\\b[^>]*>([\\s\\S]*?)<\\/[^>]*:?${tagName}>`, 'i');
  const m = String(xml || '').match(re);
  return m ? m[1].trim() : '';
}

function parseHaciendaXml(xmlRaw) {
  const xml = String(xmlRaw || '');
  const emisorBlock = extractXmlTag(xml, 'Emisor');
  const supplierName = extractXmlTag(emisorBlock, 'Nombre') || 'Proveedor CR';
  const identBlock = extractXmlTag(emisorBlock, 'Identificacion');
  const supplierTaxId = extractXmlTag(identBlock, 'Numero') || '';
  const invoiceNumber =
    extractXmlTag(xml, 'NumeroConsecutivo') || extractXmlTag(xml, 'Clave').slice(0, 20) || '';
  const rawDate = extractXmlTag(xml, 'FechaEmision');
  const invoiceDate = rawDate ? rawDate.slice(0, 10) : new Date().toISOString().slice(0, 10);

  const monedaBlock = extractXmlTag(xml, 'CodigoTipoMoneda');
  const rawCurrency = (extractXmlTag(monedaBlock, 'CodigoMoneda') || 'CRC').toUpperCase();
  const currency = rawCurrency === 'USD' ? 'USD' : 'CRC';
  const xmlRate = Number(extractXmlTag(monedaBlock, 'TipoCambio') || 0);

  const resumenBlock = extractXmlTag(xml, 'ResumenFactura');
  const subtotal = Number(
    extractXmlTag(resumenBlock, 'TotalVenta') || extractXmlTag(resumenBlock, 'TotalVentaNeta') || 0
  );
  const discount = Number(extractXmlTag(resumenBlock, 'TotalDescuentos') || 0);
  const tax = Number(extractXmlTag(resumenBlock, 'TotalImpuesto') || 0);
  const total = Number(extractXmlTag(resumenBlock, 'TotalComprobante') || subtotal - discount + tax);

  const lines = [];
  const lineRe = /<[^>]*:?LineaDetalle\b[^>]*>([\s\S]*?)<\/[^>]*:?LineaDetalle>/gi;
  let match;
  while ((match = lineRe.exec(xml)) !== null) {
    const block = match[1];
    const description = extractXmlTag(block, 'Detalle') || 'Insumo sin descripción';
    const qty = Math.max(1, Math.round(Number(extractXmlTag(block, 'Cantidad') || 1)));
    const unitPrice = Number(extractXmlTag(block, 'PrecioUnitario') || 0);
    const lineTotal = Number(
      extractXmlTag(block, 'SubTotal') ||
        qty * unitPrice ||
        extractXmlTag(block, 'MontoTotalLinea')
    );
    const sku =
      extractXmlTag(block, 'Codigo') ||
      extractXmlTag(block, 'CodigoComercial') ||
      `PROV-${lines.length + 1}`;
    lines.push({
      sku: sku.slice(0, 40),
      description: description.slice(0, 160),
      qty,
      unitPriceOrig: unitPrice,
      lineTotalOrig: lineTotal,
    });
  }

  return {
    supplierName,
    supplierTaxId,
    invoiceNumber,
    invoiceDate,
    currency,
    xmlRate: xmlRate > 100 ? xmlRate : null,
    subtotalOrig: subtotal,
    discountOrig: discount,
    taxOrig: tax,
    totalOrig: total,
    lines,
  };
}

const COLOR_GROUPS = [
  { key: 'rosado', label: 'Rosado', re: /\b(rosad[oa]|rosa|pink|fucsia|magenta|coral)\b/i },
  { key: 'negro', label: 'Negro', re: /\b(negr[oa]|black|obsidian|carbon\s*black)\b/i },
  { key: 'blanco', label: 'Blanco', re: /\b(blanc[oa]|white|marfil|ivory)\b/i },
  { key: 'gris', label: 'Gris', re: /\b(gris|gray|grey|plata|silver|grafito|space\s*grey)\b/i },
  { key: 'azul', label: 'Azul', re: /\b(azul|blue|celeste|cyan|navy|marino|turquesa)\b/i },
  { key: 'rojo', label: 'Rojo', re: /\b(roj[oa]|red|vino|carmesi|escarlata|burgundy)\b/i },
  { key: 'verde', label: 'Verde', re: /\b(verde|green|oliv[oa]|olive|esmeralda|menta|lima)\b/i },
  { key: 'naranja', label: 'Naranja', re: /\b(naranja|orange|mandarina)\b/i },
  { key: 'amarillo', label: 'Amarillo', re: /\b(amarill[oa]|yellow|dorad[oa]|gold|mostaza)\b/i },
  { key: 'morado', label: 'Morado', re: /\b(morad[oa]|purpura|purple|violeta|lila|lavanda)\b/i },
  { key: 'cafe', label: 'Café', re: /\b(cafe|marron|brown|madera|wood|nogal|chocolate|bronce|cobre)\b/i },
  { key: 'transparente', label: 'Transparente', re: /\b(transparente|clear|translucid[oa]|cristal)\b/i },
  { key: 'beige', label: 'Beige', re: /\b(beige|arena|crema|piel|skin|hueso)\b/i },
];

function normText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function detectColorGroup(raw) {
  const n = normText(raw);
  for (const g of COLOR_GROUPS) {
    if (g.re.test(n)) return g;
  }
  return null;
}

const HARDWARE_QUALIFIERS = [
  'snapmaker', 'bambu', 'prusa', 'creality', 'ender', 'voron', 'anycubic', 'elegoo', 'artillery',
  'inoxidable', 'templado', 'endurecido', 'laton', 'brass', 'rubi', 'titanio', 'cobre',
  'neodimio', 'iman', 'tornillo', 'inserto', 'tuerca', 'hotend', 'extrusor',
  'm2', 'm3', 'm4', 'm5', '3x6', '3x10', '4x2', '5x2', '6x2', '6x3', '8x3', '10x2',
];

function extractHardwareQualifiers(raw) {
  const n = normText(raw).replace(/[×]/g, 'x');
  const found = new Set();
  for (const q of HARDWARE_QUALIFIERS) {
    const re = new RegExp(`(?:^|[^a-z0-9])${q}(?:$|[^a-z0-9])`, 'i');
    if (re.test(n)) found.add(q);
  }
  const dimMatches = n.match(/\b\d{1,2}\s*x\s*\d{1,2}\s*mm\b/g) || [];
  for (const dm of dimMatches) {
    found.add(dm.replace(/\s+/g, ''));
  }
  return found;
}

function detectLineSpecs(raw) {
  const n = normText(raw);
  if (
    /\b(envio|flete|transporte|mensajeria|correos|entrega|domicilio|guante|marcador|lanyard|limpia|alcohol|cinta|bolsa|caja\s*envio|empaque|servicio|comision|papeleria)\b/.test(
      n
    )
  ) {
    return { isExpense: true, supplyType: null, polymer: null, color: null, hasCarbon: false, hasSilk: false };
  }

  const isFilamentText =
    /\b(filamento|bobina|rollo|pla\+?|pla-cf|petg|petg-cf|asa|abs|tpu|pa-cf|nylon|silk|matte|1\.75\s*mm)\b/.test(n) &&
    !/\b(hotend|boquilla|nozzle|tornillo|inserto|iman|neodimio|cama\s*pei|adhesivo|fijador)\b/.test(n);

  let supplyType = 'REPUESTO';
  if (isFilamentText) {
    supplyType = 'FILAMENTO';
  } else if (/\b(cama\s*pei|pei|superficie\s*magnetica|build\s*plate|placa\s*flexible)\b/.test(n)) {
    supplyType = 'CAMA_PEI';
  } else if (/\b(adhesivo|fijador|laca|magigoo|dimafix|pegamento)\b/.test(n)) {
    supplyType = 'ADHESIVO';
  } else if (/\b(hotend|extrusor|tornillo|inserto|iman|neodimio|termistor|ventilador|correa|rodamiento|ptfe|tubo|sensor|resistencia)\b/.test(n)) {
    supplyType = 'REPUESTO';
  } else if (/\b(boquilla|nozzle|mk8|v6|volcano)\b/.test(n)) {
    supplyType = 'BOQUILLA';
  }

  let polymer = null;
  if (supplyType === 'FILAMENTO') {
    polymer = normalizePolymer(n, null);
  }

  const hasCarbon = /\b(pla-cf|petg-cf|pa-cf|asa-cf|abs-cf|carbono|carbon\s*fiber|\bcf\b)\b/.test(n);
  const hasSilk = /\b(silk|seda|sedos|tricrom|bicolor|arcoiris|rainbow)\b/.test(n);
  const color = detectColorGroup(n);

  return {
    isExpense: false,
    supplyType,
    polymer,
    color,
    hasCarbon,
    hasSilk,
  };
}

function normalizePolymerCode(p) {
  return normalizePolymer(p, null) || (String(p || '').trim() || null);
}

function suggestLineDestination(line, supplies) {
  const combined = `${line.sku || ''} ${line.description || ''}`.trim();
  const activeSupplies = (supplies || []).filter((s) => s.is_active !== false);
  const lineSku = String(line.sku || '').trim().toLowerCase();
  const isGenericSku = !lineSku || /^(doc|prov|item|ins|fil-nuevo)-?\d*$/i.test(lineSku);

  if (!isGenericSku) {
    const bySku = activeSupplies.find((s) => String(s.sku || '').trim().toLowerCase() === lineSku);
    if (bySku) return { action: 'LINK_SUPPLY', supplyId: bySku.id };
  }

  const specs = detectLineSpecs(combined);
  if (specs.isExpense) {
    return { action: 'EXPENSE_ONLY', supplyId: null };
  }

  if (specs.supplyType === 'FILAMENTO') {
    if (!specs.polymer) {
      return { action: 'CREATE_SUPPLY', supplyId: null };
    }
    const candidates = activeSupplies.filter((s) => {
      const sType = s.supply_type || s.supplyType || 'FILAMENTO';
      if (sType !== 'FILAMENTO') return false;
      const sPoly = normalizePolymerCode(s.polymer);
      if (sPoly !== specs.polymer) return false;

      const sText = `${s.name || ''} ${s.color_name || s.colorName || ''} ${s.sku || ''}`;
      const sSpecs = detectLineSpecs(sText);
      if (Boolean(sSpecs.hasCarbon) !== Boolean(specs.hasCarbon)) return false;
      if (Boolean(sSpecs.hasSilk) !== Boolean(specs.hasSilk)) return false;

      const sColor = detectColorGroup(`${s.color_name || s.colorName || ''} ${s.name || ''}`);
      if (specs.color) {
        return Boolean(sColor && sColor.key === specs.color.key);
      }
      return !sColor;
    });

    if (candidates.length > 0) {
      return { action: 'LINK_SUPPLY', supplyId: candidates[0].id };
    }
    return { action: 'CREATE_SUPPLY', supplyId: null };
  }

  // Boquillas, camas PEI, adhesivos y repuestos: exigir coincidencia estricta de marca/modelo/material/medida y costo razonable
  const lineQualifiers = extractHardwareQualifiers(combined);
  const lineTokens = normText(line.description || '')
    .split(/[^a-z0-9.]+/)
    .filter((t) => t.length >= 3 && !['para', 'con', 'por', 'del', 'las', 'los', 'kit', 'promo', 'unidades', 'tamaño', 'tamano', 'opciones', 'impresion'].includes(t));
  const lineCost = Number(line.unitCostCrc || 0);

  let bestSupply = null;
  let bestOverlap = 0;
  for (const s of activeSupplies) {
    const sType = s.supply_type || s.supplyType || 'REPUESTO';
    if (sType === 'FILAMENTO') continue;
    if (sType !== specs.supplyType && !(specs.supplyType === 'REPUESTO' && sType === 'BOQUILLA' && lineQualifiers.has('hotend'))) {
      continue;
    }
    const sFullText = `${s.name || ''} ${s.color_name || s.colorName || ''} ${s.sku || ''}`;
    const sQualifiers = extractHardwareQualifiers(sFullText);

    // Si la factura trae una marca, modelo, material o medida específica (ej. snapmaker, inoxidable, templado, 3x6) que NO está en el insumo de bodega, NO vincular.
    let qualifierMismatch = false;
    for (const q of lineQualifiers) {
      if (!sQualifiers.has(q)) {
        qualifierMismatch = true;
        break;
      }
    }
    if (qualifierMismatch) continue;

    // Si la diferencia de costo unitario es superior a 2.2x, son productos distintos
    const sCost = Number(s.cost_crc || s.costCrc || 0);
    if (lineCost > 0 && sCost > 0 && (lineCost > sCost * 2.2 || lineCost < sCost * 0.4)) {
      continue;
    }

    const sNorm = normText(sFullText);
    const overlap = lineTokens.filter((tok) => sNorm.includes(tok)).length;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestSupply = s;
    }
  }
  if (bestSupply && bestOverlap >= 3) {
    return { action: 'LINK_SUPPLY', supplyId: bestSupply.id };
  }

  return { action: 'CREATE_SUPPLY', supplyId: null };
}

function extractColorVariantLabel(rawDesc, fallbackColor) {
  const afterColon = String(rawDesc || '').match(/(?:Pritonic\s*\d{4}|Color|Variante)\s*:\s*([^-\n]+?)(?:\s+Promo\s*:|$)/i);
  if (afterColon) {
    const cleaned = afterColon[1].replace(/\s*-\s*3dpaintcr.*$/i, '').trim();
    if (cleaned.length >= 2 && cleaned.length <= 36) return cleaned;
  }
  return fallbackColor || null;
}

function buildCleanSupplyFromInvoiceLine(item, seqIndex = 1) {
  const rawDesc = String(item.description || 'Insumo nuevo').trim();
  const specs = detectLineSpecs(`${item.sku || ''} ${rawDesc}`);
  const supplyType = specs.supplyType || 'REPUESTO';
  const polymer = supplyType === 'FILAMENTO' ? (specs.polymer || 'PLA+') : null;
  const colorLabel =
    supplyType === 'FILAMENTO'
      ? extractColorVariantLabel(rawDesc, specs.color ? specs.color.label : null)
      : null;
  const brandMatch = rawDesc.match(/\b(Pritonic|Polymaker|eSUN|Bambu|Creality|Sunlu|Elegoo|Hatchbox|Snapmaker)\b/i);
  const brand = brandMatch ? brandMatch[1] : '';

  let cleanName = rawDesc
    .replace(/\s*Promo\s*:\s*\d+\s*-\s*3dpaintcr/gi, '')
    .replace(/\s*-\s*3dpaintcr\b/gi, '')
    .replace(/\s*Tamaño\s+de\s+boquilla\s*$/i, '')
    .replace(/\s*Alta\s+Potencia\s+para\s+Impresi[oó]n\s*3D,\s*Manualidades\s+y\s+Proyectos\s+DIY\s*/gi, ' ')
    .replace(/\s*-\s*100\s+unidades\s*-\s*/gi, ' (100 uds.) ')
    .replace(/\s*Tamaño\s*:\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 140);

  if (supplyType === 'FILAMENTO' && polymer) {
    const weightMatch = rawDesc.match(/\b(\d+(?:[.,]\d+)?\s*(?:kg|g))\b/i);
    const weight = weightMatch ? weightMatch[1].replace(/\s+/g, ' ') : '1 kg';
    const parts = [`Filamento ${polymer}`, colorLabel || '', weight, brand ? `(${brand})` : ''].filter(Boolean);
    cleanName = parts.join(' ').slice(0, 140);
  }

  const rawSku = String(item.sku || '').trim();
  const useRawSku = rawSku && !/^(doc|prov|item|ins|fil-nuevo)-?\d*$/i.test(rawSku);
  const polyCode = supplyType === 'FILAMENTO'
    ? buildPolymerSkuCode(polymer || 'PLA')
    : String(supplyType || 'INS').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 4);
  const colCode = normText(colorLabel || rawSku || 'STD').replace(/[^a-z0-9]/g, '').toUpperCase().slice(0, 5) || 'STD';
  const sku = useRawSku
    ? `${rawSku.replace(/[^a-zA-Z0-9-]+/g, '-').toUpperCase().slice(0, 26)}-${seqIndex}`
    : `${supplyType === 'FILAMENTO' ? 'FIL' : 'REP'}-${polyCode}-${colCode}-${Date.now().toString().slice(-3)}${seqIndex}`;

  const unitCost = Math.max(200, Math.round(Number(item.unitCostCrc || 9200)));
  const retailPrice = Math.ceil((unitCost * 1.45) / 100) * 100;

  return {
    sku: sku.slice(0, 40),
    name: cleanName,
    supply_type: supplyType,
    polymer,
    color_name: colorLabel,
    diameter_mm: supplyType === 'FILAMENTO' ? 1.75 : null,
    cost_crc: unitCost,
    price_crc: retailPrice,
  };
}

function buildNewSupplyDraft(item, seqIndex = 1) {
  const existing = item?.newSupplyDraft && typeof item.newSupplyDraft === 'object' ? item.newSupplyDraft : null;
  const spec = buildCleanSupplyFromInvoiceLine(item, seqIndex);
  const rawType = existing?.supplyType || spec.supply_type;
  const supplyType = ['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO'].includes(rawType)
    ? rawType
    : spec.supply_type;
  const polymer =
    supplyType === 'FILAMENTO'
      ? (FDM_POLYMERS.includes(existing?.polymer) ? existing.polymer : (spec.polymer || 'PLA'))
      : null;

  const usageScope =
    existing?.usageScope === 'VENTA_Y_TALLER' ? 'VENTA_Y_TALLER' : 'SOLO_TALLER';

  return {
    name: String(existing?.name || spec.name).trim().slice(0, 140),
    sku: String(existing?.sku || spec.sku).trim().slice(0, 40),
    supplyType,
    polymer,
    usageScope,
    colorName:
      existing?.colorName !== undefined
        ? (existing.colorName ? String(existing.colorName).trim().slice(0, 60) : '')
        : (spec.color_name || ''),
    priceCrc: Math.max(
      500,
      Math.round(Number(existing?.priceCrc || spec.price_crc || 9500))
    ),
    minStock: Math.max(0, Math.min(500, Math.round(Number(existing?.minStock ?? 3)))),
    imageUrl: existing?.imageUrl ? String(existing.imageUrl).trim().slice(0, 500) : null,
  };
}

function formatInvoice(row, aiUsage = null) {
  const rawItems = Array.isArray(row.extracted_items) ? row.extracted_items : [];
  const extractedItems = rawItems.map((it, idx) => ({
    ...it,
    newSupplyDraft:
      it.action === 'CREATE_SUPPLY'
        ? buildNewSupplyDraft(it, idx + 1)
        : it.newSupplyDraft || null,
  }));
  return {
    id: row.id,
    supplierName: row.supplier_name,
    supplierTaxId: row.supplier_tax_id,
    haciendaVerified: Boolean(row.hacienda_verified),
    invoiceNumber: row.invoice_number,
    invoiceDate: row.invoice_date,
    currency: row.currency,
    exchangeRateUsed: row.exchange_rate_used ? Number(row.exchange_rate_used) : null,
    subtotalCrc: Number(row.subtotal_crc),
    discountCrc: Number(row.discount_crc),
    taxCrc: Number(row.tax_crc),
    totalCrc: Number(row.total_crc),
    extractedItems,
    status: row.status,
    fileUrl: row.file_url,
    createdAt: row.created_at,
    aiUsage,
  };
}

async function listSupplierInvoices({ status = null } = {}) {
  const where = {};
  if (status && ['BORRADOR', 'VALIDADA', 'CONTABILIZADA', 'RECHAZADA'].includes(status)) {
    where.status = status;
  }
  const rows = await SupplierInvoice.findAll({
    where,
    order: [['created_at', 'DESC']],
    limit: 100,
  });
  const usageByInvoice = await getLatestAiUsageByEntity(AGENT_CODE, 'invoiceId', rows.map((r) => r.id));
  return rows.map((r) => formatInvoice(r, usageByInvoice.get(r.id)));
}

async function extractAndCreateInvoice({
  file = null,
  manual = null,
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const [rateInfo, supplies] = await Promise.all([
    haciendaService.getExchangeRate(),
    Supply.findAll({ where: { is_active: true } }),
  ]);

  let parsed = null;
  let extractionSource = 'manual';
  let filePath = null;
  let aiTokensIn = 0;
  let aiTokensOut = 0;
  let aiCostUsd = 0;
  let aiModel = null;
  let usageAvailable = true;

  if (file && file.buffer) {
    const ext = (file.originalname || '').split('.').pop()?.toLowerCase() || 'bin';
    let safeContentType = file.mimetype || 'application/octet-stream';
    if (ext === 'xml' || (file.mimetype || '').includes('xml')) {
      const xmlText = file.buffer.toString('utf8');
      if (
        !/<\s*(?:[a-zA-Z0-9_-]+:)?(?:FacturaElectronica|TiqueteElectronico|NotaCreditoElectronica|NotaDebitoElectronica|MensajeReceptor)\b/i.test(
          xmlText
        ) ||
        /<!ENTITY/i.test(xmlText) ||
        /<script\b/i.test(xmlText)
      ) {
        throw new AppError(
          'El archivo XML no corresponde a un comprobante electrónico válido de Hacienda CR',
          400,
          'INVALID_INVOICE_XML'
        );
      }
      safeContentType = 'application/xml';
      parsed = parseHaciendaXml(xmlText);
      extractionSource = 'hacienda-xml-v4.4';
    } else {
      const validated = validateImageBuffer(file.buffer, { allowPdf: true });
      safeContentType = validated.mime;
      let geminiResult = null;
      try {
        geminiResult = await extractInvoiceWithGemini({
          ...file,
          mimetype: validated.mime,
        });
      } catch {
        geminiResult = null;
      }

      if (geminiResult) {
        aiModel = geminiResult.modelName;
        aiTokensIn = geminiResult.tokensIn;
        aiTokensOut = geminiResult.tokensOut;
        aiCostUsd = geminiResult.costUsd;
        usageAvailable = geminiResult.usageAvailable;
      }
      if (geminiResult?.parsed) {
        parsed = geminiResult.parsed;
        extractionSource = `gemini:${geminiResult.modelName}`;
      } else {
        extractionSource = 'document-draft-elena';
        const fallbackTotal = Number(manual?.totalOrig || 0);
        const fallbackSubtotal =
          fallbackTotal > 0 ? Math.round(fallbackTotal / 1.13) : 0;
        parsed = {
          supplierName: manual?.supplierName || file.originalname.replace(/\.[^.]+$/, ''),
          supplierTaxId: manual?.supplierTaxId || '',
          invoiceNumber: manual?.invoiceNumber || `DOC-${Date.now().toString().slice(-5)}`,
          invoiceDate: manual?.invoiceDate || new Date().toISOString().slice(0, 10),
          currency: manual?.currency === 'USD' ? 'USD' : 'CRC',
          xmlRate: null,
          subtotalOrig: fallbackSubtotal,
          discountOrig: 0,
          taxOrig: fallbackTotal > 0 ? fallbackTotal - fallbackSubtotal : 0,
          totalOrig: fallbackTotal,
          lines: Array.isArray(manual?.lines) && manual.lines.length > 0
            ? manual.lines
            : [
                {
                  sku: 'FIL-NUEVO',
                  description: `Compra según ${file.originalname}`,
                  qty: 1,
                  unitPriceOrig: fallbackSubtotal,
                  lineTotalOrig: fallbackSubtotal,
                },
              ],
        };
      }
    }

    try {
      filePath = await storageService.uploadPrivateFile({
        folder: 'supplier-invoices',
        buffer: file.buffer,
        contentType: safeContentType,
        ext: ext === 'xml' ? 'xml' : safeContentType === 'application/pdf' ? 'pdf' : ext,
      });
    } catch {
      filePath = null;
    }
  } else if (manual) {
    const currency = manual.currency === 'USD' ? 'USD' : 'CRC';
    const lines = (manual.lines || []).map((l, idx) => ({
      sku: String(l.sku || `ITEM-${idx + 1}`).slice(0, 40),
      description: String(l.description || 'Insumo de taller').slice(0, 160),
      qty: Math.max(1, Math.round(Number(l.qty || 1))),
      unitPriceOrig: Number(l.unitPriceOrig || 0),
      lineTotalOrig: Number(l.qty || 1) * Number(l.unitPriceOrig || 0),
    }));
    const subtotalOrig = lines.reduce((a, b) => a + b.lineTotalOrig, 0);
    const discountOrig = Number(manual.discountOrig || 0);
    const taxOrig = Math.round(Math.max(0, subtotalOrig - discountOrig) * 0.13);
    parsed = {
      supplierName: String(manual.supplierName || 'Proveedor CR').trim(),
      supplierTaxId: String(manual.supplierTaxId || '').trim(),
      invoiceNumber: String(manual.invoiceNumber || `FAC-${Date.now().toString().slice(-5)}`),
      invoiceDate: manual.invoiceDate || new Date().toISOString().slice(0, 10),
      currency,
      xmlRate: null,
      subtotalOrig,
      discountOrig,
      taxOrig,
      totalOrig: subtotalOrig - discountOrig + taxOrig,
      lines,
    };
  } else {
    throw new AppError('Subí un XML, PDF, foto o ingresá los datos de la factura', 400, 'INVOICE_INPUT_REQUIRED');
  }

  let haciendaVerified = false;
  if (parsed.supplierTaxId && parsed.supplierTaxId.replace(/\D/g, '').length >= 9) {
    try {
      const lookup = await haciendaService.lookupTaxpayer(parsed.supplierTaxId.replace(/\D/g, ''));
      if (lookup?.name) {
        haciendaVerified = true;
      }
    } catch {
      haciendaVerified = false;
    }
  }

  const rateUsed = parsed.currency === 'USD' ? parsed.xmlRate || rateInfo.sellRate : 1;
  const toCrc = (v) => Math.round(Number(v || 0) * rateUsed);

  const enrichedItems = (parsed.lines || []).map((l, idx) => {
    const dest = suggestLineDestination(l, supplies);
    const unitCostCrc = toCrc(l.unitPriceOrig || (l.qty > 0 ? l.lineTotalOrig / l.qty : 0));
    return {
      index: idx,
      sku: l.sku,
      description: l.description,
      qty: l.qty,
      unitPriceOrig: l.unitPriceOrig,
      lineTotalOrig: l.lineTotalOrig,
      unitCostCrc,
      lineTotalCrc: toCrc(l.lineTotalOrig),
      action: dest.action,
      supplyId: dest.supplyId,
    };
  });

  const row = await SupplierInvoice.create({
    supplier_name: parsed.supplierName,
    supplier_tax_id: parsed.supplierTaxId || null,
    hacienda_verified: haciendaVerified,
    invoice_number: parsed.invoiceNumber || null,
    invoice_date: parsed.invoiceDate,
    currency: parsed.currency,
    exchange_rate_used: parsed.currency === 'USD' ? rateUsed : null,
    subtotal_crc: toCrc(parsed.subtotalOrig),
    discount_crc: toCrc(parsed.discountOrig),
    tax_crc: toCrc(parsed.taxOrig),
    total_crc: toCrc(parsed.totalOrig),
    extracted_items: enrichedItems,
    status: 'BORRADOR',
    file_url: filePath,
    created_by: actorId || null,
  });

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: aiModel || extractionSource,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: row.invoice_number || row.id,
    input_summary: `Lectura factura ${parsed.supplierName} (${parsed.currency})`,
    output_summary: `${enrichedItems.length} líneas · Total ₡${toCrc(parsed.totalOrig)}`,
    tokens_in: aiTokensIn,
    tokens_out: aiTokensOut,
    cost_usd: aiCostUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: { invoiceId: row.id, haciendaVerified, extractionSource, usageAvailable },
  };
  await AiAgentLog.create(usageLog);

  return formatInvoice(row, getLoggedAiUsage(usageLog));
}

async function confirmSupplierInvoice({ invoiceId, itemsMapping, actorId, actorRole, ip }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await SupplierInvoice.findByPk(invoiceId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) {
      throw new AppError('Factura de proveedor no encontrada', 404, 'INVOICE_NOT_FOUND');
    }
    if (inv.status !== 'BORRADOR') {
      throw new AppError('Esta factura ya fue contabilizada o descartada', 400, 'INVOICE_ALREADY_PROCESSED');
    }

    const items = Array.isArray(itemsMapping) && itemsMapping.length > 0
      ? itemsMapping
      : inv.extracted_items || [];

    let unitsAdded = 0;
    const updatedItems = [];

    for (const item of items) {
      const qty = Math.max(1, Math.round(Number(item.qty || 1)));
      const unitCostCrc = Math.max(0, Math.round(Number(item.unitCostCrc || 0)));
      const action = item.action || 'EXPENSE_ONLY';

      if (action === 'LINK_SUPPLY' && item.supplyId) {
        const supply = await Supply.findByPk(item.supplyId, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        if (supply) {
          const prevQty = Number(supply.stock_qty || 0);
          const prevCost = Number(supply.cost_crc || 0);
          const newQty = prevQty + qty;
          const avgCost =
            newQty > 0 && unitCostCrc > 0
              ? Math.round((prevQty * prevCost + qty * unitCostCrc) / newQty)
              : prevCost;

          await supply.update(
            { stock_qty: newQty, cost_crc: avgCost },
            { transaction }
          );
          await InventoryMovement.create(
            {
              supply_id: supply.id,
              movement_type: 'IN',
              reason_code: 'SUPPLIER_RESTOCK',
              qty_delta: qty,
              reference_type: 'SUPPLIER_INVOICE',
              reference_id: inv.id,
              actor_id: actorId,
              notes: `Factura ${inv.invoice_number || inv.id.slice(0, 8)} · ${inv.supplier_name}`,
            },
            { transaction }
          );
          unitsAdded += qty;
        }
      } else if (action === 'CREATE_SUPPLY') {
        const draft = buildNewSupplyDraft({ ...item, unitCostCrc }, updatedItems.length + 1);
        const existingBySku = await Supply.findOne({
          where: { sku: draft.sku },
          transaction,
        });
        const finalSku = existingBySku
          ? `${draft.sku.slice(0, 33)}-${Date.now().toString().slice(-4)}`
          : draft.sku;
        const createdSupply = await Supply.create(
          {
            sku: finalSku,
            name: draft.name,
            supply_type: draft.supplyType,
            polymer: draft.supplyType === 'FILAMENTO' ? (draft.polymer || 'PLA+') : null,
            color_name: draft.colorName || null,
            diameter_mm: draft.supplyType === 'FILAMENTO' ? 1.75 : null,
            cost_crc: unitCostCrc || 9200,
            price_crc: draft.priceCrc,
            stock_qty: qty,
            min_stock: draft.minStock ?? 3,
            image_url: draft.imageUrl || null,
            is_active: true,
            usage_scope: draft.usageScope === 'VENTA_Y_TALLER' ? 'VENTA_Y_TALLER' : 'SOLO_TALLER',
          },
          { transaction }
        );
        await InventoryMovement.create(
          {
            supply_id: createdSupply.id,
            movement_type: 'IN',
            reason_code: 'SUPPLIER_RESTOCK',
            qty_delta: qty,
            reference_type: 'SUPPLIER_INVOICE',
            reference_id: inv.id,
            actor_id: actorId,
            notes: `Alta desde factura ${inv.invoice_number || inv.id.slice(0, 8)}`,
          },
          { transaction }
        );
        unitsAdded += qty;
        item.supplyId = createdSupply.id;
        item.newSupplyDraft = { ...draft, sku: finalSku };
      }
      const lineTotalCrc = qty * unitCostCrc;
      updatedItems.push({
        ...item,
        description: String(item.description || 'Insumo de taller').trim().slice(0, 160),
        qty,
        unitCostCrc,
        lineTotalCrc,
      });
    }

    const recalcSubtotal = updatedItems.reduce(
      (sum, it) => sum + Number(it.lineTotalCrc || 0),
      0
    );
    const origSubtotal = Number(inv.subtotal_crc || 0);
    const linesChanged =
      updatedItems.length > 0 && Math.abs(recalcSubtotal - origSubtotal) > 1;
    const nextSubtotal = linesChanged ? recalcSubtotal : origSubtotal;
    const nextTax = linesChanged
      ? Math.round(Math.max(0, nextSubtotal - Number(inv.discount_crc || 0)) * 0.13)
      : Number(inv.tax_crc || 0);
    const nextTotal = linesChanged
      ? Math.max(0, nextSubtotal - Number(inv.discount_crc || 0)) + nextTax
      : Number(inv.total_crc || 0);

    await inv.update(
      {
        extracted_items: updatedItems,
        subtotal_crc: nextSubtotal,
        tax_crc: nextTax,
        total_crc: nextTotal,
        status: 'CONTABILIZADA',
      },
      { transaction }
    );

    await recordAudit({
      eventCode: 'SUPPLIER_INVOICE_CONFIRMED',
      entityType: 'supplier_invoices',
      entityId: inv.id,
      actorId,
      actorRole,
      ip,
      afterData: {
        supplierName: inv.supplier_name,
        totalCrc: Number(inv.total_crc),
        unitsAdded,
      },
      transaction,
    });

    return {
      invoice: formatInvoice(inv),
      unitsAdded,
    };
  });
}

async function discardSupplierInvoice({ invoiceId, actorId, actorRole, ip }) {
  const inv = await SupplierInvoice.findByPk(invoiceId);
  if (!inv) {
    throw new AppError('Factura de proveedor no encontrada', 404, 'INVOICE_NOT_FOUND');
  }
  if (inv.status !== 'BORRADOR') {
    throw new AppError(
      'Solo podés descartar facturas que todavía están en borrador',
      400,
      'INVOICE_NOT_DRAFT'
    );
  }
  await inv.update({ status: 'RECHAZADA' });
  await recordAudit({
    eventCode: 'SUPPLIER_INVOICE_DISCARDED',
    entityType: 'supplier_invoices',
    entityId: inv.id,
    actorId,
    actorRole,
    ip,
    afterData: { status: 'RECHAZADA' },
  });
  return formatInvoice(inv);
}

async function deleteSupplierRecords({
  supplierName,
  supplierTaxId = null,
  actorId,
  actorRole,
  ip,
}) {
  const cleanName = String(supplierName || '').trim();
  const cleanTaxId = supplierTaxId && supplierTaxId !== 'Sin cédula' ? String(supplierTaxId).trim() : '';
  if (!cleanName && !cleanTaxId) {
    throw new AppError('Indicá el proveedor que querés eliminar.', 400, 'SUPPLIER_NAME_REQUIRED');
  }

  const allRows = await SupplierInvoice.findAll({ limit: 500 });
  const targetKey = (cleanTaxId || cleanName).toLowerCase();
  const matched = allRows.filter((row) => {
    const rowTax = String(row.supplier_tax_id || '').trim().toLowerCase();
    const rowName = String(row.supplier_name || '').trim().toLowerCase();
    if (cleanTaxId && rowTax && rowTax === cleanTaxId.toLowerCase()) return true;
    return (rowTax || rowName) === targetKey || rowName === cleanName.toLowerCase();
  });

  if (matched.length === 0) {
    throw new AppError('No encontramos registros de ese proveedor.', 404, 'SUPPLIER_NOT_FOUND');
  }

  const accounted = matched.filter((r) => r.status === 'CONTABILIZADA' || r.status === 'VALIDADA');
  if (accounted.length > 0) {
    throw new AppError(
      `No se puede eliminar "${cleanName || cleanTaxId}" porque ya tiene ${accounted.length} factura(s) contabilizada(s) en el historial de inventario.`,
      409,
      'SUPPLIER_HAS_ACCOUNTED_INVOICES'
    );
  }

  const filesToRemove = matched.map((r) => r.file_url).filter(Boolean);
  await SupplierInvoice.destroy({
    where: { id: { [Op.in]: matched.map((r) => r.id) } },
  });
  await Promise.all(filesToRemove.map((f) => storageService.removePrivateFileQuietly(f)));

  await recordAudit({
    eventCode: 'SUPPLIER_RECORDS_DELETED',
    entityType: 'supplier_invoices',
    entityId: matched[0].id,
    actorId,
    actorRole,
    ip,
    afterData: {
      supplierName: cleanName || cleanTaxId,
      deletedCount: matched.length,
    },
  });

  return { deletedCount: matched.length, supplierName: cleanName || cleanTaxId };
}

async function getSupplierInvoiceFile(invoiceId) {
  const inv = await SupplierInvoice.findByPk(invoiceId);
  if (!inv || !inv.file_url) {
    throw new AppError(
      'Esta factura no tiene archivo original adjunto',
      404,
      'INVOICE_FILE_NOT_FOUND'
    );
  }
  const buffer = await storageService.readPrivateFile(inv.file_url);
  const ext = String(inv.file_url).split('.').pop().toLowerCase();
  const mimeMap = {
    pdf: 'application/pdf',
    xml: 'application/xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  };
  return {
    buffer,
    mimeType: mimeMap[ext] || 'application/octet-stream',
    filename: `factura-${inv.invoice_number || inv.id.slice(0, 8)}.${ext || 'pdf'}`,
  };
}

async function saveSupplierInvoiceDraft({
  invoiceId,
  itemsMapping,
  supplierName,
  supplierTaxId,
  actorId,
  actorRole,
  ip,
}) {
  const inv = await SupplierInvoice.findByPk(invoiceId);
  if (!inv) {
    throw new AppError('Factura de proveedor no encontrada', 404, 'INVOICE_NOT_FOUND');
  }
  if (inv.status !== 'BORRADOR') {
    throw new AppError(
      'Solo podés editar líneas en facturas que sigan en borrador',
      400,
      'INVOICE_NOT_DRAFT'
    );
  }

  const prevItems = Array.isArray(inv.extracted_items) ? inv.extracted_items : [];
  const nextItems = Array.isArray(itemsMapping) && itemsMapping.length > 0
    ? itemsMapping.map((item, idx) => {
        const base = prevItems[idx] || {};
        const qty = Math.max(1, Math.round(Number(item.qty ?? base.qty ?? 1)));
        const unitCostCrc = Math.max(0, Math.round(Number(item.unitCostCrc ?? base.unitCostCrc ?? 0)));
        const action = ['LINK_SUPPLY', 'CREATE_SUPPLY', 'EXPENSE_ONLY'].includes(item.action)
          ? item.action
          : (base.action || 'CREATE_SUPPLY');
        const nextRow = {
          ...base,
          index: idx,
          sku: String(item.sku ?? base.sku ?? `ITEM-${idx + 1}`).trim().slice(0, 40),
          description: String(item.description ?? base.description ?? 'Insumo de taller').trim().slice(0, 160),
          qty,
          unitCostCrc,
          lineTotalCrc: qty * unitCostCrc,
          action,
          supplyId: action === 'LINK_SUPPLY' ? (item.supplyId || null) : null,
          newSupplyDraft:
            action === 'CREATE_SUPPLY'
              ? buildNewSupplyDraft({ ...base, ...item, qty, unitCostCrc }, idx + 1)
              : null,
        };
        return nextRow;
      })
    : prevItems;

  const patch = { extracted_items: nextItems };
  if (supplierName && String(supplierName).trim().length >= 2) {
    patch.supplier_name = String(supplierName).trim().slice(0, 140);
  }
  if (supplierTaxId !== undefined) {
    patch.supplier_tax_id = supplierTaxId ? String(supplierTaxId).trim().slice(0, 30) : null;
  }

  await inv.update(patch);

  await recordAudit({
    eventCode: 'SUPPLIER_INVOICE_DRAFT_UPDATED',
    entityType: 'supplier_invoices',
    entityId: inv.id,
    actorId,
    actorRole,
    ip,
    afterData: {
      linesCount: nextItems.length,
      supplierName: inv.supplier_name,
    },
  });

  const usageMap = await getLatestAiUsageByEntity(AGENT_CODE, 'invoiceId', [inv.id]);
  return formatInvoice(inv, usageMap.get(inv.id));
}

async function assistSupplierInvoiceWithElena({
  invoiceId,
  instruction = '',
  currentItems = [],
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const inv = await SupplierInvoice.findByPk(invoiceId);
  if (!inv) {
    throw new AppError('Factura de proveedor no encontrada', 404, 'INVOICE_NOT_FOUND');
  }
  if (inv.status !== 'BORRADOR') {
    throw new AppError(
      'Esta factura ya fue contabilizada o descartada y no admite cambios.',
      400,
      'INVOICE_NOT_DRAFT'
    );
  }

  const supplies = await Supply.findAll({
    where: { is_active: true },
    order: [['name', 'ASC']],
  });
  const supplyById = new Map(supplies.map((s) => [s.id, s]));

  const workingItems = (Array.isArray(currentItems) && currentItems.length > 0
    ? currentItems
    : Array.isArray(inv.extracted_items)
    ? inv.extracted_items
    : []
  ).map((it, idx) => {
    const qty = Math.max(1, Math.round(Number(it.qty || 1)));
    const unitCostCrc = Math.max(0, Math.round(Number(it.unitCostCrc || 0)));
    return {
      ...it,
      index: idx,
      sku: String(it.sku || `ITEM-${idx + 1}`).slice(0, 40),
      description: String(it.description || 'Insumo').slice(0, 160),
      qty,
      unitCostCrc,
      lineTotalCrc: qty * unitCostCrc,
      action: it.action || 'CREATE_SUPPLY',
      supplyId: it.action === 'LINK_SUPPLY' ? (it.supplyId || null) : null,
      newSupplyDraft:
        (it.action || 'CREATE_SUPPLY') === 'CREATE_SUPPLY'
          ? buildNewSupplyDraft(it, idx + 1)
          : it.newSupplyDraft || null,
    };
  });

  const cleanInst = String(instruction || '').trim();
  const normInst = normText(cleanInst);

  // Paso base determinístico: re-evaluación inteligente por color, polímero, SKU y gastos
  let nextItems = workingItems.map((it) => ({ ...it }));
  const wantsCleanNames = /\b(limpia|resumi|acorta|nombres?\s+limpios?|formatea)\b/.test(normInst);
  const wantsAllCreate = /\b(tod[oa]s?\s+(?:como\s+)?nuev[oa]s?|crear?\s+tod[oa]s?\s+como\s+insumo)\b/.test(normInst);
  const wantsAllExpense = /\b(tod[oa]s?\s+(?:como\s+)?gasto|marcar?\s+tod[oa]\s+como\s+gasto)\b/.test(normInst);
  const isDefaultAuditOrRelink =
    !cleanInst ||
    /\b(revisa|corregi|corrige|vincul|color|auto|audita|arregla|verifica|empareja)\b/.test(normInst);

  if (wantsAllCreate) {
    nextItems = nextItems.map((it) => {
      const specs = detectLineSpecs(`${it.sku} ${it.description}`);
      if (specs.isExpense) return { ...it, action: 'EXPENSE_ONLY', supplyId: null };
      return { ...it, action: 'CREATE_SUPPLY', supplyId: null };
    });
  } else if (wantsAllExpense) {
    nextItems = nextItems.map((it) => ({ ...it, action: 'EXPENSE_ONLY', supplyId: null }));
  } else if (isDefaultAuditOrRelink) {
    nextItems = nextItems.map((it, idx) => {
      const dest = suggestLineDestination(it, supplies);
      const cleaned = wantsCleanNames
        ? buildCleanSupplyFromInvoiceLine(it, idx + 1).name
        : it.description;
      return {
        ...it,
        description: cleaned,
        action: dest.action,
        supplyId: dest.supplyId,
      };
    });
  }

  if (wantsCleanNames && !isDefaultAuditOrRelink) {
    nextItems = nextItems.map((it, idx) => ({
      ...it,
      description: buildCleanSupplyFromInvoiceLine(it, idx + 1).name,
    }));
  }

  // Soporte LLM (DeepSeek primario con respaldo Gemini) para razonar y auditar la factura con tokens reales
  let providerModel = 'deterministic-elena-invoice-assistant';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;
  let usedLlm = false;
  let llmReply = '';

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);

  const canCallLlm = aiActive && budgetOk && (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));
  if (canCallLlm) {
    const prompt = [
      'Sos Elena (AG-04), especialista contable y de bodega de Vértice CR (Costa Rica).',
      'Revisá las líneas de esta factura de proveedor y aplicá la instrucción del operador.',
      'Reglas críticas de inventario:',
      '1. NUNCA vinculés un filamento de un color (ej. Rosado, Blanco, Pure Gold, Luxury Gold) a un insumo de otro color (ej. Negro Mate).',
      '2. NUNCA vinculés un repuesto de marca/material distinto (ej. Hotend Snapmaker U1 de Acero Inoxidable/Templado) a un kit genérico de Latón.',
      '3. Tornillos, insertos M3 e imanes de neodimio son repuestos/insumos nuevos (CREATE_SUPPLY), nunca filamento.',
      '4. Si una línea es envío, flete, transporte o comisión, usá "EXPENSE_ONLY" con supplyId null.',
      '5. Por defecto, los insumos nuevos de factura (CREATE_SUPPLY) llevan usageScope "SOLO_TALLER" (uso interno para imprimir, ocultos en la tienda pública). Solo usá "VENTA_Y_TALLER" si el operador pide venderlos en la tienda.',
      `Factura: Proveedor "${inv.supplier_name}", Número "${inv.invoice_number || 'S/N'}", Moneda ${inv.currency}, Subtotal ₡${Number(inv.subtotal_crc)}, Descuento ₡${Number(inv.discount_crc || 0)}, IVA ₡${Number(inv.tax_crc)}, Total ₡${Number(inv.total_crc)}.`,
      `Líneas actuales (pre-evaluadas): ${JSON.stringify(
        nextItems.map((it) => ({
          index: it.index,
          sku: it.sku,
          description: it.description,
          qty: it.qty,
          unitCostCrc: it.unitCostCrc,
          action: it.action,
          supplyId: it.supplyId,
        }))
      )}`,
      `Insumos activos en bodega: ${JSON.stringify(
        supplies.slice(0, 40).map((s) => ({
          id: s.id,
          name: s.name,
          type: s.supply_type,
          polymer: s.polymer,
          color: s.color_name,
          costCrc: Number(s.cost_crc || 0),
        }))
      )}`,
      `Instrucción del operador: "${cleanInst || 'Auditá los vínculos por polímero, color y modelo, y verificá que los montos cuadren.'}"`,
      'Devolvé EXCLUSIVAMENTE JSON válido:',
      '{"reply":"Explicación clara en español costarricense (sin emojis) de lo revisado y corregido.","updates":[{"index":0,"description":"opcional","qty":1,"unitCostCrc":9072,"action":"LINK_SUPPLY|CREATE_SUPPLY|EXPENSE_ONLY","supplyId":"uuid-o-null","usageScope":"SOLO_TALLER|VENTA_Y_TALLER"}]}',
    ].join('\n');

    let parsedObj = null;

    if (env.deepseekApiKey) {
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
              temperature: 0.15,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: 'Sos Elena (AG-04). Respondé únicamente JSON válido.' },
                { role: 'user', content: prompt },
              ],
            }),
          },
          ELENA_TIMEOUT_MS
        );
        if (dsRes.ok) {
          const data = await dsRes.json();
          ({ tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data));
          providerModel = data.model || env.deepseekModel;
          costUsd = (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000;
          const raw = String(data?.choices?.[0]?.message?.content || '').trim();
          parsedObj = tryParseJsonBlock(raw);
        }
      } catch {
        // Respaldo con Gemini abajo.
      }
    }

    if (!parsedObj && env.geminiApiKey) {
      try {
        const modelName = env.geminiModel;
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
        const gRes = await safeExternalFetch(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.15 },
            }),
          },
          ELENA_TIMEOUT_MS
        );
        if (gRes.ok) {
          const data = await gRes.json();
          ({ tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data));
          providerModel = data.modelVersion || modelName;
          costUsd = (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000;
          const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
          parsedObj = tryParseJsonBlock(raw);
        }
      } catch {
        // Conserva el resultado determinístico.
      }
    }

    if (parsedObj && typeof parsedObj === 'object') {
      if (typeof parsedObj.reply === 'string' && parsedObj.reply.trim().length >= 6) {
        llmReply = parsedObj.reply.trim().slice(0, 700);
      }
      if (Array.isArray(parsedObj.updates)) {
        for (const u of parsedObj.updates) {
          const idx = Number(u?.index);
          if (!Number.isInteger(idx) || idx < 0 || idx >= nextItems.length) continue;
          const target = { ...nextItems[idx] };
          if (typeof u.description === 'string' && u.description.trim().length >= 2) {
            target.description = u.description.trim().slice(0, 160);
          }
          if (u.qty !== undefined && Number.isFinite(Number(u.qty))) {
            target.qty = Math.max(1, Math.round(Number(u.qty)));
          }
          if (u.unitCostCrc !== undefined && Number.isFinite(Number(u.unitCostCrc))) {
            target.unitCostCrc = Math.max(0, Math.round(Number(u.unitCostCrc)));
          }
          if (['LINK_SUPPLY', 'CREATE_SUPPLY', 'EXPENSE_ONLY'].includes(u.action)) {
            if (u.action === 'LINK_SUPPLY' && u.supplyId && supplyById.has(u.supplyId)) {
              const chosenSupply = supplyById.get(u.supplyId);
              const lineSpecs = detectLineSpecs(`${target.sku} ${target.description}`);
              const supFull = `${chosenSupply.name || ''} ${chosenSupply.color_name || ''} ${chosenSupply.sku || ''}`;
              const supColor = detectColorGroup(supFull);
              const lineQuals = extractHardwareQualifiers(`${target.sku} ${target.description}`);
              const supQuals = extractHardwareQualifiers(supFull);
              let qualMismatch = false;
              for (const q of lineQuals) {
                if (!supQuals.has(q)) {
                  qualMismatch = true;
                  break;
                }
              }
              if (
                (lineSpecs.color && (!supColor || lineSpecs.color.key !== supColor.key)) ||
                (lineSpecs.supplyType !== 'FILAMENTO' && qualMismatch)
              ) {
                target.action = 'CREATE_SUPPLY';
                target.supplyId = null;
              } else {
                target.action = 'LINK_SUPPLY';
                target.supplyId = u.supplyId;
              }
            } else if (u.action === 'EXPENSE_ONLY') {
              target.action = 'EXPENSE_ONLY';
              target.supplyId = null;
            } else {
              target.action = 'CREATE_SUPPLY';
              target.supplyId = null;
            }
          }
          if (u.usageScope === 'SOLO_TALLER' || u.usageScope === 'VENTA_Y_TALLER') {
            target.newSupplyDraft = {
              ...(target.newSupplyDraft || buildNewSupplyDraft(target, idx + 1)),
              usageScope: u.usageScope,
            };
          }
          target.lineTotalCrc = target.qty * target.unitCostCrc;
          nextItems[idx] = target;
        }
      }
      usedLlm = true;
    }
  }

  nextItems = nextItems.map((it, idx) => ({
    ...it,
    newSupplyDraft:
      it.action === 'CREATE_SUPPLY'
        ? buildNewSupplyDraft(
            {
              ...it,
              newSupplyDraft: wantsCleanNames ? undefined : it.newSupplyDraft,
            },
            idx + 1
          )
        : null,
  }));

  const changedIndices = [];
  const appliedChanges = [];
  nextItems.forEach((item, idx) => {
    const prev = workingItems[idx];
    const changed =
      prev.action !== item.action ||
      (prev.supplyId || null) !== (item.supplyId || null) ||
      prev.qty !== item.qty ||
      prev.unitCostCrc !== item.unitCostCrc ||
      prev.description !== item.description;
    if (changed) {
      changedIndices.push(idx);
      const destLabel =
        item.action === 'LINK_SUPPLY' && item.supplyId && supplyById.has(item.supplyId)
          ? `Vincular a ${supplyById.get(item.supplyId).name}`
          : item.action === 'CREATE_SUPPLY'
          ? 'Crear nuevo insumo'
          : 'Solo gasto de taller';
      appliedChanges.push({
        index: idx,
        label: `Línea ${idx + 1}`,
        value: destLabel,
      });
    }
  });

  const linesSumCrc = nextItems.reduce((acc, it) => acc + it.qty * it.unitCostCrc, 0);
  const origSubtotal = Number(inv.subtotal_crc || 0);
  const diffCrc = Math.abs(linesSumCrc - origSubtotal);
  const warnings = [];
  if (diffCrc > Math.max(150, origSubtotal * 0.02)) {
    warnings.push(
      `La suma de las líneas (₡${linesSumCrc.toLocaleString('es-CR')}) difiere del subtotal original (₡${origSubtotal.toLocaleString('es-CR')}). Revisá si falta una línea de envío o descuento.`
    );
  }
  if (!inv.supplier_tax_id) {
    warnings.push('La factura no incluye cédula jurídica de Hacienda CR (opcional en compras internacionales o recibos comerciales).');
  }

  const linkedCount = nextItems.filter((i) => i.action === 'LINK_SUPPLY').length;
  const createCount = nextItems.filter((i) => i.action === 'CREATE_SUPPLY').length;
  const expenseCount = nextItems.filter((i) => i.action === 'EXPENSE_ONLY').length;
  const totalUnits = nextItems
    .filter((i) => i.action === 'LINK_SUPPLY' || i.action === 'CREATE_SUPPLY')
    .reduce((acc, i) => acc + i.qty, 0);

  const reply =
    llmReply ||
    `Revisé las ${nextItems.length} línea(s) de **${inv.supplier_name}** (${changedIndices.length} corregida(s)): **${linkedCount}** vinculada(s) a insumos existentes con el mismo polímero y color, **${createCount}** marcada(s) para crear insumo nuevo en bodega y **${expenseCount}** como gasto de taller (**+${totalUnits} uds.** listas para ingresar).${
      warnings.length > 0 ? ` Nota: ${warnings[0]}` : ' Los subtotales cuadran con la factura.'
    }`;

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: inv.invoice_number || inv.id,
    input_summary: (cleanInst || `Auditoría y corrección de vínculos (${inv.supplier_name})`).slice(0, 180),
    output_summary: reply.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      invoiceId: inv.id,
      usedLlm,
      usageAvailable,
      changedLinesCount: changedIndices.length,
    },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Elena · Copiloto de Facturas y Bodega',
    usedLlm,
    reply,
    items: nextItems,
    changedIndices,
    appliedChanges,
    warnings,
    summary: {
      linkedCount,
      createCount,
      expenseCount,
      totalUnits,
      linesSumCrc,
    },
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

module.exports = {
  parseHaciendaXml,
  suggestLineDestination,
  buildCleanSupplyFromInvoiceLine,
  buildNewSupplyDraft,
  listSupplierInvoices,
  extractAndCreateInvoice,
  saveSupplierInvoiceDraft,
  assistSupplierInvoiceWithElena,
  confirmSupplierInvoice,
  discardSupplierInvoice,
  deleteSupplierRecords,
  getSupplierInvoiceFile,
};
