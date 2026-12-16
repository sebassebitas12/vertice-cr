const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const PRIVATE_BUCKET = env.supabasePrivateBucket || 'vertice-private';
const PUBLIC_BUCKET = process.env.SUPABASE_PUBLIC_BUCKET || 'vertice-public';
const LOCAL_PRIVATE_ROOT = path.resolve(__dirname, '../../uploads/private');
let publicBucketVerified = false;

function parseSupabaseStoragePath(storagePath) {
  const match = String(storagePath || '').match(/^supabase:\/\/([^/]+)\/(.+)$/);
  if (!match) return null;
  return { bucket: match[1], key: match[2] };
}

let supabaseClient = null;
let bucketVerified = false;

function getSupabaseAdmin() {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    return null;
  }
  if (!supabaseClient) {
    supabaseClient = createClient(env.supabaseUrl, env.supabaseSecretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}

async function ensurePrivateBucket(client) {
  if (bucketVerified) {
    return true;
  }
  try {
    const { data, error } = await client.storage.getBucket(PRIVATE_BUCKET);
    if (!error && data) {
      bucketVerified = true;
      return true;
    }
    const { error: createErr } = await client.storage.createBucket(PRIVATE_BUCKET, {
      public: false,
    });
    if (!createErr) {
      bucketVerified = true;
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function resolveSafeLocalPath(relPath) {
  const cleanRel = String(relPath || '').replace(/^local:\/\//, '');
  const resolved = path.resolve(LOCAL_PRIVATE_ROOT, cleanRel);
  if (!resolved.startsWith(LOCAL_PRIVATE_ROOT + path.sep)) {
    throw new AppError('Ruta de archivo inválida', 400, 'INVALID_STORAGE_PATH');
  }
  return resolved;
}

async function uploadPrivateFile({ folder, buffer, contentType, ext }) {
  const safeFolder = String(folder || 'misc').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = String(ext || 'bin').replace(/[^a-zA-Z0-9]/g, '');
  const fileKey = `${safeFolder}/${crypto.randomUUID()}.${safeExt}`;

  const client = getSupabaseAdmin();
  if (client && !env.isTest) {
    const ready = await ensurePrivateBucket(client);
    if (ready) {
      const { error } = await client.storage
        .from(PRIVATE_BUCKET)
        .upload(fileKey, buffer, {
          contentType,
          upsert: false,
        });
      if (!error) {
        return `supabase://${PRIVATE_BUCKET}/${fileKey}`;
      }
      if (env.nodeEnv === 'production') {
        throw new AppError(
          'No se pudo almacenar el archivo en Supabase Storage',
          503,
          'STORAGE_UPLOAD_FAILED'
        );
      }
    } else if (env.nodeEnv === 'production') {
      throw new AppError(
        'Bucket privado de Supabase Storage no disponible',
        503,
        'STORAGE_UNAVAILABLE'
      );
    }
  } else if (env.nodeEnv === 'production') {
    throw new AppError(
      'Supabase Storage privado no configurado en producción',
      503,
      'STORAGE_UNAVAILABLE'
    );
  }

  const localPath = resolveSafeLocalPath(fileKey);
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  fs.writeFileSync(localPath, buffer);
  return `local://${fileKey}`;
}

async function readPrivateFile(storagePath) {
  if (String(storagePath).startsWith('local://')) {
    const localPath = resolveSafeLocalPath(storagePath);
    if (!fs.existsSync(localPath)) {
      throw new AppError('Archivo no encontrado', 404, 'FILE_NOT_FOUND');
    }
    return fs.readFileSync(localPath);
  }

  const parsed = parseSupabaseStoragePath(storagePath);
  if (parsed) {
    const client = getSupabaseAdmin();
    if (!client) {
      throw new AppError('Storage privado no disponible', 503, 'STORAGE_UNAVAILABLE');
    }
    const { data, error } = await client.storage.from(parsed.bucket).download(parsed.key);
    if (error || !data) {
      throw new AppError('Archivo no encontrado en Storage', 404, 'FILE_NOT_FOUND');
    }
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  throw new AppError('Ruta de almacenamiento desconocida', 400, 'INVALID_STORAGE_PATH');
}

async function getSignedDownloadUrl(storagePath, expiresInSeconds = 300) {
  const parsed = parseSupabaseStoragePath(storagePath);
  if (parsed) {
    const client = getSupabaseAdmin();
    if (client) {
      const { data, error } = await client.storage
        .from(parsed.bucket)
        .createSignedUrl(parsed.key, expiresInSeconds);
      if (!error && data?.signedUrl) {
        return data.signedUrl;
      }
    }
  }
  return null;
}

// La baja solo puede borrar objetos generados por el flujo de cotizaciones.
async function eraseQuoteFile(storagePath) {
  const local = storagePath.startsWith('local://');
  const remote = parseSupabaseStoragePath(storagePath);
  const key = local ? storagePath.slice(8) : remote?.key;
  if ((!local && remote?.bucket !== PRIVATE_BUCKET) ||
      !/^quote-(photos|models|previews)\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[a-z0-9]+$/i.test(key || '')) {
    throw new Error('Ruta de cotización no verificada');
  }
  if (local) {
    if (env.nodeEnv === 'production') throw new Error('Archivo local pendiente de revisión');
    return fs.promises.rm(resolveSafeLocalPath(storagePath), { force: true });
  }
  const client = !env.isTest && getSupabaseAdmin();
  if (!client) throw new Error('Almacenamiento privado no disponible');
  const bucket = client.storage.from(PRIVATE_BUCKET);
  const { error } = await bucket.remove([key]);
  if (error) throw error;
  const [folder, name] = key.split('/');
  const listing = await bucket.list(folder, { search: name });
  if (listing.error || !listing.data || listing.data.some(item => item.name === name)) {
    throw new Error('No se confirmó la eliminación del archivo');
  }
}

async function removePrivateFileQuietly(storagePath) {
  try {
    if (String(storagePath).startsWith('local://')) {
      const localPath = resolveSafeLocalPath(storagePath);
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } else {
      const parsed = parseSupabaseStoragePath(storagePath);
      if (parsed) {
        const client = getSupabaseAdmin();
        if (client) {
          await client.storage.from(parsed.bucket).remove([parsed.key]);
        }
      }
    }
  } catch {
    // Limpieza best-effort en rollback/test
  }
}

async function ensurePublicBucket(client) {
  if (publicBucketVerified) return true;
  try {
    const { data, error } = await client.storage.getBucket(PUBLIC_BUCKET);
    if (!error && data) {
      publicBucketVerified = true;
      return true;
    }
    const { error: createErr } = await client.storage.createBucket(PUBLIC_BUCKET, {
      public: true,
    });
    if (!createErr) {
      publicBucketVerified = true;
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function uploadPublicCatalogImage({ buffer, contentType, ext }) {
  const safeExt = String(ext || 'png').replace(/[^a-zA-Z0-9]/g, '');
  const fileKey = `catalog/${crypto.randomUUID()}.${safeExt}`;
  const client = getSupabaseAdmin();
  if (client && !env.isTest) {
    const ready = await ensurePublicBucket(client);
    if (ready) {
      const { error } = await client.storage
        .from(PUBLIC_BUCKET)
        .upload(fileKey, buffer, {
          contentType,
          upsert: false,
          cacheControl: '31536000',
        });
      if (!error) {
        const { data } = client.storage.from(PUBLIC_BUCKET).getPublicUrl(fileKey);
        if (data?.publicUrl) {
          return data.publicUrl;
        }
      }
    }
  }
  const publicDir = path.resolve(__dirname, '../../../frontend/public/catalog/uploads');
  fs.mkdirSync(publicDir, { recursive: true });
  const fileName = path.basename(fileKey);
  fs.writeFileSync(path.join(publicDir, fileName), buffer);
  return `/catalog/uploads/${fileName}`;
}

module.exports = {
  uploadPrivateFile,
  uploadPublicCatalogImage,
  readPrivateFile,
  getSignedDownloadUrl,
  eraseQuoteFile,
  removePrivateFileQuietly,
};
