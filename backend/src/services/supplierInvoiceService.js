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
const { getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const { getLatestAiUsageByEntity } = require('./aiUsageHistoryService');
const { validateImageBuffer } = require('../utils/fileValidator');
const { recordAudit } = require('./auditService');
const haciendaService = require('./haciendaService');
const storageService = require('./storageService');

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

function suggestLineDestination(line, supplies) {
  const desc = `${line.sku || ''} ${line.description || ''}`.toLowerCase();
  if (/guante|marcador|lanyard|limpia|alcohol|cinta|herramienta|bolsa|caja envio/.test(desc)) {
    return { action: 'EXPENSE_ONLY', supplyId: null };
  }
  const bySku = supplies.find(
    (s) => line.sku && s.sku.toLowerCase() === String(line.sku).toLowerCase()
  );
  if (bySku) return { action: 'LINK_SUPPLY', supplyId: bySku.id };

  const byPolymer = supplies.find((s) => {
    const poly = String(s.polymer || '').toLowerCase();
    return poly && desc.includes(poly);
  });
  if (byPolymer) return { action: 'LINK_SUPPLY', supplyId: byPolymer.id };

  return { action: 'CREATE_SUPPLY', supplyId: null };
}

function formatInvoice(row, aiUsage = null) {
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
    extractedItems: Array.isArray(row.extracted_items) ? row.extracted_items : [],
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
        const sku = `${String(item.sku || 'INS').slice(0, 22)}-${Date.now().toString().slice(-4)}-${updatedItems.length + 1}`;
        const createdSupply = await Supply.create(
          {
            sku,
            name: String(item.description || 'Insumo nuevo').slice(0, 140),
            supply_type: 'FILAMENTO',
            polymer: /asa/i.test(item.description)
              ? 'ASA'
              : /petg/i.test(item.description)
              ? 'PETG'
              : /tpu/i.test(item.description)
              ? 'TPU'
              : /abs/i.test(item.description)
              ? 'ABS'
              : 'PLA+',
            cost_crc: unitCostCrc || 9500,
            price_crc: Math.round((unitCostCrc || 9500) * 1.35),
            stock_qty: qty,
            min_stock: 3,
            is_active: true,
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

module.exports = {
  parseHaciendaXml,
  listSupplierInvoices,
  extractAndCreateInvoice,
  confirmSupplierInvoice,
  discardSupplierInvoice,
  getSupplierInvoiceFile,
};
