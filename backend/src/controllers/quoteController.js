const { z } = require('zod');
const quoteService = require('../services/quoteService');
const n8nWebhookService = require('../services/n8nWebhookService');
const { AppError } = require('../utils/errors');
const { ALL_ALLOWED_POLYMERS } = require('../constants/polymers');

const createQuoteBodySchema = z.object({
  description: z.string().trim().min(10).max(2000),
  desiredPolymer: z
    .enum(ALL_ALLOWED_POLYMERS)
    .optional()
    .nullable(),
  quantity: z.coerce.number().int().min(1).max(99).optional().default(1),
  baseProductId: z.string().uuid().optional().nullable(),
});

async function createQuote(req, res, next) {
  try {
    const rawBody = { ...req.body };
    if (rawBody.desiredPolymer === '') rawBody.desiredPolymer = null;
    if (rawBody.baseProductId === '') rawBody.baseProductId = null;

    const parsed = createQuoteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return next(
        new AppError(
          'Revisá la descripción, polímero o cantidad de la solicitud',
          400,
          'VALIDATION_ERROR',
          parsed.error.issues
        )
      );
    }

    let dimensionsCm = {};
    if (req.body.dimensionsCm) {
      try {
        dimensionsCm =
          typeof req.body.dimensionsCm === 'string'
            ? JSON.parse(req.body.dimensionsCm)
            : req.body.dimensionsCm;
      } catch {
        return next(
          new AppError('Dimensiones inválidas', 400, 'INVALID_DIMENSIONS')
        );
      }
    }

    const photoFiles = (req.files && req.files.photos) || [];
    const model3dFiles = (req.files && req.files.model3d) || [];

    const submissionKey = req.get('Idempotency-Key') || null;
    if (submissionKey && !z.string().uuid().safeParse(submissionKey).success) {
      throw new AppError('El identificador del envío es inválido.', 400, 'INVALID_SUBMISSION_KEY');
    }
    const { replayed, ...quoteRequest } = await quoteService.createQuoteRequest({
      allowPhotoReview: req.body.allowPhotoReview === 'true' && photoFiles.length > 0 &&
        req.body.policyVersion === require('../services/legalService').VERSION,
      allowPhoto3d: req.body.allowPhoto3d === 'true' && photoFiles.length > 0 &&
        req.body.policyVersion === require('../services/legalService').VERSION,
      userId: req.user.id,
      description: parsed.data.description,
      desiredPolymer: parsed.data.desiredPolymer || null,
      quantity: parsed.data.quantity,
      baseProductId: parsed.data.baseProductId || null,
      dimensionsCm,
      photoFiles,
      model3dFiles,
      submissionKey,
      ip: req.ip,
    });

    if (!replayed) n8nWebhookService.dispatchN8nEventAsync({
      workflowCode: 'WF-01',
      eventName: 'QUOTE_REQUEST_CREATED',
      eventId: `WF-01-QUOTE-REQUEST-${quoteRequest.id}`,
      payload: {
        quoteRequestId: quoteRequest.id,
        quoteCode: quoteRequest.code,
        customerName: req.user.fullName || null,
        customerEmail: req.user.email || null,
        desiredPolymer: quoteRequest.desiredPolymer || 'A criterio del taller',
        quantity: quoteRequest.quantity,
        attachmentsCount: Array.isArray(quoteRequest.attachments)
          ? quoteRequest.attachments.length
          : 0,
        description: quoteRequest.description,
      },
    });

    return res.status(replayed ? 200 : 201).json({ quoteRequest });
  } catch (err) {
    if (err && ['INVALID_IMAGE_TYPE', 'INVALID_3D_MODEL'].includes(err.code)) {
      const { dispatchDanteSecurityAlertAsync } = require('../services/aiGuardService');
      dispatchDanteSecurityAlertAsync({
        eventName: 'MALICIOUS_3D_OR_IMAGE',
        actorEmail: req.user?.email || 'Anónimo',
        ip: req.ip || 'unknown',
        route: '/api/v1/quotes',
        detail: err.message || 'Archivo adjunto sospechoso o inválido bloqueado al cotizar',
      });
    }
    return next(err);
  }
}

module.exports = { createQuote };
