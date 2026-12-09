const env = require('../config/env');
const { dispatchN8nEvent } = require('./n8nWebhookService');

async function notifyQuoteReady(requestId, quote) {
  if (!quote.customerEmail) return { sent: false };
  try {
    const railwayOrigin = process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
    const checkoutUrl = new URL('/checkout', process.env.PUBLIC_APP_URL || railwayOrigin || env.frontendOrigins[0]);
    checkoutUrl.searchParams.set('quote', quote.quoteCode);
    const delivery = await dispatchN8nEvent({
      workflowCode: 'WF-01',
      eventName: 'QUOTE_SENT',
      payload: {
        quoteRequestId: requestId,
        quoteId: quote.id,
        quoteCode: quote.quoteCode,
        versionNum: quote.versionNum,
        totalCrc: quote.totalCrc,
        validUntil: quote.validUntil,
        clientNote: quote.clientNote || '',
        customerEmail: quote.customerEmail,
        customerName: quote.customerName || '',
        checkoutUrl: checkoutUrl.href,
      },
    });
    return { sent: delivery.deliveryState === 'SENT' };
  } catch {
    return { sent: false };
  }
}

module.exports = { notifyQuoteReady };
