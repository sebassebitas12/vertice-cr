const path = require('path');
const AdmZip = require('adm-zip');
const { AppError } = require('./errors');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_3D_BYTES = 50 * 1024 * 1024;
const MAX_3MF_ENTRIES = 400;
const MAX_3MF_UNCOMPRESSED_BYTES = 350 * 1024 * 1024;
const MAX_3MF_FULL_PARSE_BYTES = 45 * 1024 * 1024;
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

  const allEntries = zip.getEntries();
  if (allEntries.length > MAX_3MF_ENTRIES) {
    throw new AppError(
      `El archivo .3MF supera el máximo permitido de entradas internas (${MAX_3MF_ENTRIES})`,
      400,
      'INVALID_3D_MODEL'
    );
  }

  let totalDeclaredBytes = 0;
  for (const entry of allEntries) {
    totalDeclaredBytes += Number(entry?.header?.size || 0);
    if (totalDeclaredBytes > MAX_3MF_UNCOMPRESSED_BYTES) {
      throw new AppError(
        'El archivo .3MF excede el tamaño máximo descomprimido permitido (350 MB)',
        400,
        'INVALID_3D_MODEL'
      );
    }
  }

  const modelEntries = allEntries.filter(
    (entry) => !entry.isDirectory && entry.entryName.toLowerCase().endsWith('.model')
  );

  if (modelEntries.length === 0) {
    throw new AppError(
      'El archivo .3MF no contiene ningún modelo 3D válido (.model)',
      400,
      'INVALID_3D_MODEL'
    );
  }

  // Extraer peso y tiempo reales si el .3MF viene laminado (Bambu Studio / OrcaSlicer / PrusaSlicer)
  let slicerWeightGrams = null;
  let slicerPrintHours = null;
  const sliceInfoEntry = allEntries.find(
    (entry) =>
      !entry.isDirectory &&
      /(?:^|\/)metadata\/slice_info\.config$/i.test(entry.entryName) &&
      Number(entry?.header?.size || 0) <= 512 * 1024
  );
  if (sliceInfoEntry) {
    try {
      const cfg = sliceInfoEntry.getData().toString('utf8');
      const wMatch = cfg.match(/key=["']weight["'][^>]*value=["']([0-9.]+)["']/i);
      const tMatch = cfg.match(/key=["']prediction["'][^>]*value=["']([0-9.]+)["']/i);
      if (wMatch) {
        const g = Number.parseFloat(wMatch[1]);
        if (Number.isFinite(g) && g > 0 && g < 10000) slicerWeightGrams = round2(g);
      }
      if (tMatch) {
        const sec = Number.parseFloat(tMatch[1]);
        if (Number.isFinite(sec) && sec > 0 && sec < 3600 * 300) {
          slicerPrintHours = Number(Math.max(0.1, sec / 3600).toFixed(2));
        }
      }
    } catch {
      // Ignorar metadatos de slicer corruptos; seguimos con geometría.
    }
  }

  // Para .3MF muy detallados o multicolor (ej. 16 MB comprimidos que descomprimen a 80-250 MB de XML),
  // validamos la estructura XML <model> en la entrada más liviana sin saturar RAM ni bloquear el servidor.
  if (totalDeclaredBytes > MAX_3MF_FULL_PARSE_BYTES) {
    const bySmallest = [...modelEntries].sort(
      (a, b) => Number(a?.header?.size || 0) - Number(b?.header?.size || 0)
    );
    let validModelHeader = false;
    for (const entry of bySmallest) {
      const sample = entry.getData().subarray(0, 8192).toString('utf8');
      if (/<model\b/i.test(sample) && !/<script|<html|<!doctype\s+html/i.test(sample)) {
        validModelHeader = true;
        break;
      }
    }
    if (!validModelHeader) {
      throw new AppError(
        'El archivo .3MF no contiene un modelo XML 3D válido',
        400,
        'INVALID_3D_MODEL'
      );
    }
    return {
      ext: '3mf',
      format: '3MF',
      mime: 'model/3mf',
      triangles: null,
      dimensionsMm: null,
      dimensionsCm: {},
      volumeCm3: null,
      slicerWeightGrams,
      slicerPrintHours,
      exceedsBed250mm: false,
      highDetailMesh: true,
      warnings: [
        'Modelo .3MF de alta densidad validado; el taller medirá dimensiones y volumen exactos en el laminador (slicer).',
      ],
    };
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let volSum = 0;
  let totalTriangles = 0;
  let totalVertices = 0;

  const meshRegex = /<mesh\b[^>]*>([\s\S]*?)<\/mesh>/gi;
  const vertexRegex = /<vertex\b([^>]*)\/?>/gi;
  const triRegex = /<triangle\b([^>]*)\/?>/gi;

  function parseAttr(attrs, name) {
    const m = attrs.match(new RegExp(`\\b${name}=["']([^"']+)["']`, 'i'));
    return m ? m[1] : null;
  }

  let cumulativeXmlBytes = 0;
  for (const entry of modelEntries) {
    const entryBuf = entry.getData();
    cumulativeXmlBytes += entryBuf.length;
    if (cumulativeXmlBytes > MAX_3MF_UNCOMPRESSED_BYTES) {
      throw new AppError(
        'El archivo .3MF excede el límite de tamaño descomprimido (350 MB)',
        400,
        'INVALID_3D_MODEL'
      );
    }
    const xml = entryBuf.toString('utf8');
    const unitMatch = xml.match(/<model[^>]*\bunit=["']([a-zA-Z]+)["']/i);
    const unitKey = unitMatch ? unitMatch[1].toLowerCase() : 'millimeter';
    const scale = UNIT_TO_MM[unitKey] || 1;

    const meshBlocks = [];
    let mMatch;
    meshRegex.lastIndex = 0;
    while ((mMatch = meshRegex.exec(xml)) !== null) {
      meshBlocks.push(mMatch[1]);
    }
    if (meshBlocks.length === 0) {
      meshBlocks.push(xml);
    }

    for (const block of meshBlocks) {
      const vertices = [];
      let vMatch;
      vertexRegex.lastIndex = 0;
      while ((vMatch = vertexRegex.exec(block)) !== null) {
        const xRaw = parseAttr(vMatch[1], 'x');
        const yRaw = parseAttr(vMatch[1], 'y');
        const zRaw = parseAttr(vMatch[1], 'z');
        if (xRaw === null || yRaw === null || zRaw === null) continue;
        const x = Number.parseFloat(xRaw) * scale;
        const y = Number.parseFloat(yRaw) * scale;
        const z = Number.parseFloat(zRaw) * scale;
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          vertices.push([x, y, z]);
          if (x < min[0]) min[0] = x;
          if (y < min[1]) min[1] = y;
          if (z < min[2]) min[2] = z;
          if (x > max[0]) max[0] = x;
          if (y > max[1]) max[1] = y;
          if (z > max[2]) max[2] = z;
        }
      }

      if (vertices.length < 3) continue;
      totalVertices += vertices.length;

      let tMatch;
      triRegex.lastIndex = 0;
      while ((tMatch = triRegex.exec(block)) !== null) {
        const i1Raw = parseAttr(tMatch[1], 'v1');
        const i2Raw = parseAttr(tMatch[1], 'v2');
        const i3Raw = parseAttr(tMatch[1], 'v3');
        if (i1Raw === null || i2Raw === null || i3Raw === null) continue;
        const i1 = Number.parseInt(i1Raw, 10);
        const i2 = Number.parseInt(i2Raw, 10);
        const i3 = Number.parseInt(i3Raw, 10);
        if (vertices[i1] && vertices[i2] && vertices[i3]) {
          volSum += signedTetraVolume(vertices[i1], vertices[i2], vertices[i3]);
          totalTriangles += 1;
        }
      }
    }
  }

  if (totalVertices < 3 || totalTriangles === 0) {
    throw new AppError(
      'El modelo .3MF no contiene malla de triángulos válida',
      400,
      'INVALID_3D_MODEL'
    );
  }

  const summary = summarizeGeometry(min, max, volSum, totalTriangles, '3MF', '3mf');
  if (slicerWeightGrams !== null) summary.slicerWeightGrams = slicerWeightGrams;
  if (slicerPrintHours !== null) summary.slicerPrintHours = slicerPrintHours;
  return summary;
}

function parseAndValidate3dModel(buffer, originalFilename) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('El archivo 3D está vacío', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_3D_BYTES) {
    throw new AppError(
      'El archivo 3D supera el límite de 50 MB',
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
