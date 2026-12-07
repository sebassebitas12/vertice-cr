const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { createClient } = require('@supabase/supabase-js');
const env = require('../config/env');
const { sequelize, Product3D, Supply } = require('../models');

const BUCKET = 'catalog-media';
const MANIFEST_PATH = path.resolve(__dirname, 'catalogManifest.approved.json');
const USER_AGENT = 'VerticeCR-CatalogSync/1.0 (+https://verticecr.app)';

function getSupabaseAdmin() {
  if (!env.supabaseUrl || !env.supabaseSecretKey) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SECRET_KEY en backend/.env');
  }
  return createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function detectImageFormat(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

const sourceCache = new Map();

async function loadPhotoBytes(photoSpec) {
  const cacheKey = `${photoSpec.type}:${photoSpec.src}`;
  if (sourceCache.has(cacheKey)) {
    return sourceCache.get(cacheKey);
  }

  let buffer;
  if (photoSpec.type === 'file') {
    if (!fs.existsSync(photoSpec.src)) {
      throw new Error(`Archivo local no existe: ${photoSpec.src}`);
    }
    buffer = fs.readFileSync(photoSpec.src);
  } else if (photoSpec.type === 'url') {
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        const res = await fetch(photoSpec.src, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.8' },
          redirect: 'follow',
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} al descargar ${photoSpec.src}`);
        }
        buffer = Buffer.from(await res.arrayBuffer());
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 700 * attempt));
      }
    }
    if (lastErr) throw lastErr;
  } else {
    throw new Error(`Tipo de fuente inválido: ${photoSpec.type}`);
  }

  const fmt = detectImageFormat(buffer);
  if (!fmt) {
    throw new Error(`Bytes inválidos (no es JPEG/PNG/WebP): ${photoSpec.src}`);
  }
  if (buffer.length < 1500) {
    throw new Error(`Imagen sospechosamente pequeña (${buffer.length} B): ${photoSpec.src}`);
  }

  const loaded = { buffer, ...fmt };
  sourceCache.set(cacheKey, loaded);
  return loaded;
}

async function ensurePublicBucket(supabase) {
  const { data, error } = await supabase.storage.getBucket(BUCKET);
  if (!error && data) return;
  const { error: createErr } = await supabase.storage.createBucket(BUCKET, {
    public: true,
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    throw new Error(`No se pudo crear bucket ${BUCKET}: ${createErr.message}`);
  }
}

async function uploadGallery(supabase, folderPrefix, photos) {
  const publicUrls = [];
  for (let i = 0; i < photos.length; i += 1) {
    const loaded = await loadPhotoBytes(photos[i]);
    const slot = String(i + 1).padStart(2, '0');
    const storagePath = `${folderPrefix}/${slot}-v2.${loaded.ext}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, loaded.buffer, {
        contentType: loaded.contentType,
        cacheControl: '31536000',
        upsert: true,
      });
    if (error) {
      throw new Error(`Error subiendo ${storagePath}: ${error.message}`);
    }
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
    publicUrls.push(data.publicUrl);
  }
  return publicUrls;
}

async function verifyOnly() {
  await sequelize.authenticate();
  const [products, supplies] = await Promise.all([
    Product3D.findAll({ where: { is_published: true }, order: [['sku', 'ASC']] }),
    Supply.findAll({ where: { is_active: true }, order: [['sku', 'ASC']] }),
  ]);

  let broken = 0;
  let underThree = 0;
  const checkedUrls = new Map();

  async function checkUrl(url) {
    if (checkedUrls.has(url)) return checkedUrls.get(url);
    try {
      const res = await fetch(url, { method: 'GET', headers: { 'User-Agent': USER_AGENT } });
      const ct = res.headers.get('content-type') || '';
      const ok = res.ok && ct.startsWith('image/');
      checkedUrls.set(url, { ok, status: res.status, ct });
      return checkedUrls.get(url);
    } catch (err) {
      const info = { ok: false, status: 0, ct: err.message };
      checkedUrls.set(url, info);
      return info;
    }
  }

  for (const p of products) {
    const urls = Array.isArray(p.gallery_urls) ? p.gallery_urls : [];
    if (urls.length < 3 || !p.image_url) {
      console.error(`[UNDER-3] Product ${p.sku} (${p.slug}): ${urls.length} photos`);
      underThree += 1;
    }
    for (const u of Array.from(new Set([p.image_url, ...urls].filter(Boolean)))) {
      const r = await checkUrl(u);
      if (!r.ok) {
        console.error(`[BROKEN] Product ${p.sku}: ${u} -> HTTP ${r.status} (${r.ct})`);
        broken += 1;
      }
    }
  }

  for (const s of supplies) {
    const urls = Array.isArray(s.gallery_urls) ? s.gallery_urls : [];
    if (urls.length < 3 || !s.image_url) {
      console.error(`[UNDER-3] Supply ${s.sku}: ${urls.length} photos`);
      underThree += 1;
    }
    for (const u of Array.from(new Set([s.image_url, ...urls].filter(Boolean)))) {
      const r = await checkUrl(u);
      if (!r.ok) {
        console.error(`[BROKEN] Supply ${s.sku}: ${u} -> HTTP ${r.status} (${r.ct})`);
        broken += 1;
      }
    }
  }

  console.log(
    `[VERIFY] Published products_3d=${products.length}, Active supplies=${supplies.length}, Unique URLs checked=${checkedUrls.size}, Broken=${broken}, Under3=${underThree}`
  );
  if (broken > 0 || underThree > 0) {
    process.exitCode = 1;
  }
}

async function syncCatalog() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`No existe manifiesto aprobado: ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  // Strict pre-flight validation
  for (const p of manifest.products3d) {
    if (p.status !== 'APPROVED') {
      throw new Error(`Producto no aprobado en manifiesto: ${p.sku}`);
    }
    if (!Array.isArray(p.photos) || p.photos.length < 3) {
      throw new Error(`Producto ${p.sku} tiene menos de 3 fotos aprobadas`);
    }
  }
  for (const s of manifest.supplies) {
    if (s.status !== 'APPROVED') {
      throw new Error(`Insumo no aprobado en manifiesto: ${s.sku}`);
    }
    if (!Array.isArray(s.photos) || s.photos.length < 3) {
      throw new Error(`Insumo ${s.sku} tiene menos de 3 fotos aprobadas`);
    }
  }

  const supabase = getSupabaseAdmin();
  await ensurePublicBucket(supabase);
  await sequelize.authenticate();

  console.log(
    `[SYNC] Iniciando subida a Supabase Storage (${manifest.products3d.length} piezas 3D + ${manifest.supplies.length} insumos)...`
  );

  // 1. Upload & upsert 3D products via Sequelize ORM
  const approvedProductIds = [];
  for (let i = 0; i < manifest.products3d.length; i += 1) {
    const item = manifest.products3d[i];
    const galleryUrls = await uploadGallery(supabase, `products/${item.slug}`, item.photos);

    let existing = await Product3D.findOne({ where: { sku: item.sku } });
    if (!existing) {
      existing = await Product3D.findOne({ where: { slug: item.slug } });
    }

    const payload = {
      sku: item.sku,
      slug: item.slug,
      name: item.name,
      description: item.description,
      category: item.category,
      default_polymer: item.default_polymer,
      base_price_crc: item.base_price_crc,
      unit_cost_crc: item.unit_cost_crc,
      est_hours: item.est_hours,
      stock_mode: item.stock_mode,
      stock_qty: item.stock_qty,
      image_url: galleryUrls[0],
      gallery_urls: galleryUrls,
      is_featured: Boolean(item.is_featured),
      is_published: true,
    };

    if (existing) {
      await existing.update(payload);
      approvedProductIds.push(existing.id);
    } else {
      const created = await Product3D.create(payload);
      approvedProductIds.push(created.id);
    }

    console.log(`  [3D ${String(i + 1).padStart(2, '0')}/${manifest.products3d.length}] ${item.sku} -> ${item.name} (${galleryUrls.length} fotos)`);
  }

  // Unpublish all legacy unapproved products via Sequelize ORM (never delete rows -> preserves FKs & counts)
  const [unpublishedProducts] = await Product3D.update(
    { is_published: false, is_featured: false },
    { where: { id: { [Op.notIn]: approvedProductIds } } }
  );

  // 2. Upload & upsert supplies via Sequelize ORM
  const approvedSupplyIds = [];
  for (let i = 0; i < manifest.supplies.length; i += 1) {
    const item = manifest.supplies[i];
    const folderSlug = item.sku.toLowerCase();
    const galleryUrls = await uploadGallery(supabase, `supplies/${folderSlug}`, item.photos);

    let existing = await Supply.findOne({ where: { sku: item.sku } });
    if (existing) {
      const updateData = {
        image_url: galleryUrls[0],
        gallery_urls: galleryUrls,
        is_active: true,
        ...(item.upsert || {}),
      };
      await existing.update(updateData);
      approvedSupplyIds.push(existing.id);
    } else if (item.upsert) {
      const created = await Supply.create({
        sku: item.sku,
        ...item.upsert,
        image_url: galleryUrls[0],
        gallery_urls: galleryUrls,
        is_active: true,
      });
      approvedSupplyIds.push(created.id);
    } else {
      throw new Error(`SKU de insumo no existe en BD y no trae upsert: ${item.sku}`);
    }

    console.log(`  [SUP ${String(i + 1).padStart(2, '0')}/${manifest.supplies.length}] ${item.sku} (${galleryUrls.length} fotos)`);
  }

  // Deactivate unapproved supplies (Pritt glue, FlashForge PEI, wrong-color spools) via Sequelize ORM
  const [deactivatedSupplies] = await Supply.update(
    { is_active: false },
    { where: { id: { [Op.notIn]: approvedSupplyIds } } }
  );

  console.log(
    `[OK] Catálogo sincronizado vía Sequelize: ${approvedProductIds.length} piezas publicadas (${unpublishedProducts} legadas ocultas), ${approvedSupplyIds.length} insumos activos (${deactivatedSupplies} legados desactivados).`
  );
}

async function main() {
  const isVerifyOnly = process.argv.includes('--verify-only');
  try {
    if (isVerifyOnly) {
      await verifyOnly();
    } else {
      await syncCatalog();
      await verifyOnly();
    }
  } finally {
    await sequelize.close();
  }
}

main().catch((err) => {
  console.error('[ERROR syncCatalogPro]:', err);
  process.exit(1);
});
