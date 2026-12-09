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

module.exports = { notifyOrderPaid, notifyOrderReady };
