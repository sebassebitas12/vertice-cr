const { z } = require('zod');
const quoteService = require('../services/quoteService');
const { AppError } = require('../utils/errors');

const createQuoteBodySchema = z.object({
  description: z.string().trim().min(10).max(2000),
  desiredPolymer: z
    .enum(['PLA', 'PLA+', 'PETG', 'ABS', 'ASA', 'TPU', 'RESINA'])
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
    const model3dFile =
      (req.files && req.files.model3d && req.files.model3d[0]) || null;

    const quoteRequest = await quoteService.createQuoteRequest({
      userId: req.user.id,
      description: parsed.data.description,
      desiredPolymer: parsed.data.desiredPolymer || null,
      quantity: parsed.data.quantity,
      baseProductId: parsed.data.baseProductId || null,
      dimensionsCm,
      photoFiles,
      model3dFile,
      ip: req.ip,
    });

    return res.status(201).json({ quoteRequest });
  } catch (err) {
    return next(err);
  }
}

module.exports = { createQuote };
