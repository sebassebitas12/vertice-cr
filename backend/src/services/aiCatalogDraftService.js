const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');
const env = require('../config/env');
const { AiAgentLog } = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { validateImageBuffer } = require('../utils/fileValidator');
const { getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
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

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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
  const isInstructionEdit = Boolean(instruction && Object.keys(currentForm || {}).length > 0 && (currentForm.name || '').trim().length >= 2);
  const patch = {};

  if (!isInstructionEdit) {
    const cleanName = String(name || currentForm?.name || 'Pieza 3D personalizada').trim();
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

  // Direct field overrides from instruction
  if (instruction) {
    const nInst = normalizeText(instruction);
    if (/\bpla\+|pla\s+plus\b/.test(nInst)) patch.defaultPolymer = 'PLA+';
    else if (/\bpetg\b/.test(nInst)) patch.defaultPolymer = 'PETG';
    else if (/\basa\b|exterior|sol\s+directo/.test(nInst)) patch.defaultPolymer = 'ASA';
    else if (/\babs\b/.test(nInst)) patch.defaultPolymer = 'ABS';
    else if (/\btpu\b|flexible/.test(nInst)) patch.defaultPolymer = 'TPU';

    const priceMatch = nInst.match(/(?:precio(?:\s+de\s+venta)?|dejalo\s+en|ponelo\s+en|subile\s+el\s+precio\s+a|bajale\s+el\s+precio\s+a)\s*(?:a|en|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (priceMatch) {
      const p = Math.ceil(Number(priceMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')) / 100) * 100;
      if (Number.isFinite(p) && p >= 1000 && p <= 2000000) patch.basePriceCrc = p;
    }

    const costMatch = nInst.match(/costo\s*(?:de\s+produccion|unitario|a|en|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (costMatch) {
      const c = Math.round(Number(costMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
      if (Number.isFinite(c) && c >= 500 && c <= 500000) patch.unitCostCrc = c;
    }

    const hoursMatch = nInst.match(/(?:horas?\s*(?:estimadas?|a|en|:)?\s*)(\d+(?:[.,]\d+)?)\b|\b(\d+(?:[.,]\d+)?)\s*(?:horas?|hrs?|h)\b/);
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
      ? 'Actualicé la ficha del producto directamente en el formulario. Revisá los valores antes de guardar.'
      : 'Indicame qué campo querés ajustar (nombre, categoría, material, descripción, horas, costo o precio).',
    patch,
  };
}

const FIELD_LABELS = {
  name: 'Nombre',
  sku: 'SKU',
  category: 'Categoría',
  defaultPolymer: 'Polímero',
  description: 'Descripción',
  estHours: 'Horas est.',
  unitCostCrc: 'Costo (₡)',
  basePriceCrc: 'Precio venta (₡)',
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

async function generateOrPatchCatalogProduct({
  name = '',
  notes = '',
  instruction = '',
  imageUrl = '',
  imageBase64 = '',
  imageMimeType = '',
  currentForm = {},
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const visionImage = await resolveVisionImage({ imageUrl, imageBase64, imageMimeType });

  if (!visionImage && !String(name || '').trim() && !String(instruction || '').trim() && !String(currentForm?.name || '').trim()) {
    throw new AppError('Subí una foto del producto o escribí un nombre/instrucción para que la IA prepare la ficha.', 400, 'CATALOG_AI_INPUT_REQUIRED');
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

      const isEditMode = Boolean(instruction && (currentForm?.name || '').trim().length >= 2 && !visionImage);
      const prompt = [
        'Sos el asistente de catálogo de Vértice CR (taller de impresión 3D en Desamparados, San José, Costa Rica).',
        visionImage
          ? 'Observá cuidadosamente la foto adjunta de la pieza impresa en 3D y prepará TODA la ficha comercial del producto (nombre atractivo y preciso, SKU, descripción clara, categoría exacta, polímero adecuado, horas realistas, costo real y precio de venta en colones de Costa Rica).'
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
      if (visionImage) {
        parts.push({
          inlineData: {
            mimeType: visionImage.mimeType,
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
              temperature: 0.25,
              responseMimeType: 'application/json',
            },
          }),
        },
        PROVIDER_TIMEOUT_MS
      );

      if (aiRes.ok) {
        const data = await aiRes.json();
        const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
        const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
        const parsed = tryParseJson(raw);
        const checked = llmOutputSchema.safeParse(parsed);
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
    label: FIELD_LABELS[field] || field,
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
    agent_code: 'CATALOG-DRAFT',
    provider_model: usageLog.provider_model,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    input_summary: `${usedVision ? '[Visión] ' : ''}${(instruction || name || 'Foto de producto').slice(0, 120)}`,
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

module.exports = {
  generateOrPatchCatalogProduct,
  buildDeterministicCatalogPatch,
  sanitizeProductPatch,
};
