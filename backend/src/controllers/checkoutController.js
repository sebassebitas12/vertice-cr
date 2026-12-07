const { z } = require('zod');
const orderService = require('../services/orderService');
const quoteService = require('../services/quoteService');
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
      addressDetails: z.string().trim().min(10).optional(),
      postalCode: z.string().trim().optional().nullable(),
    })
    .optional()
    .nullable(),
  items: z
    .array(
      z.object({
        itemKind: z.enum(['SUPPLY', 'PRODUCT_3D']),
        id: z.string().uuid(),
        qty: z.coerce.number().int().min(1).max(99),
        variantLabel: z.string().optional(),
      })
    )
    .optional(),
  quoteCode: z.string().trim().max(24).optional().nullable(),
  couponCode: z.string().trim().max(40).optional().nullable(),
  sinpeRef: z.string().trim().max(80).optional().nullable(),
});

async function createOrder(req, res, next) {
  try {
    const rawBody = { ...req.body };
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

    const parsed = checkoutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return next(
        new AppError(
          'Datos de checkout inválidos',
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
