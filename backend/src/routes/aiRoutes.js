const express = require('express');
const { z } = require('zod');
const aiController = require('../controllers/aiController');
const { optionalAuthenticate } = require('../middlewares/authMiddleware');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { aiAdvisorRateLimiter } = require('../middlewares/rateLimiters');
const { validateBody } = require('../middlewares/validateMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');

const router = express.Router();

const advisorSchema = z.object({
  message: z.string().trim().min(3).max(400),
  context: z
    .object({
      tab: z.string().max(24).optional(),
      category: z.string().max(80).nullable().optional(),
      polymer: z.string().max(20).nullable().optional(),
      searchText: z.string().max(120).optional(),
    })
    .optional(),
});

const quoteGuideSchema = z.object({
  allowVision: z.boolean().optional(),
  policyVersion: z.string().optional(),
  description: z.string().trim().min(10).max(1000),
  photosCount: z.number().int().min(0).max(4).optional().default(0),
  hasModel3d: z.boolean().optional().default(false),
  modelFileName: z.string().trim().max(140).nullable().optional(),
  modelFileNames: z.array(z.string().trim().max(140)).max(3).optional().default([]),
  photos: z
    .array(
      z.object({
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
        base64: z.string().min(40).max(300000),
      })
    )
    .max(4)
    .optional()
    .default([]),
}).refine(data => !data.photos.length || (data.allowVision === true &&
  data.policyVersion === require('../services/legalService').VERSION), { message: 'Falta permiso para analizar fotos.' });

router.post(
  '/advisor',
  optionalAuthenticate,
  csrfProtection,
  aiAdvisorRateLimiter,
  validateBody(advisorSchema),
  moderationGuard(['message']),
  aiController.postAdvisor
);

router.post(
  '/quote-guide',
  optionalAuthenticate,
  csrfProtection,
  aiAdvisorRateLimiter,
  validateBody(quoteGuideSchema),
  moderationGuard(['description']),
  aiController.postQuoteGuide
);

module.exports = router;
