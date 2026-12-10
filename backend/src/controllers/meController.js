const addressService = require('../services/addressService');
const orderService = require('../services/orderService');
const quoteService = require('../services/quoteService');
const authService = require('../services/authService');
const privacyService = require('../services/privacyService');
const { clearAuthCookies } = require('../services/tokenService');
const { generateOrderInvoicePdf } = require('../services/invoicePdfService');

async function listAddresses(req, res, next) {
  try {
    const items = await addressService.listMyAddresses(req.user.id);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function createAddress(req, res, next) {
  try {
    const item = await addressService.createAddress(req.user.id, req.body);
    res.status(201).json({ address: item });
  } catch (err) {
    next(err);
  }
}

async function updateAddress(req, res, next) {
  try {
    const item = await addressService.updateAddress(
      req.user.id,
      req.params.id,
      req.body
    );
    res.status(200).json({ address: item });
  } catch (err) {
    next(err);
  }
}

async function setDefaultAddress(req, res, next) {
  try {
    const item = await addressService.setDefaultAddress(
      req.user.id,
      req.params.id
    );
    res.status(200).json({ address: item });
  } catch (err) {
    next(err);
  }
}

async function deleteAddress(req, res, next) {
  try {
    const result = await addressService.deleteAddress(req.user.id, req.params.id);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const items = await orderService.listMyOrders(req.user.id);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function getOrder(req, res, next) {
  try {
    const order = await orderService.getMyOrderDetail(req.user.id, req.params.id);
    res.status(200).json({ order: orderService.formatOrder(order) });
  } catch (err) {
    next(err);
  }
}

async function downloadInvoicePdf(req, res, next) {
  try {
    const order = await orderService.getMyOrderDetail(req.user.id, req.params.id);
    const pdfBuffer = await generateOrderInvoicePdf(order);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="Comprobante-${order.order_code}.pdf"`
    );
    res.status(200).send(pdfBuffer);
  } catch (err) {
    next(err);
  }
}

async function resubmitSinpeProof(req, res, next) {
  try {
    const order = await orderService.resubmitSinpeProof({
      userId: req.user.id,
      orderId: req.params.id,
      sinpeProofFile: req.file,
      sinpeRef: req.body?.sinpeRef || null,
      ip: req.ip,
    });
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function cancelOrder(req, res, next) {
  try {
    const order = await orderService.cancelMyPendingOrder({
      userId: req.user.id,
      orderId: req.params.id,
      ip: req.ip,
    });
    res.status(200).json({ order });
  } catch (err) {
    next(err);
  }
}

async function listQuotes(req, res, next) {
  try {
    const items = await quoteService.listMyQuoteRequests(req.user.id);
    res.status(200).json({ items });
  } catch (err) {
    next(err);
  }
}

async function getQuote(req, res, next) {
  try {
    const item = await quoteService.getQuoteRequestDetail(req.params.id, {
      userId: req.user.id,
      isStaff: false,
    });
    res.status(200).json({ quoteRequest: item });
  } catch (err) {
    next(err);
  }
}

async function rejectQuote(req, res, next) {
  try {
    const result = await quoteService.rejectQuoteByClient(
      req.params.id,
      req.user.id,
      req.ip
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

async function downloadQuoteAttachment(req, res, next) {
  try {
    const isStaff = (req.user.roles || []).some((r) =>
      ['taller', 'admin'].includes(r)
    );
    const file = await quoteService.getAttachmentDownload({
      requestId: req.params.id,
      attachmentId: req.params.attachmentId,
      userId: req.user.id,
      isStaff,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.query.mode === 'signed' && file.signedUrl) {
      return res.status(200).json({
        signedUrl: file.signedUrl,
        expiresInSeconds: file.expiresInSeconds,
        filename: file.filename,
      });
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.filename.replace(/"/g, '')}"`
    );
    res.status(200).send(file.buffer);
  } catch (err) {
    next(err);
  }
}

async function updateProfile(req, res, next) {
  try {
    const user = await authService.updateProfile({
      userId: req.user.id,
      fullName: req.body.fullName,
      phoneCr: req.body.phoneCr,
      ip: req.ip,
    });
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}

async function exportPrivacyData(req, res, next) {
  try {
    const data = await privacyService.exportMyData({
      userId: req.user.id,
      ip: req.ip,
    });
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="vertice-cr-mis-datos.json"'
    );
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
}

async function requestPrivacyDeletion(req, res, next) {
  try {
    const result = await privacyService.requestAccountDeletion({
      userId: req.user.id,
      confirmationText: req.body.confirmationText,
      currentPassword: req.body.currentPassword || null,
      ip: req.ip,
    });
    clearAuthCookies(res);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listAddresses,
  createAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
  listOrders,
  getOrder,
  downloadInvoicePdf,
  resubmitSinpeProof,
  cancelOrder,
  listQuotes,
  getQuote,
  rejectQuote,
  downloadQuoteAttachment,
  updateProfile,
  exportPrivacyData,
  requestPrivacyDeletion,
};
