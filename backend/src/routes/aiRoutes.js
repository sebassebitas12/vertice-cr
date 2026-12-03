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

router.post(
  '/advisor',
  optionalAuthenticate,
  csrfProtection,
  aiAdvisorRateLimiter,
  validateBody(advisorSchema),
  moderationGuard(['message']),
  aiController.postAdvisor
);

module.exports = router;
