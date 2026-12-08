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
const { recordAudit } = require('./auditService');
const haciendaService = require('./haciendaService');
const storageService = require('./storageService');

const AGENT_CODE = 'AG-04';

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
      extractXmlTag(block, 'MontoTotalLinea') || extractXmlTag(block, 'SubTotal') || qty * unitPrice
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

function formatInvoice(row) {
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
  return rows.map(formatInvoice);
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

  if (file && file.buffer) {
    const ext = (file.originalname || '').split('.').pop()?.toLowerCase() || 'bin';
    if (ext === 'xml' || (file.mimetype || '').includes('xml')) {
      parsed = parseHaciendaXml(file.buffer.toString('utf8'));
      extractionSource = 'hacienda-xml-v4.4';
    } else {
      extractionSource = 'document-draft-elena';
      const fallbackTotal = Number(manual?.totalOrig || 0);
      parsed = {
        supplierName: manual?.supplierName || file.originalname.replace(/\.[^.]+$/, ''),
        supplierTaxId: manual?.supplierTaxId || '',
        invoiceNumber: manual?.invoiceNumber || `DOC-${Date.now().toString().slice(-5)}`,
        invoiceDate: manual?.invoiceDate || new Date().toISOString().slice(0, 10),
        currency: manual?.currency === 'USD' ? 'USD' : 'CRC',
        xmlRate: null,
        subtotalOrig: fallbackTotal > 0 ? Math.round(fallbackTotal / 1.13) : 0,
        discountOrig: 0,
        taxOrig: fallbackTotal > 0 ? fallbackTotal - Math.round(fallbackTotal / 1.13) : 0,
        totalOrig: fallbackTotal,
        lines: Array.isArray(manual?.lines) && manual.lines.length > 0
          ? manual.lines
          : [
              {
                sku: 'FIL-NUEVO',
                description: `Compra según ${file.originalname}`,
                qty: 1,
                unitPriceOrig: fallbackTotal,
                lineTotalOrig: fallbackTotal,
              },
            ],
      };
    }

    try {
      filePath = await storageService.uploadPrivateFile({
        folder: 'supplier-invoices',
        buffer: file.buffer,
        contentType: file.mimetype || 'application/octet-stream',
        ext,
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
    throw new AppError(400, 'INVOICE_INPUT_REQUIRED', 'Subí un XML, PDF, foto o ingresá los datos de la factura');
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

  await AiAgentLog.create({
    agent_code: AGENT_CODE,
    provider_model: extractionSource,
    user_id: actorId || null,
    user_role: actorRole || 'taller',
    session_id: row.invoice_number || row.id,
    input_summary: `Lectura factura ${parsed.supplierName} (${parsed.currency})`,
    output_summary: `${enrichedItems.length} líneas · Total ₡${toCrc(parsed.totalOrig)}`,
    tokens_in: 0,
    tokens_out: 0,
    cost_usd: 0,
    steps_count: 1,
    latency_ms: Math.max(1, Date.now() - startedAt),
    status: 'OK',
    metadata: { invoiceId: row.id, haciendaVerified, extractionSource },
  });

  return formatInvoice(row);
}

async function confirmSupplierInvoice({ invoiceId, itemsMapping, actorId, actorRole, ip }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await SupplierInvoice.findByPk(invoiceId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!inv) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Factura de proveedor no encontrada');
    }
    if (inv.status !== 'BORRADOR') {
      throw new AppError(400, 'INVOICE_ALREADY_PROCESSED', 'Esta factura ya fue contabilizada o descartada');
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
              movement_type: 'ENTRADA',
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
        const sku = `${String(item.sku || 'INS').slice(0, 26)}-${Date.now().toString().slice(-4)}`;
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
            movement_type: 'ENTRADA',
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
      updatedItems.push(item);
    }

    await inv.update(
      {
        extracted_items: updatedItems,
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
    throw new AppError(404, 'INVOICE_NOT_FOUND', 'Factura de proveedor no encontrada');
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

module.exports = {
  parseHaciendaXml,
  listSupplierInvoices,
  extractAndCreateInvoice,
  confirmSupplierInvoice,
  discardSupplierInvoice,
};
