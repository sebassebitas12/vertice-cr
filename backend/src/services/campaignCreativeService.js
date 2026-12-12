const crypto = require('node:crypto');
const env = require('../config/env');
const { AiAgentLog, Campaign, sequelize } = require('../models');
const { AppError } = require('../utils/errors');
const { getLoggedAiUsage } = require('../utils/aiUsage');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { validateImageBuffer } = require('../utils/fileValidator');
const { assertCommercialAiActive, isMonthlyAiBudgetAvailable } = require('./aiGuardService');
const { recordAudit } = require('./auditService');
const storage = require('./storageService');
const { loadCampaignReferences } = require('./campaignReferenceService');

const MAX_VARIANTS = 8;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const inProgress = new Set();
const directions = {
  workshop: 'Fondo fotográfico de un taller de impresión 3D, con pared de concreto oscuro, superficies de trabajo vacías y luz cálida controlada.',
  closeup: 'Fondo de estudio sobrio con superficie neutral, luz cálida lateral y profundidad de campo suave.',
  context: 'Fondo de un espacio de trabajo costarricense limpio y acogedor, con decoración discreta y sin objetos protagonistas.',
};

function isImageGenerationConfigured() {
  return Boolean(
    env.campaignImageWorkerUrl &&
    env.campaignImageWorkerToken &&
    env.campaignImageModel &&
    Number.isFinite(env.campaignImageInputTileUsd) &&
    env.campaignImageInputTileUsd > 0 &&
    Number.isFinite(env.campaignImageOutputTileUsd) &&
    env.campaignImageOutputTileUsd > 0
  );
}

function getImageDimensions(aspectRatio) {
  const sizes = {
    '1:1': { width: 1080, height: 1080 },
    '4:5': { width: 1080, height: 1350 },
    '9:16': { width: 1080, height: 1920 },
  };
  const dimensions = sizes[aspectRatio];
  if (!dimensions) throw new AppError('Elegí una proporción válida para el anuncio.', 400, 'CAMPAIGN_IMAGE_ASPECT_RATIO_INVALID');
  return dimensions;
}

function estimateCampaignImageUsd(aspectRatio, referenceCount) {
  const { width, height } = getImageDimensions(aspectRatio);
  const outputTiles = Math.ceil(width / 512) * Math.ceil(height / 512);
  const inputTiles = Math.max(0, Math.min(Number(referenceCount) || 0, 4));
  const estimated = (inputTiles * env.campaignImageInputTileUsd) +
    (outputTiles * env.campaignImageOutputTileUsd);
  return Math.round(estimated * 1e6) / 1e6;
}

function readStudio(campaign) {
  const studio = campaign.creative_assets || {};
  return { images: studio.images || [], selectedId: studio.selectedId || null, brief: studio.brief || { audience: '', message: '' } };
}

function toPublicStudio(campaign) {
  const studio = readStudio(campaign);
  return {
    selectedId: studio.selectedId,
    brief: studio.brief,
    images: studio.images.map(({ id, aspectRatio, style, createdAt, usage, referenceNames, referencePhotos, destinationPath, compositionVersion }) => ({
      id,
      aspectRatio,
      style,
      createdAt,
      usage,
      referenceNames,
      destinationPath,
      compositionVersion: compositionVersion || 1,
      referencePhotos: (referencePhotos || []).map(({ name, kind, itemId, photoIndex }, index) => ({
        index, name, kind, itemId, photoIndex,
      })),
    })),
  };
}

async function requireCampaign(campaignId, options = {}) {
  const campaign = await Campaign.findByPk(campaignId, options);
  if (!campaign) throw new AppError('Campaña no encontrada', 404, 'CAMPAIGN_NOT_FOUND');
  return campaign;
}

function requireActiveCampaign(campaign) {
  if (campaign.status === 'ARCHIVED') {
    throw new AppError('Esta campaña está finalizada.', 409, 'CAMPAIGN_ARCHIVED');
  }
}

async function requestImage(campaign, { aspectRatio, style, audience, message }, references) {
  const dimensions = getImageDimensions(aspectRatio);
  const prompt = [
    'Creá únicamente un fondo fotográfico para una pieza publicitaria de Vértice CR, un taller costarricense de impresión 3D.',



    'Las imágenes adjuntas son fotos reales aprobadas del catálogo, en el mismo orden descrito abajo. Usalas como referencia visual para identificar la familia de pieza, colores, materiales, textura y contexto de uso.',
    'No dibujés ni inventés una pieza parecida. La foto real exacta se compondrá después sobre el fondo. Creá un entorno fotográfico que armonice con las referencias y dejá espacio limpio para colocar la foto real sin taparla.',
    'No agregués texto, precios, logotipos, marcas, etiquetas ni marcas de agua. El isotipo oficial naranja, el titular y el botón se incorporan después desde la interfaz.',
    'Usá la identidad La Planta: carbón mate #161618, superficies #1e1e22 y #25252b, acentos naranja #ff6a1f y luz cálida de taller real. Evitá fondos genéricos de IA, neón, robots o cerebros.',
    'No presentés la imagen como prueba de un producto real, inventario, oferta, resultado garantizado o certificación.',
    directions[style],
    'Orden de referencias: ' + references.map((reference, index) => 'Imagen ' + index + ': ' + reference.name).join('; '),
    'Usá estos datos únicamente como contexto visual: ' + JSON.stringify({
      campaign: campaign.name,
      objective: campaign.objective,
      audience,
      message,
    }),
  ].join('\n');

  const form = new FormData();
  form.append('model', env.campaignImageModel);
  form.append('prompt', prompt);
  form.append('width', String(dimensions.width));
  form.append('height', String(dimensions.height));
  references.forEach((reference, index) => {
    form.append('reference_url_' + index, reference.url);
  });


  let response;
  try {
    response = await safeExternalFetch(env.campaignImageWorkerUrl, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.campaignImageWorkerToken },
      body: form,
    }, 120000);
  } catch {
    throw new AppError('El servicio de generación de imágenes no respondió. Intentá de nuevo.', 502, 'CAMPAIGN_IMAGE_PROVIDER_ERROR');
  }
  if (!response.ok) {
    const rateLimited = response.status === 429;
    const unauthorized = response.status === 401 || response.status === 403;
    throw new AppError(
      rateLimited ? 'Cloudflare alcanzó el límite diario gratuito de generación.' :
        unauthorized ? 'La conexión con el servicio de imágenes no está configurada correctamente.' :
          'Cloudflare no pudo generar el fondo del anuncio. Intentá de nuevo en un momento.',
      rateLimited ? 429 : 502,
      'CAMPAIGN_IMAGE_PROVIDER_ERROR'
    );
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.startsWith('image/')) {
    await response.body?.cancel().catch(() => {});
    throw new AppError('Cloudflare no devolvió una imagen utilizable.', 422, 'CAMPAIGN_IMAGE_UNAVAILABLE');
  }
  if (!response.body) throw new AppError('Cloudflare devolvió una respuesta vacía.', 422, 'CAMPAIGN_IMAGE_UNAVAILABLE');

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMAGE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new AppError('La imagen generada supera el tamaño permitido.', 413, 'CAMPAIGN_IMAGE_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = Buffer.concat(chunks, size);
  const { mime, ext } = validateImageBuffer(bytes, { maxBytes: MAX_IMAGE_BYTES });
  return {
    bytes,
    mime,
    ext,
    costUsd: estimateCampaignImageUsd(aspectRatio, references.length),
  };
}

async function generateCampaignImage(campaignId, brief, { actorId, actorRole }) {
  if (!isImageGenerationConfigured()) {
    throw new AppError('La generación de imágenes todavía no está configurada.', 503, 'CAMPAIGN_IMAGE_DISABLED');
  }
  if (inProgress.has(campaignId)) {
    throw new AppError('Ya se está generando una variante de esta campaña.', 409, 'CAMPAIGN_IMAGE_IN_PROGRESS');
  }

  inProgress.add(campaignId);
  const storagePaths = [];
  const started = Date.now();
  try {
    const campaign = await requireCampaign(campaignId);
    requireActiveCampaign(campaign);
    if (readStudio(campaign).images.length >= MAX_VARIANTS) {
      throw new AppError('Esta campaña tiene ocho variantes. Descartá una para crear otra.', 409, 'CAMPAIGN_IMAGE_LIMIT');
    }
    const [active, hasBudget] = await Promise.all([
      assertCommercialAiActive(),
      isMonthlyAiBudgetAvailable(),
    ]);
    if (!active || !hasBudget) {
      throw new AppError('La IA comercial está pausada o alcanzó el presupuesto mensual.', 409, 'CAMPAIGN_AI_UNAVAILABLE');
    }

    const references = brief.references?.length ? await loadCampaignReferences(brief.references) : [];
    if (!references.length) {
      throw new AppError('Elegí al menos una foto aprobada del catálogo para que el anuncio muestre el producto real.', 422, 'CAMPAIGN_REFERENCE_REQUIRED');
    }
    const destinationPath = brief.destinationPath ||
      (String(campaign.destination_path || '').startsWith('/cotizar') ? '/cotizar' : '/tienda');
    const { bytes, mime, ext, costUsd } = await requestImage(campaign, brief, references);
    const tokensIn = 0;
    const tokensOut = 0;
    const id = crypto.randomUUID();
    const usageLog = {
      agent_code: 'AG-07',
      provider_model: env.campaignImageModel,
      user_id: actorId || null,
      user_role: actorRole || 'admin',
      session_id: campaign.slug || campaign.id,
      input_summary: 'Imagen publicitaria para ' + campaign.name,
      output_summary: 'Variante ' + brief.aspectRatio,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      cost_usd: costUsd,
      steps_count: 1,
      latency_ms: Math.max(1, Date.now() - started),
      status: 'OK',
      metadata: { creativeCampaignId: campaignId, creativeId: id, usageAvailable: false, costEstimated: true, imageProvider: 'cloudflare-workers-ai' },
    };
    const storagePath = await storage.uploadPrivateFile({
      folder: 'campaign-creatives', buffer: bytes, contentType: mime, ext,
    });
    storagePaths.push(storagePath);
    const referencePhotos = [];
    for (const reference of references) {
      const referenceStoragePath = await storage.uploadPrivateFile({
        folder: 'campaign-creative-references',
        buffer: reference.bytes,
        contentType: reference.mime,
        ext: reference.ext,
      });
      storagePaths.push(referenceStoragePath);
      referencePhotos.push({
        name: reference.name,
        kind: reference.kind,
        itemId: reference.itemId,
        photoIndex: reference.photoIndex,
        storagePath: referenceStoragePath,
        mime: reference.mime,
        ext: reference.ext,
      });
    }
    const asset = {
      id, storagePath, mime, ext, aspectRatio: brief.aspectRatio, style: brief.style,
      destinationPath,
      compositionVersion: 2,
      createdAt: new Date().toISOString(),
      referenceNames: [...new Set(references.map(({ name }) => name))],
      referencePhotos,
      usage: { ...getLoggedAiUsage(usageLog), costEstimated: true },
    };
    const updated = await sequelize.transaction(async (transaction) => {
      const current = await requireCampaign(campaignId, { transaction, lock: transaction.LOCK.UPDATE });
      requireActiveCampaign(current);
      const studio = readStudio(current);
      if (studio.images.length >= MAX_VARIANTS) {
        throw new AppError('Esta campaña llegó al límite de variantes.', 409, 'CAMPAIGN_IMAGE_LIMIT');
      }
      await current.update({
        creative_assets: { ...studio, images: [asset, ...studio.images], brief: { audience: brief.audience, message: brief.message } },
        tokens_used: Number(current.tokens_used || 0) + tokensIn + tokensOut,
        cost_usd: Number(current.cost_usd || 0) + costUsd,
      }, { transaction });
      await AiAgentLog.create(usageLog, { transaction });
      return current;
    });
    return { studio: toPublicStudio(updated), generatedId: id };
  } catch (error) {
    await Promise.all(storagePaths.map((path) => storage.removePrivateFileQuietly(path)));
    throw error;
  } finally {
    inProgress.delete(campaignId);
  }
}

async function getCampaignImage(campaignId, imageId) {
  const campaign = await requireCampaign(campaignId);
  const asset = readStudio(campaign).images.find((image) => image.id === imageId);
  if (!asset) throw new AppError('Imagen no encontrada en esta campaña.', 404, 'CAMPAIGN_IMAGE_NOT_FOUND');
  return {
    mime: asset.mime,
    filename: 'vertice-anuncio-' + asset.id + '.' + asset.ext,
    buffer: await storage.readPrivateFile(asset.storagePath),
  };
}

async function getCampaignImageReference(campaignId, imageId, referenceIndex) {
  const index = Number(referenceIndex);
  if (!Number.isInteger(index) || index < 0 || index > 2) {
    throw new AppError('Referencia de imagen inválida.', 400, 'CAMPAIGN_REFERENCE_INDEX_INVALID');
  }
  const campaign = await requireCampaign(campaignId);
  const asset = readStudio(campaign).images.find((image) => image.id === imageId);
  const reference = asset?.referencePhotos?.[index];
  if (!reference) throw new AppError('Foto de referencia no encontrada en esta variante.', 404, 'CAMPAIGN_REFERENCE_NOT_FOUND');
  return {
    mime: reference.mime,
    filename: 'vertice-referencia-' + asset.id + '-' + index + '.' + reference.ext,
    buffer: await storage.readPrivateFile(reference.storagePath),
  };
}

async function changeCampaignImage(campaignId, imageId, action, { actorId, actorRole, ip }) {
  let removedPaths = [];
  const updated = await sequelize.transaction(async (transaction) => {
    const campaign = await requireCampaign(campaignId, { transaction, lock: transaction.LOCK.UPDATE });
    requireActiveCampaign(campaign);
    const studio = readStudio(campaign);
    const image = studio.images.find((entry) => entry.id === imageId);
    if (!image) throw new AppError('Imagen no encontrada en esta campaña.', 404, 'CAMPAIGN_IMAGE_NOT_FOUND');
    if (action === 'select') {
      studio.selectedId = imageId;
    } else {
      if (studio.selectedId === imageId) {
        throw new AppError('Elegí otra variante antes de descartar la imagen seleccionada.', 409, 'CAMPAIGN_IMAGE_SELECTED');
      }
      studio.images = studio.images.filter((entry) => entry.id !== imageId);
      removedPaths = [image.storagePath, ...(image.referencePhotos || []).map((photo) => photo.storagePath)].filter(Boolean);
    }
    await campaign.update({ creative_assets: studio }, { transaction });
    await recordAudit({
      eventCode: action === 'select' ? 'CAMPAIGN_IMAGE_SELECTED' : 'CAMPAIGN_IMAGE_DISCARDED',
      entityType: 'campaigns',
      entityId: campaignId,
      actorId, actorRole, ip,
      afterData: { imageId },
      transaction,
    });
    return campaign;
  });
  await Promise.all(removedPaths.map((path) => storage.removePrivateFileQuietly(path)));
  return { studio: toPublicStudio(updated) };
}

module.exports = {
  isImageGenerationConfigured, getImageDimensions, estimateCampaignImageUsd, toPublicStudio, generateCampaignImage, getCampaignImage, getCampaignImageReference, changeCampaignImage,
};
