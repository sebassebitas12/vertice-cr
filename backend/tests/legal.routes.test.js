const express = require('express');
const request = require('supertest');
jest.mock('../src/config/env', () => ({}));
jest.mock('../src/config/database', () => ({}));
jest.mock('../src/models', () => ({ LegalConsent: { findAll: jest.fn() } }));
jest.mock('../src/services/orderService', () => ({ createCheckoutOrder: jest.fn() }));
jest.mock('../src/services/quoteService', () => ({}));
jest.mock('../src/services/orderNotificationService', () => ({}));
jest.mock('../src/controllers/aiController', () => ({
  postAdvisor: jest.fn(),
  postQuoteGuide: (req, res) => res.json({ count: req.body.photos.length }),
}));
jest.mock('../src/middlewares/authMiddleware', () => ({
  authenticate: (req, res, next) => { req.user = { id: 'customer' }; next(); },
  optionalAuthenticate: (req, res, next) => next(),
}));
jest.mock('../src/middlewares/csrfMiddleware', () => ({ csrfProtection: (req,res,next) => next() }));
jest.mock('../src/middlewares/moderationGuard', () => ({ moderationGuard: () => (req,res,next) => next() }));
jest.mock('../src/middlewares/rateLimiters', () => ({
  aiAdvisorRateLimiter: (req,res,next) => next(), couponRateLimiter: jest.fn(),
}));
const { LegalConsent } = require('../src/models');
const { createCheckoutOrder } = require('../src/services/orderService');
const policyVersion = require('../src/services/legalService').VERSION;
const app = express();
app.use(express.json());
app.use(require('../src/routes/checkoutRoutes'));
app.use(require('../src/routes/aiRoutes'));
app.use((err,req,res,next) => res.status(err.statusCode || 500).json({ code: err.code }));
beforeEach(() => {
  jest.clearAllMocks();
  LegalConsent.findAll.mockResolvedValue([{ doc_type: 'TERMS' },{ doc_type: 'PRIVACY' }]);
  createCheckoutOrder.mockResolvedValue({ idempotentReplay: false });
});
test.each(['SINPE','PAYPAL_SANDBOX'])('condiciones de compra para %s', async paymentMethod => {
  const data = { paymentMethod, deliveryMethod:'RETIRO_TALLER', expectedTotal:'1100', policyVersion };
  await request(app).post('/orders').send(data).expect(422);
  expect(createCheckoutOrder).not.toHaveBeenCalled();
  const req = request(app).post('/orders');
  if (paymentMethod === 'SINPE') await req.field({...data, acceptPurchase:'true'}).expect(201);
  else await req.send({...data, acceptPurchase:true}).expect(201);
  expect(createCheckoutOrder).toHaveBeenCalledWith(expect.objectContaining({ paymentMethod, expectedTotal:1100 }));
});
test('bloquea cuentas con evidencia incompleta antes de comprar', async () => {
  LegalConsent.findAll.mockResolvedValue([]);
  await request(app).post('/orders').send({acceptPurchase:true,policyVersion,expectedTotal:1100}).expect(403);
  expect(createCheckoutOrder).not.toHaveBeenCalled();
});
test('guía sin fotos, rechazo y autorización explícita', async () => {
  const description = 'Una caja con tapa';
  const photos = [{ mimeType:'image/png', base64:'a'.repeat(50) }];
  await request(app).post('/quote-guide').send({description,allowVision:false}).expect(200,{count:0});
  await request(app).post('/quote-guide').send({description,photos}).expect(400);
  await request(app).post('/quote-guide').send({description,photos,allowVision:true,policyVersion}).expect(200,{count:1});
});
