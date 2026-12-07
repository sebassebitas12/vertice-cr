'use strict';

require('dotenv').config();
const {
  sequelize,
  User,
  Product3D,
  Supply,
  Order,
  OrderItem,
  Payment,
  QuoteRequest,
  Quote,
} = require('../models');

function daysFromNowDateOnly(days) {
  const d = new Date(Date.now() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

async function ensureOrder(user, spec) {
  let order = await Order.findOne({ where: { order_code: spec.orderCode } });
  if (!order) {
    order = await Order.create({
      order_code: spec.orderCode,
      user_id: user.id,
      quote_id: spec.quoteId || null,
      delivery_method: spec.deliveryMethod,
      shipping_address: spec.shippingAddress || {},
      tracking_code: spec.trackingCode || null,
      coupon_code: null,
      subtotal_crc: spec.subtotalCrc,
      discount_crc: 0,
      tax_iva_crc: spec.taxIvaCrc,
      shipping_crc: spec.shippingCrc,
      total_crc: spec.totalCrc,
      total_usd: Number((spec.totalCrc / 515).toFixed(2)),
      status: spec.status,
      idempotency_key: `fixture-08-${spec.orderCode}`,
    });

    for (const item of spec.items) {
      await OrderItem.create({
        order_id: order.id,
        item_kind: item.kind,
        product_3d_id: item.product3dId || null,
        supply_id: item.supplyId || null,
        item_label: item.label,
        qty: item.qty,
        unit_price_crc: item.unitPriceCrc,
      });
    }

    await Payment.create({
      order_id: order.id,
      method: spec.paymentMethod,
      external_ref: spec.externalRef || null,
      amount_crc: spec.totalCrc,
      amount_usd: Number((spec.totalCrc / 515).toFixed(2)),
      proof_url: spec.proofUrl || null,
      status: spec.paymentStatus,
      rejection_reason: spec.paymentRejectionReason || null,
      paid_at: ['VERIFICADO', 'CAPTURADO'].includes(spec.paymentStatus) ? new Date() : null,
    });
  } else {
    await order.update({
      status: spec.status,
      tracking_code: spec.trackingCode || null,
    });
    const latestPay = await Payment.findOne({
      where: { order_id: order.id },
      order: [['created_at', 'DESC']],
    });
    if (latestPay) {
      await latestPay.update({
        status: spec.paymentStatus,
        rejection_reason: spec.paymentRejectionReason || null,
      });
    } else {
      await Payment.create({
        order_id: order.id,
        method: spec.paymentMethod,
        external_ref: spec.externalRef || null,
        amount_crc: spec.totalCrc,
        amount_usd: Number((spec.totalCrc / 515).toFixed(2)),
        proof_url: spec.proofUrl || null,
        status: spec.paymentStatus,
        rejection_reason: spec.paymentRejectionReason || null,
        paid_at: ['VERIFICADO', 'CAPTURADO'].includes(spec.paymentStatus) ? new Date() : null,
      });
    }
  }
  return order;
}

async function ensureQuoteRequest(user, adminUser, supply, spec) {
  let reqRow = await QuoteRequest.findOne({ where: { code: spec.code } });
  if (!reqRow) {
    reqRow = await QuoteRequest.create({
      code: spec.code,
      user_id: user.id,
      description: spec.description,
      desired_polymer: spec.polymer || null,
      quantity: spec.quantity || 1,
      dimensions_cm: spec.dimensionsCm || {},
      ai_notes: {},
      rejection_reason: spec.rejectionReason || null,
      status: spec.status,
    });
  } else {
    await reqRow.update({
      status: spec.status,
      rejection_reason: spec.rejectionReason || null,
    });
  }

  let quoteRow = null;
  if (spec.quote) {
    quoteRow = await Quote.findOne({
      where: { request_id: reqRow.id, version_num: 1 },
    });
    const total = spec.quote.totalCrc;
    const base = Math.round(total / 1.13);
    const iva = total - base;
    if (!quoteRow) {
      quoteRow = await Quote.create({
        request_id: reqRow.id,
        supply_id: supply ? supply.id : null,
        version_num: 1,
        quantity: spec.quantity || 1,
        material_cost_crc: Math.round(base * 0.3),
        labor_cost_crc: Math.round(base * 0.4),
        tax_iva_crc: iva,
        net_profit_crc: Math.round(base * 0.3),
        total_crc: total,
        rate_used: 515,
        calc_params: { source: 'seedMyOrdersFixtures' },
        client_note: spec.quote.clientNote,
        status: spec.quote.status,
        approved_by: adminUser ? adminUser.id : null,
        valid_until: daysFromNowDateOnly(spec.quote.validDays || 7),
      });
    } else {
      await quoteRow.update({
        total_crc: total,
        tax_iva_crc: iva,
        status: spec.quote.status,
        client_note: spec.quote.clientNote,
        valid_until: daysFromNowDateOnly(spec.quote.validDays || 7),
      });
    }
  }

  return { reqRow, quoteRow };
}

async function seedMyOrdersFixtures({ email = 'sebasflores992@gmail.com', tag = 'SF' } = {}) {
  const user = await User.findOne({ where: { email: email.trim().toLowerCase() } });
  if (!user) {
    throw new Error(`No se encontró la cuenta ${email}`);
  }

  const adminUser = await User.findOne({ where: { email: 'admin@verticecr.app' } });
  const sampleProduct = await Product3D.findOne({ where: { is_published: true } });
  const sampleSupply = await Supply.findOne({ where: { is_active: true } });

  const prodLabel = sampleProduct ? sampleProduct.name : 'Soporte de audífonos de escritorio';
  const supLabel = sampleSupply ? sampleSupply.name : 'Filamento PETG Negro Carbono 1 kg';

  const orderSpecs = [
    {
      orderCode: `VCR-2026-${tag}01`,
      status: 'PENDIENTE_PAGO',
      deliveryMethod: 'CORREOS_CR',
      shippingAddress: {
        province: 'San José',
        canton: 'Desamparados',
        district: 'Desamparados',
        addressDetails: '150 m oeste de la iglesia',
      },
      subtotalCrc: 14200,
      taxIvaCrc: 1955,
      shippingCrc: 2800,
      totalCrc: 17000,
      paymentMethod: 'SINPE',
      paymentStatus: 'RECHAZADO',
      paymentRejectionReason: 'Comprobante ilegible',
      externalRef: 'SINPE-ERR-101',
      items: [
        {
          kind: 'SUPPLY',
          supplyId: sampleSupply ? sampleSupply.id : null,
          label: supLabel,
          qty: 1,
          unitPriceCrc: 14200,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}02`,
      status: 'PAGADO',
      deliveryMethod: 'RETIRO_TALLER',
      subtotalCrc: 12900,
      taxIvaCrc: 1484,
      shippingCrc: 0,
      totalCrc: 12900,
      paymentMethod: 'PAYPAL_SANDBOX',
      paymentStatus: 'CAPTURADO',
      externalRef: 'PAYPAL-DEMO-102',
      items: [
        {
          kind: 'PRODUCT_3D',
          product3dId: sampleProduct ? sampleProduct.id : null,
          label: prodLabel,
          qty: 1,
          unitPriceCrc: 12900,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}03`,
      status: 'EN_PRODUCCION',
      deliveryMethod: 'CORREOS_CR',
      shippingAddress: {
        province: 'Heredia',
        canton: 'Heredia',
        district: 'San Francisco',
        addressDetails: 'Condominio Vista Norte casa 14',
      },
      subtotalCrc: 18500,
      taxIvaCrc: 2450,
      shippingCrc: 2800,
      totalCrc: 21300,
      paymentMethod: 'SINPE',
      paymentStatus: 'VERIFICADO',
      externalRef: 'SINPE-889103',
      items: [
        {
          kind: 'PRODUCT_3D',
          product3dId: sampleProduct ? sampleProduct.id : null,
          label: `${prodLabel} (PETG Negro)`,
          qty: 1,
          unitPriceCrc: 18500,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}04`,
      status: 'LISTO',
      deliveryMethod: 'RETIRO_TALLER',
      subtotalCrc: 15800,
      taxIvaCrc: 1818,
      shippingCrc: 0,
      totalCrc: 15800,
      paymentMethod: 'SINPE',
      paymentStatus: 'VERIFICADO',
      externalRef: 'SINPE-889104',
      items: [
        {
          kind: 'SUPPLY',
          supplyId: sampleSupply ? sampleSupply.id : null,
          label: supLabel,
          qty: 1,
          unitPriceCrc: 15800,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}05`,
      status: 'ENVIADO',
      deliveryMethod: 'CORREOS_CR',
      trackingCode: `CR8492${tag}05`,
      shippingAddress: {
        province: 'Cartago',
        canton: 'Cartago',
        district: 'Oriental',
        addressDetails: '200 m sur del parque central',
      },
      subtotalCrc: 26000,
      taxIvaCrc: 3313,
      shippingCrc: 2800,
      totalCrc: 28800,
      paymentMethod: 'PAYPAL_SANDBOX',
      paymentStatus: 'CAPTURADO',
      externalRef: 'PAYPAL-DEMO-105',
      items: [
        {
          kind: 'PRODUCT_3D',
          product3dId: sampleProduct ? sampleProduct.id : null,
          label: prodLabel,
          qty: 2,
          unitPriceCrc: 13000,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}06`,
      status: 'ENTREGADO',
      deliveryMethod: 'RETIRO_TALLER',
      subtotalCrc: 13900,
      taxIvaCrc: 1599,
      shippingCrc: 0,
      totalCrc: 13900,
      paymentMethod: 'SINPE',
      paymentStatus: 'VERIFICADO',
      externalRef: 'SINPE-889106',
      items: [
        {
          kind: 'PRODUCT_3D',
          product3dId: sampleProduct ? sampleProduct.id : null,
          label: prodLabel,
          qty: 1,
          unitPriceCrc: 13900,
        },
      ],
    },
    {
      orderCode: `VCR-2026-${tag}07`,
      status: 'CANCELADO',
      deliveryMethod: 'RETIRO_TALLER',
      subtotalCrc: 9500,
      taxIvaCrc: 1093,
      shippingCrc: 0,
      totalCrc: 9500,
      paymentMethod: 'SINPE',
      paymentStatus: 'RECHAZADO',
      paymentRejectionReason: 'No reflejado en SINPE',
      externalRef: 'SINPE-CAN-107',
      items: [
        {
          kind: 'PRODUCT_3D',
          product3dId: sampleProduct ? sampleProduct.id : null,
          label: prodLabel,
          qty: 1,
          unitPriceCrc: 9500,
        },
      ],
    },
  ];

  const createdOrders = [];
  for (const spec of orderSpecs) {
    createdOrders.push(await ensureOrder(user, spec));
  }

  const quoteSpecs = [
    {
      code: `COT-2026-${tag}01`,
      status: 'COTIZADA',
      polymer: 'ASA',
      quantity: 2,
      dimensionsCm: { width: 9.5, height: 4.2, depth: 5.0 },
      description: 'Soporte reforzado para cámara de acción en manivela de bicicleta bajo sol directo.',
      quote: {
        status: 'ENVIADA',
        totalCrc: 14800,
        validDays: 7,
        clientNote: 'Impreso en ASA Negro UV con 40 % de relleno giroide para aguantar vibración y sol.',
      },
    },
    {
      code: `COT-2026-${tag}02`,
      status: 'COTIZADA',
      polymer: 'PETG',
      quantity: 1,
      dimensionsCm: { width: 11.0, height: 6.5, depth: 4.0 },
      description: 'Carcasa protectora con pestañas de presión para sensor de humedad exterior.',
      quote: {
        status: 'ENVIADA',
        totalCrc: 11200,
        validDays: 7,
        clientNote: 'PETG Gris Titanio con paredes de 2.4 mm y holgura de 0.3 mm en las pestañas.',
      },
    },
    {
      code: `COT-2026-${tag}03`,
      status: 'RECIBIDA',
      polymer: 'PETG',
      quantity: 1,
      dimensionsCm: { width: 8.0, height: 3.0, depth: 8.0 },
      description: 'Engranaje de repuesto de 28 dientes para batidora doméstica, sin precio asignado aún.',
      quote: null,
    },
    {
      code: `COT-2026-${tag}04`,
      status: 'RECHAZADA',
      polymer: 'PLA+',
      quantity: 1,
      dimensionsCm: { width: 35.0, height: 28.0, depth: 15.0 },
      description: 'Bandeja industrial de 35 cm de largo para contacto continuo con alimentos calientes.',
      rejectionReason:
        'Supera el volumen máximo de impresión (25×25×25 cm) y requiere material grado alimentario certificado.',
      quote: null,
    },
  ];

  const createdQuotes = [];
  for (const spec of quoteSpecs) {
    createdQuotes.push(await ensureQuoteRequest(user, adminUser, sampleSupply, spec));
  }

  return {
    email: user.email,
    userId: user.id,
    orders: createdOrders.map((o) => ({ id: o.id, code: o.order_code, status: o.status })),
    quotes: createdQuotes.map(({ reqRow, quoteRow }) => ({
      id: reqRow.id,
      code: reqRow.code,
      status: reqRow.status,
      quoteId: quoteRow ? quoteRow.id : null,
      totalCrc: quoteRow ? Number(quoteRow.total_crc) : null,
    })),
  };
}

if (require.main === module) {
  const emailArg = process.argv.find((a) => a.startsWith('--email='));
  const tagArg = process.argv.find((a) => a.startsWith('--tag='));
  const email = emailArg ? emailArg.split('=')[1] : 'sebasflores992@gmail.com';
  const tag = tagArg ? tagArg.split('=')[1] : 'SF';

  seedMyOrdersFixtures({ email, tag })
    .then((summary) => {
      // eslint-disable-next-line no-console
      console.log(JSON.stringify(summary, null, 2));
      return sequelize.close();
    })
    .catch(async (err) => {
      // eslint-disable-next-line no-console
      console.error('Error sembrando fixtures 08:', err.message);
      await sequelize.close();
      process.exit(1);
    });
}

module.exports = { seedMyOrdersFixtures };
