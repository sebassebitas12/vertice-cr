const { z } = require('zod');
const orderService = require('../services/orderService');
const quoteService = require('../services/quoteService');
const n8nWebhookService = require('../services/n8nWebhookService');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const checkoutSchema = z.object({
  deliveryMethod: z.enum(['RETIRO_TALLER', 'CORREOS_CR']),
  paymentMethod: z.enum(['SINPE', 'PAYPAL_SANDBOX']),
  addressId: z.string().uuid().optional().nullable(),
  shippingAddress: z
    .object({
      recipientName: z.string().trim().min(2).max(120).optional(),
      phoneCr: z.string().trim().regex(/^[0-9]{8}$/).optional(),
      province: z.string().trim().min(2).optional(),
      canton: z.string().trim().min(2).optional(),
      district: z.string().trim().min(2).optional(),
      addressDetails: z.string().trim().min(5).optional(),
      postalCode: z.string().trim().optional().nullable(),
    })
    .optional()
    .nullable(),
  items: z
    .array(
      z.object({
        itemKind: z.enum(['SUPPLY', 'PRODUCT_3D']),
        id: z.string().uuid(),
        qty: z.coerce.number().int().min(1).max(999),
        polymer: z.string().trim().max(24).optional().nullable(),
        colorName: z.string().trim().max(60).optional().nullable(),
        variantLabel: z.string().max(60).optional(),
      })
    )
    .optional(),
  quoteCode: z.string().trim().max(24).optional().nullable(),
  couponCode: z.string().trim().max(40).optional().nullable(),
  sinpeRef: z.string().trim().max(80).optional().nullable(),
});

function formatCheckoutValidationMessage(issues = []) {
  if (!Array.isArray(issues) || issues.length === 0) {
    return 'Revisá los datos del formulario de compra.';
  }
  const first = issues[0];
  const path = (first.path || []).join('.');
  if (path.includes('qty')) {
    return 'La cantidad por producto debe estar entre 1 y 999 unidades.';
  }
  if (path.includes('phoneCr')) {
    return 'Ingresá un teléfono de Costa Rica de 8 dígitos (ej. 8845-2190).';
  }
  if (path.includes('addressDetails')) {
    return 'Escribí señas exactas más detalladas (mínimo 5 caracteres).';
  }
  if (path.includes('recipientName')) {
    return 'Indicá el nombre de quien recibe el pedido.';
  }
  if (path.includes('province') || path.includes('canton') || path.includes('district')) {
    return 'Seleccioná provincia, cantón y distrito para el envío por Correos.';
  }
  if (path.includes('items')) {
    return 'Hay un producto con datos inválidos en el carrito. Actualizá el carrito e intentá de nuevo.';
  }
  return `Revisá el campo ${path || 'del formulario'}: ${first.message}`;
}

async function createOrder(req, res, next) {
  try {
    const rawBody = { ...req.body };
    if (rawBody.addressId === '') rawBody.addressId = null;
    if (rawBody.quoteCode === '') rawBody.quoteCode = null;
    if (rawBody.couponCode === '') rawBody.couponCode = null;
    if (rawBody.sinpeRef === '') rawBody.sinpeRef = null;

    if (typeof rawBody.items === 'string') {
      try {
        rawBody.items = JSON.parse(rawBody.items);
      } catch {
        return next(new AppError('Formato de ítems inválido', 400, 'INVALID_ITEMS'));
      }
    }
    if (typeof rawBody.shippingAddress === 'string') {
      try {
        rawBody.shippingAddress = JSON.parse(rawBody.shippingAddress);
      } catch {
        return next(
          new AppError('Formato de dirección inválido', 400, 'INVALID_ADDRESS')
        );
      }
    }

    if (rawBody.deliveryMethod === 'RETIRO_TALLER') {
      rawBody.shippingAddress = null;
      rawBody.addressId = null;
    } else if (rawBody.shippingAddress && typeof rawBody.shippingAddress === 'object') {
      if (rawBody.shippingAddress.phoneCr) {
        const digits = String(rawBody.shippingAddress.phoneCr).replace(/[^\d]/g, '');
        rawBody.shippingAddress.phoneCr =
          digits.length === 11 && digits.startsWith('506') ? digits.slice(3) : digits;
      }
    }

    const parsed = checkoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return next(
        new AppError(
          formatCheckoutValidationMessage(parsed.error.issues),
          400,
          'VALIDATION_ERROR',
          parsed.error.issues
        )
      );
    }

    const idempotencyKey =
      req.get('idempotency-key') || req.body.idempotencyKey;

    const result = await orderService.createCheckoutOrder({
      userId: req.user.id,
      idempotencyKey,
      deliveryMethod: parsed.data.deliveryMethod,
      addressId: parsed.data.addressId || null,
      shippingAddress: parsed.data.shippingAddress || null,
      paymentMethod: parsed.data.paymentMethod,
      sinpeRef: parsed.data.sinpeRef || null,
      sinpeProofFile: req.file || null,
      items: parsed.data.items || [],
      quoteCode: parsed.data.quoteCode || null,
      couponCode: parsed.data.couponCode || null,
      ip: req.ip,
    });

    if (!result.idempotentReplay && parsed.data.paymentMethod === 'SINPE' && result.order) {
      n8nWebhookService.dispatchN8nEventAsync({
        workflowCode: 'WF-01',
        eventName: 'ORDER_CREATED_SINPE_WAITING',
        payload: {
          orderId: result.order.id,
          orderCode: result.order.orderCode,
          totalCrc: result.order.totalCrc,
          deliveryMethod: result.order.deliveryMethod,
          customerEmail: req.user?.email || null,
          customerName: req.user?.fullName || req.user?.full_name || null,
        },
      });
    }

    return res
      .status(result.idempotentReplay ? 200 : 201)
      .json(result);
  } catch (err) {
    return next(err);
  }
}

async function capturePayPal(req, res, next) {
  try {
    const order = await orderService.capturePayPalCheckout({
      userId: req.user.id,
      orderId: req.params.orderId,
      paypalOrderId: req.body?.paypalOrderId || null,
      ip: req.ip,
    });
    if (order) {
      n8nWebhookService.dispatchN8nEventAsync({
        workflowCode: 'WF-01',
        eventName: 'ORDER_PAID_PRODUCTION',
        payload: {
          orderId: order.id,
          orderCode: order.orderCode,
          status: order.status,
          subtotalCrc: order.subtotalCrc || 0,
          discountCrc: order.discountCrc || 0,
          couponCode: order.couponCode || null,
          shippingCrc: order.shippingCrc || 0,
          totalCrc: order.totalCrc,
          taxIvaCrc: order.taxIvaCrc || 0,
          deliveryMethod: order.deliveryMethod,
          customerEmail: req.user?.email || order.customer?.email || null,
          customerName: req.user?.fullName || order.customer?.fullName || null,
          items: (order.items || []).map((i) => ({
            label: i.itemLabel,
            qty: i.qty,
            unitPriceCrc: i.unitPriceCrc,
          })),
        },
      });
    }
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function getPayableQuote(req, res, next) {
  try {
    const data = await quoteService.getPayableQuoteByCode(
      req.params.code,
      req.user.id
    );
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function validateCoupon(req, res, next) {
  try {
    const result = await orderService.validateCheckoutCoupon(
      req.body.couponCode,
      req.body.subtotalCrc
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function getPayPalConfig(_req, res, next) {
  try {
    if (!env.paypalClientId || !env.paypalClientSecret) {
      throw new AppError(
        'PayPal no está disponible en este entorno',
        503,
        'PAYPAL_NOT_CONFIGURED'
      );
    }
    res.status(200).json({
      clientId: env.paypalClientId,
      currency: 'USD',
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createOrder,
  capturePayPal,
  getPayableQuote,
  getPayPalConfig,
  validateCoupon,
};
