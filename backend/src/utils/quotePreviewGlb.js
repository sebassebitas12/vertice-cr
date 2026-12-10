const { AppError } = require('../utils/errors');

const MAX_QUOTE_PREVIEW_BYTES = 15 * 1024 * 1024;

function validateQuotePreviewGlb(file) {
  const headerError = () => new AppError('Elegí un archivo GLB válido de hasta 15 MB.', 400, 'INVALID_QUOTE_PREVIEW');
  const buffer = file?.buffer;
  if (!Buffer.isBuffer(buffer) || !/\.glb$/i.test(file.originalname || '') ||
      buffer.length < 24 || buffer.length > MAX_QUOTE_PREVIEW_BYTES ||
      buffer.toString('ascii', 0, 4) !== 'glTF' || buffer.readUInt32LE(4) !== 2 ||
      buffer.readUInt32LE(8) !== buffer.length) {
    throw headerError();
  }
  const jsonLength = buffer.readUInt32LE(12);
  const jsonEnd = 20 + jsonLength;
  if (jsonLength % 4 || jsonEnd >= buffer.length || buffer.toString('ascii', 16, 20) !== 'JSON' ||
      jsonEnd + 8 > buffer.length || buffer.readUInt32LE(jsonEnd + 4) !== 0x004e4942 ||
      jsonEnd + 8 + buffer.readUInt32LE(jsonEnd) !== buffer.length) {
    throw headerError();
  }

  let manifest;
  try {
    manifest = JSON.parse(buffer.toString('utf8', 20, jsonEnd));
  } catch {
    throw headerError();
  }
  if (!manifest || manifest.asset?.version !== '2.0' ||
      !Array.isArray(manifest.meshes) || !manifest.meshes.length ||
      !Array.isArray(manifest.buffers) || manifest.buffers.length !== 1 ||
      !Number.isSafeInteger(manifest.buffers[0]?.byteLength) || manifest.buffers[0].byteLength < 1 ||
      manifest.buffers[0].byteLength > buffer.readUInt32LE(jsonEnd)) {
    throw headerError();
  }

  const incompatible = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'];
  const hasExternalFiles = manifest.buffers[0].uri !== undefined ||
    (manifest.images !== undefined && (!Array.isArray(manifest.images) ||
      manifest.images.some((image) => !Number.isSafeInteger(image?.bufferView) || image.uri !== undefined)));
  const requiresDecoder = (Array.isArray(manifest.extensionsUsed) ? manifest.extensionsUsed : [])
    .some((extension) => incompatible.includes(extension));
  if (hasExternalFiles || requiresDecoder) {
    throw new AppError('Exportá un GLB con recursos incrustados y sin compresión Draco, Meshopt ni KTX2.', 400, 'UNSUPPORTED_QUOTE_PREVIEW');
  }
}

module.exports = { MAX_QUOTE_PREVIEW_BYTES, validateQuotePreviewGlb };
