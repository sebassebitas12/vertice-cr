import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const dotenv = require('C:/Documentos/vertice-cr-base/backend/node_modules/dotenv');
dotenv.config({ path: 'C:/Documentos/vertice-cr-base/backend/.env' });

const apiKey = process.env.MYMINIFACTORY_API_KEY;
if (!apiKey) {
  console.error('Falta MYMINIFACTORY_API_KEY en backend/.env');
  process.exit(1);
}

const scratchDir =
  'C:/Users/azuni/.gemini/antigravity/brain/7b4ab438-982a-4342-87e6-2523fd660901/scratch';
fs.mkdirSync(scratchDir, { recursive: true });

const BANNED_NAME_RE = /flexi factory|matmire|modi case|kamon|patreon|pack|bundle|collection|set of 50/i;

const mmfSlots = [
  { key: 'helmet-mount', label: 'Soporte Casco Moto / Bici', q: 'helmet wall mount' },
  { key: 'allen-rack', label: 'Rack Llaves Allen / Hex', q: 'hex key holder' },
  { key: 'gridfinity-drawer', label: 'Gavetero Modular / Cajones', q: 'modular drawer organizer' },
  { key: 'tool-holder', label: 'Organizador Herramientas Taller', q: 'tool holder desk' },
  { key: 'bike-mount', label: 'Soporte Manubrio Bicicleta', q: 'bike handlebar mount' },
  { key: 'car-holder', label: 'Soporte / Portavasos Auto', q: 'car cup holder' },
  { key: 'laptop-stand', label: 'Elevador Laptop Ventilado', q: 'laptop stand' },
  { key: 'enclosure-box', label: 'Gabinete Electrónica Exterior', q: 'electronics enclosure box' },
  { key: 'self-watering', label: 'Maceta Autorriego Doble Cámara', q: 'self watering planter' },
  { key: 'lamp-3d', label: 'Lámpara Escultural 3D', q: '3d printed lamp shade' },
  { key: 'dice-tower', label: 'Torre de Dados D&D Limpia', q: 'dice tower' },
  { key: 'arduino-case', label: 'Carcasa Arduino Uno R3', q: 'arduino uno case' },
  { key: 'solder-station', label: 'Estación Soldadura / Pinzas', q: 'soldering wire holder' },
  { key: 'bench-stand', label: 'Soporte Banco Electrónica / Caliper', q: 'caliper holder' },
  { key: 'ps5-stand', label: 'Base Exhibición Control PS5', q: 'ps5 controller stand' },
  { key: 'desk-qr-stand', label: 'Soporte Escritorio Celular / Tablet', q: 'tablet phone desk stand' },
];

const supplyQueries = [
  { key: 'fil-black', label: 'Filamento Negro', q: 'black 3d printer filament spool' },
  { key: 'fil-white', label: 'Filamento Blanco', q: 'white 3d printer filament spool' },
  { key: 'fil-orange', label: 'Filamento Naranja', q: 'orange filament spool 3d printer' },
  { key: 'fil-red', label: 'Filamento Rojo', q: 'red filament spool 3d' },
  { key: 'fil-blue', label: 'Filamento Azul', q: 'blue filament spool 3d' },
  { key: 'fil-green', label: 'Filamento Verde', q: 'green filament spool 3d' },
  { key: 'fil-yellow', label: 'Filamento Amarillo', q: 'yellow filament spool 3d' },
  { key: 'fil-purple', label: 'Filamento Morado', q: 'purple filament spool 3d' },
  { key: 'fil-grey', label: 'Filamento Gris / Plata', q: 'grey filament spool 3d printer' },
  { key: 'fil-general', label: 'Bobinas Filamento Varios', q: '3d printer filament spool' },
  { key: 'pei-plate', label: 'Lámina PEI Cama Caliente', q: '3d printer build plate PEI' },
  { key: 'silica-orange', label: 'Sílica Gel Naranja', q: 'orange silica gel beads' },
];

function extractBestUrls(obj) {
  const imgs = Array.isArray(obj.images) ? obj.images : [];
  return imgs
    .map((im) => im?.large?.url || im?.standard?.url || im?.original?.url || im?.thumbnail?.url)
    .filter(Boolean);
}

async function fetchMmfSlot(slot) {
  const url = `https://www.myminifactory.com/api/v2/search?q=${encodeURIComponent(
    slot.q
  )}&per_page=8&sort=popularity&key=${encodeURIComponent(apiKey)}`;
  const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'VerticeCR/1.0' } });
  if (!r.ok) return { ...slot, status: r.status, items: [] };
  const d = await r.json();
  const candidates = [];
  for (const it of d.items || []) {
    if (candidates.length >= 3) break;
    if (BANNED_NAME_RE.test(it.name || '')) continue;
    let urls = extractBestUrls(it);
    if (urls.length < 3 && it.id) {
      const dr = await fetch(
        `https://www.myminifactory.com/api/v2/objects/${it.id}?key=${encodeURIComponent(apiKey)}`,
        { headers: { Accept: 'application/json', 'User-Agent': 'VerticeCR/1.0' } }
      );
      if (dr.ok) {
        const det = await dr.json();
        const detUrls = extractBestUrls(det);
        if (detUrls.length > urls.length) urls = detUrls;
      }
    }
    if (urls.length >= 3) {
      candidates.push({
        id: it.id,
        name: it.name,
        likes: it.likes || 0,
        photoCount: urls.length,
        photos: urls.slice(0, 4),
        pageUrl: it.url || '',
      });
    }
  }
  return { ...slot, status: r.status, items: candidates };
}

async function fetchOpenverse(slot) {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(slot.q)}&page_size=6`;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'VerticeCR/1.0' } });
    if (!r.ok) return { ...slot, status: r.status, picks: [] };
    const d = await r.json();
    const picks = (d.results || [])
      .filter((x) => x.url && /\.(jpg|jpeg|png|webp)(\?|$)/i.test(x.url))
      .slice(0, 5)
      .map((x) => ({
        title: x.title || '',
        url: x.url,
        thumb: x.thumbnail || x.url,
        license: x.license || '',
      }));
    return { ...slot, status: r.status, picks };
  } catch {
    return { ...slot, status: 0, picks: [] };
  }
}

function renderSheet(title, htmlBody, outBase, height = 1750) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{background:#121316;color:#eee;font-family:Segoe UI,sans-serif;margin:12px}
  h1{font-size:17px;color:#ff6a1f;margin:0 0 10px}
  .cat{background:#1a1c22;border:1px solid #2d313d;border-radius:8px;padding:8px;margin-bottom:9px}
  .chdr{font-size:12px;font-weight:600;color:#ff8a4c;margin-bottom:6px}
  .items{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .item{background:#121318;border:1px solid #2a2e39;border-radius:6px;padding:6px}
  .ititle{font-size:10px;line-height:1.25;margin-bottom:5px;min-height:24px;color:#dce2ee}
  .thumbs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}
  .t{position:relative;aspect-ratio:1/1;background:#0a0b0e;border-radius:4px;overflow:hidden}
  .t img{width:100%;height:100%;object-fit:cover;display:block}
  .t span{position:absolute;bottom:2px;left:2px;background:rgba(0,0,0,.78);color:#fff;font-size:9px;padding:1px 3px;border-radius:2px}
  .pics5{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
  .p5{background:#0f1014;border-radius:6px;overflow:hidden;border:1px solid #292d38}
  .p5 img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
  .cap{font-size:9px;padding:3px 5px;color:#cbd2df}
  .empty{font-size:10px;color:#888;padding:8px}
  </style></head><body><h1>${title}</h1>${htmlBody}</body></html>`;

  const hPath = path.join(scratchDir, `${outBase}.html`);
  const pPath = path.join(scratchDir, `${outBase}.png`);
  fs.writeFileSync(hPath, html, 'utf8');
  execFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--user-data-dir=' + path.join(scratchDir, 'chrome-audit-profile'),
    `--window-size=1600,${height}`,
    '--virtual-time-budget=12000',
    '--screenshot=' + pPath,
    'file:///' + hPath.replace(/\\/g, '/'),
  ]);
  console.log('RENDERED=' + pPath);
}

function buildMmfBlocks(rows) {
  return rows
    .map((row) => {
      const cards = row.items
        .map((item, idx) => {
          const thumbs = item.photos
            .slice(0, 3)
            .map((u, k) => `<div class="t"><img src="${u}" /><span>#${k + 1}</span></div>`)
            .join('');
          return `<div class="item">
            <div class="ititle"><b>M${idx + 1} [ID:${item.id}]</b> ${item.name.slice(0, 44)} (${item.photoCount}f · ♥${item.likes})</div>
            <div class="thumbs">${thumbs}</div>
          </div>`;
        })
        .join('');
      return `<div class="cat"><div class="chdr">${row.label} (<code>${row.key}</code> · q="${row.q}")</div><div class="items">${
        cards || '<div class="empty">Sin candidatos >= 3 fotos</div>'
      }</div></div>`;
    })
    .join('\n');
}

async function run() {
  const mmfResults = [];
  for (const s of mmfSlots) {
    const res = await fetchMmfSlot(s);
    mmfResults.push(res);
    console.log(
      `[MMF:${s.key}] HTTP=${res.status} FOUND=${res.items.length} | ` +
        res.items.map((x) => `#${x.id} "${x.name.slice(0, 24)}" (${x.photoCount}f)`).join(' ; ')
    );
  }

  const ovResults = [];
  for (const s of supplyQueries) {
    const res = await fetchOpenverse(s);
    ovResults.push(res);
    console.log(`[OV:${s.key}] HTTP=${res.status} PICKS=${res.picks.length}`);
  }

  fs.writeFileSync(
    path.join(scratchDir, 'catalog-candidates-v2.json'),
    JSON.stringify({ mmf: mmfResults, openverseSupplies: ovResults }, null, 2)
  );

  renderSheet('MMF TANDA 2 — TALLER Y UTILIDAD (1-6)', buildMmfBlocks(mmfResults.slice(0, 6)), 'review-tanda2-p1', 1550);
  renderSheet('MMF TANDA 2 — TALLER Y ELECTRÓNICA (7-12)', buildMmfBlocks(mmfResults.slice(6, 12)), 'review-tanda2-p2', 1550);
  renderSheet('MMF TANDA 2 — COMPLEMENTOS (13-16)', buildMmfBlocks(mmfResults.slice(12, 16)), 'review-tanda2-p3', 1100);

  const ovHtml = ovResults
    .map(
      (r) =>
        `<div class="cat"><div class="chdr">${r.label} (<code>${r.key}</code>)</div><div class="pics5">${
          r.picks.length
            ? r.picks
                .map(
                  (p, j) =>
                    `<div class="p5"><img src="${p.thumb}" /><div class="cap">#${j + 1} ${p.title.slice(0, 34)}</div></div>`
                )
                .join('')
            : '<div class="empty">Sin fotos</div>'
        }</div></div>`
    )
    .join('\n');
  renderSheet('OPENVERSE — FOTOS REALES INSUMOS Y FILAMENTOS', ovHtml, 'review-supplies-ov', 2100);
  console.log('FASE1_DONE');
}

run().catch((e) => {
  console.error('ERR:', e.message);
  process.exit(1);
});
