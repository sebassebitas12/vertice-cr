const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const {
  sequelize,
  Role,
  User,
  UserRole,
  LegalConsent,
  WorkshopSetting,
  ExchangeRate,
  Product3D,
  Supply,
} = require('../models');

const BCRYPT_ROUNDS = 12;
const DEMO_SEED_PASSWORD =
  process.env.SEED_DEMO_PASSWORD || 'VerticeCR#2026!Demo';

const BASE_ROLES = [
  { code: 'cliente', label: 'Cliente' },
  { code: 'taller', label: 'Operador de Taller' },
  { code: 'admin', label: 'Administrador' },
  { code: 'auditor', label: 'Auditor de Privacidad y Cumplimiento' },
];

const DEMO_USERS = [
  {
    email: 'admin@verticecr.app',
    full_name: 'Sebastián Flores (Admin)',
    roleCode: 'admin',
    phone_cr: '00000000',
  },
  {
    email: 'taller@verticecr.app',
    full_name: 'Carlos Méndez (Taller)',
    roleCode: 'taller',
    phone_cr: '88123456',
  },
  {
    email: 'auditor@verticecr.app',
    full_name: 'Laura Rojas (Auditora)',
    roleCode: 'auditor',
    phone_cr: '87001122',
  },
  {
    email: 'cliente@verticecr.app',
    full_name: 'Andrea Valverde (Cliente)',
    roleCode: 'cliente',
    phone_cr: '86543210',
  },
];

async function seedCatalogIfEmpty() {
  const [productsCount, suppliesCount] = await Promise.all([
    Product3D.count(),
    Supply.count(),
  ]);

  if (productsCount > 0 && suppliesCount > 0) {
    return;
  }

  const seedSqlPath = path.resolve(__dirname, '../../db/seed.sql');
  if (!fs.existsSync(seedSqlPath)) {
    throw new Error('No se encontró backend/db/seed.sql para poblar el catálogo inicial.');
  }

  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(seedSql, { transaction });
  });
  console.log('[OK] Catálogo base (65 piezas 3D + 45 insumos) sembrado desde seed.sql.');
}

async function seedSequelize() {
  try {
    await sequelize.authenticate();

    // 1. Roles base
    const roleMap = new Map();
    for (const item of BASE_ROLES) {
      const [role] = await Role.findOrCreate({
        where: { code: item.code },
        defaults: { label: item.label },
      });
      roleMap.set(item.code, role);
    }

    // 2. Configuración singleton del taller
    await WorkshopSetting.findOrCreate({
      where: { id: 1 },
      defaults: { id: 1 },
    });

    // 3. Tipo de cambio inicial si está vacío
    const rateCount = await ExchangeRate.count();
    if (rateCount === 0) {
      await ExchangeRate.create({
        source: 'HACIENDA_CR',
        buy_rate: 504.5,
        sell_rate: 512.0,
        is_fallback: false,
      });
    }

    // 4. Catálogo inicial si aún no se ha cargado
    await seedCatalogIfEmpty();

    // 5. Usuarios demo con bcrypt (12 rondas) + roles + consentimientos legales
    await sequelize.transaction(async (transaction) => {
      for (const item of DEMO_USERS) {
        let user = await User.findOne({
          where: { email: item.email },
          transaction,
        });

        if (!user) {
          const passwordHash = await bcrypt.hash(DEMO_SEED_PASSWORD, BCRYPT_ROUNDS);
          user = await User.create(
            {
              full_name: item.full_name,
              email: item.email,
              password_hash: passwordHash,
              auth_provider: 'LOCAL',
              email_verified: true,
              is_active: true,
              phone_cr: item.phone_cr,
            },
            { transaction }
          );
        } else if (!user.password_hash || !user.password_hash.startsWith('$2')) {
          const passwordHash = await bcrypt.hash(DEMO_SEED_PASSWORD, BCRYPT_ROUNDS);
          await user.update({ password_hash: passwordHash }, { transaction });
        }

        const role = roleMap.get(item.roleCode);
        if (role) {
          await UserRole.findOrCreate({
            where: { user_id: user.id, role_id: role.id },
            defaults: { user_id: user.id, role_id: role.id },
            transaction,
          });
        }

        for (const docType of ['PRIVACY', 'TERMS']) {
          await LegalConsent.findOrCreate({
            where: { user_id: user.id, doc_type: docType },
            defaults: {
              user_id: user.id,
              doc_type: docType,
              policy_version: '2026.1',
            },
            transaction,
          });
        }
      }
    });

    // 6. Backfill vía Sequelize ORM en supplies (cost_crc) y products_3d (sku, unit_cost_crc, is_featured)
    await sequelize.transaction(async (transaction) => {
      const supplies = await Supply.findAll({ transaction });
      for (const s of supplies) {
        if (Number(s.cost_crc) === 0 && Number(s.price_crc) > 0) {
          await s.update(
            { cost_crc: Math.round(Number(s.price_crc) * 0.62) },
            { transaction }
          );
        }
      }

      const products = await Product3D.findAll({
        order: [
          ['created_at', 'ASC'],
          ['slug', 'ASC'],
        ],
        transaction,
      });

      const usedSkus = new Set(products.map((p) => p.sku).filter(Boolean));
      let nextIndex = 1;
      for (const p of products) {
        const updates = {};
        if (!p.sku) {
          let candidate = `P3D-${String(nextIndex).padStart(3, '0')}`;
          while (usedSkus.has(candidate)) {
            nextIndex += 1;
            candidate = `P3D-${String(nextIndex).padStart(3, '0')}`;
          }
          usedSkus.add(candidate);
          updates.sku = candidate;
          nextIndex += 1;
        }
        if (Number(p.unit_cost_crc) === 0 && Number(p.base_price_crc) > 0) {
          updates.unit_cost_crc = Math.round(Number(p.base_price_crc) * 0.45);
        }
        if (Object.keys(updates).length > 0) {
          await p.update(updates, { transaction });
        }
      }

      const featuredCount = await Product3D.count({
        where: { is_featured: true },
        transaction,
      });
      if (featuredCount === 0) {
        const topThree = await Product3D.findAll({
          where: { is_published: true },
          order: [
            ['created_at', 'ASC'],
            ['slug', 'ASC'],
          ],
          limit: 3,
          transaction,
        });
        for (const p of topThree) {
          await p.update({ is_featured: true }, { transaction });
        }
      }
    });

    console.log('[OK] Seeder Sequelize (roles, usuarios bcrypt, settings y catálogo) ejecutado.');
  } finally {
    await sequelize.close();
  }
}

if (require.main === module) {
  seedSequelize().catch((err) => {
    console.error('Error ejecutando seedSequelize:', err.message);
    process.exit(1);
  });
}

module.exports = { seedSequelize, DEMO_SEED_PASSWORD };
