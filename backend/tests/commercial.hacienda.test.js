const fs = require('fs');
const path = require('path');
const request = require('supertest');

jest.mock('../src/services/quoteModerationService', () => ({
  ...jest.requireActual('../src/services/quoteModerationService'),
  assertQuotePhotosAllowed: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../src/utils/ssrfGuard', () => {
  const real = jest.requireActual('../src/utils/ssrfGuard');
  return { ...real, safeExternalFetch: (...args) => real.safeExternalFetch(...args) };
});
const env = require('../src/config/env');
const liveSandbox = Boolean(env.paypalClientId && env.paypalClientSecret &&
  env.paypalBaseUrl === 'https://api-m.sandbox.paypal.com');
const app = require('../src/app');
const {
  sequelize,
  Supply,
  InventoryMovement,
  QuoteRequest,
  RequestAttachment,
  Quote,
  Order,
  OrderItem,
  Payment,
  UserAddress,
} = require('../src/models');
const { DEMO_SEED_PASSWORD } = require('../src/db/seedSequelize');
const { assertAllowedExternalUrl } = require('../src/utils/ssrfGuard');
const { calculateQuoteTotals } = require('../src/services/quoteFormula');
const storageService = require('../src/services/storageService');

const FIXTURES_DIR = path.resolve(__dirname, 'fixtures-3d');

jest.setTimeout(30000);

// PNG válido mínimo (1x1 px) para pruebas de magic bytes
const VALID_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function loginAs(email) {
  const agent = request.agent(app);
  const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken;
  const res = await agent
    .post('/api/v1/auth/login')
    .set('X-CSRF-Token', csrf)
    .send({ email, password: DEMO_SEED_PASSWORD });
  expect(res.status).toBe(200);
  return {
    agent,
    csrfToken: res.body.csrfToken,
    user: res.body.user,
  };
}

describe('Catálogo, Hacienda CR, Anti-SSRF, Cotizaciones 3D, Checkout SINPE/PayPal y PDF', () => {
  const createdQuoteReqIds = [];
  const createdOrderIds = [];
  const createdAddressIds = [];
  const createdStoragePaths = [];
  let touchedSupplyId = null;
  let originalSupplyStock = null;

  let clienteSession;
  let tallerSession;

  beforeAll(async () => {
    clienteSession = await loginAs('cliente@verticecr.app');
    await clienteSession.agent.post('/api/v1/me/legal').set('X-CSRF-Token', clienteSession.csrfToken)
      .send({ action: 'accept', acceptPrivacy: true, acceptTerms: true, policyVersion: require('../src/services/legalService').VERSION }).expect(200);
    tallerSession = await loginAs('taller@verticecr.app');
  });

  afterAll(async () => {
    try {
      if (createdOrderIds.length > 0) {
        await InventoryMovement.destroy({
          where: { reference_id: createdOrderIds },
        });
        await Payment.destroy({ where: { order_id: createdOrderIds } });
        await OrderItem.destroy({ where: { order_id: createdOrderIds } });
        await Order.destroy({ where: { id: createdOrderIds } });
      }

      if (createdQuoteReqIds.length > 0) {
        const atts = await RequestAttachment.findAll({
          where: { request_id: createdQuoteReqIds },
        });
        for (const a of atts) {
          createdStoragePaths.push(a.storage_path);
        }
        await Quote.destroy({ where: { request_id: createdQuoteReqIds } });
        await RequestAttachment.destroy({
          where: { request_id: createdQuoteReqIds },
        });
        await QuoteRequest.destroy({ where: { id: createdQuoteReqIds } });
      }

      if (createdAddressIds.length > 0) {
        await UserAddress.destroy({ where: { id: createdAddressIds } });
      }

      if (touchedSupplyId && originalSupplyStock !== null) {
        await Supply.update(
          { stock_qty: originalSupplyStock },
          { where: { id: touchedSupplyId } }
        );
      }

      for (const p of createdStoragePaths) {
        await storageService.removePrivateFileQuietly(p);
      }
    } finally {
      await sequelize.close();
    }
  });

  test('catálogo público retorna catálogo curado de piezas 3D, insumos, filtros y detalle por slug', async () => {
    const catalogRes = await request(app).get('/api/v1/catalog');
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.body.products3d.total).toBeGreaterThanOrEqual(25);
    expect(catalogRes.body.supplies.total).toBeGreaterThanOrEqual(20);

    const featuredRes = await request(app).get(
      '/api/v1/products?featured=true&limit=3'
    );
    expect(featuredRes.status).toBe(200);
    expect(featuredRes.body.items.length).toBe(3);

    const petgRes = await request(app).get(
      '/api/v1/supplies?polymer=PETG&inStock=true&limit=4'
    );
    expect(petgRes.status).toBe(200);
    expect(petgRes.body.items.length).toBeGreaterThan(0);
    expect(petgRes.body.items.every((s) => s.polymer === 'PETG' && s.stockQty > 0)).toBe(true);

    const detailRes = await request(app).get(
      '/api/v1/products/estuche-beyblade-x-3-slots'
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.name).toContain('Beyblade');
    expect(Array.isArray(detailRes.body.availableFilaments)).toBe(true);
  });

  test('protección anti-SSRF bloquea IPs privadas y HTTP inseguro, y Hacienda CR entrega tipo de cambio', async () => {
    expect(() => assertAllowedExternalUrl('http://api.hacienda.go.cr')).toThrow();
    expect(() => assertAllowedExternalUrl('https://127.0.0.1/admin')).toThrow();
    expect(() =>
      assertAllowedExternalUrl('https://169.254.169.254/latest/meta-data')
    ).toThrow();
    expect(() =>
      assertAllowedExternalUrl('https://evil.example.com/steal')
    ).toThrow();

    const tcRes = await request(app).get('/api/v1/exchange-rate');
    expect(tcRes.status).toBe(200);
    expect(tcRes.body.buyRate).toBeGreaterThan(400);
    expect(tcRes.body.sellRate).toBeGreaterThan(400);
  });

  test('fórmula contable de cotizaciones calcula exactamente al colón según SPEC', () => {
    const res = calculateQuoteTotals({
      weightGrams: 50,
      polymerRateCrcG: 22,
      wastePct: 10,
      printHours: 3,
      machineRateCrcHour: 1800,
      quantity: 2,
      cadFixedCrc: 1500,
      marginPct: 35,
      exchangeRateSell: 512,
    });

    // material_ud = 50 * 1.1 * 22 = 1210; maquina_ud = 3 * 1800 = 5400
    // variable_lote = (1210 + 5400) * 2 = 13220; costo_real = 13220 + 1500 = 14720
    // subtotal = 14720 * 1.35 = 19872; bruto = 19872 * 1.13 = 22455.36 -> ceil_100 = 22500
    expect(res.realCostCrc).toBe(14720);
    expect(res.totalClientCrc).toBe(22500);
    expect(res.taxableBaseCrc + res.taxIvaCrc).toBe(22500);
    expect(res.netProfitCrc).toBe(res.taxableBaseCrc - 14720);
  });

  test('cotizaciones validan los 4 fixtures .STL/.3MF, límite de 3 activas y flujo completo Panel 11', async () => {
    // 1. Archivo falso renombrado a .stl debe rechazarse 400
    const fakeRes = await clienteSession.agent
      .post('/api/v1/quotes')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('description', 'Intento con archivo falso HTML renombrado a STL')
      .field('quantity', '1')
      .attach('model3d', path.join(FIXTURES_DIR, 'archivo-falso-renombrado.stl'));
    expect(fakeRes.status).toBe(400);

    // 2. Fixture 1: pieza-valida-caja-40x30x20mm.stl + foto PNG válida
    const stlOkRes = await clienteSession.agent
      .post('/api/v1/quotes')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('description', 'Caja protectora para sensor en taller Desamparados')
      .field('desiredPolymer', 'PETG')
      .field('quantity', '2')
      .attach('photos', VALID_PNG_BUFFER, {
        filename: 'foto-referencia.png',
        contentType: 'image/png',
      })
      .attach(
        'model3d',
        path.join(FIXTURES_DIR, 'pieza-valida-caja-40x30x20mm.stl')
      );

    expect(stlOkRes.status).toBe(201);
    expect(require('../src/services/quoteModerationService').assertQuotePhotosAllowed).not.toHaveBeenCalled();
    const req1 = stlOkRes.body.quoteRequest;
    createdQuoteReqIds.push(req1.id);
    expect(req1.code).toMatch(/^COT-\d{4}-/);
    expect(req1.status).toBe('RECIBIDA');
    expect(req1.dimensionsCm.x).toBe(4);
    expect(req1.dimensionsCm.y).toBe(3);
    expect(req1.dimensionsCm.z).toBe(2);
    expect(req1.dimensionsCm.volumeCm3).toBe(24);
    expect(req1.dimensionsCm.exceedsBed250mm).toBe(false);

    // Descarga autenticada del adjunto 3D
    const modelAtt = req1.attachments.find((a) => a.fileKind === 'MODEL_3D');
    const dlRes = await clienteSession.agent.get(
      `/api/v1/me/quotes/${req1.id}/attachments/${modelAtt.id}`
    );
    expect(dlRes.status).toBe(200);

    // 3. Fixture 2: pieza-valida-bambu.3mf
    const tmfRes = await clienteSession.agent
      .post('/api/v1/quotes')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('description', 'Soporte Bambu 3MF para prueba de empaque ZIP')
      .field('quantity', '1')
      .attach('model3d', path.join(FIXTURES_DIR, 'pieza-valida-bambu.3mf'));

    expect(tmfRes.status).toBe(201);
    const req2 = tmfRes.body.quoteRequest;
    createdQuoteReqIds.push(req2.id);
    expect(req2.dimensionsCm.x).toBe(5);
    expect(req2.dimensionsCm.y).toBe(4);
    expect(req2.dimensionsCm.z).toBe(3);
    expect(req2.dimensionsCm.volumeCm3).toBe(60);

    // 4. Fixture 3: pieza-gigante-400mm.stl (supera cama 25x25x25 cm)
    const giantRes = await clienteSession.agent
      .post('/api/v1/quotes')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('description', 'Carcasa gigante de 40 cm para alerta de volumen')
      .field('quantity', '1')
      .attach('model3d', path.join(FIXTURES_DIR, 'pieza-gigante-400mm.stl'));

    expect(giantRes.status).toBe(201);
    const req3 = giantRes.body.quoteRequest;
    createdQuoteReqIds.push(req3.id);
    expect(req3.dimensionsCm.exceedsBed250mm).toBe(true);

    // 5. Límite de 3 solicitudes activas simultáneas
    const fourthRes = await clienteSession.agent
      .post('/api/v1/quotes')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('description', 'Cuarta solicitud que debe bloquearse por cupo lleno')
      .field('quantity', '1')
      .attach('photos', VALID_PNG_BUFFER, {
        filename: 'extra.png',
        contentType: 'image/png',
      });
    expect(fourthRes.status).toBe(400);
    expect(fourthRes.body.error.code).toBe('ACTIVE_QUOTES_LIMIT_REACHED');

    // 6. Panel 11 (taller): borrador, publicación única y rechazo de otra solicitud
    const draftRes = await tallerSession.agent
      .post(`/api/v1/admin/quotes/${req1.id}/draft`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({
        polymer: 'PETG',
        weightGrams: 42,
        printHours: 2.5,
        cadFixedCrc: 1000,
        clientNote: 'Borrador inicial en PETG',
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.quote.status).toBe('BORRADOR');

    const sendV1 = await tallerSession.agent
      .post(`/api/v1/admin/quotes/${req1.id}/send`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({
        polymer: 'PETG',
        weightGrams: 42,
        printHours: 2.5,
        cadFixedCrc: 1000,
        clientNote: 'Cotización v1 lista',
      });
    expect(sendV1.status).toBe(200);
    expect(sendV1.body.quote.status).toBe('ENVIADA');

    const newVer = await tallerSession.agent
      .post(`/api/v1/admin/quotes/${req1.id}/new-version`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({});
    expect(newVer.status).toBe(409);
    expect(newVer.body.error.code).toBe('QUOTE_ALREADY_PUBLISHED');

    const rejectRes = await tallerSession.agent
      .post(`/api/v1/admin/quotes/${req3.id}/reject`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ reason: 'La pieza no cabe en nuestras impresoras' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.status).toBe('RECHAZADA');

    // Liberar las otras 2 para dejar limpio el cupo del cliente
    await clienteSession.agent
      .post(`/api/v1/me/quotes/${req2.id}/reject`)
      .set('X-CSRF-Token', clienteSession.csrfToken);
  });

  test('libreta de direcciones CR (user_addresses) + Checkout SINPE + Kardex + Guía + PDF único', async () => {
    // 1. Crear dirección CR y verificar ABAC 404 para otro usuario
    const addrRes = await clienteSession.agent
      .post('/api/v1/me/addresses')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .send({
        label: 'Casa',
        recipientName: 'Andrea Valverde',
        phoneCr: '86543210',
        province: 'San José',
        canton: 'Desamparados',
        district: 'Gravilias',
        addressDetails: 'Del súper 150 metros al sur, casa portón gris',
        isDefault: true,
      });
    expect(addrRes.status).toBe(201);
    const addrId = addrRes.body.address.id;
    createdAddressIds.push(addrId);

    const idorDelete = await tallerSession.agent
      .delete(`/api/v1/me/addresses/${addrId}`)
      .set('X-CSRF-Token', tallerSession.csrfToken);
    expect(idorDelete.status).toBe(404);

    // 2. Seleccionar 1 insumo en stock para validar Kardex
    const supply = await Supply.findOne({
      where: { sku: 'FIL-PLA-BLK-1KG' },
    });
    expect(supply).not.toBeNull();
    touchedSupplyId = supply.id;
    originalSupplyStock = supply.stock_qty;

    // Bloqueo de editar stock_qty directamente
    const blockedEdit = await tallerSession.agent
      .patch(`/api/v1/admin/supplies/${supply.id}`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ stockQty: 999 });
    expect(blockedEdit.status).toBe(400);
    expect(blockedEdit.body.error.code).toBe('STOCK_EDIT_FORBIDDEN');

    // Bloqueo de Kardex si intenta dejar stock negativo
    const negKardex = await tallerSession.agent
      .post('/api/v1/admin/inventory/movements')
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({
        supplyId: supply.id,
        reasonCode: 'DAMAGED_SPOILED',
        qtyDelta: -(originalSupplyStock + 10),
      });
    expect(negKardex.status).toBe(400);
    expect(negKardex.body.error.code).toBe('INSUFFICIENT_STOCK');

    // RBAC: cliente no puede entrar a /admin/*
    const clientAdminAttempt = await clienteSession.agent.get(
      '/api/v1/admin/orders'
    );
    expect(clientAdminAttempt.status).toBe(403);

    // 3. Checkout SINPE con Idempotency-Key + Correos CR GAM
    const idempKey = `sinpe-test-${Date.now()}`;
    const itemsPayload = JSON.stringify([
      { itemKind: 'SUPPLY', id: supply.id, qty: 2 },
    ]);

    const orderRes = await clienteSession.agent
      .post('/api/v1/checkout/orders')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .set('Idempotency-Key', idempKey)
      .field('deliveryMethod', 'CORREOS_CR')
       .field('acceptPurchase', 'true')
      .field('policyVersion', require('../src/services/legalService').VERSION)
      .field('expectedTotal', String(Number(supply.price_crc) * 2 + 2500))
      .field('paymentMethod', 'SINPE')
      .field('addressId', addrId)
      .field('sinpeRef', 'SINPE-998877')
      .field('items', itemsPayload)
      .attach('proof', VALID_PNG_BUFFER, {
        filename: 'comprobante-sinpe.png',
        contentType: 'image/png',
      });

    expect(orderRes.status).toBe(201);
    const order = orderRes.body.order;
    createdOrderIds.push(order.id);
    expect(order.status).toBe('PENDIENTE_PAGO');
    expect(order.shippingCrc).toBe(2500);
    expect(order.totalCrc).toBe(Number(supply.price_crc) * 2 + 2500);

    // Replay idempotente retorna 200 sin duplicar orden
    const replayRes = await clienteSession.agent
      .post('/api/v1/checkout/orders')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .set('Idempotency-Key', idempKey)
      .field('deliveryMethod', 'CORREOS_CR')
       .field('acceptPurchase', 'true')
      .field('policyVersion', require('../src/services/legalService').VERSION)
      .field('expectedTotal', String(Number(supply.price_crc) * 2 + 2500))
      .field('paymentMethod', 'SINPE')
      .field('addressId', addrId)
      .field('items', itemsPayload)
      .attach('proof', VALID_PNG_BUFFER, {
        filename: 'comprobante-sinpe.png',
        contentType: 'image/png',
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.idempotentReplay).toBe(true);
    expect(replayRes.body.order.id).toBe(order.id);

    // 4. Rechazo SINPE + re-subida de comprobante + verificación atómica
    const paymentId = order.latestPayment.id;
    const rejectPayRes = await tallerSession.agent
      .post(`/api/v1/admin/payments/${paymentId}/reject`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ reason: 'Comprobante ilegible' });
    expect(rejectPayRes.status).toBe(200);
    expect(rejectPayRes.body.status).toBe('RECHAZADO');

    const resubmitRes = await clienteSession.agent
      .post(`/api/v1/me/orders/${order.id}/payment-proof`)
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .field('sinpeRef', 'SINPE-998878-OK')
      .attach('proof', VALID_PNG_BUFFER, {
        filename: 'comprobante-nitido.png',
        contentType: 'image/png',
      });
    expect(resubmitRes.status).toBe(200);
    expect(resubmitRes.body.order.latestPayment.status).toBe('PENDIENTE');

    const verifyPayRes = await tallerSession.agent
      .post(`/api/v1/admin/payments/${paymentId}/verify`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({});
    expect(verifyPayRes.status).toBe(200);
    expect(verifyPayRes.body.order.status).toBe('PAGADO');
    expect(verifyPayRes.body.order.latestPayment.status).toBe('VERIFICADO');

    // Verificar descuento real en Supply
    const updatedSupply = await Supply.findByPk(supply.id);
    expect(updatedSupply.stock_qty).toBe(originalSupplyStock - 2);

    // 5. Avanzar orden paso a paso (PAGADO -> EN_PRODUCCION -> LISTO) y exigir tracking_code para ENVIADO en CORREOS_CR
    const startProdRes = await tallerSession.agent
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ nextStatus: 'EN_PRODUCCION' });
    expect(startProdRes.status).toBe(200);
    expect(startProdRes.body.order.status).toBe('EN_PRODUCCION');

    await tallerSession.agent
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ nextStatus: 'LISTO' });

    const missingGuideRes = await tallerSession.agent
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ nextStatus: 'ENVIADO' });
    expect(missingGuideRes.status).toBe(400);
    expect(missingGuideRes.body.error.code).toBe('TRACKING_CODE_REQUIRED');

    const shippedRes = await tallerSession.agent
      .patch(`/api/v1/admin/orders/${order.id}/status`)
      .set('X-CSRF-Token', tallerSession.csrfToken)
      .send({ nextStatus: 'ENVIADO', trackingCode: 'CR-99887766' });
    expect(shippedRes.status).toBe(200);
    expect(shippedRes.body.order.status).toBe('ENVIADO');

    // 6. Descarga de Comprobante PDF único de Vértice CR
    const pdfRes = await clienteSession.agent
      .get(`/api/v1/me/orders/${order.id}/invoice.pdf`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // 7. Verificar KPIs reales de Panel 10
    const summaryRes = await tallerSession.agent.get(
      '/api/v1/admin/dashboard/summary?range=7d'
    );
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.kpis.salesCrc).toBeGreaterThanOrEqual(order.totalCrc);
  });

  afterEach(() => jest.restoreAllMocks());

  test('PayPal Orders v2 crea orden y devuelve approveUrl · ' + (liveSandbox ? 'sandbox' : 'transporte simulado'), async () => {
    const transport = jest.requireActual('../src/utils/ssrfGuard');
    if (!liveSandbox) {
      jest.replaceProperty(env, 'paypalClientId', 'test-client');
      jest.replaceProperty(env, 'paypalClientSecret', 'test-secret');
      jest.replaceProperty(env, 'paypalBaseUrl', 'https://api-m.sandbox.paypal.com');
      const original = transport.safeExternalFetch;
      jest.spyOn(transport, 'safeExternalFetch').mockImplementation(async (url, options, timeout) => {
        if (url === env.paypalBaseUrl + '/v1/oauth2/token') {
          expect(options.method).toBe('POST');
          return { ok:true, json:async()=>({ access_token:'fixture' }) };
        }
        if (url === env.paypalBaseUrl + '/v2/checkout/orders') {
          expect(options.headers.Authorization).toBe('Bearer fixture');
          const payload = JSON.parse(options.body);
          expect(payload.intent).toBe('CAPTURE');
          expect(payload.purchase_units[0].amount.currency_code).toBe('USD');
          expect(Number(payload.purchase_units[0].amount.value)).toBeGreaterThan(0);
          return { ok:true, json:async()=>({ id:'test-'+Date.now(), status:'CREATED',
            links:[{ rel:'approve', href:'https://www.sandbox.paypal.com/checkoutnow?token=fixture' }] }) };
        }
        return original(url, options, timeout);
      });
    }
    const product = await request(app).get('/api/v1/products?limit=1');
    const prodId = product.body.items[0].id;

    const paypalRes = await clienteSession.agent
      .post('/api/v1/checkout/orders')
      .set('X-CSRF-Token', clienteSession.csrfToken)
      .set('Idempotency-Key', `paypal-test-${Date.now()}`)
      .send({
        deliveryMethod: 'RETIRO_TALLER',
        paymentMethod: 'PAYPAL_SANDBOX', acceptPurchase: true, policyVersion: require('../src/services/legalService').VERSION, expectedTotal: product.body.items[0].basePriceCrc,
        items: [{ itemKind: 'PRODUCT_3D', id: prodId, qty: 1 }],
      });

    expect(paypalRes.status).toBe(201);
    createdOrderIds.push(paypalRes.body.order.id);
    expect(paypalRes.body.paypal.id).toBeTruthy();
    expect(paypalRes.body.paypal.approveUrl).toContain('sandbox.paypal.com');
  });
});
