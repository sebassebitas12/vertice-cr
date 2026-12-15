const crypto = require('crypto');
const { Op, literal } = require('sequelize');
const {
  sequelize,
  Order,
  OrderItem,
  Payment,
  Product3D,
  Supply,
  Quote,
  QuoteRequest,
  RequestAttachment,
  UserAddress,
  WorkshopSetting,
  Campaign,
  User,
} = require('../models');
const { validateImageBuffer } = require('../utils/fileValidator');
const { AppError } = require('../utils/errors');
const { recordAudit } = require('./auditService');
const { isGamLocation } = require('./crGeoCatalog');
const storageService = require('./storageService');
const haciendaService = require('./haciendaService');
const paypalService = require('./paypalService');
const { applyStockMovementInTransaction } = require('./catalogService');

const SINPE_REJECTION_REASONS = [
  'Comprobante ilegible',
  'Monto no coincide',
  'Comprobante duplicado',
  'No reflejado en SINPE',
  'Cuenta destino incorrecta',
];

const ORDER_TRANSITIONS = {
  PENDIENTE_PAGO: ['CANCELADO'],
  PAGADO: ['EN_PRODUCCION', 'CANCELADO'],
  EN_PRODUCCION: ['LISTO', 'CANCELADO'],
  LISTO: ['ENVIADO', 'ENTREGADO'],
  ENVIADO: ['ENTREGADO'],
  ENTREGADO: [],
  CANCELADO: [],
};

const POLYMER_TIER_SURCHARGE_CRC = {
  'PLA+': 0,
  PLA: 0,
  PETG: 800,
  ASA: 1400,
};

function getPolymerSurchargeCrc(basePolymer, targetPolymer) {
  const normBase = String(basePolymer || 'PLA+').toUpperCase() === 'PLA'
    ? 'PLA+'
    : String(basePolymer || 'PLA+').toUpperCase();
  const normTarget = String(targetPolymer || normBase).toUpperCase() === 'PLA'
    ? 'PLA+'
    : String(targetPolymer || normBase).toUpperCase();
  if (
    !(normBase in POLYMER_TIER_SURCHARGE_CRC) ||
    !(normTarget in POLYMER_TIER_SURCHARGE_CRC)
  ) {
    return 0;
  }
  return Math.max(
    0,
    POLYMER_TIER_SURCHARGE_CRC[normTarget] - POLYMER_TIER_SURCHARGE_CRC[normBase]
  );
}

function generateOrderCode() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `VCR-${year}-${suffix}`;
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function formatOrder(order, { includeInternal = false } = {}) {
  const items = (order.items || []).map((i) => ({
    id: i.id,
    itemKind: i.item_kind,
    supplyId: i.supply_id,
    product3dId: i.product_3d_id,
    itemLabel: i.item_label,
    imageUrl: i._imageUrl || null,
    qty: i.qty,
    unitPriceCrc: Number(i.unit_price_crc),
  }));

  const payments = (order.payments || [])
    .slice()
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .map((p) => ({
      id: p.id,
      method: p.method,
      externalRef: p.external_ref,
      amountCrc: Number(p.amount_crc),
      amountUsd: Number(p.amount_usd),
      hasProof: Boolean(p.proof_url),
      status: p.status,
      rejectionReason: p.rejection_reason || null,
      paidAt: p.paid_at,
      createdAt: p.created_at,
    }));

  return {
    id: order.id,
    orderCode: order.order_code,
    userId: order.user_id,
    customer:
      includeInternal && order.user
        ? {
            id: order.user.id,
            fullName: order.user.full_name,
            email: order.user.email,
            phoneCr: order.user.phone_cr || null,
          }
        : undefined,
    quoteId: order.quote_id,
    quoteRequestId: order.quote?.request_id ?? null,
    quoteCode: includeInternal ? order.quote?.quoteRequest?.code : undefined,
    quoteDescription: includeInternal ? order.quote?.quoteRequest?.description : undefined,
    quoteAttachments: includeInternal ? order._quoteAttachments || [] : undefined,
    deliveryMethod: order.delivery_method,
    shippingAddress: order.shipping_address || {},
    trackingCode: order.tracking_code || null,
    couponCode: order.coupon_code || null,
    subtotalCrc: Number(order.subtotal_crc || 0),
    discountCrc: Number(order.discount_crc || 0),
    taxIvaCrc: Number(order.tax_iva_crc || 0),
    shippingCrc: Number(order.shipping_crc || 0),
    totalCrc: Number(order.total_crc),
    totalUsd: Number(order.total_usd),
    status: order.status,
    items,
    payments,
    latestPayment: payments[0] || null,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
  };
}

async function resolveDeliveryAndShipping({
  userId,
  deliveryMethod,
  addressId,
  shippingAddress,
  settings,
}) {
  if (deliveryMethod === 'RETIRO_TALLER') {
    return {
      shippingCrc: 0,
      normalizedAddress: {
        method: 'RETIRO_TALLER',
        location: 'Desamparados, San José (Taller Vértice CR)',
      },
    };
  }

  let addr = shippingAddress;
  if (addressId) {
    const saved = await UserAddress.findByPk(addressId);
    if (!saved || saved.user_id !== userId) {
      throw new AppError('Dirección no encontrada', 404, 'ADDRESS_NOT_FOUND');
    }
    addr = {
      recipientName: saved.recipient_name,
      phoneCr: saved.phone_cr,
      province: saved.province,
      canton: saved.canton,
      district: saved.district,
      addressDetails: saved.address_details,
      postalCode: saved.postal_code || null,
    };
  }

  if (
    !addr ||
    !addr.province ||
    !addr.canton ||
    !addr.district ||
    !addr.addressDetails ||
    String(addr.addressDetails).trim().length < 5 ||
    !/^[0-9]{8}$/.test(String(addr.phoneCr || ''))
  ) {
    throw new AppError(
      'Completá provincia, cantón, distrito, señas (mínimo 10 caracteres) y teléfono de 8 dígitos para Correos CR',
      400,
      'INVALID_SHIPPING_ADDRESS'
    );
  }

  const isGam = isGamLocation({ province: addr.province, canton: addr.canton });
  const shippingCrc = isGam
    ? Number(settings.shipping_gam_crc)
    : Number(settings.shipping_outside_gam_crc);

  return {
    shippingCrc,
    normalizedAddress: {
      recipientName: String(addr.recipientName || '').trim(),
      phoneCr: String(addr.phoneCr),
      province: addr.province,
      canton: addr.canton,
      district: addr.district,
      addressDetails: String(addr.addressDetails).trim(),
      postalCode: addr.postalCode || null,
      zone: isGam ? 'GAM' : 'FUERA_GAM',
    },
  };
}

async function deductOrderSuppliesInTransaction(order, actorId, transaction) {
  const items = await OrderItem.findAll({
    where: { order_id: order.id, item_kind: 'SUPPLY' },
    transaction,
  });

  const lowStockEvents = [];
  for (const item of items) {
    if (item.supply_id) {
      const res = await applyStockMovementInTransaction({
        supplyId: item.supply_id,
        reasonCode: 'ORDER_SALE',
        qtyDelta: -Math.abs(item.qty),
        referenceType: 'ORDER',
        referenceId: order.id,
        notes: `Venta confirmada pedido ${order.order_code}`,
        actorId,
        transaction,
      });
      if (res && res.lowStockTriggered && res.supply) {
        lowStockEvents.push(res.supply);
      }
    }
  }
  return lowStockEvents;
}

async function dispatchLowStockAlertsAfterCommit(lowStockEvents, orderCode) {
  if (!Array.isArray(lowStockEvents) || lowStockEvents.length === 0) return;
  try {
    const n8nWebhookService = require('./n8nWebhookService');
    const settings = await WorkshopSetting.findOne().catch(() => null);
    if (settings && settings.notify_low_stock === false) return;
    for (const sup of lowStockEvents) {
      const stockQty = Number(sup.stock_qty ?? sup.stockQty ?? 0);
      n8nWebhookService.dispatchN8nEventAsync({
        workflowCode: 'WF-02',
        eventName: 'STOCK_LOW_ALERT',
        payload: {
          supplyId: sup.id,
          sku: sup.sku,
          name: sup.name,
          polymer: sup.polymer || sup.supply_type || sup.supplyType || 'INSUMO',
          stockQty,
          minStock: Number(sup.min_stock ?? sup.minStock ?? 0),
          costCrc: Number(sup.cost_crc ?? sup.costCrc ?? 0),
          urgency: stockQty <= 1 ? 'CRITICO' : 'BAJO',
          trigger: `ORDER_SALE:${orderCode}`,
        },
      });
    }
  } catch {
    // No frena la respuesta al cliente
  }
}

async function restoreOrderSuppliesInTransaction(order, actorId, transaction) {
  const items = await OrderItem.findAll({
    where: { order_id: order.id, item_kind: 'SUPPLY' },
    transaction,
  });

  for (const item of items) {
    if (item.supply_id) {
      await applyStockMovementInTransaction({
        supplyId: item.supply_id,
        reasonCode: 'ORDER_CANCEL_RESTORE',
        qtyDelta: Math.abs(item.qty),
        referenceType: 'ORDER',
        referenceId: order.id,
        notes: `Reintegro por cancelación pedido ${order.order_code}`,
        actorId,
        transaction,
      });
    }
  }
}

async function markQuoteAcceptedInTransaction(quoteId, transaction) {
  if (!quoteId) return;
  const quote = await Quote.findByPk(quoteId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!quote) {
    throw new AppError('La cotización asociada ya no existe', 404, 'QUOTE_NOT_FOUND');
  }
  if (quote.status === 'ACEPTADA') {
    throw new AppError('Esta cotización ya fue pagada anteriormente', 409, 'QUOTE_ALREADY_PAID');
  }
  if (quote.status !== 'ENVIADA') {
    throw new AppError('La cotización asociada ya no está vigente para pago', 400, 'QUOTE_NOT_PAYABLE');
  }
  const today = new Date().toISOString().slice(0, 10);
  if (quote.valid_until && String(quote.valid_until) < today) {
    await quote.update({ status: 'VENCIDA' }, { transaction });
    throw new AppError(
      'Esta cotización venció antes de completar el pago; solicitá una actualización al taller',
      400,
      'QUOTE_EXPIRED'
    );
  }
  await quote.update({ status: 'ACEPTADA' }, { transaction });
  await QuoteRequest.update(
    { status: 'APROBADA' },
    { where: { id: quote.request_id }, transaction }
  );
}

async function createCheckoutOrder({
  expectedTotal,
  userId,
  idempotencyKey,
  deliveryMethod,
  addressId = null,
  shippingAddress = null,
  paymentMethod,
  sinpeRef = null,
  sinpeProofFile = null,
  items = [],
  quoteCode = null,
  couponCode = null,
  ip = null,
}) {
  if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
    throw new AppError(
      'Encabezado Idempotency-Key requerido (mínimo 8 caracteres)',
      400,
      'IDEMPOTENCY_KEY_REQUIRED'
    );
  }

  const cleanKey = String(idempotencyKey).trim();
  const existing = await Order.findOne({
    where: { idempotency_key: cleanKey },
    include: [
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
    ],
  });

  if (existing) {
    if (existing.user_id !== userId) {
      throw new AppError('Idempotency-Key en conflicto', 409, 'IDEMPOTENCY_CONFLICT');
    }
    const pendingPaypal = (existing.payments || []).find(
      (payment) => payment.method === 'PAYPAL_SANDBOX' && payment.status === 'PENDIENTE'
    );
    if (pendingPaypal) await require('./legalService').confirmPending(existing, expectedTotal);
    return {
      idempotentReplay: true,
      order: formatOrder(existing),
      paypal:
        existing.status === 'PENDIENTE_PAGO' && pendingPaypal?.external_ref
          ? { id: pendingPaypal.external_ref }
          : null,
    };
  }

  const [settings] = await WorkshopSetting.findOrCreate({
    where: { id: 1 },
    defaults: { id: 1 },
  });

  const { shippingCrc, normalizedAddress } = await resolveDeliveryAndShipping({
    userId,
    deliveryMethod,
    addressId,
    shippingAddress,
    settings,
  });

  // Resolver líneas del pedido 100 % desde BD
  let quoteRow = null;
  const resolvedItems = [];
  let subtotalCrc = 0;

  if (quoteCode) {
    const reqRow = await QuoteRequest.findOne({
      where: { code: String(quoteCode).trim() },
      include: [{ model: Quote, as: 'quotes' }],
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
        'La cotización venció; solicitá una actualización al taller',
        400,
        'QUOTE_EXPIRED'
      );
    }

    const existingActiveOrder = await Order.findOne({
      where: {
        quote_id: activeQuote.id,
        status: { [Op.ne]: 'CANCELADO' },
      },
      include: [
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
    });
    if (existingActiveOrder) {
      const pendingPaypal = (existingActiveOrder.payments || []).find(
        (payment) => payment.method === 'PAYPAL_SANDBOX' && payment.status === 'PENDIENTE'
      );
      if (
        paymentMethod === 'PAYPAL_SANDBOX' &&
        existingActiveOrder.status === 'PENDIENTE_PAGO' &&
        pendingPaypal?.external_ref
      ) {
        await require('./legalService').confirmPending(existingActiveOrder, expectedTotal);
        return {
          idempotentReplay: true,
          order: formatOrder(existingActiveOrder),
          paypal: { id: pendingPaypal.external_ref },
          sinpeInfo: null,
        };
      }
      throw new AppError(
        `Ya existe el pedido ${existingActiveOrder.order_code} para esta cotización. Continuá el pago o revisá el comprobante desde Mis pedidos.`,
        409,
        'QUOTE_ORDER_ALREADY_EXISTS'
      );
    }

    quoteRow = activeQuote;
    const lotPrice = Number(activeQuote.total_crc);
    subtotalCrc = lotPrice;
    resolvedItems.push({
      item_kind: 'CUSTOM',
      supply_id: activeQuote.supply_id || null,
      product_3d_id: reqRow.base_product_id || null,
      item_label: `Cotización ${reqRow.code} (${activeQuote.quantity} ud.)`,
      qty: 1,
      unit_price_crc: lotPrice,
    });
  } else {
    if (!Array.isArray(items) || items.length === 0) {
      throw new AppError('El carrito está vacío', 400, 'EMPTY_CART');
    }

    for (const rawItem of items) {
      const qty = Number.parseInt(rawItem.qty, 10);
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
        throw new AppError('La cantidad por producto debe estar entre 1 y 999 unidades', 400, 'INVALID_QTY');
      }

      if (rawItem.itemKind === 'SUPPLY') {
        const supply = await Supply.findOne({
          where: { id: rawItem.id, is_active: true },
        });
        if (!supply) {
          throw new AppError('Insumo no disponible', 404, 'SUPPLY_NOT_FOUND');
        }
        if (supply.stock_qty < qty) {
          throw new AppError(
            `Stock insuficiente para ${supply.name} (disponible: ${supply.stock_qty})`,
            400,
            'INSUFFICIENT_STOCK'
          );
        }
        const unitPrice = Number(supply.price_crc);
        subtotalCrc += unitPrice * qty;
        resolvedItems.push({
          item_kind: 'SUPPLY',
          supply_id: supply.id,
          product_3d_id: null,
          item_label: supply.name,
          qty,
          unit_price_crc: unitPrice,
        });
      } else if (rawItem.itemKind === 'PRODUCT_3D') {
        const product = await Product3D.findOne({
          where: { id: rawItem.id, is_published: true },
        });
        if (!product) {
          throw new AppError('Pieza 3D no disponible', 404, 'PRODUCT_NOT_FOUND');
        }
        const requestedPolymer = rawItem.polymer
          ? String(rawItem.polymer).trim().slice(0, 24)
          : rawItem.variantLabel
            ? String(rawItem.variantLabel).split('·')[0].trim().slice(0, 24)
            : product.default_polymer;
        const surcharge = getPolymerSurchargeCrc(product.default_polymer, requestedPolymer);
        const unitPrice = Number(product.base_price_crc) + surcharge;
        const cleanColor = rawItem.colorName
          ? String(rawItem.colorName).trim().slice(0, 40)
          : '';
        const variantParts = [requestedPolymer, cleanColor].filter(Boolean);
        const variantLabel =
          variantParts.length > 0
            ? ` (${variantParts.join(' · ').slice(0, 60)})`
            : rawItem.variantLabel
              ? ` (${String(rawItem.variantLabel).slice(0, 60)})`
              : '';
        subtotalCrc += unitPrice * qty;
        resolvedItems.push({
          item_kind: 'PRODUCT_3D',
          supply_id: null,
          product_3d_id: product.id,
          item_label: `${product.name}${variantLabel}`,
          qty,
          unit_price_crc: unitPrice,
        });
      } else {
        throw new AppError('Tipo de ítem inválido', 400, 'INVALID_ITEM_KIND');
      }
    }
  }

  // Cupón de campaña opcional
  let campaignId = null;
  let discountCrc = 0;
  let appliedCoupon = null;

  if (couponCode && String(couponCode).trim()) {
    const cleanCoupon = String(couponCode).trim().toUpperCase();
    const campaign = await Campaign.findOne({
      where: { coupon_code: cleanCoupon, status: 'APPROVED' },
    });
    if (!campaign) {
      throw new AppError('Cupón inválido o inactivo', 400, 'INVALID_COUPON');
    }
    const now = new Date();
    if (
      (campaign.starts_at && new Date(campaign.starts_at) > now) ||
      (campaign.ends_at && new Date(campaign.ends_at) < now)
    ) {
      throw new AppError('Este cupón no está vigente en la fecha actual', 400, 'COUPON_EXPIRED');
    }
    if (campaign.max_uses && campaign.uses_count >= campaign.max_uses) {
      throw new AppError('Este cupón alcanzó su límite de usos', 400, 'COUPON_EXHAUSTED');
    }
    campaignId = campaign.id;
    appliedCoupon = cleanCoupon;
    discountCrc = Math.round((subtotalCrc * Number(campaign.discount_pct || 0)) / 100);
  }

  const netMerchandiseCrc = Math.max(0, subtotalCrc - discountCrc);
  const totalCrc = netMerchandiseCrc + shippingCrc;
  if (totalCrc !== expectedTotal) {
    throw new AppError('El total cambió. Actualizá el resumen antes de confirmar.', 409, 'TOTAL_CHANGED');
  }
  const taxableBase = Math.round(totalCrc / 1.13);
  const taxIvaCrc = totalCrc - taxableBase;

  const rateInfo = await haciendaService.getExchangeRate();
  const totalUsd = round2(totalCrc / rateInfo.sellRate);

  // Validar y preparar comprobante SINPE si corresponde
  let sinpeProofPath = null;
  if (paymentMethod === 'SINPE') {
    if (!sinpeProofFile || !sinpeProofFile.buffer) {
      throw new AppError(
        'Debés adjuntar el comprobante SINPE Móvil',
        400,
        'SINPE_PROOF_REQUIRED'
      );
    }
    const sig = validateImageBuffer(sinpeProofFile.buffer, { allowPdf: true });
    sinpeProofPath = await storageService.uploadPrivateFile({
      folder: 'sinpe-proofs',
      buffer: sinpeProofFile.buffer,
      contentType: sig.mime,
      ext: sig.ext,
    });
  }

  const orderCode = generateOrderCode();
  let paypalOrder = null;

  if (paymentMethod === 'PAYPAL_SANDBOX') {
    paypalOrder = await paypalService.createPayPalOrder({
      orderCode,
      amountUsd: totalUsd,
    });
  }

  try {
    const created = await sequelize.transaction(async (transaction) => {
      const owner = await User.findByPk(userId, { attributes: ['is_active'], transaction, lock: transaction.LOCK.UPDATE });
      if (!owner?.is_active) throw new AppError('Cuenta no disponible', 403, 'ACCOUNT_CLOSED');
      const order = await Order.create(
        {
          order_code: orderCode,
          user_id: userId,
          quote_id: quoteRow ? quoteRow.id : null,
          campaign_id: campaignId,
          delivery_method: deliveryMethod,
          shipping_address: normalizedAddress,
          coupon_code: appliedCoupon,
          subtotal_crc: subtotalCrc,
          discount_crc: discountCrc,
          tax_iva_crc: taxIvaCrc,
          shipping_crc: shippingCrc,
          total_crc: totalCrc,
          total_usd: totalUsd,
          status: 'PENDIENTE_PAGO',
          idempotency_key: cleanKey,
        },
        { transaction }
      );
      await require('./legalService').record(userId, 'PURCHASE', paymentMethod, order.id, transaction);

      for (const item of resolvedItems) {
        await OrderItem.create(
          {
            order_id: order.id,
            ...item,
          },
          { transaction }
        );
      }

      if (campaignId) {
        const [updatedCampaigns] = await Campaign.update(
          { uses_count: literal('uses_count + 1') },
          {
            where: {
              id: campaignId,
              status: 'APPROVED',
              [Op.or]: [{ max_uses: null }, literal('uses_count < max_uses')],
            },
            transaction,
          }
        );
        if (!updatedCampaigns) {
          throw new AppError(
            'Este cupón alcanzó su límite de usos disponibles',
            400,
            'COUPON_EXHAUSTED'
          );
        }
      }

      await Payment.create(
        {
          order_id: order.id,
          method: paymentMethod,
          external_ref:
            paymentMethod === 'PAYPAL_SANDBOX'
              ? paypalOrder.id
              : sinpeRef || null,
          amount_crc: totalCrc,
          amount_usd: totalUsd,
          proof_url: sinpeProofPath,
          status: 'PENDIENTE',
        },
        { transaction }
      );

      await recordAudit({
        eventCode: 'ORDER_CREATED',
        entityType: 'orders',
        entityId: order.id,
        actorId: userId,
        actorRole: 'cliente',
        ip,
        afterData: {
          orderCode,
          paymentMethod,
          deliveryMethod,
          totalCrc,
          totalUsd,
        },
        transaction,
      });

      return Order.findByPk(order.id, {
        include: [
          { model: OrderItem, as: 'items' },
          { model: Payment, as: 'payments' },
        ],
        transaction,
      });
    });

    return {
      idempotentReplay: false,
      order: formatOrder(created),
      paypal: paypalOrder,
      sinpeInfo:
        paymentMethod === 'SINPE'
          ? {
              phone: settings.sinpe_phone,
              holder: settings.sinpe_holder,
            }
          : null,
    };
  } catch (err) {
    if (sinpeProofPath) {
      await storageService.removePrivateFileQuietly(sinpeProofPath);
    }
    throw err;
  }
}

async function capturePayPalCheckout({ userId, orderId, paypalOrderId, ip = null }) {
  const orderPrecheck = await Order.findByPk(orderId, {
    include: [{ model: Payment, as: 'payments' }],
  });
  if (!orderPrecheck || orderPrecheck.user_id !== userId) {
    throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
  }
  if (orderPrecheck.status !== 'PENDIENTE_PAGO') {
    throw new AppError(
      'Este pedido ya no está pendiente de pago',
      400,
      'ORDER_NOT_PENDING'
    );
  }

  await require('./legalService').requirePurchase(orderPrecheck);
  const pendingPay = (orderPrecheck.payments || []).find(
    (p) => p.method === 'PAYPAL_SANDBOX' && p.status === 'PENDIENTE'
  );
  if (!pendingPay || !pendingPay.external_ref) {
    throw new AppError(
      'Este pedido no tiene un pago PayPal pendiente',
      400,
      'NO_PENDING_PAYPAL'
    );
  }
  if (paypalOrderId && String(paypalOrderId).trim() !== String(pendingPay.external_ref)) {
    throw new AppError(
      'La orden de PayPal no corresponde a este pedido',
      400,
      'PAYPAL_ORDER_MISMATCH'
    );
  }

  const targetPaypalId = pendingPay.external_ref;
  const captureResult = await paypalService.capturePayPalOrder(targetPaypalId);

  const expectedUsd = Number(orderPrecheck.total_usd || 0);
  if (
    captureResult.capturedCurrency !== 'USD' ||
    captureResult.capturedAmountUsd + 0.02 < expectedUsd
  ) {
    throw new AppError(
      'El monto capturado en PayPal no coincide con el total del pedido',
      400,
      'PAYPAL_AMOUNT_MISMATCH'
    );
  }

  let capturedLowStock = [];
  const formattedOrder = await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const payment = await Payment.findByPk(pendingPay.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!order || order.status !== 'PENDIENTE_PAGO') {
      throw new AppError(
        'Este pedido ya fue procesado o cancelado',
        409,
        'ORDER_ALREADY_PROCESSED'
      );
    }
    if (!payment || payment.status !== 'PENDIENTE') {
      throw new AppError(
        'Este pago PayPal ya fue capturado previamente',
        409,
        'PAYMENT_ALREADY_PROCESSED'
      );
    }

    await payment.update(
      {
        status: 'CAPTURADO',
        external_ref: captureResult.captureId,
        paid_at: new Date(),
      },
      { transaction }
    );

    await order.update({ status: 'PAGADO' }, { transaction });
    capturedLowStock = await deductOrderSuppliesInTransaction(order, userId, transaction);
    await markQuoteAcceptedInTransaction(order.quote_id, transaction);

    await recordAudit({
      eventCode: 'PAYMENT_PAYPAL_CAPTURED',
      entityType: 'payments',
      entityId: payment.id,
      actorId: userId,
      actorRole: 'cliente',
      ip,
      afterData: {
        orderCode: order.order_code,
        captureId: captureResult.captureId,
        capturedAmountUsd: captureResult.capturedAmountUsd,
      },
      transaction,
    });

    const fullOrder = await Order.findByPk(order.id, {
      include: [
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
      transaction,
    });

    return formatOrder(fullOrder);
  });

  await dispatchLowStockAlertsAfterCommit(capturedLowStock, formattedOrder.orderCode);
  return formattedOrder;
}

async function resubmitSinpeProof({
  userId,
  orderId,
  sinpeProofFile,
  sinpeRef = null,
  ip = null,
}) {
  if (!sinpeProofFile || !sinpeProofFile.buffer) {
    throw new AppError('Comprobante SINPE requerido', 400, 'SINPE_PROOF_REQUIRED');
  }

  const sig = validateImageBuffer(sinpeProofFile.buffer, { allowPdf: true });
  const proofPath = await storageService.uploadPrivateFile({
    folder: 'sinpe-proofs',
    buffer: sinpeProofFile.buffer,
    contentType: sig.mime,
    ext: sig.ext,
  });

  try {
    return await sequelize.transaction(async (transaction) => {
      const order = await Order.findByPk(orderId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!order || order.user_id !== userId) {
        throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
      }
      if (order.status !== 'PENDIENTE_PAGO') {
        throw new AppError(
          'Solo podés re-subir comprobante en pedidos que siguen pendientes de pago',
          400,
          'RESUBMIT_NOT_ALLOWED'
        );
      }

      const payments = await Payment.findAll({
        where: { order_id: order.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const rejectedPay = payments.find(
        (p) => p.method === 'SINPE' && p.status === 'RECHAZADO'
      );
      if (!rejectedPay) {
        throw new AppError(
          'Solo podés re-subir comprobante cuando el pago anterior fue rechazado',
          400,
          'RESUBMIT_NOT_ALLOWED'
        );
      }

      await rejectedPay.update(
        {
          proof_url: proofPath,
          external_ref: sinpeRef || rejectedPay.external_ref,
          status: 'PENDIENTE',
          rejection_reason: null,
        },
        { transaction }
      );

      await recordAudit({
        eventCode: 'PAYMENT_SINPE_RESUBMITTED',
        entityType: 'payments',
        entityId: rejectedPay.id,
        actorId: userId,
        actorRole: 'cliente',
        ip,
        afterData: { orderCode: order.order_code },
        transaction,
      });

      const reloaded = await Order.findByPk(order.id, {
        include: [
          { model: OrderItem, as: 'items' },
          { model: Payment, as: 'payments' },
        ],
        transaction,
      });
      return formatOrder(reloaded);
    });
  } catch (err) {
    await storageService.removePrivateFileQuietly(proofPath);
    throw err;
  }
}

async function listMyOrders(userId) {
  const rows = await Order.findAll({
    where: { user_id: userId },
    include: [
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
      { model: Quote, as: 'quote', attributes: ['request_id'] },
    ],
    order: [['created_at', 'DESC']],
  });

  const productIds = new Set();
  const supplyIds = new Set();
  for (const ord of rows) {
    for (const it of ord.items || []) {
      if (it.product_3d_id) productIds.add(it.product_3d_id);
      if (it.supply_id) supplyIds.add(it.supply_id);
    }
  }

  const [products, supplies] = await Promise.all([
    productIds.size > 0
      ? Product3D.findAll({
          where: { id: { [Op.in]: [...productIds] } },
          attributes: ['id', 'image_url'],
        })
      : [],
    supplyIds.size > 0
      ? Supply.findAll({
          where: { id: { [Op.in]: [...supplyIds] } },
          attributes: ['id', 'image_url'],
        })
      : [],
  ]);

  const prodImgMap = new Map(products.map((p) => [p.id, p.image_url]));
  const supImgMap = new Map(supplies.map((s) => [s.id, s.image_url]));

  for (const ord of rows) {
    for (const it of ord.items || []) {
      it._imageUrl =
        (it.product_3d_id && prodImgMap.get(it.product_3d_id)) ||
        (it.supply_id && supImgMap.get(it.supply_id)) ||
        null;
    }
  }

  return rows.map((o) => formatOrder(o));
}

async function getMyOrderDetail(userId, orderId) {
  const order = await Order.findByPk(orderId, {
    include: [
      { model: User, as: 'user', attributes: ['id', 'full_name', 'email', 'phone_cr'] },
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
    ],
  });
  if (!order || order.user_id !== userId) {
    throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
  }
  return order;
}

async function cancelMyPendingOrder({ userId, orderId, ip = null }) {
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!order || order.user_id !== userId) {
      throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
    }
    if (order.status !== 'PENDIENTE_PAGO') {
      throw new AppError(
        'Solo podés cancelar pedidos que aún estén pendientes de pago',
        400,
        'ORDER_CANNOT_CANCEL'
      );
    }

    await order.update({ status: 'CANCELADO' }, { transaction });
    await Payment.update(
      { status: 'RECHAZADO' },
      {
        where: { order_id: order.id, status: 'PENDIENTE' },
        transaction,
      }
    );
    if (order.campaign_id) {
      await Campaign.update(
        { uses_count: literal('GREATEST(0, uses_count - 1)') },
        { where: { id: order.campaign_id }, transaction }
      );
    }

    await recordAudit({
      eventCode: 'ORDER_CANCELLED_BY_CUSTOMER',
      entityType: 'orders',
      entityId: order.id,
      actorId: userId,
      actorRole: 'cliente',
      ip,
      beforeData: { status: 'PENDIENTE_PAGO' },
      afterData: { status: 'CANCELADO', orderCode: order.order_code },
      transaction,
    });

    const reloaded = await Order.findByPk(order.id, {
      include: [
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
      transaction,
    });
    return formatOrder(reloaded);
  });
}

// ============================================================================
// Panel 10 · Taller / Admin
// ============================================================================

async function getDashboardSummary({ range = '7d' } = {}) {
  const days = range === '1d' ? 1 : range === '30d' ? 30 : 7;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [
    paidOrders,
    pendingSinpePayments,
    pendingQuotesCount,
    allSupplies,
    activeProductionOrders,
    readyOrders,
    recentQuotesCount,
  ] = await Promise.all([
    Order.findAll({
      where: {
        created_at: { [Op.gte]: since },
        status: { [Op.in]: ['PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO'] },
      },
      attributes: ['id', 'user_id', 'total_crc', 'delivery_method', 'quote_id'],
      include: [
        {
          model: OrderItem,
          as: 'items',
          attributes: ['item_label', 'qty', 'unit_price_crc', 'item_kind'],
        },
        {
          model: Payment,
          as: 'payments',
          attributes: ['method', 'status'],
        },
      ],
    }),
    Payment.findAll({
      where: { method: 'SINPE', status: 'PENDIENTE' },
      attributes: ['id', 'amount_crc'],
      include: [
        {
          model: Order,
          as: 'order',
          attributes: ['total_crc', 'status', 'quote_id'],
          where: { status: 'PENDIENTE_PAGO' },
          include: [
            {
              model: Quote,
              as: 'quote',
              required: false,
              attributes: ['id'],
              include: [
                {
                  model: QuoteRequest,
                  as: 'quoteRequest',
                  required: false,
                  attributes: ['status'],
                },
              ],
            },
          ],
        },
      ],
    }),
    QuoteRequest.count({
      where: { status: { [Op.in]: ['RECIBIDA', 'EN_REVISION'] } },
    }),
    Supply.findAll({
      where: { is_active: true },
      order: [['stock_qty', 'ASC']],
    }),
    Order.findAll({
      where: { status: { [Op.in]: ['PAGADO', 'EN_PRODUCCION'] } },
      attributes: ['id', 'order_code', 'status', 'created_at'],
    }),
    Order.findAll({
      where: { status: 'LISTO' },
      attributes: ['id', 'order_code', 'delivery_method', 'created_at'],
    }),
    QuoteRequest.count({
      where: { created_at: { [Op.gte]: since } },
    }),
  ]);

  const totalSalesCrc = paidOrders.reduce(
    (sum, o) => sum + Number(o.total_crc || 0),
    0
  );
  const activePendingSinpe = pendingSinpePayments.filter((p) => {
    const reqStatus = p.order?.quote?.quoteRequest?.status;
    return !reqStatus || !['CANCELADA', 'RECHAZADA'].includes(reqStatus);
  });
  const pendingSinpeCount = activePendingSinpe.length;
  const sinpePendingTotalCrc = Math.round(
    activePendingSinpe.reduce(
      (sum, p) => sum + Number(p.order?.total_crc ?? p.amount_crc ?? 0),
      0
    )
  );
  const lowStockAlerts = allSupplies.filter((s) => s.stock_qty <= s.min_stock);

  const uniqueBuyers = new Set();
  let sinpeCount = 0;
  let paypalCount = 0;
  let correosCount = 0;
  let pickupCount = 0;
  let customQuotesOrdersCount = 0;
  const itemAgg = new Map();

  for (const ord of paidOrders) {
    if (ord.user_id) uniqueBuyers.add(ord.user_id);
    if (ord.quote_id) customQuotesOrdersCount += 1;
    if (ord.delivery_method === 'CORREOS_CR') correosCount += 1;
    else pickupCount += 1;

    const approvedPay = (ord.payments || []).find((p) => p.status === 'CONFIRMADO') || (ord.payments || [])[0];
    if (approvedPay?.method === 'PAYPAL') paypalCount += 1;
    else if (approvedPay?.method === 'SINPE') sinpeCount += 1;

    for (const it of ord.items || []) {
      const label = String(it.item_label || 'Artículo').trim();
      const qty = Number(it.qty || 1);
      const lineTotal = qty * Number(it.unit_price_crc || 0);
      const prev = itemAgg.get(label) || { label, qty: 0, totalCrc: 0 };
      prev.qty += qty;
      prev.totalCrc += lineTotal;
      itemAgg.set(label, prev);
    }
  }

  const topItems = [...itemAgg.values()]
    .sort((a, b) => b.qty - a.qty || b.totalCrc - a.totalCrc)
    .slice(0, 3);

  const rangeLabel = range === '1d' ? 'hoy' : range === '30d' ? 'en los últimos 30 días' : 'en los últimos 7 días';
  let narrative = '';
  if (paidOrders.length === 0) {
    narrative = `No hay pedidos confirmados ${rangeLabel}. ${
      pendingSinpeCount > 0
        ? `Tenés ${pendingSinpeCount} pago(s) SINPE por validar (₡${sinpePendingTotalCrc.toLocaleString('es-CR')})`
        : 'Sin pagos SINPE pendientes'
    } y ${recentQuotesCount} solicitud(es) de cotización recibidas en el período.`;
  } else {
    const payText =
      sinpeCount > 0 && paypalCount > 0
        ? `${sinpeCount} con SINPE Móvil y ${paypalCount} con PayPal`
        : sinpeCount > 0
        ? `mayoría por SINPE Móvil (${sinpeCount})`
        : paypalCount > 0
        ? `mayoría por PayPal (${paypalCount})`
        : `${paidOrders.length} pagos confirmados`;
    const delivText =
      correosCount > 0 && pickupCount > 0
        ? `${correosCount} por Correos CR y ${pickupCount} retiro(s) en Desamparados`
        : correosCount > 0
        ? `todos por Correos de Costa Rica (${correosCount})`
        : `todos para retiro en taller (${pickupCount})`;
    const topLabel = topItems.length > 0 ? topItems.map((t) => `${t.label} (${t.qty} ud.)`).join(', ') : 'pedidos variados';
    narrative = `${uniqueBuyers.size || paidOrders.length} cliente(s) completaron ${paidOrders.length} pedido(s) por ₡${Math.round(totalSalesCrc).toLocaleString('es-CR')} ${rangeLabel}: ${payText}, con ${delivText}. Lo más movido: ${topLabel}.${
      recentQuotesCount > 0 ? ` Además entraron ${recentQuotesCount} solicitud(es) de cotización (${customQuotesOrdersCount} convertida(s) a pedido).` : ''
    }`;
  }

  return {
    range,
    kpis: {
      salesCrc: Math.round(totalSalesCrc),
      paidOrdersCount: paidOrders.length,
      sinpePendingCount: pendingSinpeCount,
      shopSinpePendingCount: activePendingSinpe.filter((payment) => !payment.order.quote_id).length,
      quoteSinpePendingCount: activePendingSinpe.filter((payment) => Boolean(payment.order.quote_id)).length,
      sinpePendingTotalCrc,
      quotesPendingCount: pendingQuotesCount,
      lowStockCount: lowStockAlerts.length,
    },
    buyerSummary: {
      narrative,
      aiUsage: { model: null, tokensIn: 0, tokensOut: 0, totalTokens: 0, costUsd: 0 },
      uniqueBuyersCount: uniqueBuyers.size,
      quotesRequestedCount: recentQuotesCount,
      customQuotesOrdersCount,
      sinpeCount,
      paypalCount,
      correosCount,
      pickupCount,
      topItems,
    },
    lowStockAlerts: lowStockAlerts.slice(0, 8).map((s) => ({
      id: s.id,
      sku: s.sku,
      name: s.name,
      stockQty: s.stock_qty,
      minStock: s.min_stock,
    })),
    productionQueueCount: activeProductionOrders.length,
    readyDeliveriesCount: readyOrders.length,
    productionBreakdown: {
      paid: activeProductionOrders.filter((o) => o.status === 'PAGADO').length,
      printing: activeProductionOrders.filter((o) => o.status === 'EN_PRODUCCION').length,
      ready: readyOrders.length,
    },
    todayDeliveries: {
      pickup: readyOrders.filter((o) => o.delivery_method === 'RETIRO_TALLER').length,
      correos: readyOrders.filter((o) => o.delivery_method === 'CORREOS_CR').length,
    },
  };
}

async function attachOrderMedia(orders, transaction = null) {
  if (!Array.isArray(orders) || orders.length === 0) return;
  const productIds = new Set();
  const supplyIds = new Set();
  const quoteIds = new Set();
  for (const ord of orders) {
    if (ord.quote_id) quoteIds.add(ord.quote_id);
    for (const it of ord.items || []) {
      if (it.product_3d_id) productIds.add(it.product_3d_id);
      if (it.supply_id) supplyIds.add(it.supply_id);
    }
  }
  const txOpt = transaction ? { transaction } : {};
  const [products, supplies, quotes] = await Promise.all([
    productIds.size > 0
      ? Product3D.findAll({
          where: { id: { [Op.in]: [...productIds] } },
          attributes: ['id', 'image_url'],
          ...txOpt,
        })
      : [],
    supplyIds.size > 0
      ? Supply.findAll({
          where: { id: { [Op.in]: [...supplyIds] } },
          attributes: ['id', 'image_url'],
          ...txOpt,
        })
      : [],
    quoteIds.size > 0
      ? Quote.findAll({
          where: { id: { [Op.in]: [...quoteIds] } },
          include: [
            {
              model: QuoteRequest,
              as: 'quoteRequest',
              attributes: ['id', 'code', 'description'],
              include: [
                {
                  model: RequestAttachment,
                  as: 'attachments',
                  attributes: ['id', 'original_filename', 'file_kind', 'mime_type', 'size_bytes', 'parsed_meta'],
                },
              ],
            },
          ],
          ...txOpt,
        })
      : [],
  ]);

  const prodImgMap = new Map(products.map((p) => [p.id, p.image_url]));
  const supImgMap = new Map(supplies.map((s) => [s.id, s.image_url]));
  const quoteAttachMap = new Map();
  for (const q of quotes) {
    const reqObj = q.quoteRequest;
    const atts = (reqObj?.attachments || []).filter((attachment) => attachment.file_kind !== "PREVIEW_3D").map((a) => ({
      id: a.id,
      requestId: reqObj.id,
      quoteCode: reqObj.code,
      fileName: a.original_filename || 'archivo',
      fileKind: a.file_kind,
      mimeType: a.mime_type,
      sizeBytes: Number(a.size_bytes || 0),
    }));
    quoteAttachMap.set(q.id, atts);
  }

  for (const ord of orders) {
    ord._quoteAttachments = ord.quote_id ? quoteAttachMap.get(ord.quote_id) || [] : [];
    for (const it of ord.items || []) {
      it._imageUrl =
        (it.product_3d_id && prodImgMap.get(it.product_3d_id)) ||
        (it.supply_id && supImgMap.get(it.supply_id)) ||
        null;
    }
  }
}

async function listAdminOrders({ stage, status, q, origin, quoteRequestId } = {}) {
  const where = {};
  if (origin === 'shop') where.quote_id = null;
  if (quoteRequestId) {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(quoteRequestId)) {
      throw new AppError('Solicitud de cotización inválida', 400, 'INVALID_QUOTE_REQUEST');
    }
    where['$quote.request_id$'] = quoteRequestId;
  }
  if (status) {
    where.status = status;
  } else if (stage === 'sinpe') {
    where.status = 'PENDIENTE_PAGO';
  } else if (stage === 'production') {
    where.status = { [Op.in]: ['PAGADO', 'EN_PRODUCCION'] };
  } else if (stage === 'ready') {
    where.status = { [Op.in]: ['LISTO', 'ENVIADO', 'ENTREGADO'] };
  }

  if (q && String(q).trim()) {
    const match = { [Op.iLike]: `%${String(q).trim()}%` };
    where[Op.or] = [
      { order_code: match },
      { tracking_code: match },
      { '$user.full_name$': match },
      { '$user.email$': match },
      { '$quote.quoteRequest.code$': match },
      { '$quote.quoteRequest.description$': match },
    ];
  }

  const rows = await Order.findAll({
    where,
    include: [
      {
        model: Quote,
        as: 'quote',
        attributes: ['id', 'request_id'],
        include: [{ model: QuoteRequest, as: 'quoteRequest', attributes: ['id', 'code', 'description'] }],
      },
      { model: User, as: 'user', attributes: ['id', 'full_name', 'email', 'phone_cr'] },
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
    ],
    order: [['created_at', 'DESC']],
  });

  await attachOrderMedia(rows);

  const formatted = rows.map((o) => formatOrder(o, { includeInternal: true }));
  if (stage === 'sinpe') {
    return formatted.filter(
      (o) =>
        o.latestPayment &&
        o.latestPayment.method === 'SINPE' &&
        (o.latestPayment.status === 'PENDIENTE' ||
          o.latestPayment.status === 'PENDIENTE_VERIFICACION')
    );
  }
  return formatted;
}

async function verifySinpePayment({ paymentId, actorId, actorRole, ip }) {
  let verifiedLowStock = [];
  const formattedOrder = await sequelize.transaction(async (transaction) => {
    const payment = await Payment.findByPk(paymentId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payment || payment.method !== 'SINPE') {
      throw new AppError('Pago SINPE no encontrado', 404, 'PAYMENT_NOT_FOUND');
    }
    if (payment.status !== 'PENDIENTE') {
      throw new AppError('Este pago ya fue procesado', 400, 'PAYMENT_ALREADY_PROCESSED');
    }

    const order = await Order.findByPk(payment.order_id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!order || order.status !== 'PENDIENTE_PAGO') {
      throw new AppError(
        'No se puede aprobar un pago cuyo pedido ya no está pendiente de pago',
        400,
        'ORDER_NOT_PENDING'
      );
    }

    await payment.update(
      {
        status: 'VERIFICADO',
        verified_by: actorId,
        paid_at: new Date(),
        rejection_reason: null,
      },
      { transaction }
    );

    await order.update({ status: 'PAGADO' }, { transaction });
    verifiedLowStock = await deductOrderSuppliesInTransaction(order, actorId, transaction);
    await markQuoteAcceptedInTransaction(order.quote_id, transaction);

    await recordAudit({
      eventCode: 'PAYMENT_SINPE_VERIFIED',
      entityType: 'payments',
      entityId: payment.id,
      actorId,
      actorRole,
      ip,
      afterData: {
        orderCode: order.order_code,
        orderStatus: 'PAGADO',
        amountCrc: Number(payment.amount_crc),
      },
      transaction,
    });

    const fullOrder = await Order.findByPk(order.id, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'full_name', 'email', 'phone_cr'] },
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
      transaction,
    });

    await attachOrderMedia([fullOrder], transaction);
    return formatOrder(fullOrder, { includeInternal: true });
  });

  await dispatchLowStockAlertsAfterCommit(verifiedLowStock, formattedOrder.orderCode);
  return formattedOrder;
}

async function rejectSinpePayment({ paymentId, reason, actorId, actorRole, ip }) {
  if (!SINPE_REJECTION_REASONS.includes(reason)) {
    throw new AppError(
      'Motivo de rechazo fuera de la lista permitida',
      400,
      'INVALID_REJECTION_REASON'
    );
  }

  return sequelize.transaction(async (transaction) => {
    const payment = await Payment.findByPk(paymentId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payment || payment.method !== 'SINPE') {
      throw new AppError('Pago SINPE no encontrado', 404, 'PAYMENT_NOT_FOUND');
    }
    if (payment.status !== 'PENDIENTE') {
      throw new AppError('Este pago ya fue procesado', 400, 'PAYMENT_ALREADY_PROCESSED');
    }

    await payment.update(
      {
        status: 'RECHAZADO',
        rejection_reason: reason,
        verified_by: actorId,
      },
      { transaction }
    );

    await recordAudit({
      eventCode: 'PAYMENT_SINPE_REJECTED',
      entityType: 'payments',
      entityId: payment.id,
      actorId,
      actorRole,
      ip,
      afterData: { reason },
      transaction,
    });

    const orderWithUser = await Order.findByPk(payment.order_id, {
      include: [{ model: User, as: 'user', attributes: ['id', 'full_name', 'email'] }],
      transaction,
    });

    return {
      ok: true,
      status: 'RECHAZADO',
      rejectionReason: reason,
      orderCode: orderWithUser?.order_code || null,
      customerEmail: orderWithUser?.user?.email || null,
      customerName: orderWithUser?.user?.full_name || null,
    };
  });
}

async function advanceOrderStatus({
  orderId,
  nextStatus,
  trackingCode = null,
  actorId,
  actorRole,
  ip,
}) {
  return sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!order) {
      throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
    }

    const allowed = ORDER_TRANSITIONS[order.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new AppError(
        `Transición de estado no permitida (${order.status} → ${nextStatus})`,
        400,
        'INVALID_ORDER_TRANSITION'
      );
    }

    if (order.delivery_method === 'CORREOS_CR' && nextStatus === 'ENVIADO') {
      if (!trackingCode || String(trackingCode).trim().length < 6) {
        throw new AppError(
          'Ingresá el número de guía de Correos CR (mínimo 6 caracteres)',
          400,
          'TRACKING_CODE_REQUIRED'
        );
      }
    }

    const beforeStatus = order.status;
    await order.update(
      {
        status: nextStatus,
        ...(trackingCode ? { tracking_code: String(trackingCode).trim() } : {}),
      },
      { transaction }
    );

    if (nextStatus === 'CANCELADO') {
      await Payment.update(
        { status: 'RECHAZADO' },
        { where: { order_id: order.id, status: 'PENDIENTE' }, transaction }
      );
      if (beforeStatus === 'PENDIENTE_PAGO' && order.campaign_id) {
        await Campaign.update(
          { uses_count: literal('GREATEST(0, uses_count - 1)') },
          { where: { id: order.campaign_id }, transaction }
        );
      }
      if (['PAGADO', 'EN_PRODUCCION'].includes(beforeStatus)) {
        await restoreOrderSuppliesInTransaction(order, actorId, transaction);
      }
    }

    await recordAudit({
      eventCode: 'ORDER_STATUS_ADVANCED',
      entityType: 'orders',
      entityId: order.id,
      actorId,
      actorRole,
      ip,
      beforeData: { status: beforeStatus },
      afterData: {
        status: nextStatus,
        trackingCode: order.tracking_code || null,
      },
      transaction,
    });

    const reloaded = await Order.findByPk(order.id, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'full_name', 'email', 'phone_cr'] },
        { model: OrderItem, as: 'items' },
        { model: Payment, as: 'payments' },
      ],
      transaction,
    });

    await attachOrderMedia([reloaded], transaction);
    return formatOrder(reloaded, { includeInternal: true });
  });
}

async function getAdminOrderDetail(orderId) {
  const order = await Order.findByPk(orderId, {
    include: [
      { model: User, as: 'user', attributes: ['id', 'full_name', 'email', 'phone_cr'] },
      { model: OrderItem, as: 'items' },
      { model: Payment, as: 'payments' },
    ],
  });
  if (!order) {
    throw new AppError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
  }
  await attachOrderMedia([order]);
  return order;
}

async function getPaymentProofDownload(paymentId) {
  const payment = await Payment.findByPk(paymentId);
  if (!payment || !payment.proof_url) {
    throw new AppError('Comprobante no encontrado', 404, 'PROOF_NOT_FOUND');
  }
  const signedUrl = await storageService.getSignedDownloadUrl(
    payment.proof_url,
    300
  );
  const buffer = await storageService.readPrivateFile(payment.proof_url);
  const ext = String(payment.proof_url).split('.').pop().toLowerCase();
  const mimeMap = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    pdf: 'application/pdf',
  };
  return {
    buffer,
    signedUrl,
    expiresInSeconds: signedUrl ? 300 : null,
    mimeType: mimeMap[ext] || 'application/octet-stream',
    filename: `comprobante-${payment.id}.${ext || 'bin'}`,
  };
}

async function validateCheckoutCoupon(code, subtotalCrc = 0) {
  const cleanCoupon = String(code || '').trim().toUpperCase();
  const campaign = await Campaign.findOne({
    where: { coupon_code: cleanCoupon, status: 'APPROVED' },
  });
  if (!campaign) {
    throw new AppError('Cupón inválido o inactivo', 400, 'INVALID_COUPON');
  }
  const now = new Date();
  if (
    (campaign.starts_at && new Date(campaign.starts_at) > now) ||
    (campaign.ends_at && new Date(campaign.ends_at) < now)
  ) {
    throw new AppError('Este cupón no está vigente en la fecha actual', 400, 'COUPON_EXPIRED');
  }
  if (campaign.max_uses && campaign.uses_count >= campaign.max_uses) {
    throw new AppError('Este cupón alcanzó su límite de usos', 400, 'COUPON_EXHAUSTED');
  }
  const discountPct = Number(campaign.discount_pct || 0);
  const discountCrc = Math.round((Number(subtotalCrc || 0) * discountPct) / 100);
  return {
    valid: true,
    couponCode: cleanCoupon,
    discountPct,
    discountCrc,
  };
}

module.exports = {
  SINPE_REJECTION_REASONS,
  formatOrder,
  createCheckoutOrder,
  capturePayPalCheckout,
  resubmitSinpeProof,
  listMyOrders,
  getMyOrderDetail,
  cancelMyPendingOrder,
  getDashboardSummary,
  listAdminOrders,
  getAdminOrderDetail,
  getPaymentProofDownload,
  validateCheckoutCoupon,
  verifySinpePayment,
  rejectSinpePayment,
  advanceOrderStatus,
};
