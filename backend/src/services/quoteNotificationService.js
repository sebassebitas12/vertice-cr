const env = require('../config/env');
const { dispatchN8nEvent } = require('./n8nWebhookService');

async function notifyQuote(requestId, quote, rejectionReason) {
  if (!quote.customerEmail) return { sent: false };
  try {
    const railwayOrigin = process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`;
    const quoteUrl = new URL('/mis-pedidos', process.env.PUBLIC_APP_URL || railwayOrigin || env.frontendOrigins[0]);
    quoteUrl.searchParams.set('quote', quote.quoteCode);
    const delivery = await dispatchN8nEvent({
      workflowCode: 'WF-01',
      eventName: rejectionReason ? 'QUOTE_REJECTED' : 'QUOTE_SENT',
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
        quoteUrl: quoteUrl.href,
        ...(rejectionReason ? { rejectionReason } : {}),
      },
    });
    return { sent: delivery.deliveryState === 'SENT' };
  } catch {
    return { sent: false };
  }
}

function notifyQuoteReady(requestId, quote) {
  return notifyQuote(requestId, quote);
}

function notifyQuoteRejected(requestId, result) {
  return notifyQuote(requestId, result, result.rejectionReason);
}

module.exports = { notifyQuoteReady, notifyQuoteRejected };
