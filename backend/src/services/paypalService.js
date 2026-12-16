const env = require('../config/env');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { AppError } = require('../utils/errors');

function ensurePayPalConfigured() {
  if (!env.paypalClientId || !env.paypalClientSecret) {
    throw new AppError(
      'PayPal Sandbox no está configurado en este entorno',
      503,
      'PAYPAL_NOT_CONFIGURED'
    );
  }
}

async function getPayPalAccessToken() {
  ensurePayPalConfigured();
  const baseUrl = env.paypalBaseUrl.replace(/\/+$/, '');
  const auth = Buffer.from(
    `${env.paypalClientId}:${env.paypalClientSecret}`
  ).toString('base64');

  const res = await safeExternalFetch(
    `${baseUrl}/v1/oauth2/token`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    },
    10000
  );

  if (!res.ok) {
    throw new AppError(
      'No se pudo autenticar con PayPal Sandbox',
      502,
      'PAYPAL_AUTH_FAILED'
    );
  }

  const data = await res.json();
  return data.access_token;
}

async function createPayPalOrder({
  orderCode,
  amountUsd,
  returnUrl,
  cancelUrl,
}) {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = env.paypalBaseUrl.replace(/\/+$/, '');

  const payload = {
    intent: 'CAPTURE',
    purchase_units: [
      {
        reference_id: orderCode,
        description: `Pedido Vértice CR ${orderCode}`,
        amount: {
          currency_code: 'USD',
          value: Number(amountUsd).toFixed(2),
        },
      },
    ],
    application_context: {
      brand_name: 'Vértice CR',
      landing_page: 'NO_PREFERENCE',
      user_action: 'PAY_NOW',
      return_url: returnUrl || `${env.frontendOrigins[0]}/checkout?paypal=success`,
      cancel_url: cancelUrl || `${env.frontendOrigins[0]}/checkout?paypal=cancel`,
    },
  };

  const res = await safeExternalFetch(
    `${baseUrl}/v2/checkout/orders`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    10000
  );

  if (!res.ok) {
    throw new AppError(
      'PayPal Sandbox rechazó la creación de la orden',
      502,
      'PAYPAL_ORDER_CREATE_FAILED'
    );
  }

  const data = await res.json();
  const approveLink = (data.links || []).find((l) => l.rel === 'approve');
  return {
    id: data.id,
    status: data.status,
    approveUrl: approveLink ? approveLink.href : null,
  };
}

async function capturePayPalOrder(paypalOrderId) {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = env.paypalBaseUrl.replace(/\/+$/, '');

  const res = await safeExternalFetch(
    `${baseUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
    10000
  );

  if (!res.ok) {
    throw new AppError(
      'No se pudo capturar el pago en PayPal Sandbox',
      400,
      'PAYPAL_CAPTURE_FAILED'
    );
  }

  const data = await res.json();
  if (data.status !== 'COMPLETED') {
    throw new AppError(
      `El pago en PayPal quedó en estado ${data.status}`,
      400,
      'PAYPAL_NOT_COMPLETED'
    );
  }

  const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
  const captureId = capture?.id || data.id;
  const capturedAmountUsd = Number(capture?.amount?.value || 0);
  const capturedCurrency = String(capture?.amount?.currency_code || '').toUpperCase();

  return {
    paypalOrderId: data.id,
    captureId,
    capturedAmountUsd,
    capturedCurrency,
    status: data.status,
  };
}

module.exports = {
  getPayPalAccessToken,
  createPayPalOrder,
  capturePayPalOrder,
};
