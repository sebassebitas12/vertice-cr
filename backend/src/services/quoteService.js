const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  sequelize,
  QuoteRequest,
  RequestAttachment,
  Quote,
  Order,
  Product3D,
  Supply,
  User,
  WorkshopSetting,
} = require('../models');
const {
  validateImageBuffer,
  parseAndValidate3dModel,
} = require('../utils/fileValidator');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const storageService = require('./storageService');
const { validateQuotePreviewGlb } = require('../utils/quotePreviewGlb');
const haciendaService = require('./haciendaService');
const { calculateQuoteTotals, resolveQuoteRates } = require('./quoteFormula');
const { assertQuoteTextAllowed, assertQuotePhotosAllowed } = require('./quoteModerationService');

const ACTIVE_QUOTE_STATUSES = ['RECIBIDA', 'EN_REVISION', 'COTIZADA'];
const MAX_ACTIVE_REQUESTS_PER_USER = 3;

const QUOTE_REJECTION_REASONS = [
  'La pieza no cabe en nuestras impresoras',
  'Necesitamos fotos más claras o medidas',
  'No podemos imprimir esta pieza con el acabado o la precisión que requiere',
  'El artículo no forma parte de los servicios del taller',
  'La pieza requiere un diseño que el taller no puede ofrecer',
  'No podemos garantizar la seguridad para el uso indicado',
];

function generateQuoteCode() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `COT-${year}-${suffix}`;
}

function formatAttachment(a) {
  return {
    id: a.id,
    fileKind: a.file_kind,
    mimeType: a.mime_type,
    sizeBytes: a.size_bytes,
    originalFilename: a.original_filename,
    parsedMeta: a.parsed_meta || {},
    createdAt: a.created_at,
  };
}

function formatQuote(q) {
  return {
    id: q.id,
    versionNum: q.version_num,
    supplyId: q.supply_id,
    quantity: q.quantity,
    materialCostCrc: Number(q.material_cost_crc),
    laborCostCrc: Number(q.labor_cost_crc),
    taxIvaCrc: Number(q.tax_iva_crc || 0),
    netProfitCrc: Number(q.net_profit_crc || 0),
    totalCrc: Number(q.total_crc),
    rateUsed: Number(q.rate_used),
    calcParams: q.calc_params || {},
    clientNote: q.client_note || '',
    status: q.status,
    validUntil: q.valid_until,
    createdAt: q.created_at,
  };
}

function formatQuoteForClient(q) {
  return {
    id: q.id,
    versionNum: q.version_num,
    quantity: q.quantity,
    taxIvaCrc: Number(q.tax_iva_crc || 0),
    totalCrc: Number(q.total_crc),
    rateUsed: Number(q.rate_used),
    clientNote: q.client_note || '',
    status: q.status,
    validUntil: q.valid_until,
    createdAt: q.created_at,
  };
}

function canViewQuotePreview(status) {
  return status === "COTIZADA" || status === "APROBADA";
}

function formatQuoteRequest(reqRow, { includeInternal = false } = {}) {
  const quotes = (reqRow.quotes || [])
    .slice()
    .sort((a, b) => b.version_num - a.version_num);

  const mapQuote = includeInternal ? formatQuote : formatQuoteForClient;
  const attachments = reqRow.attachments || [];
  const preview = includeInternal || canViewQuotePreview(reqRow.status)
    ? attachments.find((attachment) => attachment.file_kind === "PREVIEW_3D")
    : null;

  return {
    id: reqRow.id,
    code: reqRow.code,
    userId: reqRow.user_id,
    customer: reqRow.user
      ? {
          id: reqRow.user.id,
          fullName: reqRow.user.full_name,
          email: reqRow.user.email,
          phoneCr: reqRow.user.phone_cr || null,
        }
      : undefined,
    baseProductId: reqRow.base_product_id,
    description: reqRow.description,
    desiredPolymer: reqRow.desired_polymer,
    quantity: reqRow.quantity,
    dimensionsCm: reqRow.dimensions_cm || {},
    aiNotes: includeInternal ? reqRow.ai_notes || {} : undefined,
    rejectionReason: reqRow.rejection_reason || null,
    status: reqRow.status,
    attachments: attachments.filter((attachment) => attachment.file_kind !== "PREVIEW_3D").map(formatAttachment),
    preview3d: preview ? formatAttachment(preview) : null,
    quotes: quotes.map(mapQuote),
    latestQuote: quotes[0] ? mapQuote(quotes[0]) : null,
    createdAt: reqRow.created_at,
    updatedAt: reqRow.updated_at,
  };
}

async function createQuoteRequest({
  allowPhotoReview = false,
  allowPhoto3d = false,
  userId,
  description,
  desiredPolymer = null,
  quantity = 1,
  baseProductId = null,
  dimensionsCm = {},
  photoFiles = [],
  model3dFiles = [],
  model3dFile = null,
  submissionKey = null,
  ip = null,
}) {
  const findSubmission = (transaction) => submissionKey && QuoteRequest.findOne({
    where: { user_id: userId, submission_key: submissionKey },
    include: [{ model: RequestAttachment, as: 'attachments' }],
    transaction,
  });
  const previous = await findSubmission();
  if (previous) return { ...formatQuoteRequest(previous, { includeInternal: false }), replayed: true };

  const submittedModels = model3dFiles.length > 0
    ? model3dFiles
    : model3dFile
      ? [model3dFile]
      : [];

  assertQuoteTextAllowed(description, [
    ...photoFiles.map((file) => file.originalname),
    ...submittedModels.map((file) => file.originalname),
  ]);
  if (photoFiles.length > 4) {
    throw new AppError(
      'Podés subir máximo 4 fotografías por solicitud',
      400,
      'TOO_MANY_PHOTOS'
    );
  }

  if (submittedModels.length > 3) {
    throw new AppError(
      'Podés subir máximo 3 archivos 3D por solicitud',
      400,
      'TOO_MANY_3D_MODELS'
    );
  }

  if (photoFiles.length === 0 && submittedModels.length === 0) {
    throw new AppError(
      'Adjuntá al menos 1 fotografía o un archivo .STL/.3MF',
      400,
      'ATTACHMENTS_REQUIRED'
    );
  }

  if (baseProductId) {
    const prod = await Product3D.findByPk(baseProductId);
    if (!prod) {
      throw new AppError('Pieza base no encontrada', 404, 'PRODUCT_NOT_FOUND');
    }
  }

  // 1. Validar magic bytes y geometría 3D antes de subir cualquier archivo
  const validatedPhotos = photoFiles.map((file) => {
    const info = validateImageBuffer(file.buffer, { allowPdf: false });
    return {
      buffer: file.buffer,
      originalFilename: file.originalname,
      mimeType: info.mime,
      ext: info.ext,
      sizeBytes: file.buffer.length,
    };
  });

  const validated3dFiles = submittedModels.map((file) => {
    const parsedMeta = parseAndValidate3dModel(file.buffer, file.originalname);
    return {
      buffer: file.buffer,
      originalFilename: file.originalname,
      mimeType: parsedMeta.mime,
      ext: parsedMeta.ext,
      sizeBytes: file.buffer.length,
      parsedMeta,
    };
  });

  if (allowPhotoReview && validatedPhotos.length) {
    await require('./legalService').record(userId, 'VISION', 'photo_review', null);
    await assertQuotePhotosAllowed(validatedPhotos, userId);
  }

  // 2. Subir archivos a Storage privado
  const uploadedPaths = [];
  const attachmentsToCreate = [];

  try {
    for (const p of validatedPhotos) {
      const storagePath = await storageService.uploadPrivateFile({
        folder: 'quote-photos',
        buffer: p.buffer,
        contentType: p.mimeType,
        ext: p.ext,
      });
      uploadedPaths.push(storagePath);
      attachmentsToCreate.push({
        file_kind: 'PHOTO',
        mime_type: p.mimeType,
        size_bytes: p.sizeBytes,
        storage_path: storagePath,
        original_filename: p.originalFilename,
        parsed_meta: {},
      });
    }

    for (const model of validated3dFiles) {
      const storagePath = await storageService.uploadPrivateFile({
        folder: 'quote-models',
        buffer: model.buffer,
        contentType: model.mimeType,
        ext: model.ext,
      });
      uploadedPaths.push(storagePath);
      attachmentsToCreate.push({
        file_kind: 'MODEL_3D',
        mime_type: model.mimeType,
        size_bytes: model.sizeBytes,
        storage_path: storagePath,
        original_filename: model.originalFilename,
        parsed_meta: model.parsedMeta,
      });
    }

    const primaryModel = validated3dFiles[0];
    const mergedDimensions = primaryModel
      ? {
          ...dimensionsCm,
          ...primaryModel.parsedMeta.dimensionsCm,
          volumeCm3: primaryModel.parsedMeta.volumeCm3,
          exceedsBed250mm: primaryModel.parsedMeta.exceedsBed250mm,
          warnings: primaryModel.parsedMeta.warnings,
        }
      : dimensionsCm;

    // 3. Persistir solicitud y adjuntos en transacción Sequelize
    let replayed = false;
    const created = await sequelize.transaction(async (transaction) => {
      const owner = await User.findByPk(userId, { attributes: ['id', 'is_active'], transaction, lock: transaction.LOCK.UPDATE });
      if (!owner?.is_active) throw new AppError('Cuenta no disponible', 403, 'ACCOUNT_CLOSED');
      const existing = await findSubmission(transaction);
      if (existing) {
        replayed = true;
        return existing;
      }
      const activeCount = await QuoteRequest.count({
        transaction,
        where: {
          user_id: userId,
          status: { [Op.in]: ACTIVE_QUOTE_STATUSES },
        },
      });

      if (activeCount >= MAX_ACTIVE_REQUESTS_PER_USER) {
        throw new AppError(
          'Ya tenés 3 solicitudes activas en curso. Aceptá o rechazá una antes de enviar otra.',
          400,
          'ACTIVE_QUOTES_LIMIT_REACHED'
        );
      }
      const reqRow = await QuoteRequest.create(
        {
          code: generateQuoteCode(),
          user_id: userId,
          submission_key: submissionKey,
          base_product_id: baseProductId || null,
          description: String(description).trim(),
          desired_polymer: desiredPolymer || null,
          quantity: Number.parseInt(quantity, 10) || 1,
          dimensions_cm: mergedDimensions,
          status: 'RECIBIDA',
        },
        { transaction }
      );
      if (allowPhoto3d) await require('./legalService').record(userId, 'PHOTO_3D', 'quote', reqRow.id, transaction);

      for (const att of attachmentsToCreate) {
        await RequestAttachment.create(
          {
            request_id: reqRow.id,
            ...att,
          },
          { transaction }
        );
      }

      await recordAudit({
        eventCode: 'QUOTE_REQUEST_CREATED',
        entityType: 'quote_requests',
        entityId: reqRow.id,
        actorId: userId,
        actorRole: 'cliente',
        ip,
        afterData: {
          code: reqRow.code,
          quantity: reqRow.quantity,
          photoReview: validatedPhotos.length ? (allowPhotoReview ? 'gemini' : 'manual') : null,
          attachmentsCount: attachmentsToCreate.length,
        },
        transaction,
      });

      return QuoteRequest.findByPk(reqRow.id, {
        include: [{ model: RequestAttachment, as: 'attachments' }],
        transaction,
      });
    });

    if (replayed) {
      for (const path of uploadedPaths) await storageService.removePrivateFileQuietly(path);
    }
    return { ...formatQuoteRequest(created, { includeInternal: false }), replayed };
  } catch (err) {
    for (const p of uploadedPaths) {
      await storageService.removePrivateFileQuietly(p);
    }
    throw err;
  }
}

async function listMyQuoteRequests(userId) {
  const rows = await QuoteRequest.findAll({
    where: { user_id: userId },
    include: [
      { model: RequestAttachment, as: 'attachments' },
      { model: Quote, as: 'quotes' },
    ],
    order: [['created_at', 'DESC']],
  });

  return rows.map((r) => formatQuoteRequest(r, { includeInternal: false }));
}

async function getQuoteRequestDetail(requestId, { userId, isStaff = false }) {
  const row = await QuoteRequest.findByPk(requestId, {
    include: [
      {
        model: User,
        as: 'user',
        attributes: ['id', 'full_name', 'email', 'phone_cr'],
      },
      { model: RequestAttachment, as: 'attachments' },
      { model: Quote, as: 'quotes' },
    ],
  });

  if (!row || (!isStaff && row.user_id !== userId)) {
    throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
  }

  return formatQuoteRequest(row, { includeInternal: isStaff });
}

async function getAttachmentDownload({
  requestId,
  attachmentId,
  userId,
  isStaff = false,
}) {
  const attachment = await RequestAttachment.findOne({
    where: { id: attachmentId, request_id: requestId },
    include: [{ model: QuoteRequest, as: 'quoteRequest', attributes: ['user_id', 'status'] }],
  });

  if (
    !attachment ||
    (!isStaff && (attachment.quoteRequest?.user_id !== userId ||
      (attachment.file_kind === "PREVIEW_3D" && !canViewQuotePreview(attachment.quoteRequest?.status))))
  ) {
    throw new AppError('Adjunto no encontrado', 404, 'ATTACHMENT_NOT_FOUND');
  }

  const filename =
    attachment.original_filename ||
    `${attachment.id}.${attachment.file_kind === 'MODEL_3D' ? 'stl' : 'jpg'}`;
  const signedUrl = await storageService.getSignedDownloadUrl(
    attachment.storage_path,
    300
  );
  const buffer = await storageService.readPrivateFile(attachment.storage_path);
  return {
    buffer,
    signedUrl,
    expiresInSeconds: signedUrl ? 300 : null,
    mimeType: attachment.mime_type,
    filename,
  };
}

async function rejectQuoteByClient(requestId, userId, ip = null) {
  return sequelize.transaction(async (transaction) => {
    const reqRow = await QuoteRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!reqRow || reqRow.user_id !== userId) {
      throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
    }
    if (!['RECIBIDA', 'EN_REVISION', 'COTIZADA'].includes(reqRow.status)) {
      throw new AppError(
        'Esta solicitud ya no puede cancelarse',
        400,
        'QUOTE_CANNOT_CANCEL'
      );
    }

    await reqRow.update({ status: 'CANCELADA' }, { transaction });
    await Quote.update(
      { status: 'RECHAZADA' },
      {
        where: {
          request_id: reqRow.id,
          status: { [Op.in]: ['BORRADOR', 'ENVIADA'] },
        },
        transaction,
      }
    );

    await recordAudit({
      eventCode: 'QUOTE_REQUEST_CANCELLED_BY_CLIENT',
      entityType: 'quote_requests',
      entityId: reqRow.id,
      actorId: userId,
      actorRole: 'cliente',
      ip,
      transaction,
    });

    return { ok: true, status: 'CANCELADA' };
  });
}

// ============================================================================
// Panel 11 · Gestión del Taller / Admin
// ============================================================================

async function listAdminQuoteRequests({ tab = 'pending', q } = {}) {
  const where = {};
  if (tab === 'pending') {
    where.status = { [Op.in]: ['RECIBIDA', 'EN_REVISION'] };
  } else if (tab === 'sent') {
    where.status = 'COTIZADA';
  } else if (tab === 'accepted') {
    where.status = 'APROBADA';
  } else {
    const requestStates = { received: 'RECIBIDA', review: 'EN_REVISION', rejected: 'RECHAZADA', 'customer-cancelled': 'CANCELADA' };
    if (Object.hasOwn(requestStates, tab)) where.status = requestStates[tab];
  }

  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    where[Op.or] = [
      { code: { [Op.iLike]: pattern } },
      { description: { [Op.iLike]: pattern } },
      { '$user.full_name$': { [Op.iLike]: pattern } },
      { '$user.email$': { [Op.iLike]: pattern } },
    ];
  }

  const rows = await QuoteRequest.findAll({
    where,
    include: [
      {
        model: User,
        as: 'user',
        attributes: ['id', 'full_name', 'email', 'phone_cr'],
      },
      { model: RequestAttachment, as: 'attachments' },
      { model: Quote, as: 'quotes' },
    ],
    order: [['created_at', 'DESC']],
  });

  const quoteVersionIds = rows.flatMap((row) => row.quotes.map((version) => version.id));
  const linkedOrders = quoteVersionIds.length ? await Order.findAll({
    where: { quote_id: { [Op.in]: quoteVersionIds } },
    attributes: ['quote_id', 'status'],
    order: [['created_at', 'DESC']],
  }) : [];
  const statusByVersion = new Map();
  for (const order of linkedOrders) {
    const existingStatus = statusByVersion.get(order.quote_id);
    if (!existingStatus || existingStatus === 'CANCELADO') statusByVersion.set(order.quote_id, order.status);
  }
  const fulfillmentStates = {
    'pending-payment': 'PENDIENTE_PAGO', paid: 'PAGADO', production: 'EN_PRODUCCION',
    ready: 'LISTO', shipped: 'ENVIADO', delivered: 'ENTREGADO', 'order-cancelled': 'CANCELADO',
  };
  const fulfillmentFilter = Object.hasOwn(fulfillmentStates, tab) ? fulfillmentStates[tab] : null;
  return rows.map((row) => {
    const result = formatQuoteRequest(row, { includeInternal: true });
    return {
      ...result,
      fulfillmentStatus: result.quotes.map((version) => statusByVersion.get(version.id))
        .find((status) => status && (status !== 'CANCELADO' || result.status === 'APROBADA')) || null,
    };
  }).filter((row) => !fulfillmentFilter || row.fulfillmentStatus === fulfillmentFilter);
}

async function computeParamsAndTotals(payload, reqRow) {
  const [settings] = await WorkshopSetting.findOrCreate({
    where: { id: 1 },
    defaults: { id: 1 },
  });
  const rateInfo = await haciendaService.getExchangeRate();

  let polymer = payload.polymer || reqRow.desired_polymer || 'PLA+';

  if (payload.supplyId) {
    const supply = await Supply.findByPk(payload.supplyId);
    if (!supply) {
      throw new AppError('Bobina seleccionada no existe', 404, 'SUPPLY_NOT_FOUND');
    }
    if (supply.polymer) {
      polymer = supply.polymer;
    }
  }

  const { polymerRateCrcG, machineRateCrcHour } = resolveQuoteRates(settings, polymer);
  const wastePct =
    payload.wastePct !== undefined
      ? Number(payload.wastePct)
      : Number(settings.default_waste_pct);
  const marginPct =
    payload.marginPct !== undefined
      ? Number(payload.marginPct)
      : Number(settings.default_margin_pct);
  const quantity =
    payload.quantity !== undefined ? Number(payload.quantity) : reqRow.quantity;
  const cadFixedCrc = Number(payload.cadFixedCrc || 0);
  const validityDays =
    Number(payload.validityDays) || Number(settings.quote_validity_days) || 7;

  const manualTotalCrc =
    payload.manualTotalCrc !== undefined &&
    payload.manualTotalCrc !== null &&
    Number(payload.manualTotalCrc) >= 500
      ? Math.round(Number(payload.manualTotalCrc))
      : null;

  const totals = calculateQuoteTotals({
    weightGrams: payload.weightGrams,
    polymerRateCrcG,
    wastePct,
    printHours: payload.printHours,
    machineRateCrcHour,
    quantity,
    cadFixedCrc,
    marginPct,
    exchangeRateSell: rateInfo.sellRate,
    manualTotalCrc,
  });

  const validUntilDate = new Date(
    Date.now() + validityDays * 24 * 60 * 60 * 1000
  )
    .toISOString()
    .slice(0, 10);

  return {
    totals,
    rateSell: rateInfo.sellRate,
    validUntilDate,
    calcParams: {
      polymer,
      weightGrams: Number(payload.weightGrams),
      polymerRateCrcG,
      wastePct,
      printHours: Number(payload.printHours),
      machineRateCrcHour,
      cadFixedCrc,
      marginPct,
      validityDays,
      manualTotalCrc,
    },
  };
}

function assertQuoteEditable(request, versions) {
  if (!['RECIBIDA', 'EN_REVISION'].includes(request.status) ||
      versions.some((version) => version.approved_by || ['ENVIADA', 'ACEPTADA', 'VENCIDA'].includes(version.status))) {
    throw new AppError('Esta solicitud permite publicar un solo presupuesto. Consultá el presupuesto ya publicado.', 409, 'QUOTE_ALREADY_PUBLISHED');
  }
}

async function getEditableQuotePreviewRequest(requestId) {
  const request = await QuoteRequest.findByPk(requestId);
  if (!request) throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
  const versions = await Quote.findAll({ where: { request_id: requestId } });
  assertQuoteEditable(request, versions);
  const original = await RequestAttachment.findOne({
    where: { request_id: requestId, file_kind: 'MODEL_3D' },
  });
  if (original) throw new AppError('Esta solicitud ya tiene un modelo 3D del cliente.', 409, 'QUOTE_HAS_ORIGINAL_MODEL');
  return request;
}

async function saveQuotePreview(requestId, file, { actorId, actorRole, ip }) {
  validateQuotePreviewGlb(file);
  const storagePath = await storageService.uploadPrivateFile({
    folder: 'quote-previews', buffer: file.buffer, contentType: 'model/gltf-binary', ext: 'glb',
  });
  let previousPath;
  let preview;
  try {
    preview = await sequelize.transaction(async (transaction) => {
      const request = await QuoteRequest.findByPk(requestId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!request) throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
      const versions = await Quote.findAll({ where: { request_id: request.id }, transaction });
      assertQuoteEditable(request, versions);
      const original = await RequestAttachment.findOne({
        where: { request_id: requestId, file_kind: 'MODEL_3D' }, transaction,
      });
      if (original) throw new AppError('Esta solicitud ya tiene un modelo 3D del cliente.', 409, 'QUOTE_HAS_ORIGINAL_MODEL');
      const current = await RequestAttachment.findOne({
        where: { request_id: requestId, file_kind: 'PREVIEW_3D' }, transaction,
      });
      previousPath = current?.storage_path;
      if (current) await current.destroy({ transaction });
      const created = await RequestAttachment.create({
        request_id: requestId,
        file_kind: 'PREVIEW_3D',
        original_filename: 'vista-previa.glb',
        mime_type: 'model/gltf-binary',
        size_bytes: file.buffer.length,
        storage_path: storagePath,
      }, { transaction });
      await recordAudit({
        eventCode: 'QUOTE_PREVIEW_SAVED', entityType: 'quote_requests', entityId: requestId,
        actorId, actorRole, ip, transaction, afterData: { previewId: created.id },
      });
      return formatAttachment(created);
    });
  } catch (error) {
    await storageService.removePrivateFileQuietly(storagePath);
    throw error;
  }
  if (previousPath) await storageService.removePrivateFileQuietly(previousPath);
  return preview;
}

async function saveQuoteDraft(requestId, payload, { actorId, actorRole, ip }) {
  return sequelize.transaction(async (transaction) => {
    const reqRow = await QuoteRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!reqRow) {
      throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
    }

    const existingQuotes = await Quote.findAll({
      where: { request_id: reqRow.id },
      order: [['version_num', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    assertQuoteEditable(reqRow, existingQuotes);

    const { totals, rateSell, validUntilDate, calcParams } =
      await computeParamsAndTotals(payload, reqRow);

    let draft = existingQuotes.find((q) => q.status === 'BORRADOR');

    if (draft) {
      await draft.update(
        {
          supply_id: payload.supplyId || null,
          quantity: totals.quantity,
          material_cost_crc: totals.materialLotCrc,
          labor_cost_crc: totals.laborLotCrc,
          tax_iva_crc: totals.taxIvaCrc,
          net_profit_crc: totals.netProfitCrc,
          total_crc: totals.totalClientCrc,
          rate_used: rateSell,
          calc_params: calcParams,
          client_note: payload.clientNote || '',
          valid_until: validUntilDate,
        },
        { transaction }
      );
    } else {
      const nextVersion = existingQuotes[0]
        ? existingQuotes[0].version_num + 1
        : 1;
      draft = await Quote.create(
        {
          request_id: reqRow.id,
          supply_id: payload.supplyId || null,
          version_num: nextVersion,
          quantity: totals.quantity,
          material_cost_crc: totals.materialLotCrc,
          labor_cost_crc: totals.laborLotCrc,
          tax_iva_crc: totals.taxIvaCrc,
          net_profit_crc: totals.netProfitCrc,
          total_crc: totals.totalClientCrc,
          rate_used: rateSell,
          calc_params: calcParams,
          client_note: payload.clientNote || '',
          status: 'BORRADOR',
          valid_until: validUntilDate,
        },
        { transaction }
      );
    }

    if (reqRow.status === 'RECIBIDA') {
      await reqRow.update({ status: 'EN_REVISION' }, { transaction });
    }

    await recordAudit({
      eventCode: 'QUOTE_DRAFT_SAVED',
      entityType: 'quotes',
      entityId: draft.id,
      actorId,
      actorRole,
      ip,
      afterData: {
        requestCode: reqRow.code,
        versionNum: draft.version_num,
        totalCrc: totals.totalClientCrc,
      },
      transaction,
    });

    return formatQuote(draft);
  });
}

async function approveAndSendQuote(requestId, payload, { actorId, actorRole, ip }) {
  return sequelize.transaction(async (transaction) => {
    const reqRow = await QuoteRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!reqRow) {
      throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
    }
    if (['RECHAZADA', 'CANCELADA', 'APROBADA'].includes(reqRow.status)) {
      throw new AppError(
        'No se puede enviar cotización en el estado actual de la solicitud',
        400,
        'QUOTE_INVALID_STATE'
      );
    }

    const existingQuotes = await Quote.findAll({
      where: { request_id: reqRow.id },
      order: [['version_num', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    assertQuoteEditable(reqRow, existingQuotes);

    const { totals, rateSell, validUntilDate, calcParams } =
      await computeParamsAndTotals(payload, reqRow);

    let targetQuote = existingQuotes.find((q) => q.status === 'BORRADOR');

    const quoteFields = {
      supply_id: payload.supplyId || null,
      quantity: totals.quantity,
      material_cost_crc: totals.materialLotCrc,
      labor_cost_crc: totals.laborLotCrc,
      tax_iva_crc: totals.taxIvaCrc,
      net_profit_crc: totals.netProfitCrc,
      total_crc: totals.totalClientCrc,
      rate_used: rateSell,
      calc_params: calcParams,
      client_note: payload.clientNote || '',
      status: 'ENVIADA',
      approved_by: actorId,
      valid_until: validUntilDate,
    };

    if (targetQuote) {
      await targetQuote.update(quoteFields, { transaction });
    } else {
      const nextVersion = existingQuotes[0]
        ? existingQuotes[0].version_num + 1
        : 1;
      targetQuote = await Quote.create(
        {
          request_id: reqRow.id,
          version_num: nextVersion,
          ...quoteFields,
        },
        { transaction }
      );
    }

    await reqRow.update({ status: 'COTIZADA' }, { transaction });

    await recordAudit({
      eventCode: 'QUOTE_APPROVED_AND_SENT',
      entityType: 'quotes',
      entityId: targetQuote.id,
      actorId,
      actorRole,
      ip,
      afterData: {
        requestCode: reqRow.code,
        versionNum: targetQuote.version_num,
        totalCrc: totals.totalClientCrc,
      },
      transaction,
    });

    const reqUser = await User.findByPk(reqRow.user_id, {
      attributes: ['id', 'full_name', 'email'],
      transaction,
    });

    return {
      ...formatQuote(targetQuote),
      quoteCode: reqRow.code,
      customerEmail: reqUser?.email || null,
      customerName: reqUser?.full_name || null,
    };
  });
}

async function createNewQuoteVersion(requestId, { actorId, actorRole, ip }) {
  return sequelize.transaction(async (transaction) => {
    const reqRow = await QuoteRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!reqRow) {
      throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
    }

    const existingQuotes = await Quote.findAll({
      where: { request_id: reqRow.id },
      order: [['version_num', 'DESC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    assertQuoteEditable(reqRow, existingQuotes);
    const existingDraft = existingQuotes.find((q) => q.status === 'BORRADOR');
    if (existingDraft) {
      return formatQuote(existingDraft);
    }

    const latest = existingQuotes[0];
    const nextVersion = latest ? latest.version_num + 1 : 1;
    const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const newDraft = await Quote.create(
      {
        request_id: reqRow.id,
        supply_id: latest ? latest.supply_id : null,
        version_num: nextVersion,
        quantity: latest ? latest.quantity : reqRow.quantity,
        material_cost_crc: latest ? latest.material_cost_crc : 0,
        labor_cost_crc: latest ? latest.labor_cost_crc : 0,
        tax_iva_crc: latest ? latest.tax_iva_crc : 0,
        net_profit_crc: latest ? latest.net_profit_crc : 0,
        total_crc: latest ? latest.total_crc : 0,
        rate_used: latest ? latest.rate_used : 512,
        calc_params: latest ? latest.calc_params : {},
        client_note: latest ? latest.client_note : '',
        status: 'BORRADOR',
        valid_until: validUntil,
      },
      { transaction }
    );

    await reqRow.update({ status: 'EN_REVISION' }, { transaction });

    await recordAudit({
      eventCode: 'QUOTE_NEW_VERSION_CREATED',
      entityType: 'quotes',
      entityId: newDraft.id,
      actorId,
      actorRole,
      ip,
      afterData: { versionNum: nextVersion },
      transaction,
    });

    return formatQuote(newDraft);
  });
}

async function rejectQuoteRequest(requestId, reason, { actorId, actorRole, ip }) {
  if (!QUOTE_REJECTION_REASONS.includes(reason)) {
    throw new AppError(
      'Motivo de rechazo fuera de la lista permitida',
      400,
      'INVALID_REJECTION_REASON'
    );
  }

  return sequelize.transaction(async (transaction) => {
    const reqRow = await QuoteRequest.findByPk(requestId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!reqRow) {
      throw new AppError('Solicitud no encontrada', 404, 'QUOTE_REQUEST_NOT_FOUND');
    }

    if (!ACTIVE_QUOTE_STATUSES.includes(reqRow.status)) {
      throw new AppError('La solicitud ya está cerrada', 409, 'QUOTE_ALREADY_CLOSED');
    }

    const activeOrder = await Order.findOne({
      where: { status: { [Op.ne]: 'CANCELADO' } },
      include: [{ model: Quote, as: 'quote', attributes: [], required: true, where: { request_id: reqRow.id } }],
      attributes: ['id'],
      transaction,
    });
    if (activeOrder) {
      throw new AppError('Esta cotización ya tiene un pago o pedido en trámite. Revisá su seguimiento.', 409, 'QUOTE_CHECKOUT_ACTIVE');
    }

    const customer = await User.findByPk(reqRow.user_id, {
      attributes: ['full_name', 'email'],
      transaction,
    });

    await reqRow.update(
      { status: 'RECHAZADA', rejection_reason: reason },
      { transaction }
    );

    await Quote.update(
      { status: 'RECHAZADA' },
      {
        where: {
          request_id: reqRow.id,
          status: { [Op.in]: ['BORRADOR', 'ENVIADA'] },
        },
        transaction,
      }
    );

    await recordAudit({
      eventCode: 'QUOTE_REQUEST_REJECTED',
      entityType: 'quote_requests',
      entityId: reqRow.id,
      actorId,
      actorRole,
      ip,
      afterData: { status: 'RECHAZADA', reason },
      transaction,
    });

    return {
      ok: true,
      status: 'RECHAZADA',
      rejectionReason: reason,
      quoteCode: reqRow.code,
      customerEmail: customer?.email ?? null,
      customerName: customer?.full_name ?? null,
    };
  });
}

async function getPayableQuoteByCode(code, userId) {
  const reqRow = await QuoteRequest.findOne({
    where: { code: String(code || '').trim() },
    include: [
      { model: RequestAttachment, as: 'attachments' },
      { model: Quote, as: 'quotes' },
    ],
  });

  if (!reqRow || reqRow.user_id !== userId) {
    throw new AppError('Cotización no encontrada', 404, 'QUOTE_NOT_FOUND');
  }

  const activeQuote = (reqRow.quotes || [])
    .slice()
    .sort((a, b) => b.version_num - a.version_num)
    .find((q) => q.status === 'ENVIADA');

  if (!activeQuote) {
    throw new AppError(
      'Esta solicitud no tiene una cotización vigente lista para pago',
      400,
      'QUOTE_NOT_PAYABLE'
    );
  }

  const today = new Date().toISOString().slice(0, 10);
  if (String(activeQuote.valid_until) < today) {
    await activeQuote.update({ status: 'VENCIDA' });
    throw new AppError(
      'Esta cotización venció; solicitá una actualización al taller',
      400,
      'QUOTE_EXPIRED'
    );
  }

  return {
    quoteRequest: formatQuoteRequest(reqRow, { includeInternal: false }),
    payableQuote: formatQuoteForClient(activeQuote),
  };
}

module.exports = {
  ACTIVE_QUOTE_STATUSES,
  MAX_ACTIVE_REQUESTS_PER_USER,
  QUOTE_REJECTION_REASONS,
  createQuoteRequest,
  listMyQuoteRequests,
  getQuoteRequestDetail,
  getAttachmentDownload,
  rejectQuoteByClient,
  listAdminQuoteRequests,
  getEditableQuotePreviewRequest,
  saveQuotePreview,
  saveQuoteDraft,
  approveAndSendQuote,
  createNewQuoteVersion,
  rejectQuoteRequest,
  getPayableQuoteByCode,
};
