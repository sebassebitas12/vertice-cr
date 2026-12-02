const path = require('path');
const AdmZip = require('adm-zip');
const { AppError } = require('./errors');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_3D_BYTES = 25 * 1024 * 1024;
const BED_LIMIT_MM = 250;

const UNIT_TO_MM = {
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  micron: 0.001,
  foot: 304.8,
  meter: 1000,
};

function round2(n) {
  return Math.round(n * 100) / 100;
}

function validateImageBuffer(
  buffer,
  { allowPdf = false, maxBytes = MAX_IMAGE_BYTES } = {}
) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('El archivo está vacío', 400, 'EMPTY_FILE');
  }

  if (buffer.length > maxBytes) {
    throw new AppError(
      `El archivo supera el límite permitido de ${Math.round(maxBytes / (1024 * 1024))} MB`,
      400,
      'FILE_TOO_LARGE'
    );
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { kind: 'IMAGE', ext: 'jpg', mime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { kind: 'IMAGE', ext: 'png', mime: 'image/png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { kind: 'IMAGE', ext: 'webp', mime: 'image/webp' };
  }

  // PDF: %PDF-
  if (
    allowPdf &&
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return { kind: 'PDF', ext: 'pdf', mime: 'application/pdf' };
  }

  throw new AppError(
    'Firma binaria no permitida. Solo se aceptan fotos JPG, PNG o WEBP' +
      (allowPdf ? ' y PDF' : ''),
    400,
    'INVALID_FILE_SIGNATURE'
  );
}

function signedTetraVolume(v1, v2, v3) {
  const crossX = v2[1] * v3[2] - v2[2] * v3[1];
  const crossY = v2[2] * v3[0] - v2[0] * v3[2];
  const crossZ = v2[0] * v3[1] - v2[1] * v3[0];
  return (v1[0] * crossX + v1[1] * crossY + v1[2] * crossZ) / 6;
}

function summarizeGeometry(min, max, volSumMm3, triangles, format, ext) {
  const dx = round2(max[0] - min[0]);
  const dy = round2(max[1] - min[1]);
  const dz = round2(max[2] - min[2]);
  const volumeCm3 = round2(Math.abs(volSumMm3) / 1000);
  const exceedsBed250mm =
    dx > BED_LIMIT_MM || dy > BED_LIMIT_MM || dz > BED_LIMIT_MM;

  return {
    ext,
    format,
    mime: ext === 'stl' ? 'model/stl' : 'model/3mf',
    triangles,
    dimensionsMm: { x: dx, y: dy, z: dz },
    dimensionsCm: {
      x: round2(dx / 10),
      y: round2(dy / 10),
      z: round2(dz / 10),
    },
    volumeCm3,
    exceedsBed250mm,
    warnings: exceedsBed250mm
      ? ['Supera el volumen estándar de cama 25×25×25 cm; el taller revisará si requiere división.']
      : [],
  };
}

function parseBinaryStl(buffer) {
  if (buffer.length < 84) {
    return null;
  }
  const triCount = buffer.readUInt32LE(80);
  if (triCount === 0 || 84 + triCount * 50 !== buffer.length) {
    return null;
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let volSum = 0;

  for (let i = 0; i < triCount; i += 1) {
    const base = 84 + i * 50;
    const verts = [];
    for (let v = 0; v < 3; v += 1) {
      const offset = base + 12 + v * 12;
      const x = buffer.readFloatLE(offset);
      const y = buffer.readFloatLE(offset + 4);
      const z = buffer.readFloatLE(offset + 8);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new AppError('Coordenadas no válidas en archivo .STL', 400, 'INVALID_3D_MODEL');
      }
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
      verts.push([x, y, z]);
    }
    volSum += signedTetraVolume(verts[0], verts[1], verts[2]);
  }

  return summarizeGeometry(min, max, volSum, triCount, 'STL_BINARY', 'stl');
}

function parseAsciiStl(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8');
  if (!/^\s*solid\b/i.test(sample) || /<html|<script|<!doctype/i.test(sample)) {
    return null;
  }

  const text = buffer.toString('utf8');
  if (!/endsolid\b/i.test(text)) {
    return null;
  }

  const vertexRegex =
    /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;

  const verts = [];
  let match;
  while ((match = vertexRegex.exec(text)) !== null) {
    verts.push([
      Number.parseFloat(match[1]),
      Number.parseFloat(match[2]),
      Number.parseFloat(match[3]),
    ]);
  }

  if (verts.length < 3 || verts.length % 3 !== 0) {
    return null;
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let volSum = 0;

  for (let i = 0; i < verts.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const [x, y, z] = verts[i + k];
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
    volSum += signedTetraVolume(verts[i], verts[i + 1], verts[i + 2]);
  }

  return summarizeGeometry(
    min,
    max,
    volSum,
    verts.length / 3,
    'STL_ASCII',
    'stl'
  );
}

function parse3mf(buffer) {
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new AppError('Archivo .3MF inválido (no es contenedor ZIP)', 400, 'INVALID_3D_MODEL');
  }

  let zip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new AppError('Archivo .3MF corrupto', 400, 'INVALID_3D_MODEL');
  }

  const modelEntries = zip
    .getEntries()
    .filter((entry) => !entry.isDirectory && entry.entryName.toLowerCase().endsWith('.model'));

  if (modelEntries.length === 0) {
    throw new AppError(
      'El archivo .3MF no contiene ningún modelo 3D válido (.model)',
      400,
      'INVALID_3D_MODEL'
    );
  }

  const xml = modelEntries[0].getData().toString('utf8');
  const unitMatch = xml.match(/<model[^>]*\bunit=["']([a-zA-Z]+)["']/i);
  const unitKey = unitMatch ? unitMatch[1].toLowerCase() : 'millimeter';
  const scale = UNIT_TO_MM[unitKey] || 1;

  const vertices = [];
  const vertexRegex =
    /<vertex\b[^>]*\bx=["']([^"']+)["'][^>]*\by=["']([^"']+)["'][^>]*\bz=["']([^"']+)["']/gi;
  let vMatch;
  while ((vMatch = vertexRegex.exec(xml)) !== null) {
    const x = Number.parseFloat(vMatch[1]) * scale;
    const y = Number.parseFloat(vMatch[2]) * scale;
    const z = Number.parseFloat(vMatch[3]) * scale;
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      vertices.push([x, y, z]);
    }
  }

  const triangles = [];
  const triRegex =
    /<triangle\b[^>]*\bv1=["'](\d+)["'][^>]*\bv2=["'](\d+)["'][^>]*\bv3=["'](\d+)["']/gi;
  let tMatch;
  while ((tMatch = triRegex.exec(xml)) !== null) {
    const i1 = Number.parseInt(tMatch[1], 10);
    const i2 = Number.parseInt(tMatch[2], 10);
    const i3 = Number.parseInt(tMatch[3], 10);
    if (vertices[i1] && vertices[i2] && vertices[i3]) {
      triangles.push([vertices[i1], vertices[i2], vertices[i3]]);
    }
  }

  if (vertices.length < 3 || triangles.length === 0) {
    throw new AppError(
      'El modelo .3MF no contiene malla de triángulos válida',
      400,
      'INVALID_3D_MODEL'
    );
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const [x, y, z] of vertices) {
    if (x < min[0]) min[0] = x;
    if (y < min[1]) min[1] = y;
    if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x;
    if (y > max[1]) max[1] = y;
    if (z > max[2]) max[2] = z;
  }

  let volSum = 0;
  for (const [v1, v2, v3] of triangles) {
    volSum += signedTetraVolume(v1, v2, v3);
  }

  return summarizeGeometry(min, max, volSum, triangles.length, '3MF', '3mf');
}

function parseAndValidate3dModel(buffer, originalFilename) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('El archivo 3D está vacío', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_3D_BYTES) {
    throw new AppError(
      'El archivo 3D supera el límite de 25 MB',
      400,
      'FILE_TOO_LARGE'
    );
  }

  const ext = path.extname(String(originalFilename || '')).toLowerCase();
  if (ext === '.stl') {
    const bin = parseBinaryStl(buffer);
    if (bin) return bin;
    const ascii = parseAsciiStl(buffer);
    if (ascii) return ascii;
    throw new AppError(
      'Archivo .STL inválido o estructura binaria corrupta',
      400,
      'INVALID_3D_MODEL'
    );
  }

  if (ext === '.3mf') {
    return parse3mf(buffer);
  }

  throw new AppError(
    'Solo se permiten modelos 3D con extensión .STL o .3MF',
    400,
    'INVALID_3D_EXTENSION'
  );
}

module.exports = {
  MAX_IMAGE_BYTES,
  MAX_3D_BYTES,
  BED_LIMIT_MM,
  validateImageBuffer,
  parseAndValidate3dModel,
};
