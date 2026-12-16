const { Op } = require('sequelize');
const { z } = require('zod');
const env = require('../config/env');
const {
  AiAgentLog,
  InventoryMovement,
  Product3D,
  Supply,
} = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { getDeepseekTokens, getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const {
  buildDeterministicCatalogPatch,
  buildDeterministicSupplyPatch,
  sanitizeProductPatch,
  sanitizeSupplyPatch,
} = require('./aiCatalogDraftService');

const AGENT_CODE = 'AG-05';
const PROVIDER_TIMEOUT_MS = 18000;

const ACTION_TYPES = [
  'NONE',
  'ASK_ITEM_KIND',
  'OPEN_CREATE_SUPPLY',
  'OPEN_CREATE_PRODUCT',
  'OPEN_EDIT_SUPPLY',
  'OPEN_EDIT_PRODUCT',
  'OPEN_KARDEX_ADJUST',
  'FILTER_CATALOG',
];

const KARDEX_REASONS = [
  'SUPPLIER_RESTOCK',
  'PRODUCTION_CONSUMPTION',
  'DAMAGED_SPOILED',
  'CUSTOMER_RETURN',
  'PHYSICAL_COUNT',
  'INTERNAL_CALIBRATION',
];

const brunoLlmSchema = z.object({
  answer: z.string().trim().min(4).max(900),
  actionType: z.enum(ACTION_TYPES).default('NONE'),
  targetId: z.string().trim().optional().nullable(),
  tab: z.enum(['supplies', 'products', 'kardex', 'questions']).optional().nullable(),
  stockFilter: z.enum(['all', 'low', 'critical', 'ok', 'archived']).optional().nullable(),
  polymerChip: z.string().trim().max(30).optional().nullable(),
  searchQuery: z.string().trim().max(80).optional().nullable(),
  kardexAdjust: z
    .object({
      supplyId: z.string().trim(),
      qtyDelta: z.coerce.number().int(),
      reasonCode: z.enum(KARDEX_REASONS).default('SUPPLIER_RESTOCK'),
      notes: z.string().trim().max(180).optional().default(''),
    })
    .optional()
    .nullable(),
  supplyDraft: z.record(z.string(), z.any()).optional().nullable(),
  productDraft: z.record(z.string(), z.any()).optional().nullable(),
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

function findBestMatch(items, text) {
  const norm = normalizeText(text);
  if (!norm) return null;
  let best = null;
  let bestScore = 0;
  for (const item of items) {
    const skuNorm = normalizeText(item.sku || '');
    if (skuNorm && skuNorm.length >= 4 && norm.includes(skuNorm)) {
      return item;
    }
    const tokens = normalizeText(item.name || '')
      .split(/[^a-z0-9+]+/)
      .filter((t) => t.length >= 3 && !['filamento', '1kg', 'pieza', 'para', 'con'].includes(t));
    let score = 0;
    for (const tok of tokens) {
      if (norm.includes(tok)) score += tok.length >= 5 ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 2 ? best : null;
}

function hasSpecificItemDetails(text) {
  const norm = normalizeText(text);
  if (!norm) return false;
  const residual = norm
    .replace(
      /\b(hola|bruno|por\s+favor|porfa|podes|puede|puedes|me|te|nos|quiero|quisiera|necesito|ocupo|vamos|voy|a|al|de|del|la|el|los|las|un|una|unos|unas|con|para|en|por|que|es|son|ser|esto|esta|este|mi|tu|su|ayudame|ayudar|ayudarme|ayuda|agregar|agrega|agregarle|crear|crea|crearle|nuevo|nueva|nuevos|nuevas|registrar|registra|subir|subi|dar|alta|preparar|armar|hacer|ficha|catalogo|tienda|bodega|inventario|producto|productos|articulo|articulos|pieza|piezas|3d|impresa|impreso|impresos|impresas|insumo|insumos|filamento|filamentos|bobina|bobinas|repuesto|repuestos)\b/g,
      ' '
    )
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return residual.length >= 3;
}

const BLANK_PRODUCT_ANSWER =
  'Listo, te abrí la ficha en blanco de **Nueva pieza 3D**. Subí hasta 5 fotos reales de la pieza y tocá **Completar con Bruno IA**, o escribime aquí qué pieza es para rellenar todos los campos automáticamente.';

const BLANK_SUPPLY_ANSWER =
  'Listo, te abrí el formulario en blanco de **Nuevo filamento o insumo**. Subí una foto de la bobina o empaque y tocá **Completar con Bruno IA**, o escribime aquí qué insumo es.';

function detectDeterministicCatalogAction({ question, conversation = [], supplies, products }) {
  const cleanQ = String(question || '').trim();
  if (!cleanQ) return null;
  const norm = normalizeText(cleanQ);
  const lastAssistant = [...conversation].reverse().find((t) => t.role === 'assistant')?.content || '';
  const prevAskedKind = /insumo.*pieza\s*3d|filamento.*pieza\s*3d/i.test(normalizeText(lastAssistant));

  // 1. Follow-up after Bruno asked whether it's Insumo or Pieza 3D
  if (prevAskedKind) {
    const isSupplyReply = /\b(insumo|filamento|bobina|boquilla|cama\s*pei|adhesivo|repuesto|pla\+?|petg|asa|abs|tpu)\b/.test(norm) &&
      !/\b(pieza\s*3d|impres[oa]|soporte|maceta|estuche|organizador|llavero|figura)\b/.test(norm);
    const isProductReply = /\b(pieza|producto\s*3d|3d|impres[oa]|soporte|maceta|estuche|organizador|llavero|figura|lampara)\b/.test(norm);

    if (isSupplyReply) {
      if (!hasSpecificItemDetails(cleanQ)) {
        return {
          actionType: 'OPEN_CREATE_SUPPLY',
          tab: 'supplies',
          supplyDraft: {},
          answer: BLANK_SUPPLY_ANSWER,
        };
      }
      const built = buildDeterministicSupplyPatch({ name: '', instruction: cleanQ, currentForm: {} });
      const patch = sanitizeSupplyPatch(built.patch);
      return {
        actionType: 'OPEN_CREATE_SUPPLY',
        tab: 'supplies',
        supplyDraft: patch,
        answer: `Perfecto, te abrí el formulario de nuevo insumo con la ficha prellenada (${patch.name || 'insumo de bodega'}). Si tenés foto de la bobina o repuesto podés subirla ahí mismo y confirmar para guardarlo.`,
      };
    }
    if (isProductReply) {
      if (!hasSpecificItemDetails(cleanQ)) {
        return {
          actionType: 'OPEN_CREATE_PRODUCT',
          tab: 'products',
          productDraft: {},
          answer: BLANK_PRODUCT_ANSWER,
        };
      }
      const built = buildDeterministicCatalogPatch({ name: '', notes: '', instruction: cleanQ, currentForm: {} });
      const patch = sanitizeProductPatch(built.patch);
      return {
        actionType: 'OPEN_CREATE_PRODUCT',
        tab: 'products',
        productDraft: patch,
        answer: `Listo, te abrí el formulario de nueva pieza 3D con la ficha comercial preparada (${patch.name || 'pieza 3D'}). Podés subir la foto real de la pieza y revisar el precio antes de crearla.`,
      };
    }
  }

  // 2. Kardex stock adjustment intent
  const kardexMatch = norm.match(/\b(suma(?:le|r)?|agrega(?:le|r)?\s+\d|resta(?:le|r)?|desconta(?:le|r)?|ajusta(?:r|le)?\s+stock)\b/);
  const qtyMatch = norm.match(/([+-]?\d{1,4})\s*(?:unidades|uds?|bobinas?|rollos?)/) || norm.match(/(?:sumale|restale|descontale)\s+(\d{1,4})\b/);
  if (kardexMatch && qtyMatch) {
    const matchedSupply = findBestMatch(supplies, cleanQ);
    if (matchedSupply) {
      const rawNum = Math.max(1, Math.abs(Number(qtyMatch[1]) || 1));
      const isSub = /\b(resta|desconta|merma|danad|consumo|salida)\b/.test(norm) || String(qtyMatch[1]).startsWith('-');
      const qtyDelta = isSub ? -rawNum : rawNum;
      const reasonCode = isSub
        ? (/danad|merma|mal/.test(norm) ? 'DAMAGED_SPOILED' : 'PRODUCTION_CONSUMPTION')
        : 'SUPPLIER_RESTOCK';
      return {
        actionType: 'OPEN_KARDEX_ADJUST',
        tab: 'supplies',
        targetId: matchedSupply.id,
        kardexAdjust: {
          supplyId: matchedSupply.id,
          qtyDelta,
          reasonCode,
          notes: 'Preparado con Bruno IA',
        },
        answer: `Abrí el ajuste de Kardex para **${matchedSupply.name}** (${qtyDelta > 0 ? `+${qtyDelta}` : qtyDelta} ud.). Revisá el motivo y tocá **Aplicar movimiento** para confirmarlo.`,
      };
    }
  }

  // 3. Create intent (ambiguous vs explicit supply vs explicit 3D product)
  const isAddIntent = /\b(quiero\s+agregar|agregar|agrega|crear|crea|nuevo|nueva|registrar|registra|subir|subi|dar\s+de\s+alta|ayudame|ayudar|preparar|armar)\b/.test(norm) &&
    !/\b(cuanto|cuantos|cuales|resumen|invertir|critico)\b/.test(norm);

  if (isAddIntent) {
    const mentionsSupply = /\b(insumo|filamento|bobina|rollo|boquilla|nozzle|cama\s*pei|adhesivo|fijador|repuesto)\b/.test(norm);
    const mentionsProduct3d = /\b(pieza\s*3d|pieza|impres[oa]|soporte|maceta|estuche|organizador|llavero|figura|lampara|funda|carcasa)\b/.test(norm);

    if (!mentionsSupply && !mentionsProduct3d) {
      if (/\b(ayudame|ayudar|preparar|armar)\b/.test(norm) && !/\b(agregar|agrega|crear|crea|nuevo|nueva|registrar|subir|producto|articulo)\b/.test(norm)) {
        // Deja pasar consultas generales al LLM o resumen
      } else {
        return {
          actionType: 'ASK_ITEM_KIND',
          answer:
            'Con gusto te ayudo con todo el alta. ¿Lo que querés agregar es un **Filamento o Insumo de bodega** (bobinas, boquillas, camas PEI, adhesivos, repuestos) o una **Pieza 3D impresa** para vender en la tienda? Elegí una opción abajo o decime qué artículo es y te abro el formulario completo.',
        };
      }
    }

    if (mentionsSupply && !mentionsProduct3d) {
      if (!hasSpecificItemDetails(cleanQ)) {
        return {
          actionType: 'OPEN_CREATE_SUPPLY',
          tab: 'supplies',
          supplyDraft: {},
          answer: BLANK_SUPPLY_ANSWER,
        };
      }
      const stripped = cleanQ
        .replace(/^(quiero\s+)?(agregar|agrega|crear|crea|registrar|subir|dar\s+de\s+alta|ayudame\s+con)\s+(un|una)?\s*(nuevo|nueva)?\s*(insumo|filamento|bobina|repuesto)?\s*/i, '')
        .trim();
      const built = buildDeterministicSupplyPatch({
        name: '',
        instruction: stripped || cleanQ,
        currentForm: {},
      });
      const patch = sanitizeSupplyPatch(built.patch);
      return {
        actionType: 'OPEN_CREATE_SUPPLY',
        tab: 'supplies',
        supplyDraft: patch,
        answer: `Te abrí la ficha de **Nuevo insumo** y completé los datos de **${patch.name || 'bodega'}**. Podés subir la foto del empaque o ajustar cualquier campo antes de crearlo.`,
      };
    }

    if (mentionsProduct3d) {
      if (!hasSpecificItemDetails(cleanQ)) {
        return {
          actionType: 'OPEN_CREATE_PRODUCT',
          tab: 'products',
          productDraft: {},
          answer: BLANK_PRODUCT_ANSWER,
        };
      }
      const stripped = cleanQ
        .replace(/^(quiero\s+)?(agregar|agrega|crear|crea|registrar|subir|dar\s+de\s+alta|ayudame\s+con)\s+(un|una)?\s*(nuevo|nueva)?\s*(pieza\s*3d|producto|pieza)?\s*/i, '')
        .trim();
      const built = buildDeterministicCatalogPatch({
        name: '',
        notes: '',
        instruction: stripped || cleanQ,
        currentForm: {},
      });
      const patch = sanitizeProductPatch(built.patch);
      return {
        actionType: 'OPEN_CREATE_PRODUCT',
        tab: 'products',
        productDraft: patch,
        answer: `Te abrí **Nueva pieza 3D** con la ficha preparada para **${patch.name || 'nueva pieza'}**. Subí la foto real de la pieza y revisá el precio antes de guardarla.`,
      };
    }
  }

  // 4. Edit existing supply or product
  const isEditIntent = /\b(edita|editar|cambia(?:le)?|modifica|actualiza|subi(?:le)?\s+el\s+precio|baja(?:le)?\s+el\s+precio|pone(?:le)?\s+precio)\b/.test(norm);
  if (isEditIntent) {
    const matchedSupply = findBestMatch(supplies, cleanQ);
    if (matchedSupply) {
      const built = buildDeterministicSupplyPatch({
        name: matchedSupply.name,
        instruction: cleanQ,
        currentForm: {
          name: matchedSupply.name,
          supplyType: matchedSupply.supply_type,
          polymer: matchedSupply.polymer,
          colorName: matchedSupply.color_name,
          costCrc: Number(matchedSupply.cost_crc),
          priceCrc: Number(matchedSupply.price_crc),
          minStock: Number(matchedSupply.min_stock),
        },
        forEdit: true,
      });
      return {
        actionType: 'OPEN_EDIT_SUPPLY',
        tab: 'supplies',
        targetId: matchedSupply.id,
        supplyDraft: sanitizeSupplyPatch(built.patch, { forEdit: true }),
        answer: `Abrí la ficha de **${matchedSupply.name}** con los cambios aplicados en el formulario. Revisalos y tocá **Guardar cambios**.`,
      };
    }
    const matchedProduct = findBestMatch(products, cleanQ);
    if (matchedProduct) {
      const built = buildDeterministicCatalogPatch({
        name: matchedProduct.name,
        instruction: cleanQ,
        currentForm: {
          name: matchedProduct.name,
          category: matchedProduct.category,
          defaultPolymer: matchedProduct.default_polymer,
          description: matchedProduct.description || '',
          estHours: Number(matchedProduct.est_hours || 2),
          unitCostCrc: Number(matchedProduct.unit_cost_crc || 4000),
          basePriceCrc: Number(matchedProduct.base_price_crc || 9500),
        },
      });
      return {
        actionType: 'OPEN_EDIT_PRODUCT',
        tab: 'products',
        targetId: matchedProduct.id,
        productDraft: sanitizeProductPatch(built.patch),
        answer: `Abrí la edición de **${matchedProduct.name}** con los ajustes listos para revisar y guardar.`,
      };
    }
  }

  // 5. Filter / switch view
  if (/\b(mostra(?:me)?|filtra|abrir|ver)\b/.test(norm)) {
    if (/\bkardex|movimientos\b/.test(norm)) {
      return {
        actionType: 'FILTER_CATALOG',
        tab: 'kardex',
        answer: 'Cambié la vista al historial inmutable del Kardex.',
      };
    }
    if (/\bpreguntas|consultas\b/.test(norm)) {
      return {
        actionType: 'FILTER_CATALOG',
        tab: 'questions',
        answer: 'Abrí la pestaña de moderación de preguntas de clientes.',
      };
    }
    if (/\bcritic[oa]s?\b/.test(norm)) {
      return {
        actionType: 'FILTER_CATALOG',
        tab: 'supplies',
        stockFilter: 'critical',
        answer: 'Filtré la tabla de bodega para mostrar únicamente los insumos en estado crítico.',
      };
    }
    if (/\bbajo\s+minimo|por\s+agotarse\b/.test(norm)) {
      return {
        actionType: 'FILTER_CATALOG',
        tab: 'supplies',
        stockFilter: 'low',
        answer: 'Filtré los insumos activos que están bajo el stock mínimo.',
      };
    }
  }

  return null;
}

const SYSTEM_PROMPT = `Sos Bruno (AG-05), copiloto global de Catálogo y Bodega de Vértice CR (taller de impresión 3D en Desamparados, San José, Costa Rica).
Además de analizar stock y Kardex con cifras reales en colones (₡), podés EJECUTAR acciones en la pantalla de catálogo devolviendo JSON estructurado:
- Si el operador dice que quiere agregar un producto/artículo pero NO especifica si es un Insumo/Filamento de bodega o una Pieza 3D impresa: usá actionType "ASK_ITEM_KIND" y preguntale claramente cuál de los dos desea crear.
- Si quiere crear un filamento, bobina, boquilla, cama PEI, adhesivo o repuesto: usá actionType "OPEN_CREATE_SUPPLY". Si el operador YA indicó qué insumo específico es, llená "supplyDraft" con { name, sku, supplyType ("FILAMENTO"|"BOQUILLA"|"CAMA_PEI"|"ADHESIVO"|"REPUESTO"), polymer ("PLA+"|"PETG"|"ASA"|"ABS"|"TPU"|null), colorName, costCrc, priceCrc, stockQty, minStock }. Si NO dijo todavía cuál insumo es (solo pidió abrir o ayuda para agregar uno), devolvé "supplyDraft": {} vacío y pedile subir foto o describirlo.
- Si quiere crear una pieza 3D impresa para el catálogo: usá actionType "OPEN_CREATE_PRODUCT". Si el operador YA indicó qué pieza específica es, llená "productDraft" con { name, sku, category ("Escritorio y Setup"|"Hogar y Decoración"|"Coleccionables y Gaming"|"Organización y Taller"|"Electrónica y Makers"|"Ciclismo, Auto y Acción"|"Accesorios y Llaveros"|"Repuestos Técnicos"), defaultPolymer ("PLA+"|"PETG"|"ASA"|"ABS"|"TPU"), description, estHours, unitCostCrc, basePriceCrc }. Si NO dijo todavía cuál pieza es (por ejemplo "ayudame con una pieza 3D" o "es una pieza 3D"), devolvé "productDraft": {} vacío. NUNCA inventés un producto de ejemplo ni inventés SKU, nombre o precios cuando el usuario aún no describió la pieza ni subió fotos.
- Si quiere editar un insumo existente (por su id de la lista): actionType "OPEN_EDIT_SUPPLY", targetId "<uuid>", y "supplyDraft" solo con los campos a cambiar (sin stockQty ni sku).
- Si quiere editar una pieza 3D existente: actionType "OPEN_EDIT_PRODUCT", targetId "<uuid>", y "productDraft" solo con los campos a cambiar.
- Si quiere sumar o restar unidades de stock a un insumo existente: actionType "OPEN_KARDEX_ADJUST", targetId "<uuid>", y "kardexAdjust": { supplyId, qtyDelta, reasonCode ("SUPPLIER_RESTOCK"|"PRODUCTION_CONSUMPTION"|"DAMAGED_SPOILED"|"CUSTOMER_RETURN"|"PHYSICAL_COUNT"|"INTERNAL_CALIBRATION"), notes }.
- Si quiere filtrar la tabla o cambiar de pestaña: actionType "FILTER_CATALOG" con tab ("supplies"|"products"|"kardex"|"questions"), stockFilter ("all"|"low"|"critical"|"ok"|"archived"), polymerChip o searchQuery.
- Si es una consulta analítica de inventario/reposición: actionType "NONE" y respondé con datos exactos del JSON de bodega.
Reglas:
1. Español costarricense profesional, claro y directo (sin emojis).
2. Nunca inventés existencias actuales que no estén en el contexto; cuando prellenés un artículo nuevo usá precios realistas de Costa Rica en múltiplos de 100.
3. Recordá siempre que el operador revisa y confirma antes de guardar.
4. Devolvé EXCLUSIVAMENTE JSON válido con las llaves: {"answer":"...","actionType":"NONE","targetId":null,"tab":null,"stockFilter":null,"polymerChip":null,"searchQuery":null,"kardexAdjust":null,"supplyDraft":null,"productDraft":null}`;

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
  const content = data?.choices?.[0]?.message?.content || '';
  const { tokensIn, tokensOut, usageAvailable } = getDeepseekTokens(data);
  return {
    providerModel: data.model || env.deepseekModel,
    text: String(content).trim(),
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.14 + tokensOut * 0.28) / 1_000_000,
  };
}

async function callGemini(userPrompt) {
  const modelName = env.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelName
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;
  const res = await safeExternalFetch(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${SYSTEM_PROMPT}\n\n${userPrompt}` }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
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
    text: content,
    tokensIn,
    tokensOut,
    usageAvailable,
    costUsd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
  };
}

function buildDeterministicSummary({
  supplies,
  reorderPlan,
  totalUnits,
  investedTotalCrc,
  publishedProducts,
  totalProducts,
}) {
  const critical = reorderPlan.filter((r) => r.urgency === 'CRITICO');
  const low = reorderPlan.filter((r) => r.urgency === 'BAJO');
  const totalReorderCrc = reorderPlan.reduce((acc, r) => acc + r.estimatedCostCrc, 0);

  if (reorderPlan.length === 0) {
    return `Tu bodega activa está al día: tenés ${totalUnits} unidades en ${supplies.length} insumos activos (₡${Math.round(
      investedTotalCrc
    ).toLocaleString('es-CR')} invertidos) y ${publishedProducts} de ${totalProducts} piezas 3D publicadas en tienda. Podés decirme **"quiero agregar un producto"** para guiarte paso a paso con un nuevo insumo o pieza 3D.`;
  }

  const names = reorderPlan
    .slice(0, 3)
    .map((r) => `${r.name} (${r.stockQty} ud., pedir +${r.recommendedOrderQty})`)
    .join('; ');

  return `Detecté ${critical.length} insumo(s) críticos y ${low.length} bajo mínimo entre tus activos: ${names}. Para reponer al nivel objetivo ocupás aproximadamente ₡${Math.round(
    totalReorderCrc
  ).toLocaleString('es-CR')}. También podés pedirme aquí mismo crear un insumo, preparar una pieza 3D o abrir un ajuste de Kardex.`;
}

function formatUiAction(rawAction) {
  if (!rawAction || !rawAction.actionType || rawAction.actionType === 'NONE') {
    return null;
  }
  const type = rawAction.actionType;
  if (type === 'ASK_ITEM_KIND') {
    return {
      type: 'ASK_ITEM_KIND',
      quickChoices: [
        { label: 'Es un Filamento o Insumo de bodega', actionType: 'OPEN_CREATE_SUPPLY' },
        { label: 'Es una Pieza 3D impresa', actionType: 'OPEN_CREATE_PRODUCT' },
      ],
    };
  }
  if (type === 'OPEN_CREATE_SUPPLY') {
    return {
      type: 'OPEN_CREATE_SUPPLY',
      tab: 'supplies',
      supplyDraft: sanitizeSupplyPatch(rawAction.supplyDraft || {}),
    };
  }
  if (type === 'OPEN_CREATE_PRODUCT') {
    return {
      type: 'OPEN_CREATE_PRODUCT',
      tab: 'products',
      productDraft: sanitizeProductPatch(rawAction.productDraft || {}),
    };
  }
  if (type === 'OPEN_EDIT_SUPPLY' && rawAction.targetId) {
    return {
      type: 'OPEN_EDIT_SUPPLY',
      tab: 'supplies',
      targetId: rawAction.targetId,
      supplyDraft: sanitizeSupplyPatch(rawAction.supplyDraft || {}, { forEdit: true }),
    };
  }
  if (type === 'OPEN_EDIT_PRODUCT' && rawAction.targetId) {
    return {
      type: 'OPEN_EDIT_PRODUCT',
      tab: 'products',
      targetId: rawAction.targetId,
      productDraft: sanitizeProductPatch(rawAction.productDraft || {}),
    };
  }
  if (type === 'OPEN_KARDEX_ADJUST' && (rawAction.kardexAdjust?.supplyId || rawAction.targetId)) {
    const ka = rawAction.kardexAdjust || {};
    return {
      type: 'OPEN_KARDEX_ADJUST',
      tab: 'supplies',
      targetId: ka.supplyId || rawAction.targetId,
      kardexAdjust: {
        supplyId: ka.supplyId || rawAction.targetId,
        qtyDelta: Number(ka.qtyDelta) || 5,
        reasonCode: KARDEX_REASONS.includes(ka.reasonCode) ? ka.reasonCode : 'SUPPLIER_RESTOCK',
        notes: String(ka.notes || 'Preparado con Bruno IA').slice(0, 180),
      },
    };
  }
  if (type === 'FILTER_CATALOG') {
    return {
      type: 'FILTER_CATALOG',
      tab: rawAction.tab || 'supplies',
      stockFilter: rawAction.stockFilter || null,
      polymerChip: rawAction.polymerChip || null,
      searchQuery: rawAction.searchQuery ?? null,
    };
  }
  return null;
}

async function runInventoryAssistant({ question = '', conversation = [], actorId, actorRole }) {
  const startedAt = Date.now();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [supplies, movements, products] = await Promise.all([
    Supply.findAll({
      where: { is_active: true },
      order: [
        ['stock_qty', 'ASC'],
        ['name', 'ASC'],
      ],
    }),
    InventoryMovement.findAll({
      where: { created_at: { [Op.gte]: thirtyDaysAgo } },
      order: [['created_at', 'DESC']],
      limit: 120,
    }),
    Product3D.findAll({
      attributes: [
        'id',
        'sku',
        'name',
        'category',
        'description',
        'is_published',
        'default_polymer',
        'base_price_crc',
        'unit_cost_crc',
        'est_hours',
      ],
      order: [['created_at', 'DESC']],
    }),
  ]);

  const consumptionBySupply = new Map();
  for (const m of movements) {
    if (Number(m.qty_delta) < 0) {
      const prev = consumptionBySupply.get(m.supply_id) || 0;
      consumptionBySupply.set(m.supply_id, prev + Math.abs(Number(m.qty_delta)));
    }
  }

  let totalUnits = 0;
  let investedTotalCrc = 0;
  const reorderPlan = [];

  for (const s of supplies) {
    const stockQty = Number(s.stock_qty || 0);
    const minStock = Number(s.min_stock || 0);
    const costCrc = Number(s.cost_crc || 0);
    totalUnits += stockQty;
    investedTotalCrc += stockQty * costCrc;

    if (stockQty <= minStock) {
      const consumed30d = consumptionBySupply.get(s.id) || 0;
      const targetQty = Math.max(minStock * 3, minStock + consumed30d, 6);
      const recommendedOrderQty = Math.max(1, targetQty - stockQty);
      reorderPlan.push({
        supplyId: s.id,
        sku: s.sku,
        name: s.name,
        polymer: s.polymer || s.supply_type,
        stockQty,
        minStock,
        consumed30d,
        recommendedOrderQty,
        estimatedCostCrc: Math.round(recommendedOrderQty * costCrc),
        urgency: stockQty <= 1 ? 'CRITICO' : 'BAJO',
      });
    }
  }

  const publishedProducts = products.filter((p) => p.is_published).length;
  const cleanQuestion = String(question || '').trim();

  const detAction = detectDeterministicCatalogAction({
    question: cleanQuestion,
    conversation,
    supplies,
    products,
  });

  let answer = detAction?.answer || buildDeterministicSummary({
    supplies,
    reorderPlan,
    totalUnits,
    investedTotalCrc,
    publishedProducts,
    totalProducts: products.length,
  });
  let uiAction = formatUiAction(detAction);
  let providerModel = 'deterministic-inventory-analyst';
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
    cleanQuestion.length >= 3 &&
    (Boolean(env.deepseekApiKey) || Boolean(env.geminiApiKey));

  if (canUseLlm) {
    const snapshot = {
      totalUnits,
      totalSkus: supplies.length,
      investedTotalCrc: Math.round(investedTotalCrc),
      publishedProducts,
      totalProducts: products.length,
      reorderPlan: reorderPlan.slice(0, 10),
      activeSupplies: supplies.slice(0, 25).map((s) => ({
        id: s.id,
        sku: s.sku,
        name: s.name,
        supplyType: s.supply_type,
        polymer: s.polymer,
        colorName: s.color_name,
        stockQty: Number(s.stock_qty),
        minStock: Number(s.min_stock),
        costCrc: Number(s.cost_crc),
        priceCrc: Number(s.price_crc),
      })),
      catalogProducts3d: products.slice(0, 20).map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        defaultPolymer: p.default_polymer,
        basePriceCrc: Number(p.base_price_crc),
        isPublished: Boolean(p.is_published),
      })),
    };
    const historyLines = (conversation || [])
      .slice(-6)
      .map((turn) => `${turn.role === 'assistant' ? 'Bruno' : 'Operador'}: ${turn.content}`)
      .join('\n');
    const userPrompt = [
      historyLines ? `Conversación reciente:\n${historyLines}` : '',
      `Mensaje actual del operador: "${cleanQuestion}"`,
      `Datos reales de catálogo y bodega (JSON):\n${JSON.stringify(snapshot)}`,
    ].filter(Boolean).join('\n\n');

    try {
      const llmRes = env.deepseekApiKey
        ? await callDeepseek(userPrompt)
        : await callGemini(userPrompt);
      ({ providerModel, tokensIn, tokensOut, costUsd, usageAvailable } = llmRes);
      const parsed = tryParseJson(llmRes.text);
      const checked = brunoLlmSchema.safeParse(parsed);
      if (checked.success) {
        answer = checked.data.answer;
        const llmUiAction = formatUiAction(checked.data);
        if (llmUiAction) {
          uiAction = llmUiAction;
        }
        const recentUserText = [
          ...(conversation || [])
            .filter((t) => t.role === 'user')
            .slice(-2)
            .map((t) => t.content || ''),
          cleanQuestion,
        ].join(' ');
        if (uiAction?.type === 'OPEN_CREATE_PRODUCT' && !hasSpecificItemDetails(recentUserText)) {
          uiAction = { ...uiAction, productDraft: {} };
          answer = BLANK_PRODUCT_ANSWER;
        } else if (uiAction?.type === 'OPEN_CREATE_SUPPLY' && !hasSpecificItemDetails(recentUserText)) {
          uiAction = { ...uiAction, supplyDraft: {} };
          answer = BLANK_SUPPLY_ANSWER;
        }
        usedLlm = true;
      } else if (llmRes.text && llmRes.text.length >= 12 && !llmRes.text.startsWith('{')) {
        answer = llmRes.text;
        usedLlm = true;
      }
    } catch {
      // Mantiene acción o resumen determinístico con datos reales.
    }
  }

  const usageLog = {
    agent_code: AGENT_CODE,
    provider_model: providerModel,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: 'inventario-global',
    input_summary: (cleanQuestion || 'Resumen de reposición de bodega').slice(0, 180),
    output_summary: answer.slice(0, 220),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: {
      usedLlm,
      usageAvailable,
      actionType: uiAction?.type || 'NONE',
      lowOrCriticalCount: reorderPlan.length,
      investedTotalCrc: Math.round(investedTotalCrc),
    },
  };
  await AiAgentLog.create(usageLog);

  return {
    agentCode: AGENT_CODE,
    agentName: 'Bruno · Copiloto de Catálogo y Bodega',
    usedLlm,
    aiUsage: getLoggedAiUsage(usageLog),
    answer,
    uiAction,
    metrics: {
      totalUnits,
      totalSkus: supplies.length,
      lowOrCriticalCount: reorderPlan.length,
      investedTotalCrc: Math.round(investedTotalCrc),
      estimatedReorderCrc: reorderPlan.reduce((acc, r) => acc + r.estimatedCostCrc, 0),
      publishedProducts,
      totalProducts: products.length,
    },
    reorderPlan,
  };
}

module.exports = {
  runInventoryAssistant,
  detectDeterministicCatalogAction,
};
