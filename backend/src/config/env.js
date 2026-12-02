const path = require('path');
const dotenv = require('dotenv');

const envPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: envPath });

const nodeEnv = process.env.NODE_ENV || 'development';
const port = Number.parseInt(process.env.PORT || '4000', 10);
const databaseUrl = process.env.DATABASE_URL || '';

if (!databaseUrl) {
  throw new Error(
    'Falta DATABASE_URL en backend/.env. Copiá backend/.env.example a backend/.env y configurá la conexión a Supabase.'
  );
}

const frontendOrigins = (process.env.FRONTEND_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = {
  nodeEnv,
  port,
  databaseUrl,
  frontendOrigins,
  supabaseUrl: process.env.SUPABASE_URL || '',
  dbLogging: process.env.DB_LOGGING === 'true',
};
