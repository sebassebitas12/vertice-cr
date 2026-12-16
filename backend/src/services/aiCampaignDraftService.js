const { z } = require('zod');
const env = require('../config/env');
const { AiAgentLog } = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const {
  assertCommercialAiActive,
  isMonthlyAiBudgetAvailable,
} = require('./aiGuardService');

const AGENT_CODE = 'AG-07';
const PROVIDER_TIMEOUT_MS = 18000;
const VALID_DESTINATIONS = ['/', '/tienda', '/cotizar'];
const VALID_OBJECTIVES = [
  'Ventas en tienda web',
  'Cotizaciones a medida',
  'Promoción de temporada',
  'Reconocimiento de marca',
];

const campaignFormPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  destinationPath: z.enum(VALID_DESTINATIONS).optional(),
  objective: z.enum(VALID_OBJECTIVES).optional(),
  budgetCrc: z.coerce.number().min(0).max(5000000).optional(),
  couponCode: z.union([z.null(), z.string().trim().max(32)]).optional(),
  discountPct: z.coerce.number().min(0).max(80).optional(),
  maxUses: z.union([z.null(), z.coerce.number().int().min(1).max(10000)]).optional(),
});

const llmOutputSchema = z.object({
  reply: z.string().trim().min(2).max(600),
  patch: campaignFormPatchSchema.default({}),
});

const SYSTEM_PROMPT = `Sos Lucas (AG-07), estratega de campañas y anuncios de Vértice CR (taller de impresión 3D en Desamparados, San José, Costa Rica).
Tu tarea es ayudar al administrador a armar o ajustar el formulario de "Nueva campaña web" reemplazando directamente sus campos JSON.

Campos editables de "patch" (incluí los campos que correspondan):
- "name": nombre comercial corto y claro de la campaña (máx 120 caracteres)
- "destinationPath": "/" (portada principal) | "/tienda" (catálogo general) | "/cotizar" (piezas a medida)
- "objective": "Ventas en tienda web" | "Cotizaciones a medida" | "Promoción de temporada" | "Reconocimiento de marca"
- "budgetCrc": presupuesto en colones (0 a 5000000, múltiplo de 1000)
- "couponCode": código en MAYÚSCULAS sin espacios (ej. "SETUP15") o null si piden quitar el cupón
- "discountPct": porcentaje de descuento entero de 0 a 80 (0 si no hay cupón)
- "maxUses": entero >= 1 o null para sin límite

Reglas obligatorias:
1. Español costarricense profesional y claro (voseo natural), sin emojis ni promesas falsas.
2. Nunca superes 80 % de descuento. Si el operador pide campaña nueva desde cero, rellená todos los campos clave con coherencia.
3. Si el operador solo pide ajustar uno o dos campos, incluí en "patch" únicamente esos campos.
4. Devolvé EXCLUSIVAMENTE JSON válido (sin markdown):
{"reply":"Resumen breve de los campos preparados o modificados.","patch":{...}}`;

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

function sanitizeCampaignPatch(rawPatch) {
  const checked = campaignFormPatchSchema.safeParse(rawPatch || {});
  if (!checked.success) return {};
  const patch = { ...checked.data };
  if (patch.budgetCrc !== undefined) patch.budgetCrc = Math.round(Number(patch.budgetCrc));
  if (patch.discountPct !== undefined) patch.discountPct = Math.min(80, Math.max(0, Math.round(Number(patch.discountPct))));
  if (patch.couponCode !== undefined) {
    if (patch.couponCode === null || patch.couponCode === '') {
      patch.couponCode = null;
      if (patch.discountPct === undefined) patch.discountPct = 0;
    } else {
      patch.couponCode = patch.couponCode.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().slice(0, 24) || null;
    }
  }
  return patch;
}

function buildDeterministicCampaignPatch({ message, currentForm = {} }) {
  const text = String(message || '').trim();
  const norm = normalizeText(text);
  const patch = {};

  if (/cotiz|repuest|medida|personaliz/.test(norm)) {
    patch.destinationPath = '/cotizar';
    patch.objective = 'Cotizaciones a medida';
  } else if (/catalogo|tienda|producto|soporte|organizador|gamer|maceta/.test(norm)) {
    patch.destinationPath = '/tienda';
    patch.objective = /temporada|padre|madre|navidad|black|fin\s+de\s+mes/.test(norm)
      ? 'Promoción de temporada'
      : 'Ventas en tienda web';
  } else if (/marca|reconocimiento|alcance/.test(norm)) {
    patch.destinationPath = '/';
    patch.objective = 'Reconocimiento de marca';
  }

  const pctMatch = norm.match(/(\d{1,2})\s*%|descuento\s*(?:de|del|:)?\s*(\d{1,2})/);
  if (pctMatch) {
    const pct = Math.min(80, Math.max(0, Number(pctMatch[1] || pctMatch[2])));
    patch.discountPct = pct;
  }

  if (/sin\s+cupon|quita(?:r|le)?\s+(?:el\s+)?cupon/.test(norm)) {
    patch.couponCode = null;
    patch.discountPct = 0;
    patch.maxUses = null;
  } else {
    const couponMatch = text.match(/cup[oó]n\s*(?:llamado|codigo|código|:)?\s*["“]?([A-Za-z0-9_-]{3,24})["”]?/i);
    if (couponMatch) {
      patch.couponCode = couponMatch[1].toUpperCase();
    } else if (patch.discountPct && patch.discountPct > 0 && !currentForm.couponCode) {
      patch.couponCode = `VERTICE${patch.discountPct}`;
    }
  }

  if (/sin\s+limite|ilimitad/.test(norm)) {
    patch.maxUses = null;
  } else {
    const usesMatch = norm.match(/(?:tope|limite|maximo|max\.?)\s*(?:de)?\s*(\d{1,4})\s*(?:usos?)?|(\d{1,4})\s*usos?\b/);
    if (usesMatch) {
      const u = Number(usesMatch[1] || usesMatch[2]);
      if (u >= 1 && u <= 10000) patch.maxUses = u;
    }
  }

  const budgetMil = norm.match(/presupuesto\s*(?:de|:)?\s*[₡¢c]?\s*(\d{1,3})\s*mil\b/);
  const budgetDirect = norm.match(/presupuesto\s*(?:de|:)?\s*[₡¢c]?\s*(\d[\d.,]*)/);
  if (budgetMil) {
    patch.budgetCrc = Number(budgetMil[1]) * 1000;
  } else if (budgetDirect) {
    const b = Math.round(Number(budgetDirect[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')));
    if (Number.isFinite(b) && b >= 0 && b <= 5000000) patch.budgetCrc = b;
  }

  if (!currentForm.name || /arma|crea|nueva\s+campana|promo/.test(norm)) {
    const shortTopic = text.replace(/cup[oó]n\s+[A-Za-z0-9_-]+/gi, '').replace(/presupuesto\s+\S+/gi, '').trim().slice(0, 68);
    if (shortTopic.length >= 4 && !currentForm.name) {
      patch.name = `Meta Ads · ${shortTopic.charAt(0).toUpperCase()}${shortTopic.slice(1)}`;
    }
  }

  const count = Object.keys(patch).length;
  return {
    reply: count > 0
      ? `Listo, rellené ${count} campo(s) de tu campaña directamente en el formulario. Revisalos antes de crearla.`
      : 'Contame qué querés promocionar, si lleva cupón, descuento o presupuesto y te lleno las casillas directo.',
    patch,
  };
}

const FIELD_LABELS = {
  name: 'Nombre',
  destinationPath: 'Destino',
  objective: 'Objetivo',
  budgetCrc: 'Presupuesto',
  couponCode: 'Cupón',
  discountPct: 'Descuento',
  maxUses: 'Tope usos',
};

async function draftCampaignFormWithLucas({ message, currentForm = {}, actorId, actorRole }) {
  const startedAt = Date.now();
  let llmResult = null;
  let usedLlm = false;
  let providerModel = 'deterministic-campaign-patcher';
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd = 0;
  let usageAvailable = true;

  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);
  const canUseLlm = aiActive && budgetOk && (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const userPrompt = [
      `Estado actual del formulario de campaña: ${JSON.stringify(currentForm || {})}`,
      `Instrucción del administrador: "${String(message || '').trim()}"`,
    ].join('\n');

    try {
      let llmRes;
      if (env.deepseekApiKey) {
        const res = await safeExternalFetch(
          'https://api.deepseek.com/chat/completions',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.deepseekApiKey}` },
            body: JSON.stringify({
              model: env.deepseekModel,
              temperature: 0.3,
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: SYSTEM_PROMPT },
                { role: 'user', content: userPrompt },
              ],
            }),
          },
          PROVIDER_TIMEOUT_MS
        );
        if (!res.ok) throw new Error(`DeepSeek HTTP ${res.status}`);
        const data = await res.json();
        const tok = getDeepseekTokens(data);
        llmRes = {
          providerModel: data.model || env.deepseekModel,
          raw: data?.choices?.[0]?.message?.content || '',
          ...tok,
          costUsd: (tok.tokensIn * 0.14 + tok.tokensOut * 0.28) / 1_000_000,
        };
      } else {
        const modelName = env.geminiModel;
        const res = await safeExternalFetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }] }],
              generationConfig: { temperature: 0.3, responseMimeType: 'application/json' },
            }),
          },
          PROVIDER_TIMEOUT_MS
        );
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const data = await res.json();
        const tok = getGeminiTokens(data);
        llmRes = {
          providerModel: data.modelVersion || modelName,
          raw: (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n'),
          ...tok,
          costUsd: (tok.tokensIn * 0.1 + tok.tokensOut * 0.4) / 1_000_000,
        };
      }
      ({ providerModel, tokensIn, tokensOut, costUsd, usageAvailable } = llmRes);
      const parsed = tryParseJson(llmRes.raw);
      const checked = llmOutputSchema.safeParse(parsed);
      if (checked.success) {
        llmResult = checked.data;
        usedLlm = true;
      }
    } catch {
      // Fallback determinístico abajo.
    }
  }

  const chosen = llmResult || buildDeterministicCampaignPatch({ message, currentForm });
  const patch = sanitizeCampaignPatch(chosen.patch);
  const appliedChanges = Object.entries(patch).map(([field, value]) => ({
    field,
    label: FIELD_LABELS[field] || field,
    value:
      field === 'budgetCrc'
        ? `₡${Number(value).toLocaleString('es-CR')}`
        : field === 'discountPct'
        ? `${value} %`
        : field === 'couponCode'
        ? (value || 'Sin cupón')
        : field === 'maxUses'
        ? (value === null ? 'Sin límite' : `${value} usos`)
        : String(value),
  }));

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'admin',
    input_summary: `Armar campaña: ${String(message || '').slice(0, 120)}`,
    output_summary: appliedChanges.length > 0
      ? appliedChanges.map((c) => `${c.label}=${c.value}`).join(', ')
      : 'Respuesta sin cambios de formulario',
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: { usedLlm, usageAvailable, patchedFields: Object.keys(patch) },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Lucas · Estratega de Campañas',
    usedLlm,
    reply: chosen.reply,
    patch,
    appliedChanges,
    aiUsage: getLoggedAiUsage(usageLog),
  };
}

module.exports = {
  draftCampaignFormWithLucas,
  buildDeterministicCampaignPatch,
  sanitizeCampaignPatch,
};
