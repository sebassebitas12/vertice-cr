const { AppError } = require('../utils/errors');
const { AiAgentLog, WorkshopSetting } = require('../models');
const { getGeminiTokens, getLoggedAiUsage } = require('../utils/aiUsage');
const orderService = require('../services/orderService');
const { notifyOrderPaid, notifyOrderReady } = require('../services/orderNotificationService');
const { generateQuotePreview } = require('../services/quoteModel3dService');
const { chatAboutQuoteModel } = require('../services/quoteModelAssistantService');
const quoteService = require('../services/quoteService');
const { notifyQuoteReady, notifyQuoteRejected } = require('../services/quoteNotificationService');
const catalogService = require('../services/catalogService');
const haciendaService = require('../services/haciendaService');
const communityService = require('../services/communityService');
const { estimateQuoteForWorkshop } = require('../services/aiQuoteEstimatorService');
const { runInventoryAssistant: runInventoryAssistantService } = require('../services/aiInventoryAnalystService');
const n8nWebhookService = require('../services/n8nWebhookService');
const supplierInvoiceService = require('../services/supplierInvoiceService');
const financialReportService = require('../services/financialReportService');
const campaignService = require('../services/campaignService');
const campaignCreativeService = require('../services/campaignCreativeService');
const aiDanteSecurityService = require('../services/aiDanteSecurityService');
const settingsAdminService = require('../services/settingsAdminService');
const auditQueryService = require('../services/auditQueryService');
const { generateOrderInvoicePdf } = require('../services/invoicePdfService');

function actorCtx(req) {
  return {
    actorId: req.user.id,
    actorRole: (req.user.roles || [])[0] || 'taller',
    ip: req.ip,
  };
}

async function getDashboardSummary(req, res, next) {
  try {
    const summary = await orderService.getDashboardSummary({
      range: req.query.range || '7d',
    });
    res.status(200).json(summary);
  } catch (err) {
    next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const items = await orderService.listAdminOrders(req.query);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function getOrderDetail(req, res, next) {
  try {
    const order = await orderService.getAdminOrderDetail(req.params.id);
    res.status(200).json({ order: orderService.formatOrder(order, { includeInternal: true }) });
  } catch (err) {
    next(err);
  }
}

async function downloadOrderInvoicePdf(req, res, next) {
  try {
    const order = await orderService.getAdminOrderDetail(req.params.id);
    const pdfBuffer = await generateOrderInvoicePdf(order);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="Comprobante-${order.order_code}.pdf"`
    );
    res.status(200).send(pdfBuffer);
  } catch (err) {
    next(err);
  }
}

async function downloadPaymentProof(req, res, next) {
  try {
    const file = await orderService.getPaymentProofDownload(req.params.id);
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.query.mode === 'signed' && file.signedUrl) {
      return res.status(200).json({
        signedUrl: file.signedUrl,
        expiresInSeconds: file.expiresInSeconds,
        filename: file.filename,
      });
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${file.filename.replace(/"/g, '')}"`
    );
    res.status(200).send(file.buffer);
  } catch (err) {
    next(err);
  }
}

async function advanceOrderStatus(req, res, next) {
  try {
    const order = await orderService.advanceOrderStatus({
      orderId: req.params.id,
      nextStatus: req.body.nextStatus,
      trackingCode: req.body.trackingCode || null,
      ...actorCtx(req),
    });
    if (order.status === 'LISTO') notifyOrderReady(order);
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function verifyPayment(req, res, next) {
  try {
    const order = await orderService.verifySinpePayment({
      paymentId: req.params.id,
      ...actorCtx(req),
    });
    notifyOrderPaid(order);
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function rejectPayment(req, res, next) {
  try {
    const result = await orderService.rejectSinpePayment({
      paymentId: req.params.id,
      reason: req.body.reason,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listQuotes(req, res, next) {
  try {
    const [items, settings] = await Promise.all([
      quoteService.listAdminQuoteRequests(req.query),
      WorkshopSetting.findByPk(1),
    ]);
    res.status(200).json({
      items,
      workshopRates: settings
        ? {
            machineRateCrcHour: Number(settings.machine_rate_crc_hour || 1150),
            defaultMarginPct: Number(settings.default_margin_pct || 35),
            defaultWastePct: Number(settings.default_waste_pct || 10),
            quoteValidityDays: Number(settings.quote_validity_days || 7),
            polymerRatesCrc: settings.polymer_rates_crc || {},
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
}

async function getQuote(req, res, next) {
  try {
    const quoteRequest = await quoteService.getQuoteRequestDetail(req.params.id, {
      userId: req.user.id,
      isStaff: true,
    });
    res.status(200).json({ quoteRequest });
  } catch (err) {
    next(err);
  }
}

async function downloadQuoteAttachment(req, res, next) {
  try {
    const file = await quoteService.getAttachmentDownload({
      requestId: req.params.id,
      attachmentId: req.params.attachmentId,
      userId: req.user.id,
      isStaff: true,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.query.mode === 'signed' && file.signedUrl) {
      return res.status(200).json({
        signedUrl: file.signedUrl,
        expiresInSeconds: file.expiresInSeconds,
        filename: file.filename,
      });
    }
    const isInlineImage = /^image\//i.test(file.mimeType || '');
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${isInlineImage ? 'inline' : 'attachment'}; filename="${file.filename.replace(/"/g, '')}"`
    );
    res.status(200).send(file.buffer);
  } catch (err) {
    next(err);
  }
}

async function saveQuotePreview(req, res, next) {
  try {
    const preview3d = await quoteService.saveQuotePreview(req.params.id, req.file, actorCtx(req));
    res.status(200).json({ preview3d });
  } catch (err) {
    next(err);
  }
}

async function saveQuoteDraft(req, res, next) {
  try {
    const quote = await quoteService.saveQuoteDraft(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ quote });
  } catch (err) {
    next(err);
  }
}

async function sendQuote(req, res, next) {
  try {
    const quote = await quoteService.approveAndSendQuote(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    const notification = await notifyQuoteReady(req.params.id, quote);
    res.status(200).json({ quote, notification });
  } catch (err) {
    next(err);
  }
}

async function resendQuoteEmail(req, res, next) {
  try {
    const request = await quoteService.getQuoteRequestDetail(req.params.id, { isStaff: true });
    const quote = request.latestQuote;
    if (request.status !== 'COTIZADA' || quote?.status !== 'ENVIADA' ||
      !quote.validUntil || String(quote.validUntil) < new Date().toISOString().slice(0, 10)) {
      throw new AppError('La cotización debe estar vigente para reenviar el correo', 400, 'QUOTE_NOT_PAYABLE');
    }
    const notification = await notifyQuoteReady(request.id, {
      ...quote,
      quoteCode: request.code,
      customerEmail: request.customer?.email,
      customerName: request.customer?.fullName,
    });
    res.status(200).json({ notification });
  } catch (err) {
    next(err);
  }
}

async function newQuoteVersion(req, res, next) {
  try {
    const quote = await quoteService.createNewQuoteVersion(
      req.params.id,
      actorCtx(req)
    );
    res.status(201).json({ quote });
  } catch (err) {
    next(err);
  }
}

async function rejectQuote(req, res, next) {
  try {
    const result = await quoteService.rejectQuoteRequest(
      req.params.id,
      req.body.reason,
      actorCtx(req)
    );
    const notification = await notifyQuoteRejected(req.params.id, result);
    const { ok, status, rejectionReason } = result;
    res.status(200).json({ ok, status, rejectionReason, notification });
  } catch (err) {
    next(err);
  }
}

async function listSupplies(req, res, next) {
  try {
    const data = await catalogService.listAdminSupplies(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function createSupply(req, res, next) {
  try {
    const supply = await catalogService.createSupply(req.body, actorCtx(req));
    res.status(201).json({ supply });
  } catch (err) {
    next(err);
  }
}

async function updateSupply(req, res, next) {
  try {
    const supply = await catalogService.updateSupply(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ supply });
  } catch (err) {
    next(err);
  }
}

async function listProducts(req, res, next) {
  try {
    const data = await catalogService.listAdminProducts(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function uploadCatalogImage(req, res, next) {
  try {
    if (!req.file || !req.file.buffer) {
      throw new AppError('Seleccioná una imagen JPG, PNG o WEBP', 400, 'IMAGE_REQUIRED');
    }
    const { validateImageBuffer } = require('../utils/fileValidator');
    const storageService = require('../services/storageService');
    const sig = validateImageBuffer(req.file.buffer, { allowPdf: false });
    const imageUrl = await storageService.uploadPublicCatalogImage({
      buffer: req.file.buffer,
      contentType: sig.mime,
      ext: sig.ext,
    });
    res.status(201).json({ imageUrl });
  } catch (err) {
    if (err && err.code === 'INVALID_IMAGE_TYPE') {
      const { dispatchDanteSecurityAlertAsync } = require('../services/aiGuardService');
      dispatchDanteSecurityAlertAsync({
        eventName: 'MALICIOUS_3D_OR_IMAGE',
        actorEmail: req.user?.email || 'Staff',
        ip: req.ip || 'unknown',
        route: '/api/v1/admin/catalog/upload-image',
        detail: err.message || 'Imagen inválida bloqueada al subir al catálogo',
      });
    }
    next(err);
  }
}

async function generateProductAiDraft(req, res, next) {
  try {
    const startedAt = Date.now();
    const { name, notes = '' } = req.body;
    const env = require('../config/env');
    const { safeExternalFetch } = require('../utils/ssrfGuard');
    const categories = [
      'Escritorio y Setup',
      'Hogar y Decoración',
      'Coleccionables y Gaming',
      'Organización y Taller',
      'Electrónica y Makers',
      'Ciclismo, Auto y Acción',
      'Accesorios y Llaveros',
      'Repuestos Técnicos',
    ];
    const cleanText = `${name} ${notes}`.toLowerCase();
    let fallbackCategory = 'Organización y Taller';
    let fallbackPolymer = 'PLA+';
    if (/gamer|ps5|xbox|control|switch|beyblade|figura|coleccion|gpu|headset/.test(cleanText)) {
      fallbackCategory = 'Coleccionables y Gaming';
    } else if (/maceta|lampara|florero|hogar|decoracion|sala|cuarto/.test(cleanText)) {
      fallbackCategory = 'Hogar y Decoración';
    } else if (/escritorio|setup|monitor|laptop|cable|mouse|audifono/.test(cleanText)) {
      fallbackCategory = 'Escritorio y Setup';
      fallbackPolymer = 'PETG';
    } else if (/casco|moto|bici|auto|carro|exterior/.test(cleanText)) {
      fallbackCategory = 'Ciclismo, Auto y Acción';
      fallbackPolymer = 'ASA';
    } else if (/raspberry|arduino|sensor|electronica|carcasa/.test(cleanText)) {
      fallbackCategory = 'Electrónica y Makers';
      fallbackPolymer = 'PETG';
    } else if (/llavero|accesorio|funda/.test(cleanText)) {
      fallbackCategory = 'Accesorios y Llaveros';
    } else if (/repuesto|engranaje|soporte|tapa|broche/.test(cleanText)) {
      fallbackCategory = 'Repuestos Técnicos';
      fallbackPolymer = 'PETG';
    }

    const skuBase = name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toUpperCase()
      .slice(0, 14);

    const draft = {
      sku: `P3D-${skuBase || 'PIEZA'}-${Date.now().toString().slice(-3)}`,
      category: fallbackCategory,
      defaultPolymer: fallbackPolymer,
      description: `${name.trim()} impreso en 3D con acabado limpio en ${fallbackPolymer}. Ideal para uso diario, fabricado bajo pedido en nuestro taller de Desamparados, Costa Rica.`,
      estHours: 2.5,
      unitCostCrc: 4200,
      basePriceCrc: 9500,
    };
    let usageLog = {
      provider_model: 'deterministic-catalog-draft',
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: 0,
    };

    const {
      assertCommercialAiActive,
      isMonthlyAiBudgetAvailable,
    } = require('../services/aiGuardService');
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
        const prompt = `Sos el asistente de catálogo de Vértice CR (taller de impresión 3D en Costa Rica).
Generá la ficha comercial para la nueva pieza 3D: "${name}"${notes ? ` (detalles: ${notes})` : ''}.
Elegí category EXCLUSIVAMENTE de esta lista exacta: ${categories.join(' | ')}.
Elegí defaultPolymer EXCLUSIVAMENTE de: PLA+ | PETG | ASA | ABS | TPU.
Escribí una descripción profesional, clara y concisa en español de Costa Rica (máximo 220 caracteres, sin jerga ni emojis).
Devolvé EXCLUSIVAMENTE JSON válido:
{"category":"...","defaultPolymer":"PLA+","description":"...","estHours":2.5,"unitCostCrc":4200,"basePriceCrc":9500}`;
        const aiRes = await safeExternalFetch(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.3 },
            }),
          },
          12000
        );
        if (aiRes.ok) {
          const data = await aiRes.json();
          const { tokensIn, tokensOut, usageAvailable } = getGeminiTokens(data);
          usageLog = {
            provider_model: data.modelVersion || modelName,
            tokens_in: tokensIn,
            tokens_out: tokensOut,
            cost_usd: (tokensIn * 0.1 + tokensOut * 0.4) / 1_000_000,
            metadata: { usageAvailable },
          };
          const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
          const m = raw.match(/\{[\s\S]*\}/);
          if (m) {
            const parsed = JSON.parse(m[0]);
            if (categories.includes(parsed.category)) draft.category = parsed.category;
            if (['PLA+', 'PETG', 'ASA', 'ABS', 'TPU'].includes(parsed.defaultPolymer)) {
              draft.defaultPolymer = parsed.defaultPolymer;
            }
            if (typeof parsed.description === 'string' && parsed.description.trim().length >= 15) {
              draft.description = parsed.description.trim().slice(0, 400);
            }
            if (Number(parsed.estHours) > 0.2 && Number(parsed.estHours) <= 48) {
              draft.estHours = Number(Number(parsed.estHours).toFixed(1));
            }
            if (Number(parsed.unitCostCrc) >= 500) {
              draft.unitCostCrc = Math.round(Number(parsed.unitCostCrc));
            }
            if (Number(parsed.basePriceCrc) >= 1500) {
              draft.basePriceCrc = Math.ceil(Number(parsed.basePriceCrc) / 100) * 100;
            }
          }
        }
      } catch {
        // Usa fallback técnico limpio
      }
    }

    if (usageLog.metadata) {
      const { actorId, actorRole } = actorCtx(req);
      await AiAgentLog.create({
        ...usageLog,
        agent_code: 'CATALOG-DRAFT',
        user_id: actorId,
        user_role: actorRole,
        input_summary: 'Solicitud de borrador de ficha de catálogo',
        output_summary: 'Respuesta del asistente de catálogo',
        latency_ms: Date.now() - startedAt,
        status: 'OK',
      });
    }

    res.status(200).json({ draft, aiUsage: getLoggedAiUsage(usageLog) });
  } catch (err) {
    next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const product = await catalogService.createProduct3d(req.body, actorCtx(req));
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
}

async function updateProduct(req, res, next) {
  try {
    const product = await catalogService.updateProduct3d(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}

async function toggleProductPublish(req, res, next) {
  try {
    const product = await catalogService.toggleProductPublish(
      req.params.id,
      req.body.isPublished,
      actorCtx(req)
    );
    res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}

async function listKardex(req, res, next) {
  try {
    const items = await catalogService.listKardex(req.query);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function exportKardexCsv(req, res, next) {
  try {
    const csv = await catalogService.exportKardexCsv(req.query, actorCtx(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kardex-vertice-cr.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}

async function recordMovement(req, res, next) {
  try {
    const result = await catalogService.recordInventoryMovement({
      ...req.body,
      ...actorCtx(req),
    });
    if (result.lowStockTriggered && result.supply) {
      const { getWorkshopAiFlags } = require('../services/aiGuardService');
      const flags = await getWorkshopAiFlags();
      if (flags.notifyLowStock) {
        n8nWebhookService.dispatchN8nEventAsync({
          workflowCode: 'WF-02',
          eventName: 'STOCK_LOW_ALERT',
          payload: {
            supplyId: result.supply.id,
            sku: result.supply.sku,
            name: result.supply.name,
            polymer: result.supply.polymer || result.supply.supplyType,
            stockQty: result.supply.stockQty,
            minStock: result.supply.minStock,
            costCrc: result.supply.costCrc,
            urgency: result.supply.stockQty <= 1 ? 'CRITICO' : 'BAJO',
          },
        });
      }
    }
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function refreshExchangeRate(_req, res, next) {
  try {
    const rate = await haciendaService.getExchangeRate({ forceRefresh: true });
    res.status(200).json(rate);
  } catch (err) {
    next(err);
  }
}

async function lookupTaxpayer(req, res, next) {
  try {
    const data = await haciendaService.lookupTaxpayer(req.params.cedula);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function listQuestions(req, res, next) {
  try {
    const pendingOnly = req.query.pendingOnly !== 'false';
    const items = await communityService.listAdminQuestions({ pendingOnly });
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function moderateQuestion(req, res, next) {
  try {
    const question = await communityService.answerAndPublishQuestion({
      questionId: req.params.id,
      answerText: req.body.answerText,
      isPublished: req.body.isPublished,
      ...actorCtx(req),
    });
    res.status(200).json({ question });
  } catch (err) {
    next(err);
  }
}

async function estimateQuoteWithAi(req, res, next) {
  try {
    const result = await estimateQuoteForWorkshop({
      quoteRequestId: req.params.id,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function generateQuoteModelPreview(req, res, next) {
  try {
    const attachment = await generateQuotePreview({
      requestId: req.params.id,
      sourceAttachmentId: req.body.sourceAttachmentId,
      providerCode: req.body.provider,
      detail: req.body.detail,
      customerAuthorizationConfirmed: req.body.customerAuthorizationConfirmed,
      ...actorCtx(req),
    });
    res.status(201).json({ attachment });
  } catch (err) {
    next(err);
  }
}

async function askQuoteModelAssistant(req, res, next) {
  try {
    const result = await chatAboutQuoteModel({
      requestId: req.params.id,
      message: req.body.message,
      conversation: req.body.conversation || [],
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function runInventoryAssistant(req, res, next) {
  try {
    const result = await runInventoryAssistantService({
      question: req.body?.question || '',
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listWebhookLogs(req, res, next) {
  try {
    const items = await n8nWebhookService.listWebhookLogs({
      workflowCode: req.query.workflowCode || null,
      limit: req.query.limit || 50,
    });
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function retryWebhook(req, res, next) {
  try {
    const result = await n8nWebhookService.retryWebhookDelivery({
      logId: req.params.id,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function testWebhook(req, res, next) {
  try {
    const result = await n8nWebhookService.dispatchN8nEvent({
      workflowCode: req.body.workflowCode,
      eventName: req.body.eventName || 'TEST_PING',
      payload: req.body.payload || { test: true, triggeredBy: req.user.email },
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listSupplierInvoices(req, res, next) {
  try {
    const items = await supplierInvoiceService.listSupplierInvoices({
      status: req.query.status || null,
    });
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function extractSupplierInvoice(req, res, next) {
  try {
    let manual = null;
    if (req.body && Object.keys(req.body).length > 0) {
      let parsedLines = req.body.lines;
      if (typeof req.body.lines === 'string') {
        try {
          parsedLines = JSON.parse(req.body.lines);
        } catch {
          throw new AppError('El formato de líneas de factura es inválido', 400, 'INVALID_LINES_JSON');
        }
      }
      manual = {
        ...req.body,
        lines: parsedLines,
      };
    }
    const invoice = await supplierInvoiceService.extractAndCreateInvoice({
      file: req.file || null,
      manual,
      ...actorCtx(req),
    });
    res.status(201).json({ invoice });
  } catch (err) {
    next(err);
  }
}

async function confirmSupplierInvoice(req, res, next) {
  try {
    const result = await supplierInvoiceService.confirmSupplierInvoice({
      invoiceId: req.params.id,
      itemsMapping: req.body?.items || [],
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function discardSupplierInvoice(req, res, next) {
  try {
    const invoice = await supplierInvoiceService.discardSupplierInvoice({
      invoiceId: req.params.id,
      ...actorCtx(req),
    });
    res.status(200).json({ invoice });
  } catch (err) {
    next(err);
  }
}

async function downloadSupplierInvoiceFile(req, res, next) {
  try {
    const file = await supplierInvoiceService.getSupplierInvoiceFile(req.params.id);
    const isXml =
      /xml/i.test(file.mimeType || '') || /\.xml$/i.test(file.filename || '');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', isXml ? 'application/xml; charset=utf-8' : file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `${isXml ? 'attachment' : 'inline'}; filename="${file.filename.replace(/"/g, '')}"`
    );
    res.status(200).send(file.buffer);
  } catch (err) {
    next(err);
  }
}

async function getFinancialReport(req, res, next) {
  try {
    const report = await financialReportService.getFinancialReport({
      range: req.query.range || '30d',
      category: req.query.category || 'all',
    });
    res.status(200).json(report);
  } catch (err) {
    next(err);
  }
}

async function runValeriaReportBrief(req, res, next) {
  try {
    const brief = await financialReportService.runValeriaBrief({
      range: req.body?.range || '30d',
      ...actorCtx(req),
    });
    res.status(200).json(brief);
  } catch (err) {
    next(err);
  }
}

async function updatePolymerRate(req, res, next) {
  try {
    const result = await financialReportService.applyPolymerRate({
      polymer: req.body.polymer,
      newRateCrcG: req.body.newRateCrcG,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function toggleWeeklyReport(req, res, next) {
  try {
    const result = await financialReportService.toggleWeeklyReport({
      enabled: req.body.enabled,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function exportFinancialCsv(req, res, next) {
  try {
    const mode = req.query.mode === 'iva' ? 'iva' : 'summary';
    const csv = await financialReportService.exportFinancialCsv({
      range: req.query.range || '30d',
      mode,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="vertice-${mode}-${req.query.range || '30d'}.csv"`
    );
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}

async function listCampaigns(req, res, next) {
  try {
    const data = await campaignService.listCampaigns({ tab: req.query.tab || 'active' });
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function createCampaign(req, res, next) {
  try {
    const campaign = await campaignService.createCampaign(req.body, actorCtx(req));
    res.status(201).json({ campaign });
  } catch (err) {
    next(err);
  }
}

async function regenerateCampaignCopy(req, res, next) {
  try {
    const result = await campaignService.generateMetaAdKitWithLucas({
      campaignId: req.params.id,
      ...actorCtx(req),
      audience: req.body.audience,
      message: req.body.message,
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function generateCampaignImage(req, res, next) {
  try {
    const result = await campaignCreativeService.generateCampaignImage(req.params.id, req.body, actorCtx(req));
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

async function getCampaignImage(req, res, next) {
  try {
    const { mime, filename, buffer } = await campaignCreativeService.getCampaignImage(req.params.id, req.params.imageId);
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.query.download === '1') res.attachment(filename);
    res.type(mime).send(buffer);
  } catch (error) {
    next(error);
  }
}

async function getCampaignImageReference(req, res, next) {
  try {
    const { mime, filename, buffer } = await campaignCreativeService.getCampaignImageReference(
      req.params.id,
      req.params.imageId,
      req.params.referenceIndex
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline; filename="' + filename.replace(/["\\]/g, '') + '"');
    res.type(mime).send(buffer);
  } catch (error) {
    next(error);
  }
}

async function changeCampaignImage(req, res, next) {
  try {
    const result = await campaignCreativeService.changeCampaignImage(
      req.params.id, req.params.imageId, req.body.action, actorCtx(req)
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

async function updateCampaignStatus(req, res, next) {
  try {
    const campaign = await campaignService.updateCampaignStatus({
      campaignId: req.params.id,
      status: req.body.status,
      ...actorCtx(req),
    });
    res.status(200).json({ campaign });
  } catch (err) {
    next(err);
  }
}

// Pantalla 16 · Agentes IA y Seguridad Activa (AG-08 Dante)
async function getAiSecurityOverview(_req, res, next) {
  try {
    const data = await aiDanteSecurityService.getAiAndSecurityOverview();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function pauseAllCommercialAi(req, res, next) {
  try {
    const result = await aiDanteSecurityService.toggleCommercialAiPause({
      paused: Boolean(req.body?.paused),
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function toggleSecurityAlerts(req, res, next) {
  try {
    const result = await aiDanteSecurityService.toggleSecurityAlerts({
      enabled: Boolean(req.body?.enabled),
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function askDanteChat(req, res, next) {
  try {
    const result = await aiDanteSecurityService.askDanteSecurityAnalyst({
      question: req.body?.question || '',
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

// Pantalla 17 · Configuración del Taller y Roles
async function getAdminSettings(_req, res, next) {
  try {
    const data = await settingsAdminService.getWorkshopSettingsAdmin();
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function updateAdminSettings(req, res, next) {
  try {
    const data = await settingsAdminService.updateWorkshopSettings(req.body, actorCtx(req));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function updateAdminNotifications(req, res, next) {
  try {
    const data = await settingsAdminService.updateNotificationSettings(req.body, actorCtx(req));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function inviteTeamMember(req, res, next) {
  try {
    const invitation = await settingsAdminService.inviteTeamMember({
      email: req.body.email,
      roleCode: req.body.roleCode,
      ...actorCtx(req),
    });
    res.status(201).json({ invitation });
  } catch (err) {
    next(err);
  }
}

// Pantalla 18 · Auditoría Inmutable OWASP A09 (Solo lectura)
async function listAuditLogs(req, res, next) {
  try {
    const data = await auditQueryService.queryAuditLogs({
      tab: req.query.tab || 'all',
      type: req.query.type || '',
      q: req.query.q || '',
      range: req.query.range || '30d',
      limit: req.query.limit || 100,
    });
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function exportAuditCsv(req, res, next) {
  try {
    const csv = await auditQueryService.exportAuditCsv(
      {
        type: req.query.type || '',
        q: req.query.q || '',
        range: req.query.range || '30d',
      },
      actorCtx(req)
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="auditoria-vertice-cr.csv"');
    res.status(200).send(csv);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getDashboardSummary,
  listOrders,
  getOrderDetail,
  downloadOrderInvoicePdf,
  downloadPaymentProof,
  advanceOrderStatus,
  verifyPayment,
  rejectPayment,
  listQuotes,
  getQuote,
  downloadQuoteAttachment,
  saveQuotePreview,
  saveQuoteDraft,
  sendQuote,
  resendQuoteEmail,
  newQuoteVersion,
  rejectQuote,
  listSupplies,
  createSupply,
  updateSupply,
  listProducts,
  uploadCatalogImage,
  generateProductAiDraft,
  createProduct,
  updateProduct,
  toggleProductPublish,
  listKardex,
  exportKardexCsv,
  recordMovement,
  refreshExchangeRate,
  lookupTaxpayer,
  listQuestions,
  moderateQuestion,
  estimateQuoteWithAi,
  generateQuoteModelPreview,
  askQuoteModelAssistant,
  runInventoryAssistant,
  listWebhookLogs,
  retryWebhook,
  testWebhook,
  listSupplierInvoices,
  extractSupplierInvoice,
  confirmSupplierInvoice,
  discardSupplierInvoice,
  downloadSupplierInvoiceFile,
  getFinancialReport,
  runValeriaReportBrief,
  updatePolymerRate,
  toggleWeeklyReport,
  exportFinancialCsv,
  listCampaigns,
  createCampaign,
  regenerateCampaignCopy,
  generateCampaignImage,
  getCampaignImage,
  getCampaignImageReference,
  changeCampaignImage,
  updateCampaignStatus,
  getAiSecurityOverview,
  pauseAllCommercialAi,
  toggleSecurityAlerts,
  askDanteChat,
  getAdminSettings,
  updateAdminSettings,
  updateAdminNotifications,
  inviteTeamMember,
  listAuditLogs,
  exportAuditCsv,
};
