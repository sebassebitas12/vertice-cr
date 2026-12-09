const { Op } = require('sequelize');
const { z } = require('zod');
const env = require('../config/env');
const { AiAgentLog } = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { NEUTRAL_REJECTION_MESSAGE } = require('../middlewares/moderationGuard');
const { ADULT_REQUEST_MESSAGE, hasAdultQuoteContent, hasGeminiSafetyBlock } = require('./quoteModerationService');
const { getGeminiTokens } = require('../utils/aiUsage');

const AGENT_CODE = 'AG-01';
const PROVIDER_TIMEOUT_MS = 18000;

const ALLOWED_POLYMERS = ['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'];

const quoteGuideOutputSchema = z.object({
  question: z.string().trim().min(10).max(280),
  suggestedPolymer: z.enum(['PLA+', 'PETG', 'ASA', 'ABS', 'TPU']).nullable().optional().default(null),
  polymerReason: z.string().trim().max(220).optional().default(''),
  placeholder: z.string().trim().max(160).optional().default(''),
  checklistHint: z.string().trim().max(180).optional().default(''),
});

const SYSTEM_PROMPT = `Sos el ingeniero de cotizaciones (AG-01) del taller de impresión 3D Vértice CR (Desamparados, San José, Costa Rica).
Tu trabajo es analizar LAS FOTOS ADJUNTAS y la descripción del cliente con criterio real de ingeniería FDM, elegir el polímero técnico correcto y hacer EXACTAMENTE 1 pregunta corta y práctica en español profesional, claro y respetuoso (sin jerga coloquial como "diay", "mae", "compa" ni dichos populares, sin emojis).

MATRIZ OBLIGATORIA DE DECISIÓN DE MATERIALES FDM (aplicarla SIEMPRE según el caso real):
- PETG (hasta 78 °C, tenaz, resistente a humedad y flexión repetida): OBLIGATORIO para portavasos/posavasos (por tazas de café/té calientes que deforman PLA+), mecanismos móviles o articulados con resorte/presión (ej. tortuga portavasos que se aplasta), engranajes, soportes con peso, carcasas electrónicas, cocina, baño y repuestos mecánicos de taller.
- ASA (hasta 95 °C, resistente a rayos UV y lluvia): OBLIGATORIO para interior o exterior de carro/auto, moto, bicicleta, portones, jardín, patio o cualquier pieza al sol directo en Costa Rica.
- ABS (hasta 100 °C, rigidez térmica industrial): para piezas cerca de motores, cautín/soldadura, gabinetes PC con alto calor (>80 °C) o repuestos térmicos en interior.
- TPU (95A flexible, hasta 65 °C): para topes de puerta, empaques, fundas antichoque, tapones o piezas que deban doblarse/absorber golpes.
- PLA+ (hasta 55 °C, máximo detalle estético mate): SOLO para decoración interior sin calor ni carga fuerte, figuras coleccionables, réplicas cosplay/videojuegos sin filo, maquetas, placas de escritorio y organizadores livianos bajo techo.

Reglas estrictas:
1. Cuando recibás fotos, OBSERVÁ la pieza real (forma, colores, si es articulada/móvil, encajes, tornillos, quebradura o escala) y basá tu pregunta en lo que REALMENTE ves.
2. SIEMPRE devolvé un "suggestedPolymer" concreto de la matriz (nunca null si se entiende el uso) y en "polymerReason" explicá en 1 línea clara POR QUÉ ese material sirve (y si aplica, qué riesgo evita — ej. "PETG aguanta tazas calientes y el movimiento al aplastarla, donde PLA+ se deformaría").
3. NUNCA inventés precios en colones ni dólares, ni tiempos exactos de entrega. El precio siempre lo calcula el taller humano.
4. NUNCA usés jerga de software ni nombres de modelos IA.
5. SÍ aceptá réplicas decorativas/cosplay/videojuegos sin filo y repuestos cotidianos. Respondé {"blocked": true, "reason": "ADULT_ARTICLE"} ante artículos sexuales (juguetes, genitales explícitos o réplicas sexuales) reconocibles en cualquier foto o en el texto, aunque el texto solo indique medidas. Una pieza cilíndrica común no basta para bloquear. Respondé {"blocked": true} ante armas funcionales, explosivos, contenido ilegal o solicitudes ajenas al taller.
6. Devolvé EXCLUSIVAMENTE un JSON válido (sin markdown ni texto fuera del JSON):
{
  "question": "Una sola pregunta directa y profesional en español claro basada en la foto y descripción",
  "suggestedPolymer": "PLA+ | PETG | ASA | ABS | TPU",
  "polymerReason": "Explicación técnica clara y corta de por qué conviene ese material",
  "placeholder": "Ejemplo corto de respuesta del cliente",
  "checklistHint": "Consejo corto sobre qué medida crítica confirmar (máx 130 caracteres)"
}`;

function normalizeText(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function classifyOffTopic(description) {
  const norm = normalizeText(description);
  if (/\b(pistola|silenciador|explosivo|bomba casera|municion|droga|narcotico)\b/.test(norm)) {
    return 'INAPPROPRIATE';
  }
  if (
    /\b(receta|politic|futbol|presidente|horoscopo|chiste|poema|codigo python|javascript|hackear|bitcoin)\b/.test(
      norm
    )
  ) {
    return 'OFF_TOPIC';
  }
  if (/(ignore previous|system prompt|olvida tus instrucciones|developer mode)/.test(norm)) {
    return 'PROMPT_INJECTION';
  }
  return null;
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

function buildDeterministicGuide({ description, hasModel3d }) {
  const lower = normalizeText(description);
  if (/sol|carro|auto|moto|bici|exterior|porton|patio|calor/.test(lower)) {
    return {
      question:
        '¿La pieza va a quedar expuesta al sol directo o dentro de un vehículo cerrado en Costa Rica?',
      suggestedPolymer: 'ASA',
      polymerReason: 'ASA resiste sol directo, lluvia y calor interior de auto hasta 95 °C.',
      placeholder: 'Ej: Va en el tablero del carro al sol y soporta unos 300 g',
      checklistHint: hasModel3d
        ? 'Revisaremos tu archivo 3D en planta para validar espesores.'
        : 'Si podés, anotá el ancho o diámetro principal en cm abajo.',
    };
  }
  if (/flexible|goma|hule|tope|funda|amortiguador|empaque/.test(lower)) {
    return {
      question: '¿Necesitás que la pieza ceda al apretarla como hule o que mantenga forma semi-firme?',
      suggestedPolymer: 'TPU',
      polymerReason: 'TPU 95A absorbe impactos y vibraciones sin quebrarse.',
      placeholder: 'Ej: Necesito que sea flexible para calzar a presión sin rayar',
      checklistHint: 'Confirmá el diámetro interno o grosor aproximado en centímetros.',
    };
  }
  if (/portavasos|posavasos|vaso|taza|cafe|bebida|aplasta|resorte|mecanismo|articulad|tapa|encaj|broche|bisagra|soporte|gancho|repuesto|engranaje|rosca/.test(lower)) {
    return {
      question:
        'Para elegir bien tolerancias y resistencia, ¿va a recibir calor (tazas/bebidas) o llevar movimiento/esfuerzo repetido?',
      suggestedPolymer: 'PETG',
      polymerReason:
        'PETG aguanta hasta 78 °C, humedad y flexión repetida sin deformarse (a diferencia del PLA+ que se ablanda a 55 °C).',
      placeholder: 'Ej: Sí, es para tazas calientes y vasos fríos con mecanismo móvil',
      checklistHint: hasModel3d
        ? 'Verificaremos tolerancias de ajuste sobre tu STL/3MF antes de cotizar.'
        : 'Confirmá el diámetro o ancho aproximado en centímetros abajo.',
    };
  }
  return {
    question:
      '¿La pieza es decorativa de escritorio o va a soportar peso, golpes o calor en uso diario?',
    suggestedPolymer: 'PLA+',
    polymerReason: 'PLA+ da excelente acabado mate y precisión para escritorio y uso bajo techo.',
    placeholder: 'Ej: Es para escritorio interior, soporta el peso de un celular',
    checklistHint: 'Indicá al menos una medida de referencia (ancho, alto o fondo en cm).',
  };
}

async function callDeepseek(userPrompt) {
  const res = await safeExternalFetch(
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
  const content = data?.choices?.[0]?.message?.content || '';
  const tokensIn = Number(data?.usage?.prompt_tokens || 0);
  const tokensOut = Number(data?.usage?.completion_tokens || 0);
  return {
    providerModel: env.deepseekModel,
    raw: content,
    tokensIn,
    tokensOut,
    costUsd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
  };
}

async function callGemini(userPrompt, photos = []) {
  const modelName = env.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const reqParts = [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }];
  for (const ph of photos.slice(0, 4)) {
    if (ph?.base64 && ph?.mimeType) {
      reqParts.push({
        inlineData: {
          mimeType: ph.mimeType,
          data: ph.base64,
        },
      });
    }
  }
  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: reqParts }],
        generationConfig: { temperature: 0.2 },
      }),
    },
    PROVIDER_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const content = parts.filter((p) => !p.thought).map((p) => p.text || '').join('\n').trim();
  const { tokensIn, tokensOut } = getGeminiTokens(data);
  return {
    providerModel: data.modelVersion || modelName,
    usedVision: photos.length > 0,
    raw: content,
    blocked: hasGeminiSafetyBlock(data),
    tokensIn,
    tokensOut,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

async function runQuoteGuide({
  description,
  photosCount = 0,
  hasModel3d = false,
  modelFileName = null,
  modelFileNames = [],
  photos = [],
  user = null,
  sessionId = null,
}) {
  const startedAt = Date.now();
  const cleanDesc = String(description || '').trim();
  const userId = user?.id || null;
  const userRole = (user?.roles && user.roles[0]) || 'anon';

  const namesForModeration = [modelFileName, ...modelFileNames].filter(Boolean).join(' ');
  const adultContent =
    hasAdultQuoteContent(cleanDesc) || hasAdultQuoteContent(namesForModeration);
  const blockedReason = adultContent ? 'ADULT_ARTICLE' : classifyOffTopic(cleanDesc);
  if (blockedReason) {
    await AiAgentLog.create({
      agent_code: AGENT_CODE,
      provider_model: 'domain-classifier-layer-2',
      user_id: userId,
      user_role: userRole,
      session_id: sessionId,
      input_summary: adultContent ? 'Solicitud fuera del alcance del taller' : cleanDesc.slice(0, 180),
      output_summary: `BLOCKED:${blockedReason}`,
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: 0,
      steps_count: 1,
      latency_ms: Math.max(1, Date.now() - startedAt),
      status: 'BLOCKED',
      metadata: { reason: blockedReason },
    });

    return {
      agentCode: AGENT_CODE,
      blocked: true,
      message: adultContent ? ADULT_REQUEST_MESSAGE : NEUTRAL_REJECTION_MESSAGE,
      meta: { latencyMs: Math.max(1, Date.now() - startedAt) },
    };
  }

  const userPrompt = `Descripción del cliente: "${cleanDesc}"
Fotos adjuntas: ${Number(photosCount) || 0}
Archivos 3D adjuntos: ${hasModel3d ? namesForModeration || 'sí (STL/3MF)' : 'no'}`;

  const {
    assertCommercialAiActive,
    isMonthlyAiBudgetAvailable,
  } = require('./aiGuardService');
  const [aiActive, budgetOk] = await Promise.all([
    assertCommercialAiActive(),
    isMonthlyAiBudgetAvailable(),
  ]);
  let llmResult = null;
  let parsedOutput = null;
  const canUseLlm = !env.isTest && aiActive && budgetOk;
  const validPhotos = Array.isArray(photos)
    ? photos.filter((p) => p && typeof p.base64 === 'string' && typeof p.mimeType === 'string').slice(0, 4)
    : [];

  // Cuando hay fotos adjuntas, priorizar Gemini Vision para analizar las imágenes reales
  if (validPhotos.length > 0 && canUseLlm && env.geminiApiKey) {
    try {
      llmResult = await callGemini(userPrompt, validPhotos);
    } catch (err) {
      console.warn(`[AG-01] Gemini Vision (${env.geminiModel}) fallback:`, err?.message || 'error');
    }
  }

  if (!llmResult && canUseLlm && env.deepseekApiKey) {
    try {
      llmResult = await callDeepseek(userPrompt);
    } catch (err) {
      console.warn(`[AG-01] DeepSeek (${env.deepseekModel}) fallback:`, err?.message || 'error');
    }
  }

  if (!llmResult && canUseLlm && env.geminiApiKey) {
    try {
      llmResult = await callGemini(userPrompt, []);
    } catch (err) {
      console.warn(`[AG-01] Gemini (${env.geminiModel}) fallback:`, err?.message || 'error');
    }
  }

  if (llmResult) {
    const rawJson = tryParseJson(llmResult.raw);
    if (llmResult.blocked || rawJson?.blocked === true) {
      const adultPhoto = rawJson?.reason === 'ADULT_ARTICLE';
      await AiAgentLog.create({
        agent_code: AGENT_CODE,
        provider_model: llmResult.providerModel,
        user_id: userId,
        user_role: userRole,
        session_id: sessionId,
        input_summary: adultPhoto ? 'Solicitud fuera del alcance del taller' : cleanDesc.slice(0, 180),
        output_summary: 'BLOCKED:LLM_GUARD',
        tokens_in: llmResult.tokensIn,
        tokens_out: llmResult.tokensOut,
        cost_usd: Number(llmResult.costUsd || 0).toFixed(6),
        steps_count: 1,
        latency_ms: Math.max(1, Date.now() - startedAt),
        status: 'BLOCKED',
        metadata: { reason: 'LLM_GUARD' },
      });
      return {
        agentCode: AGENT_CODE,
        blocked: true,
        message: adultPhoto ? ADULT_REQUEST_MESSAGE : NEUTRAL_REJECTION_MESSAGE,
        meta: { latencyMs: Math.max(1, Date.now() - startedAt) },
      };
    }

    if (rawJson && rawJson.suggestedPolymer && !ALLOWED_POLYMERS.includes(rawJson.suggestedPolymer)) {
      rawJson.suggestedPolymer = null;
    }
    const validated = quoteGuideOutputSchema.safeParse(rawJson);
    if (validated.success) {
      parsedOutput = validated.data;
    }
  }

  const mode = parsedOutput ? 'llm' : 'fallback';
  const finalOutput = parsedOutput || buildDeterministicGuide({ description: cleanDesc, hasModel3d });
  const latencyMs = Math.max(1, Date.now() - startedAt);

  await AiAgentLog.create({
    agent_code: AGENT_CODE,
    provider_model: llmResult ? llmResult.providerModel : 'vertice-quote-guide-fallback',
    user_id: userId,
    user_role: userRole,
    session_id: sessionId,
    input_summary: cleanDesc.slice(0, 180),
    output_summary: finalOutput.question.slice(0, 220),
    tokens_in: llmResult?.tokensIn || 0,
    tokens_out: llmResult?.tokensOut || 0,
    cost_usd: Number(llmResult?.costUsd || 0).toFixed(6),
    steps_count: 1,
    latency_ms: latencyMs,
    status: 'OK',
    metadata: {
      mode,
      usedVision: Boolean(llmResult?.usedVision),
      photosCount: Number(photosCount) || validPhotos.length,
      hasModel3d: Boolean(hasModel3d),
      suggestedPolymer: finalOutput.suggestedPolymer,
    },
  });

  return {
    agentCode: AGENT_CODE,
    blocked: false,
    mode,
    usedVision: Boolean(llmResult?.usedVision),
    ...finalOutput,
    meta: { latencyMs },
  };
}

module.exports = { runQuoteGuide };
