const fs = require('fs');
const path = require('path');
const { sequelize, Product3D, Supply, WorkshopSetting } = require('../models');

// Tabla de precios ajustada al mercado real de impresión 3D y filamentos en Costa Rica (2026)
// Fuentes referenciales CR: impreso3dcr.com, pritonics/pritonic.com, capris.cr, electrocr.tech, steren.cr, cubeshopcr.com, centroniks.com, mercadolibre.co.cr
const PRODUCT_PRICE_MAP = {
  'P3D-001': { basePriceCrc: 5900, unitCostCrc: 2400 }, // Estuche Beyblade X 3-Slot
  'P3D-002': { basePriceCrc: 3500, unitCostCrc: 1450 }, // Maceta Geométrica Low-Poly
  'P3D-003': { basePriceCrc: 2800, unitCostCrc: 1150 }, // Organizador Modular de Cables x3
  'P3D-004': { basePriceCrc: 4500, unitCostCrc: 1850 }, // Organizador Vertical Herramientas
  'P3D-005': { basePriceCrc: 4900, unitCostCrc: 2050 }, // Soporte de Audífonos Pro
  'P3D-009': { basePriceCrc: 6200, unitCostCrc: 2650 }, // Basurero Portavasos Auto ASA (4.5h ASA)
  'P3D-012': { basePriceCrc: 5900, unitCostCrc: 2450 }, // Base Mano Rock PS5 / Xbox (4.1h PLA+)
  'P3D-018': { basePriceCrc: 4200, unitCostCrc: 1750 }, // Carcasa Abatible Raspberry Pi / IoT (3.3h PETG)
  'P3D-020': { basePriceCrc: 2800, unitCostCrc: 1150 }, // Carcasa Protectora Arduino Uno R3 (2.3h PETG)
  'P3D-021': { basePriceCrc: 3800, unitCostCrc: 1600 }, // Carcasa Raspberry Pi 5 Ventilador (2.6h PETG)
  'P3D-026': { basePriceCrc: 6500, unitCostCrc: 2700 }, // Elevador Ergonómico Laptop (4.4h PETG)
  'P3D-032': { basePriceCrc: 5500, unitCostCrc: 2250 }, // Florero Escultural Espiral 20 cm (4.2h PLA+ modo vaso)
  'P3D-035': { basePriceCrc: 7500, unitCostCrc: 3150 }, // Gavetero Hexagonal The HIVE (5.5h PETG)
  'P3D-036': { basePriceCrc: 3200, unitCostCrc: 1350 }, // Engranaje Mecánico Reforzado ASA (1.8h ASA)
  'P3D-037': { basePriceCrc: 4500, unitCostCrc: 1850 }, // Dispensador Mecánico de Estaño (3.1h PETG)
  'P3D-039': { basePriceCrc: 3600, unitCostCrc: 1500 }, // Soporte Manubrio Luz Bicicleta ASA (2.2h ASA)
  'P3D-040': { basePriceCrc: 5900, unitCostCrc: 2450 }, // Maceta Autorriego Bicolor (4.5h PETG bicolor)
  'P3D-041': { basePriceCrc: 4200, unitCostCrc: 1750 }, // Base Ajustable Nintendo Switch (2.9h PLA+)
  'P3D-048': { basePriceCrc: 3200, unitCostCrc: 1350 }, // Soporte Modular Llaves Allen (2.4h PETG)
  'P3D-052': { basePriceCrc: 2500, unitCostCrc: 1050 }, // Soporte Plegable Celular (1.8h PLA+)
  'P3D-055': { basePriceCrc: 7900, unitCostCrc: 3300 }, // Estación Doble Controles + Audífonos (5.4h PLA+)
  'P3D-058': { basePriceCrc: 4200, unitCostCrc: 1750 }, // Mount Manubrio Cámara Acción ASA (2.6h ASA)
  'P3D-067': { basePriceCrc: 4500, unitCostCrc: 1850 }, // Placa Escritorio PyME Bicolor (2.8h PLA+ bicolor)
  'P3D-070': { basePriceCrc: 3500, unitCostCrc: 1450 }, // Pulpo Articulado Flexi (2.3h PLA+)
  'P3D-071': { basePriceCrc: 7500, unitCostCrc: 3150 }, // Florero Bicromático Texturizado (4.8h PLA+ bicolor)
  'P3D-072': { basePriceCrc: 12500, unitCostCrc: 5500 }, // Lámpara Escritorio Escultural (6.5h PLA+ + kit LED)
  'P3D-073': { basePriceCrc: 3900, unitCostCrc: 1600 }, // Figura Gato Low-Poly Bicolor (2.8h PLA+ bicolor)
  'P3D-074': { basePriceCrc: 4900, unitCostCrc: 2050 }, // Soporte Pared Casco Moto / Bici (3.8h PETG)
  'P3D-075': { basePriceCrc: 4800, unitCostCrc: 2050 }, // Portavasos Rejilla Auto ASA (3.2h ASA)
  'P3D-076': { basePriceCrc: 2800, unitCostCrc: 1150 }, // Soporte Pared Calibrador Vernier (1.9h PETG)
  'P3D-077': { basePriceCrc: 2800, unitCostCrc: 1150 }, // Soporte Pared Control Pro Gaming (1.7h PETG)
  'P3D-078': { basePriceCrc: 1800, unitCostCrc: 750 },  // Cubo Fidget Infinito (1.6h PLA+)
  'P3D-079': { basePriceCrc: 5500, unitCostCrc: 2300 }, // Atril Articulado Planetario (4.1h PETG)
  'P3D-080': { basePriceCrc: 6900, unitCostCrc: 2900 }, // Brazo Articulado Modular Celular/Cámara (4.9h PETG)
  'P3D-081': { basePriceCrc: 2500, unitCostCrc: 1050 }, // Mini Stand Llavero Pack x3 (2.1h PETG pack x3)
  'P3D-082': { basePriceCrc: 2200, unitCostCrc: 900 },  // Carcasa Arduino Nano PETG (1.4h PETG)
  'P3D-083': { basePriceCrc: 2900, unitCostCrc: 1200 }, // Soporte Anti-Sag GPU (1.9h PETG)
  'P3D-084': { basePriceCrc: 2900, unitCostCrc: 1200 }, // Soporte Pared Headset Gamer (1.8h PETG)
  'P3D-085': { basePriceCrc: 2800, unitCostCrc: 1150 }, // Gancho Bajo Escritorio Headset (1.7h PETG)
  'P3D-086': { basePriceCrc: 3200, unitCostCrc: 1350 }, // Mouse Bungee Flexible PC Gamer (2.1h PETG)
  'P3D-087': { basePriceCrc: 2200, unitCostCrc: 900 },  // Peines Organizadores Cables x6 (1.5h PETG pack x6)
  'P3D-088': { basePriceCrc: 4500, unitCostCrc: 1850 }, // Bloque Retro Cartuchos Switch (3.1h PLA+ multicolor)
};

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

function syncManifestJson() {
  const manifestPath = path.resolve(__dirname, 'catalogManifest.approved.json');
  if (!fs.existsSync(manifestPath)) return;
  const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  for (const p of data.products3d || []) {
    const next = PRODUCT_PRICE_MAP[p.sku];
    if (next) {
      p.base_price_crc = next.basePriceCrc;
      p.unit_cost_crc = next.unitCostCrc;
    }
  }
  for (const s of data.supplies || []) {
    const next = SUPPLY_PRICE_MAP[s.sku];
    if (next && s.upsert) {
      s.upsert.price_crc = next.priceCrc;
      s.upsert.cost_crc = next.costCrc;
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  console.log('[OK] catalogManifest.approved.json actualizado con precios reales CR.');
}

async function applyToDatabase() {
  await sequelize.authenticate();
  let updatedProducts = 0;
  let updatedSupplies = 0;

  await sequelize.transaction(async (transaction) => {
    for (const [sku, vals] of Object.entries(PRODUCT_PRICE_MAP)) {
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

    const ws = await WorkshopSetting.findByPk(1, { transaction });
    if (ws && ws.sinpe_phone === '88452190') {
      await ws.update({ sinpe_phone: '00000000' }, { transaction });
      console.log('[OK] WorkshopSetting.sinpe_phone actualizado a 00000000.');
    }
  });

  console.log(
    `[OK] BD actualizada: ${updatedProducts} piezas 3D y ${updatedSupplies} insumos con precios reales CR.`
  );
  await sequelize.close();
}

async function main() {
  syncManifestJson();
  if (process.argv.includes('--db')) {
    await applyToDatabase();
  }
}

main().catch((err) => {
  console.error('Error aplicando precios:', err.message);
  process.exit(1);
});
