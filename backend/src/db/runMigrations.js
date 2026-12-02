const fs = require('fs');
const path = require('path');
const { sequelize } = require('../config/database');

async function ensureMigrationsTable() {
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function getAppliedMigrations() {
  const [rows] = await sequelize.query(
    'SELECT filename FROM public.schema_migrations ORDER BY applied_at ASC;'
  );
  return new Set(rows.map((r) => r.filename));
}

async function applySqlFile(migrationName, filePath, appliedSet) {
  if (appliedSet.has(migrationName)) {
    console.log(`[SKIP] ${migrationName} ya aplicada.`);
    return;
  }

  const sql = fs.readFileSync(filePath, 'utf8');
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(sql, { transaction });
    await sequelize.query(
      'INSERT INTO public.schema_migrations (filename) VALUES (:filename) ON CONFLICT (filename) DO NOTHING;',
      { replacements: { filename: migrationName }, transaction }
    );
  });

  console.log(`[OK] Migración aplicada: ${migrationName}`);
}

async function runMigrations() {
  try {
    await sequelize.authenticate();
    await ensureMigrationsTable();
    const appliedSet = await getAppliedMigrations();

    const coreSchemaPath = path.resolve(__dirname, '../../db/schema.sql');
    await applySqlFile('001_vertice_cr_core_schema.sql', coreSchemaPath, appliedSet);

    const migrationsDir = path.resolve(__dirname, '../../db/migrations');
    if (fs.existsSync(migrationsDir)) {
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();

      for (const file of files) {
        await applySqlFile(file, path.join(migrationsDir, file), appliedSet);
      }
    }

    console.log('Migraciones completadas correctamente.');
  } finally {
    await sequelize.close();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error('Error ejecutando migraciones:', err.message);
    process.exit(1);
  });
}

module.exports = { runMigrations };
