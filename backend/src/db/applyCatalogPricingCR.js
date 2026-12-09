const fs = require('fs');
const path = require('path');
const { sequelize, Product3D, Supply, WorkshopSetting } = require('../models');
const { calculateQuoteTotals } = require('../services/quoteFormula');

const DEFAULT_WORKSHOP_RATES = {
  machineRateCrcHour: 1800,
  wastePct: 10,
  marginPct: 35,
  polymerRates: {
    PLA: 18,
    'PLA+': 20,
    PETG: 22,
    ABS: 23,
    ASA: 28,
    TPU: 30,
  },
};

function computeProductQuote(product, rates = DEFAULT_WORKSHOP_RATES) {
  const name = String(product.name || '');
  const estHours = Number(product.est_hours || 2);
  const polymer = String(product.default_polymer || 'PLA+').toUpperCase();

  const isVase = /modo vaso/i.test(name);
  const isBicolor = /bicolor|bicrom|retro/i.test(name);
  const gramsPerHour = isVase ? 16 : isBicolor ? 26 : 24;
  const weightGrams = Math.round(estHours * gramsPerHour);

  // Catálogo ya modelado: CAD = 0, excepto P3D-072 que incluye kit eléctrico/LED luz cálida
  const hardwareCostCrc = product.sku === 'P3D-072' ? 2500 : 0;
  const polymerRateCrcG = rates.polymerRates[polymer] || rates.polymerRates['PLA+'] || 20;

  const quote = calculateQuoteTotals({
    weightGrams,
    polymerRateCrcG,
    wastePct: rates.wastePct,
    printHours: estHours,
    machineRateCrcHour: rates.machineRateCrcHour,
    quantity: 1,
    cadFixedCrc: hardwareCostCrc,
    marginPct: rates.marginPct,
  });

  return {
    basePriceCrc: quote.totalClientCrc,
    unitCostCrc: quote.realCostCrc,
    weightGrams,
  };
}

// Insumos y repuestos ajustados al mercado real de Costa Rica (2026)
const SUPPLY_PRICE_MAP = {
  'FIL-PLA-BLK-1KG': { priceCrc: 11900, costCrc: 7400 },
  'FIL-PLA-WHT-1KG': { priceCrc: 11900, costCrc: 7400 },
  'FIL-PLA-GRY-1KG': { priceCrc: 12200, costCrc: 7600 },
  'FIL-PLA-BLU-1KG': { priceCrc: 12200, costCrc: 7600 },
  'FIL-PLA-SLK-1KG': { priceCrc: 13500, costCrc: 8400 },
  'FIL-PLACF-BLK-1KG': { priceCrc: 17900, costCrc: 11200 },
  'FIL-PETG-BLK-1KG': { priceCrc: 13200, costCrc: 8200 },
  'FIL-PETG-WHT-1KG': { priceCrc: 12900, costCrc: 8000 },
  'FIL-PETG-GRY-1KG': { priceCrc: 13200, costCrc: 8200 },
  'FIL-PETG-BLU-1KG': { priceCrc: 13200, costCrc: 8200 },
  'FIL-PETG-CLR-1KG': { priceCrc: 12900, costCrc: 8000 },
  'FIL-PETGCF-GRY-1KG': { priceCrc: 19900, costCrc: 12500 },
  'FIL-ABS-BLK-1KG': { priceCrc: 12900, costCrc: 8000 },
  'FIL-ABS-WHT-1KG': { priceCrc: 12900, costCrc: 8000 },
  'FIL-ASA-BLK-1KG': { priceCrc: 16900, costCrc: 10500 },
  'FIL-ASA-WHT-1KG': { priceCrc: 16900, costCrc: 10500 },
  'FIL-ASA-GRY-1KG': { priceCrc: 17200, costCrc: 10700 },
  'FIL-TPU-BLK-500G': { priceCrc: 9900, costCrc: 6200 },
  'FIL-TPU-BLU-500G': { priceCrc: 9900, costCrc: 6200 },
  'FIL-TPU-CLR-500G': { priceCrc: 9900, costCrc: 6200 },
  'REP-HOTEND-MK8': { priceCrc: 6900, costCrc: 3800 },
  'REP-CORREA-GT2': { priceCrc: 2200, costCrc: 1150 },
  'REP-NEMA17-42MM': { priceCrc: 9500, costCrc: 5500 },
};

function syncManifestJson(rates = DEFAULT_WORKSHOP_RATES) {
  const manifestPath = path.resolve(__dirname, 'catalogManifest.approved.json');
  if (!fs.existsSync(manifestPath)) return {};
  const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const computedMap = {};

  for (const p of data.products3d || []) {
    const res = computeProductQuote(p, rates);
    p.base_price_crc = res.basePriceCrc;
    p.unit_cost_crc = res.unitCostCrc;
    computedMap[p.sku] = res;
  }
  for (const s of data.supplies || []) {
    const next = SUPPLY_PRICE_MAP[s.sku];
    if (next && s.upsert) {
      s.upsert.price_crc = next.priceCrc;
      s.upsert.cost_crc = next.costCrc;
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log('[OK] catalogManifest.approved.json actualizado con formula oficial de cotizacion.');
  return computedMap;
}

async function applyToDatabase() {
  await sequelize.authenticate();
  let updatedProducts = 0;
  let updatedSupplies = 0;

  const ws = await WorkshopSetting.findByPk(1);
  const rates = ws
    ? {
        machineRateCrcHour: Number(ws.machine_rate_crc_hour || 1800),
        wastePct: Number(ws.default_waste_pct || 10),
        marginPct: Number(ws.default_margin_pct || 35),
        polymerRates: {
          ...DEFAULT_WORKSHOP_RATES.polymerRates,
          ...(ws.polymer_rates_crc || {}),
        },
      }
    : DEFAULT_WORKSHOP_RATES;

  const computedMap = syncManifestJson(rates);

  await sequelize.transaction(async (transaction) => {
    for (const [sku, vals] of Object.entries(computedMap)) {
      const [count] = await Product3D.update(
        {
          base_price_crc: vals.basePriceCrc,
          unit_cost_crc: vals.unitCostCrc,
        },
        { where: { sku }, transaction }
      );
      updatedProducts += count;
    }

    for (const [sku, vals] of Object.entries(SUPPLY_PRICE_MAP)) {
      const [count] = await Supply.update(
        {
          price_crc: vals.priceCrc,
          cost_crc: vals.costCrc,
        },
        { where: { sku }, transaction }
      );
      updatedSupplies += count;
    }

    if (ws && ws.sinpe_phone === '88452190') {
      await ws.update({ sinpe_phone: '00000000' }, { transaction });
      console.log('[OK] WorkshopSetting.sinpe_phone actualizado a 00000000.');
    }
  });

  console.log(
    `[OK] BD actualizada: ${updatedProducts} piezas 3D (quoteFormula) y ${updatedSupplies} insumos.`
  );
  await sequelize.close();
}

async function main() {
  if (process.argv.includes('--db')) {
    await applyToDatabase();
  } else {
    syncManifestJson();
  }
}

main().catch((err) => {
  console.error('Error aplicando precios:', err.message);
  process.exit(1);
});
