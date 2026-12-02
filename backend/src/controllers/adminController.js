const orderService = require('../services/orderService');
const quoteService = require('../services/quoteService');
const catalogService = require('../services/catalogService');
const haciendaService = require('../services/haciendaService');

function actorCtx(req) {
  return {
    actorId: req.user.id,
    actorRole: (req.user.roles || [])[0] || 'taller',
    ip: req.ip,
  };
}

async function getDashboardSummary(req, res, next) {
  try {
    const summary = await orderService.getDashboardSummary({
      range: req.query.range || '7d',
    });
    res.status(200).json(summary);
  } catch (err) {
    next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const items = await orderService.listAdminOrders(req.query);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function advanceOrderStatus(req, res, next) {
  try {
    const order = await orderService.advanceOrderStatus({
      orderId: req.params.id,
      nextStatus: req.body.nextStatus,
      trackingCode: req.body.trackingCode || null,
      ...actorCtx(req),
    });
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function verifyPayment(req, res, next) {
  try {
    const order = await orderService.verifySinpePayment({
      paymentId: req.params.id,
      ...actorCtx(req),
    });
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function rejectPayment(req, res, next) {
  try {
    const result = await orderService.rejectSinpePayment({
      paymentId: req.params.id,
      reason: req.body.reason,
      ...actorCtx(req),
    });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listQuotes(req, res, next) {
  try {
    const items = await quoteService.listAdminQuoteRequests(req.query);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function getQuote(req, res, next) {
  try {
    const quoteRequest = await quoteService.getQuoteRequestDetail(req.params.id, {
      userId: req.user.id,
      isStaff: true,
    });
    res.status(200).json({ quoteRequest });
  } catch (err) {
    next(err);
  }
}

async function saveQuoteDraft(req, res, next) {
  try {
    const quote = await quoteService.saveQuoteDraft(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ quote });
  } catch (err) {
    next(err);
  }
}

async function sendQuote(req, res, next) {
  try {
    const quote = await quoteService.approveAndSendQuote(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ quote });
  } catch (err) {
    next(err);
  }
}

async function newQuoteVersion(req, res, next) {
  try {
    const quote = await quoteService.createNewQuoteVersion(
      req.params.id,
      actorCtx(req)
    );
    res.status(201).json({ quote });
  } catch (err) {
    next(err);
  }
}

async function rejectQuote(req, res, next) {
  try {
    const result = await quoteService.rejectQuoteRequest(
      req.params.id,
      req.body.reason,
      actorCtx(req)
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listSupplies(req, res, next) {
  try {
    const data = await catalogService.listAdminSupplies(req.query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function createSupply(req, res, next) {
  try {
    const supply = await catalogService.createSupply(req.body, actorCtx(req));
    res.status(201).json({ supply });
  } catch (err) {
    next(err);
  }
}

async function updateSupply(req, res, next) {
  try {
    const supply = await catalogService.updateSupply(
      req.params.id,
      req.body,
      actorCtx(req)
    );
    res.status(200).json({ supply });
  } catch (err) {
    next(err);
  }
}

async function createProduct(req, res, next) {
  try {
    const product = await catalogService.createProduct3d(req.body, actorCtx(req));
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
}

async function toggleProductPublish(req, res, next) {
  try {
    const product = await catalogService.toggleProductPublish(
      req.params.id,
      req.body.isPublished,
      actorCtx(req)
    );
    res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}

async function listKardex(req, res, next) {
  try {
    const items = await catalogService.listKardex(req.query);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function recordMovement(req, res, next) {
  try {
    const result = await catalogService.recordInventoryMovement({
      ...req.body,
      ...actorCtx(req),
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

async function refreshExchangeRate(_req, res, next) {
  try {
    const rate = await haciendaService.getExchangeRate({ forceRefresh: true });
    res.status(200).json(rate);
  } catch (err) {
    next(err);
  }
}

async function lookupTaxpayer(req, res, next) {
  try {
    const data = await haciendaService.lookupTaxpayer(req.params.cedula);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getDashboardSummary,
  listOrders,
  advanceOrderStatus,
  verifyPayment,
  rejectPayment,
  listQuotes,
  getQuote,
  saveQuoteDraft,
  sendQuote,
  newQuoteVersion,
  rejectQuote,
  listSupplies,
  createSupply,
  updateSupply,
  createProduct,
  toggleProductPublish,
  listKardex,
  recordMovement,
  refreshExchangeRate,
  lookupTaxpayer,
};
