const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const {
  helmetMiddleware,
  corsMiddleware,
} = require('./middlewares/securityHeaders');
const { apiRateLimiter } = require('./middlewares/rateLimiters');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');
const apiRouter = require('./routes');

const app = express();
const FRONTEND_DIST_DIR = path.resolve(__dirname, '../../frontend/dist');
const FRONTEND_INDEX_HTML = path.join(FRONTEND_DIST_DIR, 'index.html');

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmetMiddleware);
app.use(corsMiddleware);
// Las fotos del catálogo/insumos con IA viajan en base64 (hasta 5 fotos redimensionadas en el navegador).
// Este parser se aplica solo a esas dos rutas; el resto conserva el límite de 1 MB.
app.use('/api/v1/admin/products/ai-draft', express.json({ limit: '15mb' }));
app.use('/api/v1/admin/supplies/ai-draft', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use('/api', apiRateLimiter);

app.use('/api/v1', apiRouter);
app.use('/api', apiRouter);

// Entrega del build del frontend (servicio unificado en Railway)
if (fs.existsSync(FRONTEND_INDEX_HTML)) {
  app.use(
    express.static(FRONTEND_DIST_DIR, {
      index: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );

  app.get(/^\/assets(?:\/|$)/, (_req, res) => {
    res.status(404).type('text/plain').send('Asset not found');
  });

  app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
    if (/\.[a-z0-9]{2,8}$/i.test(req.path) && !req.path.endsWith('.html')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.sendFile(FRONTEND_INDEX_HTML);
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
