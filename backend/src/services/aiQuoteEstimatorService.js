const { Op } = require('sequelize');
const { z } = require('zod');
const env = require('../config/env');
const {
  AiAgentLog,
  QuoteRequest,
  RequestAttachment,
  Supply,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const { calculateQuoteTotals, resolveQuoteRates } = require('./quoteFormula');
const {
  FDM_POLYMERS,
  normalizePolymer,
  getPolymerPrintSpeedGramsPerHour,
} = require('../constants/polymers');

const AGENT_CODE = 'AG-03';
const PROVIDER_TIMEOUT_MS = 18000;
const ALLOWED_POLYMERS = FDM_POLYMERS;

const estimatorOutputSchema = z.object({
  suggestedPolymer: z.enum(FDM_POLYMERS),
  weightGrams: z.coerce.number().min(3).max(3000),
  printHours: z.coerce.number().min(0.1).max(96),
  wastePct: z.coerce.number().min(0).max(100).default(10),
  cadFixedCrc: z.coerce.number().min(0).max(50000).default(0),
  marginPct: z.coerce.number().min(0).max(500).default(35),
  validityDays: z.coerce.number().int().min(1).max(30).default(7),
  rationale: z.string().trim().min(10).max(420),
  clientNoteDraft: z.string().trim().max(400).default(''),
});

const quoteFormPatchSchema = z.object({
  polymer: z.enum(FDM_POLYMERS).optional(),
  supplyId: z.string().uuid().nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(99).optional(),
  weightGrams: z.coerce.number().min(1).max(5000).optional(),
  printHours: z.coerce.number().min(0.1).max(200).optional(),
  wastePct: z.coerce.number().min(0).max(100).optional(),
  cadFixedCrc: z.coerce.number().min(0).max(500000).optional(),
  marginPct: z.coerce.number().min(0).max(500).optional(),
  validityDays: z.coerce.number().int().min(1).max(30).optional(),
  manualTotalCrc: z.union([z.null(), z.coerce.number().min(500).max(50000000)]).optional(),
  clientNote: z.string().max(1000).optional(),
});

const chatPatchOutputSchema = z.object({
  reply: z.string().trim().min(2).max(900),
  patch: quoteFormPatchSchema.default({}),
});

const CHAT_PATCH_SYSTEM_PROMPT = `Sos Tomás (AG-03), asistente técnico y editor directo del formulario de cotizaciones FDM de Vértice CR (Desamparados, San José, Costa Rica).
Podés analizar la pieza y REEMPLAZAR directamente cualquiera de los campos del formulario JSON de cálculo de producción cuando el operador lo pida.

Campos editables del objeto "patch" (incluí SOLO los campos que deben cambiar):
- "polymer": "PLA" | "PLA+" | "PLA Silk" | "PLA Matte" | "PLA-CF" | "PLA High Speed" | "PLA Especial" | "PETG" | "PETG-CF" | "ABS" | "ASA" | "TPU" | "PA-CF"
- "supplyId": UUID exacto de la lista availableSupplies que coincida con el polímero (o null para dejar sin bobina). Nunca inventes UUIDs.
- "quantity": entero entre 1 y 99
- "weightGrams": peso unitario en gramos (1 a 5000)
- "printHours": horas máquina por unidad (0.1 a 200, hasta 1 decimal)
- "wastePct": porcentaje de merma (0 a 100)
- "cadFixedCrc": costo fijo de diseño CAD en colones por lote (0 a 500000; 0 si trae STL/3MF o si piden quitarlo)
- "marginPct": margen de ganancia en porcentaje (0 a 500)
- "validityDays": vigencia en días (1 a 30)
- "manualTotalCrc": monto final manual en colones (500 a 50000000) o null para volver al cálculo automático por fórmula
- "clientNote": nota clara en español de Costa Rica para el cliente (máx. 1000 caracteres)

Reglas obligatorias:
1. Usá español costarricense profesional (voseo natural), sin jerga vulgar ni emojis.
2. Usá SIEMPRE las medidas reales del modelo 3D (modelMetrics o parsedMeta) si están disponibles. Nunca inflés precios ni inventés gramos:
   - Referencias reales FDM en impresora moderna (25-35 g/h en PLA/PLA+):
     * Llavero / adorno plano 5-7 cm: 8 a 18 g · 0.3 a 0.7 h.
     * Figura / maceta mediana 10-12 cm: 35 a 75 g · 1.2 a 2.5 h.
     * Soporte grande / pieza técnica 15-20 cm: 80 a 180 g · 2.5 a 5.5 h.
   - Regla estricta de CAD (cadFixedCrc) en Costa Rica:
     * Si el cliente YA subió archivo .STL/.3MF sin cambios -> cadFixedCrc = 0.
     * Si el cliente YA subió .STL/.3MF y solo pide agregar un nombre/texto o escalar en el slicer -> cadFixedCrc = 0 a 1500 colones MÁXIMO (jamás 4500 ni 9000).
     * Solo si hay que modelar desde cero a partir de fotos/texto -> 3000 a 5500 colones por lote.
3. Si el operador pide recalcular o estimar la pieza completa, calculá peso, horas, polímero, bobina estándar de bodega, CAD y nota realistas según las medidas/adjuntos/descripción y devolvelos todos en "patch".
4. Si el operador pide cambiar uno o varios campos (por ejemplo "pasalo a PETG negro, 3 unidades, 40% margen, quitale el CAD y poné nota..."), aplicá EXACTAMENTE esos cambios en "patch".
5. Si el operador solo hace una pregunta sin pedir modificar el formulario, devolvé "patch": {}.
6. Si el operador pide fijar un precio manual, poné ese número en "manualTotalCrc". Si pide volver a automático, poné "manualTotalCrc": null.
7. Devolvé EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta (sin markdown):
{
  "reply": "Resumen claro y breve de los cambios aplicados al formulario (o tu respuesta técnica).",
  "patch": { ...solo campos a actualizar... }
}`;

const SYSTEM_PROMPT = `Sos Tomás (AG-03), calculador de cotizaciones FDM del taller Vértice CR (Desamparados, San José, Costa Rica).
Tu tarea es sugerir parámetros técnicos REALISTAS de impresión 3D (impresora FDM moderna 25-35 g/h, relleno estándar 15 % + 2 paredes) para que el operador humano los revise antes de cotizar.
Reglas obligatorias:
1. Usá español profesional, claro y directo (sin jerga coloquial como "diay", "mae", "compa", dichos populares, emojis ni jerga de software).
2. Elegí el polímero técnico correcto:
   - PETG / PETG-CF: mecanismos, tapas a presión, piezas con calor hasta 78 °C, humedad, soportes con peso o rigidez con fibra de carbono.
   - ASA: exterior, sol directo, carro, moto o bicicleta en Costa Rica.
   - ABS: calor industrial (>80 °C) en interior.
   - TPU: piezas flexibles, empaques, fundas o topes.
   - PA-CF: repuestos de ingeniería, engranajes o carga mecánica pesada.
   - Familia PLA: PLA (prototipo/económico), PLA+ (uso diario resistente), PLA Silk (brillo sedoso/regalos), PLA Matte (opaco/disimula capas), PLA-CF (rígido fibra de carbono), PLA High Speed (alto flujo), PLA Especial (glow/madera/mármol).
3. Respetá estrictamente la geometría real del modelo 3D y la estimación física de referencia:
   - Adorno/llavero/placa plana (5-7 cm, < 18 mm espesor): 8-18 g y 0.3-0.7 h.
   - Figura/maceta mediana (10-12 cm): 35-75 g y 1.2-2.5 h.
   - Pieza grande (15-20 cm): 80-180 g y 2.5-5.5 h.
4. Regla estricta de CAD (cadFixedCrc) para no sobre-cotizar al cliente:
   - Si hay archivo 3D (.STL o .3MF) listo para imprimir -> cadFixedCrc = 0.
   - Si hay archivo 3D (.STL o .3MF) y solo piden poner un nombre/texto o escalar -> cadFixedCrc entre 0 y 1500 colones MÁXIMO (toma 2 minutos en el laminador).
   - Solo si NO hay archivo 3D (solo fotos o texto) -> sugerí entre 3000 y 5500 colones de CAD por lote.
5. Devolvé EXCLUSIVAMENTE un JSON válido sin markdown:
{
  "suggestedPolymer": "PLA | PLA+ | PLA Silk | PLA Matte | PLA-CF | PLA High Speed | PLA Especial | PETG | PETG-CF | ASA | ABS | TPU | PA-CF",
  "weightGrams": 16,
  "printHours": 0.6,
  "wastePct": 10,
  "cadFixedCrc": 0,
  "marginPct": 35,
  "validityDays": 7,
  "rationale": "Explicación técnica corta de por qué sugerís ese polímero, peso, horas y CAD.",
  "clientNoteDraft": "Nota breve y clara para el cliente en Mis pedidos (sin prometer fechas imposibles)."
}`;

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

async function isMonthlyBudgetAvailable() {
  const startOfMonth = new Date();
  startOfMonth.setUTCDate(1);
  startOfMonth.setUTCHours(0, 0, 0, 0);
  const spent = await AiAgentLog.sum('cost_usd', {
    where: { created_at: { [Op.gte]: startOfMonth }, status: 'OK' },
  });
  const cap = Number.isFinite(env.aiAdvisorMonthlyBudgetUsd) ? env.aiAdvisorMonthlyBudgetUsd : 15;
  return Number(spent || 0) < cap;
}

function pickPolymerDeterministic(description, desiredPolymer) {
  const normDesired = normalizePolymer(desiredPolymer, null);
  if (normDesired && ALLOWED_POLYMERS.includes(normDesired)) {
    return normDesired;
  }
  const lower = normalizeText(description);
  if (/nylon|\bpa-?cf\b|engranaje\s+industrial|carga\s+pesada/.test(lower)) return 'PA-CF';
  if (/petg-?cf|petg.*carbon/.test(lower)) return 'PETG-CF';
  if (/sol|carro|auto|moto|bici|exterior|porton|patio|jardin/.test(lower)) return 'ASA';
  if (/flexible|goma|hule|tope|funda|empaque|amortiguador/.test(lower)) return 'TPU';
  if (/motor|cautin|soldadura|horno|alta temperatura/.test(lower)) return 'ABS';
  if (/pla-?cf|fibra\s+de\s+carbono/.test(lower)) return 'PLA-CF';
  if (/silk|seda|sedos|metaliz|trofeo/.test(lower)) return 'PLA Silk';
  if (/\bmatte\b|\bmate\b/.test(lower) && /\bpla\b|maceta|decoracion|escritorio/.test(lower)) return 'PLA Matte';
  if (
    /tapa|presion|encaj|broche|bisagra|soporte|gancho|repuesto|engranaje|rosca|portavasos|cafe|caliente|mecanismo|articulad|audifono|estuche/.test(
      lower
    )
  ) {
    return 'PETG';
  }
  return 'PLA+';
}

function isSimpleTextOrScaleEdit(description) {
  const lower = normalizeText(description);
  return /nombre|texto|letra|inicial|frase|grabado|palabra|escala|tamano|tamaño|centimetro|cm|mm/.test(lower) &&
    !/rediseno\s+completo|mecanismo\s+nuevo|ensamblaje\s+complejo|reingenieria/.test(lower);
}

function buildDeterministicEstimate(quoteRequest, settings, modelMetrics = null) {
  const attachments = quoteRequest.attachments || [];
  const model3d = attachments.find((a) => a.file_kind === 'MODEL_3D');
  const hasModel3d = Boolean(model3d);
  const polymer = pickPolymerDeterministic(
    quoteRequest.description,
    quoteRequest.desired_polymer
  );

  let weightGrams = 38;
  let printHours = 1.4;
  let sourceDetail = 'referencias visuales y descripción';

  const meta = model3d?.parsed_meta || {};
  const slicerWeight = Number(meta.slicerWeightGrams || 0);
  const slicerHours = Number(meta.slicerPrintHours || 0);
  const volumeCm3 = Number(meta.volumeCm3 || modelMetrics?.volumeCm3 || 0);
  const bbox =
    meta.boundingBoxMm ||
    meta.dimensionsMm ||
    (modelMetrics && Number(modelMetrics.widthMm) > 0 && Number(modelMetrics.heightMm) > 0 && Number(modelMetrics.depthMm) > 0
      ? { x: Number(modelMetrics.widthMm), y: Number(modelMetrics.depthMm), z: Number(modelMetrics.heightMm) }
      : null);

  // Velocidad real en impresoras FDM modernas (CoreXY / Bambu / Klipper): ~28 g/h en PLA+, ~22 g/h en técnicos
  const modernGramsPerHour = Math.max(18, Math.round(getPolymerPrintSpeedGramsPerHour(polymer) * 1.45));

  if (slicerWeight > 0.5 && slicerHours > 0.05) {
    weightGrams = Math.max(3, Math.min(3000, Math.round(slicerWeight)));
    printHours = Number(Math.max(0.2, slicerHours).toFixed(1));
    sourceDetail = `metadatos exactos del laminador (.3MF: ${weightGrams} g · ${printHours} h)`;
  } else if (volumeCm3 > 0.5) {
    // Relleno estándar FDM (~15% infill + 2 paredes + tapas) ≈ 0.34 g/cm³ de volumen de malla real
    const effectiveGrams = Math.round(volumeCm3 * 0.34);
    weightGrams = Math.max(4, Math.min(1800, effectiveGrams));
    printHours = Number(Math.max(0.2, weightGrams / modernGramsPerHour).toFixed(1));
    sourceDetail = `volumen 3D real (${volumeCm3.toFixed(1)} cm³)`;
  } else if (bbox && Number(bbox.x) > 0 && Number(bbox.y) > 0 && Number(bbox.z) > 0) {
    const bx = Number(bbox.x);
    const by = Number(bbox.y);
    const bz = Number(bbox.z);
    const boxCm3 = (bx * by * bz) / 1000;
    const minAxisMm = Math.min(bx, by, bz);
    // Piezas planas/delgadas (adornos, llaveros, placas < 18 mm) ocupan más fracción de su caja pero pesan poco en total
    const fillFactor = minAxisMm <= 18 ? 0.24 : 0.14;
    weightGrams = Math.max(5, Math.min(1500, Math.round(boxCm3 * fillFactor)));
    printHours = Number(Math.max(0.3, weightGrams / modernGramsPerHour).toFixed(1));
    sourceDetail = `medidas reales del modelo 3D (${Math.round(bx)}×${Math.round(by)}×${Math.round(bz)} mm)`;
  } else {
    const dims = quoteRequest.dimensions_cm || {};
    const w = Number(dims.ancho || dims.width || 0);
    const h = Number(dims.alto || dims.height || 0);
    const d = Number(dims.fondo || dims.depth || 0);
    const nonZero = [w, h, d].filter((n) => Number.isFinite(n) && n > 0);
    if (nonZero.length >= 2) {
      const approxBox =
        nonZero.length === 3
          ? nonZero[0] * nonZero[1] * nonZero[2]
          : nonZero[0] * nonZero[1] * Math.min(nonZero[0], nonZero[1]) * 0.5;
      weightGrams = Math.max(6, Math.min(1200, Math.round(approxBox * 0.15)));
      printHours = Number(Math.max(0.3, weightGrams / modernGramsPerHour).toFixed(1));
      sourceDetail = `medidas indicadas (${nonZero.join('×')} cm)`;
    }
  }

  const wastePct = Number(settings?.default_waste_pct ?? 10);
  const marginPct = Number(settings?.default_margin_pct ?? 35);
  const validityDays = Number(settings?.quote_validity_days ?? 7);
  const cadFixedCrc = hasModel3d
    ? isSimpleTextOrScaleEdit(quoteRequest.description)
      ? 1000
      : 0
    : 4000;
  const usesModelGeometry =
    (slicerWeight > 0.5 && slicerHours > 0.05) ||
    volumeCm3 > 0.5 ||
    ['x', 'y', 'z'].every((axis) => Number(bbox?.[axis]) > 0);

  const polymerReason =
    polymer === 'PETG'
      ? 'PETG da mejor tenacidad y aguanta calor moderado sin deformarse'
      : polymer === 'ASA'
      ? 'ASA soporta sol directo y exteriores en Costa Rica'
      : polymer === 'TPU'
      ? 'TPU 95A absorbe impactos y permite flexión controlada'
      : polymer === 'ABS'
      ? 'ABS tolera temperaturas internas más altas'
      : 'PLA+ ofrece excelente detalle estético mate para uso en interior';

  return {
    suggestedPolymer: polymer,
    weightGrams,
    printHours,
    wastePct,
    cadFixedCrc,
    marginPct,
    validityDays,
    rationale: `Se sugiere ${polymer} (${polymerReason}). Estimación base con ${sourceDetail}: ${weightGrams} g · ${printHours} h · ${wastePct} % merma${
      cadFixedCrc > 0 ? ' + ajuste CAD por lote' : ' (sin cargo CAD, trae archivo 3D)'
    }.`,
    usesModelGeometry,
    clientNoteDraft: `Presupuesto para ${quoteRequest.quantity || 1} unidad(es) en ${polymer}. ${
      hasModel3d ? 'Revisaremos el archivo 3D para confirmar su preparación.' :
        'Incluye modelado a partir de la referencia. Confirmaremos las medidas y el acabado antes de fabricar.'
    }`,
  };
}

async function callDeepseek(userPrompt, { systemPrompt = SYSTEM_PROMPT, history = [], jsonMode = false } = {}) {
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((turn) => ({
      role: turn.role === 'assistant' ? 'assistant' : 'user',
      content: String(turn.content || '').slice(0, 1000),
    })),
    { role: 'user', content: userPrompt },
  ];
  const body = {
    model: env.deepseekModel,
    temperature: 0.2,
    messages,
  };
  if (jsonMode) body.response_format = { type: 'json_object' };
  const res = await safeExternalFetch(
    'https://api.deepseek.com/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.deepseekApiKey}`,
      },
      body: JSON.stringify(body),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}`);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || '';
  const { tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data);
  return {
    providerModel: data.model || env.deepseekModel,
    raw: content,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
  };
}

async function callGemini(userPrompt, { systemPrompt = SYSTEM_PROMPT, history = [], jsonMode = false } = {}) {
  const modelName = env.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const historyText = history.length
    ? `\n\nHistorial reciente:\n${history
        .map((t) => `${t.role === 'assistant' ? 'Tomás' : 'Operador'}: ${String(t.content || '').slice(0, 800)}`)
        .join('\n')}`
    : '';
  const generationConfig = { temperature: 0.2 };
  if (jsonMode) generationConfig.responseMimeType = 'application/json';
  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}${historyText}\n\n${userPrompt}` }] }],
        generationConfig,
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const content = parts.map((p) => p.text || '').join('\n').trim();
  const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
  return {
    providerModel: data.modelVersion || modelName,
    raw: content,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

function pickBestSupplyForPolymer(supplies, polymer, hintText = '') {
  const target = normalizePolymer(polymer, null);
  const candidates = supplies.filter(
    (s) =>
      normalizePolymer(s.polymer, null) === target &&
      Number(s.stock_qty) > 0
  );
  if (candidates.length === 0) return null;
  const normHint = normalizeText(hintText);
  if (normHint) {
    const colorHit = candidates.find((s) => {
      const color = normalizeText(s.color_name || '');
      const name = normalizeText(s.name || '');
      return (color && color.length >= 3 && normHint.includes(color)) ||
        (/\bcarbono\b|\bcf\b/.test(normHint) && /carbono|\bcf\b/i.test(name)) ||
        (/\bsilk\b|\bseda\b/.test(normHint) && /silk|seda/i.test(name));
    });
    if (colorHit) return colorHit;
  }
  const specialty = /carbono|\bCF\b|silk|metali|madera|compuesto/i;
  return candidates.find((s) => !specialty.test(s.name)) || candidates[0];
}

function buildDeterministicChatPatch({ message, currentForm, quoteRequest, settings, supplies }) {
  const text = String(message || '').trim();
  const norm = normalizeText(text);
  const patch = {};

  if (/recalcul|estima(r|me|la)?\b|calcula(r|me|la)?\s+(todo|de\s+cero|la\s+pieza|esta\s+pieza)|desde\s+cero/.test(norm)) {
    const est = buildDeterministicEstimate(quoteRequest, settings);
    patch.polymer = est.suggestedPolymer;
    patch.weightGrams = est.weightGrams;
    patch.printHours = est.printHours;
    patch.wastePct = est.wastePct;
    patch.cadFixedCrc = est.cadFixedCrc;
    patch.marginPct = est.marginPct;
    patch.validityDays = est.validityDays;
    patch.manualTotalCrc = null;
    patch.clientNote = est.clientNoteDraft;
    const best = pickBestSupplyForPolymer(supplies, est.suggestedPolymer, `${quoteRequest.description} ${text}`);
    patch.supplyId = best ? best.id : null;
  }

  // Polymer override (subtipos específicos primero para no colapsar PLA Matte/Silk/CF en PLA+)
  if (/\bpa[\s-]?cf\b|\bnylon\b/.test(norm)) patch.polymer = 'PA-CF';
  else if (/\bpetg[\s-]?cf\b/.test(norm)) patch.polymer = 'PETG-CF';
  else if (/\bpla[\s-]?cf\b/.test(norm)) patch.polymer = 'PLA-CF';
  else if (/\bpla\b.*(silk|seda)|\bsilk\b/.test(norm)) patch.polymer = 'PLA Silk';
  else if (/\bpla\b.*(matte|mate)|\bmate\b/.test(norm)) patch.polymer = 'PLA Matte';
  else if (/\bpla\b.*(high\s*speed|rapid|hyper|\bhs\b)/.test(norm)) patch.polymer = 'PLA High Speed';
  else if (/\bpla\b.*(glow|wood|madera|marble|marmol|especial|dual|tricolor)/.test(norm)) patch.polymer = 'PLA Especial';
  else if (/\bpla\+|pla\s+plus\b/.test(norm)) patch.polymer = 'PLA+';
  else if (/\bpetg\b/.test(norm)) patch.polymer = 'PETG';
  else if (/\basa\b/.test(norm)) patch.polymer = 'ASA';
  else if (/\babs\b/.test(norm)) patch.polymer = 'ABS';
  else if (/\btpu\b/.test(norm)) patch.polymer = 'TPU';
  else if (/\bpla\b/.test(norm) && !/planta|plazo/.test(norm)) patch.polymer = 'PLA+';

  // Supply match by color or keyword when mentioned
  const activePoly = patch.polymer || currentForm.polymer || 'PLA+';
  if (/sin\s+bobina|quita(r|le)?\s+(la\s+)?bobina|sin\s+filamento/.test(norm)) {
    patch.supplyId = null;
  } else if (patch.polymer || /bobina|filamento|negro|blanco|gris|rojo|azul|verde|naranja|carbono|silk/.test(norm)) {
    const matched = pickBestSupplyForPolymer(supplies, activePoly, text);
    if (matched) patch.supplyId = matched.id;
  }

  // Quantity
  const qtyMatch = norm.match(/(?:cantidad|cant\.?|lote\s+de|para)\s*(?:a|de|en|:)?\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:unidades|unidad|uds?\.?|piezas)\b/);
  if (qtyMatch) {
    const q = Number(qtyMatch[1] || qtyMatch[2]);
    if (q >= 1 && q <= 99) patch.quantity = q;
  }

  // Weight in grams
  const weightMatch = norm.match(/(?:peso\s*(?:unitario|a|en|de|:)?\s*)(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos?)?\b|\b(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramos?)\b/);
  if (weightMatch) {
    const w = Math.round(Number(String(weightMatch[1] || weightMatch[2]).replace(',', '.')));
    if (w >= 1 && w <= 5000) patch.weightGrams = w;
  }

  // Print hours
  const hoursMatch = norm.match(/(?:horas?\s*(?:maquina|maq\.?|a|en|de|:)?\s*)(\d+(?:[.,]\d+)?)\b|\b(\d+(?:[.,]\d+)?)\s*(?:horas?|hrs?|h)\b/);
  if (hoursMatch) {
    const h = Number(Number(String(hoursMatch[1] || hoursMatch[2]).replace(',', '.')).toFixed(1));
    if (h >= 0.1 && h <= 200) patch.printHours = h;
  }

  // Waste %
  const wasteMatch = norm.match(/merma\s*(?:de|a|en|:)?\s*(\d+(?:[.,]\d+)?)\s*%?|(\d+(?:[.,]\d+)?)\s*%\s*(?:de\s+)?merma/);
  if (wasteMatch) {
    const w = Number(String(wasteMatch[1] || wasteMatch[2]).replace(',', '.'));
    if (w >= 0 && w <= 100) patch.wastePct = w;
  }

  // CAD fixed CRC
  if (/(?:sin|quita(?:r|le)?|elimina(?:r|le)?|cero)\s*(?:el\s+)?(?:costo\s+de\s+)?cad|cad\s*(?:en|a|=|:)?\s*0\b/.test(norm)) {
    patch.cadFixedCrc = 0;
  } else {
    const cadMatch = norm.match(/(?:cad|diseno\s+cad)\s*(?:fijo|a|en|de|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (cadMatch) {
      const c = Math.round(Number(cadMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
      if (Number.isFinite(c) && c >= 0 && c <= 500000) patch.cadFixedCrc = c;
    }
  }

  // Margin %
  const marginMatch = norm.match(/margen\s*(?:de|a|en|:)?\s*(\d+(?:[.,]\d+)?)\s*%?|(\d+(?:[.,]\d+)?)\s*%\s*(?:de\s+)?margen/);
  if (marginMatch) {
    const m = Number(String(marginMatch[1] || marginMatch[2]).replace(',', '.'));
    if (m >= 0 && m <= 500) patch.marginPct = m;
  }

  // Validity days
  const valMatch = norm.match(/vigencia\s*(?:de|a|en|:)?\s*(\d{1,2})\s*(?:dias?|d\b)?|(\d{1,2})\s*dias?\s*(?:de\s+)?vigencia/);
  if (valMatch) {
    const v = Number(valMatch[1] || valMatch[2]);
    if (v >= 1 && v <= 30) patch.validityDays = v;
  }

  // Manual total CRC or back to automatic
  if (/precio\s+automatico|calculo\s+automatico|quita(?:r|le)?\s+(?:el\s+)?precio\s+manual|sin\s+precio\s+manual/.test(norm)) {
    patch.manualTotalCrc = null;
  } else {
    const manualMatch = norm.match(/(?:precio\s+(?:final|manual|total)|fija(?:r|lo)?\s+(?:el\s+)?precio|deja(?:r|lo)?\s+en|total\s+manual)\s*(?:en|a|de|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
    if (manualMatch) {
      const m = Math.round(Number(manualMatch[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
      if (Number.isFinite(m) && m >= 500 && m <= 50000000) patch.manualTotalCrc = m;
    }
  }

  // Client note
  const noteMatch = text.match(/(?:nota(?:\s+para\s+el\s+cliente)?|agrega(?:r|le)?\s+(?:una\s+)?nota|pone(?:r|le)?\s+(?:una\s+)?nota)\s*(?:diciendo|que\s+diga|:)\s*["“]?([^"”\n]{4,500})["”]?/i);
  if (noteMatch) {
    patch.clientNote = noteMatch[1].trim();
  }

  const changedCount = Object.keys(patch).length;
  const reply = changedCount > 0
    ? `Apliqué ${changedCount} ajuste(s) directos en el cálculo de producción según tu instrucción. Revisá el nuevo total antes de enviar.`
    : 'No detecté un cambio concreto de campos en ese mensaje. Indicame qué querés ajustar (por ejemplo: polímero, peso, horas, merma, CAD, margen, vigencia, precio manual o nota) o pedime "recalcular la pieza".';

  return { reply, patch };
}

function sanitizeAndSyncPatch(rawPatch, currentForm, supplies) {
  const checked = quoteFormPatchSchema.safeParse(rawPatch || {});
  if (!checked.success) return {};
  const patch = { ...checked.data };

  const activeById = new Map(supplies.map((s) => [s.id, s]));

  if (patch.supplyId !== undefined) {
    if (patch.supplyId === null) {
      patch.supplyId = null;
    } else if (!activeById.has(patch.supplyId)) {
      delete patch.supplyId;
    } else {
      const chosen = activeById.get(patch.supplyId);
      const chosenPoly = String(chosen.polymer || '').toUpperCase();
      // La bobina manda: el precio se calcula con su polímero (quoteService.computeParamsAndTotals).
      if (ALLOWED_POLYMERS.includes(chosenPoly)) {
        patch.polymer = chosenPoly;
      }
    }
  }

  const finalPoly = patch.polymer || currentForm.polymer || 'PLA+';
  if (patch.polymer && patch.supplyId === undefined) {
    const currentSupply = currentForm.supplyId ? activeById.get(currentForm.supplyId) : null;
    if (!currentSupply || String(currentSupply.polymer || '').toUpperCase() !== finalPoly) {
      const best = pickBestSupplyForPolymer(supplies, finalPoly);
      patch.supplyId = best ? best.id : null;
    }
  }

  if (patch.printHours !== undefined) {
    patch.printHours = Number(Number(patch.printHours).toFixed(1));
  }
  if (patch.weightGrams !== undefined) {
    patch.weightGrams = Math.round(Number(patch.weightGrams));
  }
  if (patch.cadFixedCrc !== undefined) {
    patch.cadFixedCrc = Math.round(Number(patch.cadFixedCrc));
  }
  if (patch.manualTotalCrc !== undefined && patch.manualTotalCrc !== null) {
    patch.manualTotalCrc = Math.round(Number(patch.manualTotalCrc));
  }

  return patch;
}

const FIELD_LABELS = {
  polymer: 'Material',
  supplyId: 'Filamento en bodega',
  quantity: 'Cantidad',
  weightGrams: 'Peso (g)',
  printHours: 'Horas máquina',
  wastePct: 'Merma (%)',
  cadFixedCrc: 'CAD fijo (₡)',
  marginPct: 'Margen (%)',
  validityDays: 'Vigencia (días)',
  manualTotalCrc: 'Precio manual (₡)',
  clientNote: 'Nota al cliente',
};

function summarizePatchChanges(patch, currentForm, supplies) {
  const byId = new Map(supplies.map((s) => [s.id, s.name]));
  const changes = [];
  for (const [key, val] of Object.entries(patch)) {
    const prev = currentForm[key];
    if (prev === val) continue;
    let display = '';
    if (key === 'supplyId') display = val ? (byId.get(val) || 'Bobina asignada') : 'Sin bobina';
    else if (key === 'manualTotalCrc') display = val === null ? 'Automático' : `₡${Number(val).toLocaleString('es-CR')}`;
    else if (key === 'cadFixedCrc') display = `₡${Number(val).toLocaleString('es-CR')}`;
    else if (key === 'weightGrams') display = `${val} g`;
    else if (key === 'printHours') display = `${val} h`;
    else if (key === 'wastePct' || key === 'marginPct') display = `${val} %`;
    else if (key === 'validityDays') display = `${val} d`;
    else if (key === 'quantity') display = `${val} ud.`;
    else if (key === 'clientNote') display = val ? 'Actualizada' : 'Vacía';
    else display = String(val);

    changes.push({
      field: key,
      label: FIELD_LABELS[key] || key,
      value: display,
    });
  }
  return changes;
}

async function chatAndPatchQuoteForm({
  quoteRequestId,
  message,
  currentForm = {},
  conversation = [],
  modelMetrics = null,
  actorId,
  actorRole,
}) {
  const startedAt = Date.now();
  const quoteRequest = await QuoteRequest.findByPk(quoteRequestId, {
    include: [{ model: RequestAttachment, as: 'attachments' }],
  });
  if (!quoteRequest) {
    throw new AppError('Solicitud de cotización no encontrada', 404, 'QUOTE_NOT_FOUND');
  }

  const [settings, supplies] = await Promise.all([
    WorkshopSetting.findByPk(1),
    Supply.findAll({
      where: { is_active: true, supply_type: 'FILAMENTO' },
      order: [['stock_qty', 'DESC']],
    }),
  ]);

  const normalizedForm = {
    polymer: normalizePolymer(currentForm.polymer, 'PLA+'),
    supplyId: currentForm.supplyId || null,
    quantity: Math.max(1, Math.min(99, Math.round(Number(currentForm.quantity) || quoteRequest.quantity || 1))),
    weightGrams: Math.max(1, Number(currentForm.weightGrams) || 55),
    printHours: Math.max(0.1, Number(currentForm.printHours) || 2.2),
    wastePct: Math.max(0, Math.min(100, Number(currentForm.wastePct ?? settings?.default_waste_pct ?? 10))),
    cadFixedCrc: Math.max(0, Math.round(Number(currentForm.cadFixedCrc ?? 0))),
    marginPct: Math.max(0, Math.min(500, Number(currentForm.marginPct ?? settings?.default_margin_pct ?? 35))),
    validityDays: Math.max(1, Math.min(30, Math.round(Number(currentForm.validityDays ?? settings?.quote_validity_days ?? 7)))),
    manualTotalCrc:
      currentForm.manualTotalCrc !== null &&
      currentForm.manualTotalCrc !== undefined &&
      Number(currentForm.manualTotalCrc) >= 500
        ? Math.round(Number(currentForm.manualTotalCrc))
        : null,
    clientNote: String(currentForm.clientNote || ''),
  };

  let result = null;
  let providerModel = 'deterministic-fdm-patcher';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;
  let usedLlm = false;

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);
  const canUseLlm =
    aiActive &&
    budgetOk &&
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const availableSupplies = supplies
      .filter((s) => Number(s.stock_qty) > 0)
      .slice(0, 25)
      .map((s) => ({
        id: s.id,
        name: s.name,
        polymer: s.polymer,
        color: s.color_name || '',
        stockQty: Number(s.stock_qty),
      }));
    const attachmentsSummary = (quoteRequest.attachments || []).map((a) => ({
      kind: a.file_kind,
      filename: a.original_filename,
      parsedMeta: a.parsed_meta || {},
    }));
    const baseRates = resolveQuoteRates(settings, normalizedForm.polymer);
    const physicsRef = buildDeterministicEstimate(quoteRequest, settings, modelMetrics);
    const userPrompt = [
      `Solicitud ${quoteRequest.code}`,
      `Descripción del cliente: "${quoteRequest.description}"`,
      `Material deseado cliente: ${quoteRequest.desired_polymer || 'No especificado'} · Cantidad cliente: ${quoteRequest.quantity || 1}`,
      `Medidas (cm): ${JSON.stringify(quoteRequest.dimensions_cm || {})}`,
      modelMetrics ? `Medidas reales medidas en visor 3D (mm / cm³): ${JSON.stringify(modelMetrics)}` : null,
      `Referencia física FDM realista: ${physicsRef.weightGrams} g · ${physicsRef.printHours} h · CAD sugerido ₡${physicsRef.cadFixedCrc}`,
      `Adjuntos: ${JSON.stringify(attachmentsSummary)}`,
      `Tarifa máquina actual: ₡${baseRates.machineRateCrcHour}/h`,
      `Formulario actual (currentForm JSON): ${JSON.stringify(normalizedForm)}`,
      `Filamentos disponibles en bodega (availableSupplies): ${JSON.stringify(availableSupplies)}`,
      `Instrucción del operador: "${String(message || '').trim()}"`,
    ].filter(Boolean).join('\n');

    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(userPrompt, {
            systemPrompt: CHAT_PATCH_SYSTEM_PROMPT,
            history: conversation.slice(-6),
            jsonMode: true,
          })
        : await callGemini(userPrompt, {
            systemPrompt: CHAT_PATCH_SYSTEM_PROMPT,
            history: conversation.slice(-6),
            jsonMode: true,
          });
      ({ providerModel, tokensIn, tokensOut, costUsd, usageAvailable } = llmRes);
      const parsed = tryParseJson(llmRes.raw);
      const checked = chatPatchOutputSchema.safeParse(parsed);
      if (checked.success) {
        result = checked.data;
        usedLlm = true;
      }
    } catch {
      // Fallback determinístico abajo.
    }
  }

  if (!result) {
    result = buildDeterministicChatPatch({
      message,
      currentForm: normalizedForm,
      quoteRequest,
      settings,
      supplies,
    });
  }

  const patch = sanitizeAndSyncPatch(result.patch, normalizedForm, supplies);
  const nextForm = { ...normalizedForm, ...patch };
  const appliedChanges = summarizePatchChanges(patch, normalizedForm, supplies);
  const { polymerRateCrcG, machineRateCrcHour } = resolveQuoteRates(settings, nextForm.polymer);
  const previewTotals = calculateQuoteTotals({
    polymer: nextForm.polymer,
    quantity: nextForm.quantity,
    weightGrams: nextForm.weightGrams,
    polymerRateCrcG,
    wastePct: nextForm.wastePct,
    printHours: nextForm.printHours,
    machineRateCrcHour,
    cadFixedCrc: nextForm.cadFixedCrc,
    marginPct: nextForm.marginPct,
    validityDays: nextForm.validityDays,
    manualTotalCrc: nextForm.manualTotalCrc,
  });

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: quoteRequest.code,
    input_summary: `Editar ${quoteRequest.code}: ${String(message || '').slice(0, 120)}`,
    output_summary: appliedChanges.length > 0
      ? `Cambios (${appliedChanges.map((c) => `${c.label}=${c.value}`).join(', ')}) · Total ₡${previewTotals.totalClientCrc}`
      : `Respuesta sin cambios · Total ₡${previewTotals.totalClientCrc}`,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      quoteRequestId: quoteRequest.id,
      usedLlm,
      usageAvailable,
      patchedFields: appliedChanges.map((c) => c.field),
    },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Tomás · Editor IA de Cotizaciones',
    usedLlm,
    reply: result.reply,
    patch,
    appliedChanges,
    previewTotals,
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

async function estimateQuoteForWorkshop({ quoteRequestId, modelMetrics = null, actorId, actorRole }) {
  const startedAt = Date.now();
  const quoteRequest = await QuoteRequest.findByPk(quoteRequestId, {
    include: [{ model: RequestAttachment, as: 'attachments' }],
  });
  if (!quoteRequest) {
    throw new AppError('Solicitud de cotización no encontrada', 404, 'QUOTE_NOT_FOUND');
  }

  const [settings, supplies] = await Promise.all([
    WorkshopSetting.findByPk(1),
    Supply.findAll({
      where: { is_active: true, supply_type: 'FILAMENTO' },
      order: [['stock_qty', 'DESC']],
    }),
  ]);

  const fallback = buildDeterministicEstimate(quoteRequest, settings, modelMetrics);
  const hasModel3d = (quoteRequest.attachments || []).some((a) => a.file_kind === 'MODEL_3D');
  let estimate = fallback;
  let providerModel = 'deterministic-fdm-estimator';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;
  let usedLlm = false;

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);
  const canUseLlm =
    aiActive &&
    budgetOk &&
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const attachmentsSummary = (quoteRequest.attachments || []).map((a) => ({
      kind: a.file_kind,
      filename: a.original_filename,
      parsedMeta: a.parsed_meta || {},
    }));
    const userPrompt = [
      `Código: ${quoteRequest.code}`,
      `Cantidad solicitada: ${quoteRequest.quantity || 1}`,
      `Material deseado por cliente: ${quoteRequest.desired_polymer || 'No especificado'}`,
      `Medidas reportadas (cm): ${JSON.stringify(quoteRequest.dimensions_cm || {})}`,
      modelMetrics ? `Medidas reales del archivo 3D (visor): ${JSON.stringify(modelMetrics)}` : null,
      `Descripción del cliente: "${quoteRequest.description}"`,
      `Adjuntos: ${JSON.stringify(attachmentsSummary)}`,
      `Estimación física de referencia (respetar banda realista): ${JSON.stringify(fallback)}`,
    ].filter(Boolean).join('\n');

    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(userPrompt)
        : await callGemini(userPrompt);
      ({ providerModel, tokensIn, tokensOut, costUsd, usageAvailable } = llmRes);
      const parsed = tryParseJson(llmRes.raw);
      const checked = estimatorOutputSchema.safeParse(parsed);
      if (checked.success) {
        let weightGrams = checked.data.weightGrams;
        let printHours = checked.data.printHours;
        let cadFixedCrc = checked.data.cadFixedCrc;

        // Blindaje físico: cuando hay geometría real 3D, no permitir que el LLM infle peso ni horas fuera de banda realista
        if (fallback.usesModelGeometry) {
          const minW = Math.max(3, Math.round(fallback.weightGrams * 0.65));
          const maxW = Math.max(minW + 4, Math.round(fallback.weightGrams * 1.45));
          weightGrams = Math.min(maxW, Math.max(minW, Math.round(weightGrams)));

          const minH = Number(Math.max(0.2, fallback.printHours * 0.65).toFixed(1));
          const maxH = Number(Math.max(minH + 0.3, fallback.printHours * 1.45).toFixed(1));
          printHours = Number(Math.min(maxH, Math.max(minH, printHours)).toFixed(1));
        }
        // Si ya trae archivo 3D (.STL/.3MF) y solo pide texto/escala, tope máximo ₡1 500 de CAD (jamás ₡9 000)
        if (hasModel3d && isSimpleTextOrScaleEdit(quoteRequest.description)) {
          cadFixedCrc = Math.min(1500, Math.max(0, Math.round(cadFixedCrc)));
        } else if (hasModel3d) {
          cadFixedCrc = Math.min(3500, Math.max(0, Math.round(cadFixedCrc)));
        }

        estimate = {
          ...checked.data,
          weightGrams,
          printHours,
          cadFixedCrc,
          wastePct: fallback.wastePct,
          marginPct: fallback.marginPct,
          validityDays: fallback.validityDays,
          ...(fallback.usesModelGeometry ? {
            weightGrams: fallback.weightGrams,
            printHours: fallback.printHours,
          } : {}),
          clientNoteDraft: checked.data.clientNoteDraft || fallback.clientNoteDraft.replace(
            fallback.suggestedPolymer, checked.data.suggestedPolymer
          ),
        };
        usedLlm = true;
      }
    } catch {
      // Fallback determinístico ya calculado arriba; no frena al taller.
    }
  }

  const matchingSupplies = supplies.filter((supply) =>
    String(supply.polymer || '').toUpperCase() === estimate.suggestedPolymer && Number(supply.stock_qty) > 0
  );
  const specialty = /carbono|\bCF\b|silk|metali|madera|compuesto/i;
  const matchingSupply = matchingSupplies.find((supply) => !specialty.test(supply.name)) || matchingSupplies[0] || null;
  const { polymerRateCrcG, machineRateCrcHour } = resolveQuoteRates(settings, matchingSupply?.polymer || estimate.suggestedPolymer);

  const previewTotals = calculateQuoteTotals({
    polymer: estimate.suggestedPolymer,
    quantity: quoteRequest.quantity || 1,
    weightGrams: estimate.weightGrams,
    polymerRateCrcG,
    wastePct: estimate.wastePct,
    printHours: estimate.printHours,
    machineRateCrcHour,
    cadFixedCrc: estimate.cadFixedCrc,
    marginPct: estimate.marginPct,
    validityDays: estimate.validityDays,
  });

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: quoteRequest.code,
    input_summary: `Estimar ${quoteRequest.code} (${quoteRequest.description.slice(0, 120)})`,
    output_summary: `${estimate.suggestedPolymer} · ${estimate.weightGrams}g · ${estimate.printHours}h · Total sugerido ₡${previewTotals.totalClientCrc}`,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      quoteRequestId: quoteRequest.id,
      usedLlm,
      usageAvailable,
      suggestedSupplyId: matchingSupply?.id || null,
    },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Tomás · Calculador de Cotizaciones',
    humanReviewRequired: true,
    usedLlm,
    aiUsage: getLoggedAiUsage(usageLog),
    suggestion: {
      ...estimate,
      suggestedSupplyId: matchingSupply?.id || null,
      suggestedSupplyName: matchingSupply
        ? `${matchingSupply.name} (${matchingSupply.stock_qty} en stock)`
        : null,
      polymerRateCrcG,
      machineRateCrcHour,
      previewTotals,
    },
  };
}

module.exports = {
  estimateQuoteForWorkshop,
  buildDeterministicEstimate,
  chatAndPatchQuoteForm,
  buildDeterministicChatPatch,
  sanitizeAndSyncPatch,
};
