const { Op } = require('sequelize');
const {
  sequelize,
  Product3D,
  Supply,
  InventoryMovement,
  ProductReview,
  ProductQuestion,
  User,
  WorkshopSetting,
} = require('../models');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const haciendaService = require('./haciendaService');
const { expandPolymerFilter } = require('../constants/polymers');

const REASON_CODE_RULES = {
  SUPPLIER_RESTOCK: { movementType: 'IN', sign: 1 },
  CUSTOMER_RETURN: { movementType: 'IN', sign: 1 },
  ORDER_CANCEL_RESTORE: { movementType: 'IN', sign: 1 },
  PRODUCTION_CONSUMPTION: { movementType: 'OUT', sign: -1 },
  DAMAGED_SPOILED: { movementType: 'OUT', sign: -1 },
  INTERNAL_CALIBRATION: { movementType: 'OUT', sign: -1 },
  ORDER_SALE: { movementType: 'OUT', sign: -1 },
  PHYSICAL_COUNT: { movementType: 'ADJUST', sign: 0 },
};

function formatProduct(p) {
  return {
    id: p.id,
    slug: p.slug,
    sku: p.sku,
    name: p.name,
    description: p.description,
    category: p.category,
    defaultPolymer: p.default_polymer,
    basePriceCrc: Number(p.base_price_crc),
    unitCostCrc: Number(p.unit_cost_crc || 0),
    estHours: Number(p.est_hours),
    stockMode: p.stock_mode || 'ON_DEMAND',
    stockQty: Number(p.stock_qty || 0),
    imageUrl: p.image_url,
    galleryUrls: p.gallery_urls || [],
    variants: p.variants || [],
    isFeatured: Boolean(p.is_featured),
    isPublished: Boolean(p.is_published),
    createdAt: p.created_at,
  };
}

function formatSupply(s) {
  return {
    id: s.id,
    sku: s.sku,
    name: s.name,
    supplyType: s.supply_type,
    polymer: s.polymer,
    colorName: s.color_name,
    diameterMm: s.diameter_mm !== null ? Number(s.diameter_mm) : null,
    costCrc: Number(s.cost_crc || 0),
    priceCrc: Number(s.price_crc),
    stockQty: Number(s.stock_qty),
    minStock: Number(s.min_stock),
    supplierSkuAliases: s.supplier_sku_aliases || [],
    imageUrl: s.image_url,
    galleryUrls: s.gallery_urls || [],
    isActive: Boolean(s.is_active),
    usageScope: s.usage_scope || 'VENTA_Y_TALLER',
    createdAt: s.created_at,
  };
}

async function listProducts3d({
  featured,
  polymer,
  category,
  q,
  minPrice,
  maxPrice,
  sort = 'popular',
  limit = 65,
  offset = 0,
} = {}) {
  const where = { is_published: true };
  if (featured === true || featured === 'true') {
    where.is_featured = true;
  }
  if (polymer) {
    const expanded = expandPolymerFilter(polymer);
    where.default_polymer = expanded && expanded.length > 1 ? { [Op.in]: expanded } : (expanded?.[0] || polymer);
  }
  if (category) {
    where.category = category;
  }
  const parsedMinPrice = minPrice !== undefined && minPrice !== '' ? Number(minPrice) : NaN;
  const parsedMaxPrice = maxPrice !== undefined && maxPrice !== '' ? Number(maxPrice) : NaN;
  if (Number.isFinite(parsedMinPrice) || Number.isFinite(parsedMaxPrice)) {
    where.base_price_crc = {};
    if (Number.isFinite(parsedMinPrice)) {
      where.base_price_crc[Op.gte] = parsedMinPrice;
    }
    if (Number.isFinite(parsedMaxPrice)) {
      where.base_price_crc[Op.lte] = parsedMaxPrice;
    }
  }
  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: pattern } },
      { description: { [Op.iLike]: pattern } },
      { category: { [Op.iLike]: pattern } },
      { sku: { [Op.iLike]: pattern } },
      { default_polymer: { [Op.iLike]: pattern } },
    ];
  }

  let order = [
    ['is_featured', 'DESC'],
    ['created_at', 'DESC'],
  ];
  if (sort === 'price_asc') order = [['base_price_crc', 'ASC']];
  if (sort === 'price_desc') order = [['base_price_crc', 'DESC']];
  if (sort === 'recent') order = [['created_at', 'DESC']];

  const { rows, count } = await Product3D.findAndCountAll({
    where,
    order,
    limit: Math.min(Number(limit) || 65, 100),
    offset: Math.max(Number(offset) || 0, 0),
  });

  return {
    total: count,
    items: rows.map(formatProduct),
  };
}

async function listSupplies({
  polymer,
  supplyType,
  color,
  diameterMm,
  inStock,
  q,
  minPrice,
  maxPrice,
  sort = 'popular',
  limit = 45,
  offset = 0,
} = {}) {
  const where = { is_active: true, usage_scope: 'VENTA_Y_TALLER' };
  if (polymer) {
    const expanded = expandPolymerFilter(polymer);
    where.polymer = expanded && expanded.length > 1 ? { [Op.in]: expanded } : (expanded?.[0] || polymer);
  }
  if (supplyType) {
    where.supply_type = supplyType;
  }
  if (color && String(color).trim()) {
    where.color_name = { [Op.iLike]: `%${String(color).trim()}%` };
  }
  const parsedDiameter = diameterMm !== undefined && diameterMm !== '' ? Number(diameterMm) : NaN;
  if (Number.isFinite(parsedDiameter) && parsedDiameter > 0) {
    where.diameter_mm = parsedDiameter;
  }
  if (inStock === true || inStock === 'true') {
    where.stock_qty = { [Op.gt]: 0 };
  }
  const parsedMinPrice = minPrice !== undefined && minPrice !== '' ? Number(minPrice) : NaN;
  const parsedMaxPrice = maxPrice !== undefined && maxPrice !== '' ? Number(maxPrice) : NaN;
  if (Number.isFinite(parsedMinPrice) || Number.isFinite(parsedMaxPrice)) {
    where.price_crc = {};
    if (Number.isFinite(parsedMinPrice)) {
      where.price_crc[Op.gte] = parsedMinPrice;
    }
    if (Number.isFinite(parsedMaxPrice)) {
      where.price_crc[Op.lte] = parsedMaxPrice;
    }
  }
  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: pattern } },
      { sku: { [Op.iLike]: pattern } },
      { polymer: { [Op.iLike]: pattern } },
      { color_name: { [Op.iLike]: pattern } },
    ];
  }

  let order = [
    ['stock_qty', 'DESC'],
    ['name', 'ASC'],
  ];
  if (sort === 'price_asc') order = [['price_crc', 'ASC']];
  if (sort === 'price_desc') order = [['price_crc', 'DESC']];
  if (sort === 'recent') order = [['created_at', 'DESC']];

  const { rows, count } = await Supply.findAndCountAll({
    where,
    order,
    limit: Math.min(Number(limit) || 45, 100),
    offset: Math.max(Number(offset) || 0, 0),
  });

  return {
    total: count,
    items: rows.map(formatSupply),
  };
}

async function listCatalog(query = {}) {
  const tab = query.tab || 'all';
  const [products, supplies] = await Promise.all([
    tab === 'supplies'
      ? Promise.resolve({ total: 0, items: [] })
      : listProducts3d({
          polymer: query.polymer,
          category: query.category,
          q: query.q,
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          sort: query.sort,
          limit: query.limit || 100,
        }),
    tab === '3d'
      ? Promise.resolve({ total: 0, items: [] })
      : listSupplies({
          polymer: query.polymer,
          supplyType: query.supplyType,
          color: query.color,
          diameterMm: query.diameterMm,
          inStock: query.inStock,
          q: query.q,
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          sort: query.sort,
          limit: query.limit || 100,
        }),
  ]);

  return {
    tab,
    products3d: products,
    supplies,
  };
}

async function getProductBySlug(slug) {
  const product = await Product3D.findOne({
    where: { slug, is_published: true },
  });

  if (!product) {
    throw new AppError('Pieza 3D no encontrada', 404, 'PRODUCT_NOT_FOUND');
  }

  const [filaments, reviews, questions] = await Promise.all([
    Supply.findAll({
      where: { supply_type: 'FILAMENTO', is_active: true },
      attributes: ['id', 'sku', 'polymer', 'color_name', 'stock_qty'],
      order: [['polymer', 'ASC'], ['color_name', 'ASC']],
    }),
    ProductReview.findAll({
      where: { product_3d_id: product.id, is_published: true },
      include: [{ model: User, as: 'user', attributes: ['full_name'] }],
      order: [['created_at', 'DESC']],
    }),
    ProductQuestion.findAll({
      where: { product_3d_id: product.id, is_published: true },
      order: [['created_at', 'DESC']],
    }),
  ]);

  return {
    ...formatProduct(product),
    availableFilaments: filaments.map((f) => ({
      id: f.id,
      sku: f.sku,
      polymer: f.polymer,
      colorName: f.color_name,
      inStock: f.stock_qty > 0,
      stockQty: f.stock_qty,
    })),
    reviews: reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      authorName: r.user?.full_name || 'Cliente verificado',
      isVerifiedPurchase: r.is_verified_purchase,
      createdAt: r.created_at,
    })),
    questions: questions.map((q) => ({
      id: q.id,
      questionText: q.question_text,
      answerText: q.answer_text,
      createdAt: q.created_at,
      answeredAt: q.answered_at,
    })),
  };
}

async function getSupplyDetail(skuOrId) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(skuOrId)
  );
  const supply = await Supply.findOne({
    where: isUuid
      ? { id: skuOrId, is_active: true, usage_scope: 'VENTA_Y_TALLER' }
      : { sku: skuOrId, is_active: true, usage_scope: 'VENTA_Y_TALLER' },
  });

  if (!supply) {
    throw new AppError('Insumo no encontrado', 404, 'SUPPLY_NOT_FOUND');
  }

  return formatSupply(supply);
}

// ============================================================================
// Administración de Catálogo e Inventario + Kardex inmutable (Pantalla 12)
// ============================================================================

async function listAdminSupplies({ stockFilter = 'all', supplyType, q } = {}) {
  const where = {};
  if (supplyType) where.supply_type = supplyType;
  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: pattern } },
      { sku: { [Op.iLike]: pattern } },
      { polymer: { [Op.iLike]: pattern } },
    ];
  }

  const allRows = await Supply.findAll({
    where,
    order: [
      ['is_active', 'DESC'],
      ['stock_qty', 'ASC'],
      ['name', 'ASC'],
    ],
  });

  let filtered = allRows;
  if (stockFilter === 'low') {
    filtered = allRows.filter((s) => s.is_active !== false && s.stock_qty <= s.min_stock);
  } else if (stockFilter === 'critical') {
    filtered = allRows.filter((s) => s.is_active !== false && s.stock_qty <= 1);
  } else if (stockFilter === 'optimal') {
    filtered = allRows.filter((s) => s.is_active !== false && s.stock_qty > s.min_stock);
  } else if (stockFilter === 'archived') {
    filtered = allRows.filter((s) => s.is_active === false);
  }

  const activeRows = allRows.filter((s) => s.is_active !== false);
  const investedTotalCrc = activeRows.reduce(
    (acc, s) => acc + Number(s.stock_qty) * Number(s.cost_crc || 0),
    0
  );

  return {
    summary: {
      totalSkus: activeRows.length,
      archivedSkus: allRows.length - activeRows.length,
      lowOrCriticalCount: activeRows.filter((s) => s.stock_qty <= s.min_stock).length,
      investedTotalCrc: Math.round(investedTotalCrc),
    },
    items: filtered.map(formatSupply),
  };
}

async function createSupply(payload, { actorId, actorRole, ip }) {
  const existing = await Supply.findOne({ where: { sku: payload.sku } });
  if (existing) {
    throw new AppError('Ya existe un insumo con ese SKU', 409, 'DUPLICATE_SKU');
  }

  return sequelize.transaction(async (transaction) => {
    const supply = await Supply.create(
      {
        sku: payload.sku,
        name: payload.name,
        supply_type: payload.supplyType,
        polymer: payload.polymer || null,
        color_name: payload.colorName || null,
        diameter_mm: payload.diameterMm ?? null,
        cost_crc: payload.costCrc,
        price_crc: payload.priceCrc,
        stock_qty: payload.stockQty ?? 0,
        min_stock: payload.minStock ?? 3,
        image_url: payload.imageUrl || null,
        is_active: true,
        usage_scope: payload.usageScope === 'SOLO_TALLER' ? 'SOLO_TALLER' : 'VENTA_Y_TALLER',
      },
      { transaction }
    );

    if (supply.stock_qty > 0) {
      await InventoryMovement.create(
        {
          supply_id: supply.id,
          movement_type: 'IN',
          reason_code: 'SUPPLIER_RESTOCK',
          qty_delta: supply.stock_qty,
          reference_type: 'INITIAL_STOCK',
          reference_id: supply.id,
          actor_id: actorId,
          notes: 'Carga inicial de producto',
        },
        { transaction }
      );
    }

    await recordAudit({
      eventCode: 'CATALOG_SUPPLY_CREATED',
      entityType: 'supplies',
      entityId: supply.id,
      actorId,
      actorRole,
      ip,
      afterData: formatSupply(supply),
      transaction,
    });

    return formatSupply(supply);
  });
}

async function updateSupply(supplyId, payload, { actorId, actorRole, ip }) {
  if (Object.prototype.hasOwnProperty.call(payload, 'stockQty') ||
      Object.prototype.hasOwnProperty.call(payload, 'stock_qty')) {
    throw new AppError(
      'El stock solo puede modificarse desde movimientos controlados de Kardex',
      400,
      'STOCK_EDIT_FORBIDDEN'
    );
  }

  const supply = await Supply.findByPk(supplyId);
  if (!supply) {
    throw new AppError('Insumo no encontrado', 404, 'SUPPLY_NOT_FOUND');
  }

  const before = formatSupply(supply);
  await supply.update({
    ...(payload.name !== undefined ? { name: payload.name } : {}),
    ...(payload.supplyType !== undefined ? { supply_type: payload.supplyType } : {}),
    ...(payload.polymer !== undefined ? { polymer: payload.polymer } : {}),
    ...(payload.diameterMm !== undefined ? { diameter_mm: payload.diameterMm } : {}),
    ...(payload.costCrc !== undefined ? { cost_crc: payload.costCrc } : {}),
    ...(payload.priceCrc !== undefined ? { price_crc: payload.priceCrc } : {}),
    ...(payload.minStock !== undefined ? { min_stock: payload.minStock } : {}),
    ...(payload.colorName !== undefined ? { color_name: payload.colorName } : {}),
    ...(payload.imageUrl !== undefined ? { image_url: payload.imageUrl } : {}),
    ...(payload.isActive !== undefined ? { is_active: payload.isActive } : {}),
    ...(payload.usageScope !== undefined ? { usage_scope: payload.usageScope } : {}),
  });

  await recordAudit({
    eventCode: 'CATALOG_SUPPLY_UPDATED',
    entityType: 'supplies',
    entityId: supply.id,
    actorId,
    actorRole,
    ip,
    beforeData: before,
    afterData: formatSupply(supply),
  });

  return formatSupply(supply);
}

async function createProduct3d(payload, { actorId, actorRole, ip }) {
  const existing = await Product3D.findOne({ where: { slug: payload.slug } });
  if (existing) {
    throw new AppError('Ya existe una pieza con ese slug', 409, 'DUPLICATE_SLUG');
  }

  const product = await Product3D.create({
    slug: payload.slug,
    sku: payload.sku || null,
    name: payload.name,
    description: payload.description || '',
    category: payload.category,
    default_polymer: payload.defaultPolymer,
    base_price_crc: payload.basePriceCrc,
    unit_cost_crc: payload.unitCostCrc ?? 0,
    est_hours: payload.estHours,
    stock_mode: payload.stockMode || 'ON_DEMAND',
    stock_qty: payload.stockQty ?? 0,
    image_url: payload.imageUrl || null,
    gallery_urls: payload.galleryUrls || [],
    variants: payload.variants || [],
    is_featured: Boolean(payload.isFeatured),
    is_published: payload.isPublished !== false,
  });

  await recordAudit({
    eventCode: 'CATALOG_PRODUCT_CREATED',
    entityType: 'products_3d',
    entityId: product.id,
    actorId,
    actorRole,
    ip,
    afterData: formatProduct(product),
  });

  return formatProduct(product);
}

async function toggleProductPublish(productId, isPublished, { actorId, actorRole, ip }) {
  const product = await Product3D.findByPk(productId);
  if (!product) {
    throw new AppError('Pieza 3D no encontrada', 404, 'PRODUCT_NOT_FOUND');
  }
  const before = { is_published: product.is_published };
  await product.update({ is_published: Boolean(isPublished) });

  await recordAudit({
    eventCode: 'CATALOG_PRODUCT_PUBLISH_TOGGLED',
    entityType: 'products_3d',
    entityId: product.id,
    actorId,
    actorRole,
    ip,
    beforeData: before,
    afterData: { is_published: product.is_published },
  });

  return formatProduct(product);
}

async function applyStockMovementInTransaction({
  supplyId,
  reasonCode,
  qtyDelta,
  referenceType = 'MANUAL_ADJUSTMENT',
  referenceId = null,
  notes = null,
  actorId = null,
  transaction,
}) {
  const rule = REASON_CODE_RULES[reasonCode];
  if (!rule) {
    throw new AppError('Motivo de movimiento inválido', 400, 'INVALID_REASON_CODE');
  }

  const delta = Number.parseInt(qtyDelta, 10);
  if (!Number.isInteger(delta) || delta === 0) {
    throw new AppError('La cantidad de movimiento no puede ser 0', 400, 'INVALID_QTY_DELTA');
  }

  if (rule.sign > 0 && delta < 0) {
    throw new AppError(`El motivo ${reasonCode} requiere cantidad positiva`, 400, 'INVALID_SIGN');
  }
  if (rule.sign < 0 && delta > 0) {
    throw new AppError(`El motivo ${reasonCode} requiere cantidad negativa`, 400, 'INVALID_SIGN');
  }

  const supply = await Supply.findByPk(supplyId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!supply) {
    throw new AppError('Insumo no encontrado', 404, 'SUPPLY_NOT_FOUND');
  }

  const previousQty = Number(supply.stock_qty);
  const newQty = previousQty + delta;

  if (newQty < 0) {
    throw new AppError(
      `Stock insuficiente para ${supply.name}: disponible ${previousQty}`,
      400,
      'INSUFFICIENT_STOCK'
    );
  }

  await supply.update({ stock_qty: newQty }, { transaction });

  const movement = await InventoryMovement.create(
    {
      supply_id: supply.id,
      movement_type: rule.movementType,
      reason_code: reasonCode,
      qty_delta: delta,
      reference_type: referenceType,
      reference_id: referenceId,
      actor_id: actorId,
      notes: notes || null,
    },
    { transaction }
  );

  return {
    supply,
    movement,
    previousQty,
    newQty,
    lowStockTriggered: delta < 0 && newQty <= Number(supply.min_stock),
  };
}

async function recordInventoryMovement({
  supplyId,
  reasonCode,
  qtyDelta,
  referenceType = 'MANUAL_ADJUSTMENT',
  referenceId = null,
  notes = null,
  actorId,
  actorRole,
  ip,
}) {
  return sequelize.transaction(async (transaction) => {
    const res = await applyStockMovementInTransaction({
      supplyId,
      reasonCode,
      qtyDelta,
      referenceType,
      referenceId,
      notes,
      actorId,
      transaction,
    });

    await recordAudit({
      eventCode: 'INVENTORY_KARDEX_MOVEMENT',
      entityType: 'inventory_movements',
      entityId: res.movement.id,
      actorId,
      actorRole,
      ip,
      beforeData: { stock_qty: res.previousQty },
      afterData: {
        stock_qty: res.newQty,
        reason_code: reasonCode,
        qty_delta: res.movement.qty_delta,
      },
      transaction,
    });

    return {
      movement: res.movement,
      supply: formatSupply(res.supply),
      lowStockTriggered: res.lowStockTriggered,
    };
  });
}

async function listKardex({ supplyId, movementType, limit = 100 } = {}) {
  const where = {};
  if (supplyId) where.supply_id = supplyId;
  if (movementType) where.movement_type = movementType;

  const rows = await InventoryMovement.findAll({
    where,
    include: [
      { model: Supply, as: 'supply', attributes: ['sku', 'name', 'image_url'] },
      { model: User, as: 'actor', attributes: ['full_name', 'email'] },
    ],
    order: [['created_at', 'DESC']],
    limit: Math.min(Number(limit) || 100, 300),
  });

  return rows.map((m) => ({
    id: m.id,
    supplyId: m.supply_id,
    sku: m.supply?.sku || null,
    supplyName: m.supply?.name || null,
    supplyImageUrl: m.supply?.image_url || null,
    movementType: m.movement_type,
    reasonCode: m.reason_code,
    qtyDelta: m.qty_delta,
    referenceType: m.reference_type,
    referenceId: m.reference_id,
    actorName: m.actor?.full_name || 'Sistema',
    notes: m.notes,
    createdAt: m.created_at,
  }));
}

function escapeCsvField(raw) {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function listAdminProducts({ q } = {}) {
  const where = {};
  if (q && String(q).trim()) {
    const pattern = `%${String(q).trim()}%`;
    where[Op.or] = [
      { name: { [Op.iLike]: pattern } },
      { sku: { [Op.iLike]: pattern } },
      { category: { [Op.iLike]: pattern } },
    ];
  }
  const rows = await Product3D.findAll({
    where,
    order: [['is_featured', 'DESC'], ['created_at', 'DESC']],
  });
  return { total: rows.length, items: rows.map(formatProduct) };
}

async function updateProduct3d(productId, payload, { actorId, actorRole, ip }) {
  const product = await Product3D.findByPk(productId);
  if (!product) {
    throw new AppError('Pieza 3D no encontrada', 404, 'PRODUCT_NOT_FOUND');
  }
  const before = formatProduct(product);
  await product.update({
    ...(payload.name !== undefined ? { name: payload.name } : {}),
    ...(payload.description !== undefined ? { description: payload.description } : {}),
    ...(payload.category !== undefined ? { category: payload.category } : {}),
    ...(payload.defaultPolymer !== undefined ? { default_polymer: payload.defaultPolymer } : {}),
    ...(payload.basePriceCrc !== undefined ? { base_price_crc: payload.basePriceCrc } : {}),
    ...(payload.unitCostCrc !== undefined ? { unit_cost_crc: payload.unitCostCrc } : {}),
    ...(payload.estHours !== undefined ? { est_hours: payload.estHours } : {}),
    ...(payload.stockMode !== undefined ? { stock_mode: payload.stockMode } : {}),
    ...(payload.stockQty !== undefined ? { stock_qty: payload.stockQty } : {}),
    ...(payload.isFeatured !== undefined ? { is_featured: Boolean(payload.isFeatured) } : {}),
    ...(payload.isPublished !== undefined ? { is_published: Boolean(payload.isPublished) } : {}),
    ...(payload.imageUrl !== undefined ? { image_url: payload.imageUrl } : {}),
    ...(payload.galleryUrls !== undefined ? { gallery_urls: payload.galleryUrls } : {}),
  });

  await recordAudit({
    eventCode: 'CATALOG_PRODUCT_UPDATED',
    entityType: 'products_3d',
    entityId: product.id,
    actorId,
    actorRole,
    ip,
    beforeData: before,
    afterData: formatProduct(product),
  });
  return formatProduct(product);
}

async function exportKardexCsv(query, { actorId, actorRole, ip }) {
  const rows = await listKardex({ ...query, limit: 1000 });
  const header = [
    'Fecha',
    'SKU',
    'Insumo',
    'Tipo',
    'Motivo',
    'Delta',
    'Referencia',
    'Usuario',
    'Notas',
  ]
    .map(escapeCsvField)
    .join(',');

  const lines = rows.map((r) =>
    [
      new Date(r.createdAt).toISOString(),
      r.sku || '',
      r.supplyName || '',
      r.movementType,
      r.reasonCode,
      r.qtyDelta,
      r.referenceType,
      r.actorName,
      r.notes || '',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  await recordAudit({
    eventCode: 'KARDEX_EXPORTED_CSV',
    entityType: 'inventory_movements',
    actorId,
    actorRole,
    ip,
    afterData: { rowsCount: rows.length },
  });

  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}

async function getPublicWorkshopSettings() {
  const [settings] = await WorkshopSetting.findOrCreate({
    where: { id: 1 },
    defaults: { id: 1 },
  });
  const exchangeRate = await haciendaService.getExchangeRate();

  return {
    legal: require('../config/env').publicLegal,
    sinpePhone: settings.sinpe_phone,
    sinpeHolder: settings.sinpe_holder,
    workshopHours: settings.workshop_hours,
    shippingGamCrc: Number(settings.shipping_gam_crc),
    shippingOutsideGamCrc: Number(settings.shipping_outside_gam_crc),
    minOrderCrc: Number(settings.min_order_crc),
    quoteValidityDays: Number(settings.quote_validity_days),
    exchangeRate,
  };
}

module.exports = {
  REASON_CODE_RULES,
  listProducts3d,
  listSupplies,
  listCatalog,
  getProductBySlug,
  getSupplyDetail,
  listAdminSupplies,
  createSupply,
  updateSupply,
  listAdminProducts,
  createProduct3d,
  updateProduct3d,
  toggleProductPublish,
  applyStockMovementInTransaction,
  recordInventoryMovement,
  listKardex,
  exportKardexCsv,
  getPublicWorkshopSettings,
};
