const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const env = require('../config/env');
const { AppError } = require('../utils/errors');

const PRIVATE_BUCKET = 'vertice-private';
const LOCAL_PRIVATE_ROOT = path.resolve(__dirname, '../../uploads/private');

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
    }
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

  if (String(storagePath).startsWith(`supabase://${PRIVATE_BUCKET}/`)) {
    const client = getSupabaseAdmin();
    if (!client) {
      throw new AppError('Storage privado no disponible', 503, 'STORAGE_UNAVAILABLE');
    }
    const key = storagePath.replace(`supabase://${PRIVATE_BUCKET}/`, '');
    const { data, error } = await client.storage.from(PRIVATE_BUCKET).download(key);
    if (error || !data) {
      throw new AppError('Archivo no encontrado en Storage', 404, 'FILE_NOT_FOUND');
    }
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  throw new AppError('Ruta de almacenamiento desconocida', 400, 'INVALID_STORAGE_PATH');
}

async function getSignedDownloadUrl(storagePath, expiresInSeconds = 900) {
  if (String(storagePath).startsWith(`supabase://${PRIVATE_BUCKET}/`)) {
    const client = getSupabaseAdmin();
    if (client) {
      const key = storagePath.replace(`supabase://${PRIVATE_BUCKET}/`, '');
      const { data, error } = await client.storage
        .from(PRIVATE_BUCKET)
        .createSignedUrl(key, expiresInSeconds);
      if (!error && data?.signedUrl) {
        return data.signedUrl;
      }
    }
  }
  return null;
}

async function removePrivateFileQuietly(storagePath) {
  try {
    if (String(storagePath).startsWith('local://')) {
      const localPath = resolveSafeLocalPath(storagePath);
      if (fs.existsSync(localPath)) {
        fs.unlinkSync(localPath);
      }
    } else if (String(storagePath).startsWith(`supabase://${PRIVATE_BUCKET}/`)) {
      const client = getSupabaseAdmin();
      if (client) {
        const key = storagePath.replace(`supabase://${PRIVATE_BUCKET}/`, '');
        await client.storage.from(PRIVATE_BUCKET).remove([key]);
      }
    }
  } catch {
    // Limpieza best-effort en rollback/test
  }
}

module.exports = {
  uploadPrivateFile,
  readPrivateFile,
  getSignedDownloadUrl,
  removePrivateFileQuietly,
};
