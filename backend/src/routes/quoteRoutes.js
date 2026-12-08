const express = require('express');
const multer = require('multer');
const quoteController = require('../controllers/quoteController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

const router = express.Router();

const uploadQuoteFiles = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 5,
  },
});

router.post(
  '/',
  authenticate,
  csrfProtection,
  uploadQuoteFiles.fields([
    { name: 'photos', maxCount: 4 },
    { name: 'model3d', maxCount: 1 },
  ]),
  moderationGuard(['description']),
  quoteController.createQuote
);

module.exports = router;
