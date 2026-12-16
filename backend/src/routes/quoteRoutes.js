const express = require('express');
const multer = require('multer');
const quoteController = require('../controllers/quoteController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

const router = express.Router();
const MAX_MODEL_3D_FILES = 3;

const uploadQuoteFiles = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 50 * 1024 * 1024,
    files: 4 + MAX_MODEL_3D_FILES,
  },
});

router.post(
  '/',
  authenticate,
  csrfProtection,
  require('../services/legalService').requireCurrent,
  uploadQuoteFiles.fields([
    { name: 'photos', maxCount: 4 },
    { name: 'model3d', maxCount: MAX_MODEL_3D_FILES },
  ]),
  moderationGuard(['description']),
  quoteController.createQuote
);

module.exports = router;
