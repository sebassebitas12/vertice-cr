const express = require('express');
const { z } = require('zod');
const authController = require('../controllers/authController');
const { authRateLimiter } = require('../middlewares/rateLimiters');
const { csrfProtection } = require('../middlewares/csrfMiddleware');
const { validateBody } = require('../middlewares/validateMiddleware');
const { moderationGuard } = require('../middlewares/moderationGuard');
const {
  authenticate,
  optionalAuthenticate,
} = require('../middlewares/authMiddleware');

const router = express.Router();

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  password: z.string().min(8).max(128),
  phoneCr: z
    .string()
    .trim()
    .regex(/^[0-9]{8}$/, 'El teléfono CR debe tener 8 dígitos')
    .optional()
    .nullable(),
  policyVersion: z.literal(require('../services/legalService').VERSION),
  acceptPrivacy: z.literal(true),
  acceptTerms: z.literal(true),
  withMfaIntent: z.boolean().optional().default(false),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

const mfaVerifySchema = z.object({
  code: z.string().trim().min(6).max(20),
  challengeToken: z.string().optional(),
});

const mfaConfirmSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Código TOTP de 6 dígitos requerido'),
});

const mfaDisableSchema = z.object({
  code: z.string().trim().min(6).max(20),
  currentPassword: z.string().max(128).optional().nullable(),
});

const resetRequestSchema = z.object({
  email: z.string().trim().email().max(160),
});

const resetConfirmSchema = z.object({
  token: z.string().trim().min(32).max(256),
  newPassword: z.string().min(8).max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

const setPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

router.get('/csrf', authController.getCsrf);
router.post('/google/start', authRateLimiter, csrfProtection, authController.googleStart);
router.get('/google/start', authController.googleStart);
router.get('/google/callback', authController.googleCallback);
router.get('/me', authenticate, authController.getMe);
router.get('/sessions', authenticate, authController.listSessions);

router.post(
  '/register',
  authRateLimiter,
  csrfProtection,
  moderationGuard(['fullName']),
  validateBody(registerSchema),
  authController.register
);
router.post(
  '/login',
  authRateLimiter,
  csrfProtection,
  validateBody(loginSchema),
  authController.login
);
router.post(
  '/mfa/verify',
  authRateLimiter,
  csrfProtection,
  validateBody(mfaVerifySchema),
  authController.verifyMfaLogin
);
router.post('/mfa/setup', csrfProtection, authenticate, authController.setupMfa);
router.post(
  '/mfa/confirm',
  csrfProtection,
  authenticate,
  validateBody(mfaConfirmSchema),
  authController.confirmMfa
);
router.post(
  '/mfa/disable',
  authRateLimiter,
  csrfProtection,
  authenticate,
  validateBody(mfaDisableSchema),
  authController.disableMfa
);
router.post('/refresh', csrfProtection, authController.refresh);
router.post(
  '/logout',
  csrfProtection,
  optionalAuthenticate,
  authController.logout
);
router.post(
  '/sessions/revoke-others',
  csrfProtection,
  authenticate,
  authController.revokeOtherSessions
);
router.post(
  '/password-reset/request',
  authRateLimiter,
  csrfProtection,
  validateBody(resetRequestSchema),
  authController.requestPasswordReset
);
router.post(
  '/password-reset/confirm',
  authRateLimiter,
  csrfProtection,
  validateBody(resetConfirmSchema),
  authController.confirmPasswordReset
);
router.post(
  '/change-password',
  authRateLimiter,
  csrfProtection,
  authenticate,
  validateBody(changePasswordSchema),
  authController.changePassword
);
router.post(
  '/set-password',
  authRateLimiter,
  csrfProtection,
  authenticate,
  validateBody(setPasswordSchema),
  authController.setPassword
);

module.exports = router;
