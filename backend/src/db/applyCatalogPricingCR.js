const fs = require('fs');
const path = require('path');
const { sequelize, Product3D, Supply, WorkshopSetting } = require('../models');

// Tabla de precios ajustada al mercado real de impresión 3D y filamentos en Costa Rica (2026)
const PRODUCT_PRICE_MAP = {
  'P3D-001': { basePriceCrc: 9900, unitCostCrc: 4200 },  // Estuche Beyblade X 3-Slot
  'P3D-002': { basePriceCrc: 6500, unitCostCrc: 2800 },  // Maceta Geométrica Low-Poly
  'P3D-003': { basePriceCrc: 4900, unitCostCrc: 2100 },  // Organizador Modular de Cables x3
  'P3D-004': { basePriceCrc: 6900, unitCostCrc: 2900 },  // Organizador Vertical Herramientas
  'P3D-005': { basePriceCrc: 7200, unitCostCrc: 3000 },  // Soporte de Audífonos Pro
  'P3D-009': { basePriceCrc: 9500, unitCostCrc: 4100 },  // Basurero Portavasos Auto ASA
  'P3D-012': { basePriceCrc: 8500, unitCostCrc: 3600 },  // Base Mano Rock PS5 / Xbox
  'P3D-018': { basePriceCrc: 7900, unitCostCrc: 3400 },  // Carcasa Abatible Raspberry Pi / IoT
  'P3D-020': { basePriceCrc: 5500, unitCostCrc: 2300 },  // Carcasa Protectora Arduino Uno R3
  'P3D-021': { basePriceCrc: 7500, unitCostCrc: 3200 },  // Carcasa Raspberry Pi 5 Ventilador
  'P3D-026': { basePriceCrc: 9500, unitCostCrc: 4100 },  // Elevador Ergonómico Laptop
  'P3D-032': { basePriceCrc: 9200, unitCostCrc: 3900 },  // Florero Escultural Espiral 20 cm
  'P3D-035': { basePriceCrc: 10900, unitCostCrc: 4700 }, // Gavetero Hexagonal The HIVE
  'P3D-036': { basePriceCrc: 4900, unitCostCrc: 2100 },  // Engranaje Mecánico Reforzado ASA
  'P3D-037': { basePriceCrc: 6900, unitCostCrc: 2900 },  // Dispensador Mecánico de Estaño
  'P3D-039': { basePriceCrc: 5500, unitCostCrc: 2400 },  // Soporte Manubrio Luz Bicicleta ASA
  'P3D-040': { basePriceCrc: 8900, unitCostCrc: 3800 },  // Maceta Autorriego Bicolor
  'P3D-041': { basePriceCrc: 6500, unitCostCrc: 2800 },  // Base Ajustable Nintendo Switch
  'P3D-048': { basePriceCrc: 5400, unitCostCrc: 2300 },  // Soporte Modular Llaves Allen
  'P3D-052': { basePriceCrc: 4200, unitCostCrc: 1800 },  // Soporte Plegable Celular
  'P3D-055': { basePriceCrc: 11900, unitCostCrc: 5100 }, // Estación Doble Controles + Audífonos
  'P3D-058': { basePriceCrc: 6500, unitCostCrc: 2800 },  // Mount Manubrio Cámara Acción ASA
  'P3D-067': { basePriceCrc: 6900, unitCostCrc: 2900 },  // Placa Escritorio PyME Bicolor
  'P3D-070': { basePriceCrc: 4500, unitCostCrc: 1900 },  // Pulpo Articulado Flexi
  'P3D-071': { basePriceCrc: 9900, unitCostCrc: 4200 },  // Florero Bicromático Texturizado
  'P3D-072': { basePriceCrc: 14500, unitCostCrc: 6200 }, // Lámpara Escritorio Escultural
  'P3D-073': { basePriceCrc: 5800, unitCostCrc: 2500 },  // Figura Gato Low-Poly Bicolor
  'P3D-074': { basePriceCrc: 7900, unitCostCrc: 3400 },  // Soporte Pared Casco Moto / Bici
  'P3D-075': { basePriceCrc: 7200, unitCostCrc: 3100 },  // Portavasos Rejilla Auto ASA
  'P3D-076': { basePriceCrc: 4500, unitCostCrc: 1900 },  // Soporte Pared Calibrador Vernier
  'P3D-077': { basePriceCrc: 4200, unitCostCrc: 1800 },  // Soporte Pared Control Pro Gaming
  'P3D-078': { basePriceCrc: 3800, unitCostCrc: 1600 },  // Cubo Fidget Infinito
  'P3D-079': { basePriceCrc: 8900, unitCostCrc: 3800 },  // Atril Articulado Planetario
  'P3D-080': { basePriceCrc: 10500, unitCostCrc: 4500 }, // Brazo Articulado Modular Celular/Cámara
  'P3D-081': { basePriceCrc: 4800, unitCostCrc: 2000 },  // Mini Stand Llavero Pack x3
  'P3D-082': { basePriceCrc: 3900, unitCostCrc: 1650 },  // Carcasa Arduino Nano PETG
  'P3D-083': { basePriceCrc: 4500, unitCostCrc: 1900 },  // Soporte Anti-Sag GPU
  'P3D-084': { basePriceCrc: 4500, unitCostCrc: 1900 },  // Soporte Pared Headset Gamer
  'P3D-085': { basePriceCrc: 4200, unitCostCrc: 1800 },  // Gancho Bajo Escritorio Headset
  'P3D-086': { basePriceCrc: 4900, unitCostCrc: 2100 },  // Mouse Bungee Flexible PC Gamer
  'P3D-087': { basePriceCrc: 3900, unitCostCrc: 1650 },  // Peines Organizadores Cables x6
  'P3D-088': { basePriceCrc: 6500, unitCostCrc: 2800 },  // Bloque Retro Cartuchos Switch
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
  'FIL-ASA-BLK-1KG': { priceCrc: 15900, costCrc: 9900 },
  'FIL-ASA-WHT-1KG': { priceCrc: 15900, costCrc: 9900 },
  'FIL-ASA-GRY-1KG': { priceCrc: 16200, costCrc: 10100 },
  'FIL-TPU-BLK-500G': { priceCrc: 10500, costCrc: 6500 },
  'FIL-TPU-BLU-500G': { priceCrc: 10500, costCrc: 6500 },
  'FIL-TPU-CLR-500G': { priceCrc: 10500, costCrc: 6500 },
  'REP-HOTEND-MK8': { priceCrc: 6900, costCrc: 3800 },
  'REP-CORREA-GT2': { priceCrc: 4500, costCrc: 2500 },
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
