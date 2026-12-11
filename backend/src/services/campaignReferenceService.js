const fs = require('node:fs/promises');
const path = require('node:path');
const env = require('../config/env');
const { Product3D, Supply } = require('../models');
const { AppError } = require('../utils/errors');
const { assertAllowedExternalUrl } = require('../utils/ssrfGuard');
const { validateImageBuffer } = require('../utils/fileValidator');

const MAX_REFERENCE_BYTES = 4 * 1024 * 1024;
const catalogRoot = path.resolve(__dirname, '../../../frontend/dist/catalog');

async function readReference(url) {
  if (/^\/catalog\/(?:[\w-]+\/)*[\w.-]+\.(?:jpe?g|png|webp)$/i.test(url)) {
    const file = path.join(catalogRoot, url.slice('/catalog/'.length));
    if ((await fs.stat(file)).size > MAX_REFERENCE_BYTES) throw new Error('image too large');
    return fs.readFile(file);
  }

  const parsed = assertAllowedExternalUrl(url);
  if (!env.supabaseUrl || parsed.origin !== new URL(env.supabaseUrl).origin ||
      !parsed.pathname.startsWith('/storage/v1/object/public/catalog-media/')) {
    throw new Error('image outside catalog storage');
  }

  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok || !response.body) throw new Error('image download failed');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_REFERENCE_BYTES) throw new Error('image too large');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks, size);
}

async function loadCampaignReferences(references) {
  const distinct = new Map(references.map((ref) => [
    ref.kind + ':' + ref.itemId + ':' + ref.photoIndex, ref,
  ]));
  return Promise.all([...distinct.values()].map(async ({ kind, itemId, photoIndex }) => {
    const item = kind === 'product'
      ? await Product3D.findOne({ where: { id: itemId, is_published: true } })
      : await Supply.findOne({ where: { id: itemId, is_active: true } });
    const photos = item && [...new Set([item.image_url, ...(item.gallery_urls || [])].filter(Boolean))];
    if (!photos?.[photoIndex]) {
      throw new AppError('La foto ya no está disponible en la tienda. Elegí otra referencia.', 422, 'CAMPAIGN_REFERENCE_NOT_FOUND');
    }

    try {
      const bytes = await readReference(photos[photoIndex]);
      const { mime } = validateImageBuffer(bytes, { maxBytes: MAX_REFERENCE_BYTES });
      return {
        name: item.name,
        kind,
        itemId,
        photoIndex,
        bytes,
        mime,
        ext,
        url: photos[photoIndex],
        part: { inlineData: { mimeType: mime, data: bytes.toString('base64') } },
      };
    } catch {
      throw new AppError('No se pudo usar la foto de ' + item.name + '. Elegí otra (JPG, PNG o WEBP, hasta 4 MB).', 422, 'CAMPAIGN_REFERENCE_UNAVAILABLE');
    }
  }));
}

module.exports = { loadCampaignReferences };
