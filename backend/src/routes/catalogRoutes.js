const express = require('express');
const { z } = require('zod');
const catalogController = require('../controllers/catalogController');
const { authenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const {
  validateBody,
  validateUuidParam,
} = require('../middlewares/validateMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

const router = express.Router();

const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().min(5).max(1000),
});

const questionSchema = z.object({
  questionText: z.string().trim().min(5).max(600),
});

router.get('/catalog', catalogController.getCatalog);
router.get('/products', catalogController.getProducts);
router.get('/products/:slug', catalogController.getProductBySlug);
router.get('/supplies', catalogController.getSupplies);
router.get('/supplies/:skuOrId', catalogController.getSupplyDetail);
router.get('/geo/cr', catalogController.getCrGeo);
router.get('/exchange-rate', catalogController.getExchangeRate);
router.get('/settings/public', catalogController.getPublicSettings);

router.post(
  '/products/:id/reviews',
  authenticate,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(reviewSchema),
  moderationGuard(['comment']),
  catalogController.createProductReview
);

router.post(
  '/products/:id/questions',
  authenticate,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(questionSchema),
  moderationGuard(['questionText']),
  catalogController.createProductQuestion
);

router.post(
  '/supplies/:id/reviews',
  authenticate,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(reviewSchema),
  moderationGuard(['comment']),
  catalogController.createSupplyReview
);

router.post(
  '/supplies/:id/questions',
  authenticate,
  csrfProtection,
  validateUuidParam('id'),
  validateBody(questionSchema),
  moderationGuard(['questionText']),
  catalogController.createSupplyQuestion
);

module.exports = router;
