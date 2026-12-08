const express = require('express');
const authRoutes = require('./authRoutes');
const catalogRoutes = require('./catalogRoutes');
const meRoutes = require('./meRoutes');
const quoteRoutes = require('./quoteRoutes');
const checkoutRoutes = require('./checkoutRoutes');
const adminRoutes = require('./adminRoutes');
const aiRoutes = require('./aiRoutes');
const webhookRoutes = require('./webhookRoutes');
const { authenticate, requierePermiso } = require('../middlewares/authMiddleware');
const authService = require('../services/authService');

const router = express.Router();

router.get('/health', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'vertice-cr-api',
    timestamp: new Date().toISOString(),
  });
});

router.use('/auth', authRoutes);
router.use('/', catalogRoutes);

// Rutas protegidas base para verificación RBAC/ABAC en tiempo real
router.get('/me/profile', authenticate, async (req, res, next) => {
  try {
    const user = await authService.getProfile(req.user.id);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
});

router.get(
  '/me/resources/:ownerId',
  authenticate,
  requierePermiso([], {
    checkOwnership: (req) => req.params.ownerId,
  }),
  (req, res) => {
    res.status(200).json({ ok: true, ownerId: req.params.ownerId });
  }
);

router.get(
  '/panel/ping',
  authenticate,
  requierePermiso(['taller', 'admin']),
  (req, res) => {
    res.status(200).json({ ok: true, area: 'panel', roles: req.user.roles });
  }
);

router.get(
  '/admin/ping',
  authenticate,
  requierePermiso(['admin']),
  (req, res) => {
    res.status(200).json({ ok: true, area: 'admin', roles: req.user.roles });
  }
);

router.get(
  '/audit/ping',
  authenticate,
  requierePermiso(['admin', 'auditor']),
  (req, res) => {
    res.status(200).json({ ok: true, area: 'audit', roles: req.user.roles });
  }
);

router.use('/me', meRoutes);
router.use('/quotes', quoteRoutes);
router.use('/checkout', checkoutRoutes);
router.use('/admin', adminRoutes);
router.use('/ai', aiRoutes);
router.use('/webhooks', webhookRoutes);

module.exports = router;
