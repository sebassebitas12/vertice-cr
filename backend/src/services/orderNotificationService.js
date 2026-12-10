const { Quote, QuoteRequest } = require('../models');
const { generateOrderInvoicePdf } = require('./invoicePdfService');
const { dispatchN8nEventAsync } = require('./n8nWebhookService');

function buildOrderPayload(order, recipientRole = 'customer') {
  return {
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
    trackingCode: order.trackingCode || null,
    customerEmail: order.customer?.email || null,
    customerName: order.customer?.fullName || null,
    recipientRole,
    items: (order.items || []).map((item) => ({
      label: item.itemLabel,
      qty: item.qty,
      unitPriceCrc: item.unitPriceCrc,
    })),
  };
}

async function prepareOrderPaidPayload(payload) {
  if (!payload.orderId) return payload;
  const base = process.env.PUBLIC_APP_URL || (process.env.RAILWAY_PUBLIC_DOMAIN
    ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : 'https://vertice-cr.up.railway.app');
  const admin = payload.recipientRole === 'admin';
  const invoiceUrl = new URL('/api/v1/' + (admin ? 'admin' : 'me') + '/orders/' +
    encodeURIComponent(payload.orderId) + '/invoice.pdf', base);
  invoiceUrl.searchParams.set('download', '1');
  const data = { ...payload, invoiceUrl: invoiceUrl.href };
  try {
    const order = await require('./orderService').getAdminOrderDetail(payload.orderId);
    if (order.quote_id) {
      const quote = await Quote.findByPk(order.quote_id, {
        include: [{ model: QuoteRequest, as: 'quoteRequest', attributes: ['code'] }],
      });
      data.quoteCode = quote?.quoteRequest?.code || null;
    }
    if (!admin && ['PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO'].includes(order.status)) {
      const pdf = await generateOrderInvoicePdf(order);
      if (pdf.length <= 512 * 1024) data.invoicePdfBase64 = pdf.toString('base64');
    }
  } catch (error) {
    console.error('No se pudo preparar el PDF del recibo', error.code || error.name);
  }
  return data;
}

function notifyOrderPaid(order) {
  for (const recipientRole of ['customer', 'admin']) {
    dispatchN8nEventAsync({
      workflowCode: 'WF-01',
      eventName: 'ORDER_PAID_PRODUCTION',
      eventId: `WF-01-ORDER-PAID-${order.id}-${recipientRole.toUpperCase()}`,
      payload: buildOrderPayload(order, recipientRole),
    });
  }
}

function notifyOrderReady(order) {
  dispatchN8nEventAsync({
    workflowCode: 'WF-01',
    eventName: 'ORDER_READY',
    eventId: `WF-01-ORDER-READY-${order.id}`,
    payload: buildOrderPayload(order),
  });
}

module.exports = { notifyOrderPaid, notifyOrderReady, prepareOrderPaidPayload };
