const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');

const envPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: envPath });

const nodeEnv = process.env.NODE_ENV || 'development';
const isTest = nodeEnv === 'test';
const port = Number.parseInt(process.env.PORT || '4000', 10);
const databaseUrl = process.env.DATABASE_URL || '';
const jwtAccessSecret = process.env.JWT_ACCESS_SECRET || '';
const jwtRefreshSecret = process.env.JWT_REFRESH_SECRET || '';
const mfaEncryptionKey = process.env.MFA_ENCRYPTION_KEY || '';

if (!databaseUrl) {
  throw new Error(
    'Falta DATABASE_URL en backend/.env. Copiá backend/.env.example a backend/.env y configurá la conexión a Supabase.'
  );
}

if (!jwtAccessSecret || !jwtRefreshSecret || !mfaEncryptionKey) {
  throw new Error(
    'Faltan secretos de seguridad (JWT_ACCESS_SECRET, JWT_REFRESH_SECRET o MFA_ENCRYPTION_KEY) en backend/.env.'
  );
}

const csrfSecret =
  process.env.CSRF_SECRET ||
  crypto
    .createHmac('sha256', jwtRefreshSecret)
    .update('vertice-cr-csrf')
    .digest('hex');

const rawOrigins = [
  process.env.FRONTEND_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173',
  process.env.FRONTEND_ORIGIN || '',
  process.env.CORS_ORIGIN || '',
  process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : '',
]
  .join(',')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const frontendOrigins = [...new Set(rawOrigins)];

if (nodeEnv === 'development') {
  for (const devOrigin of [
    'http://localhost:4000',
    'http://127.0.0.1:4000',
    'http://localhost:5174',
    'http://127.0.0.1:5174',
  ]) {
    if (!frontendOrigins.includes(devOrigin)) {
      frontendOrigins.push(devOrigin);
    }
  }
}

const cookieSecure =
  process.env.COOKIE_SECURE === 'true'
    ? true
    : process.env.COOKIE_SECURE === 'false'
      ? false
      : nodeEnv === 'production';

module.exports = {
  publicLegal: {
    name: process.env.PUBLIC_LEGAL_NAME?.trim(),
    identification: process.env.PUBLIC_LEGAL_ID?.trim(),
    address: process.env.PUBLIC_LEGAL_ADDRESS?.trim(),
    email: process.env.PUBLIC_LEGAL_EMAIL?.trim(),
    phone: process.env.PUBLIC_LEGAL_PHONE?.trim(),
    pickupTime: process.env.PUBLIC_LEGAL_PICKUP_TIME?.trim(),
    shippingTime: process.env.PUBLIC_LEGAL_SHIPPING_TIME?.trim(),
    responseTime: process.env.PUBLIC_LEGAL_RESPONSE_TIME?.trim(),
  },
  nodeEnv,
  isTest,
  port,
  databaseUrl,
  frontendOrigins,
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY || '',
  supabasePrivateBucket: process.env.SUPABASE_PRIVATE_BUCKET || 'vertice-private',
  paypalClientId: process.env.PAYPAL_CLIENT_ID || '',
  paypalClientSecret: process.env.PAYPAL_CLIENT_SECRET || '',
  paypalBaseUrl:
    process.env.PAYPAL_BASE_URL || 'https://api-m.sandbox.paypal.com',
  dbLogging: process.env.DB_LOGGING === 'true',
  jwtAccessSecret,
  jwtRefreshSecret,
  mfaEncryptionKey,
  csrfSecret,
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ||
    'http://localhost:4000/api/v1/auth/google/callback',
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekModel: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  campaignImageModel: (process.env.CAMPAIGN_IMAGE_MODEL || '').trim(),
  campaignImageWorkerUrl: (process.env.CAMPAIGN_IMAGE_WORKER_URL || '').trim().replace(/\/+$/, ''),
  campaignImageWorkerToken: process.env.CAMPAIGN_IMAGE_WORKER_TOKEN || '',
  campaignImageInputTileUsd: Number(process.env.CAMPAIGN_IMAGE_INPUT_TILE_USD || 0),
  campaignImageOutputTileUsd: Number(process.env.CAMPAIGN_IMAGE_OUTPUT_TILE_USD || 0),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  huggingFaceToken: process.env.HUGGINGFACE_TOKEN || '',
  tripo3dApiKey: (process.env.TRIPO3D_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite',
  myMiniFactoryApiKey: process.env.MYMINIFACTORY_API_KEY || '',
  aiAdvisorMonthlyBudgetUsd: Number(
    process.env.AI_ADVISOR_MONTHLY_BUDGET_USD || 15
  ),
  n8nBaseUrl: (process.env.N8N_BASE_URL || '').trim().replace(/\/+$/, ''),
  n8nWebhookSecret:
    (process.env.N8N_WEBHOOK_SECRET || '').trim() ||
    crypto
      .createHmac('sha256', jwtRefreshSecret)
      .update('vertice-cr-n8n-webhook')
      .digest('hex'),
  n8nWf01Url: (process.env.N8N_WF01_URL || '').trim(),
  n8nWf02Url: (process.env.N8N_WF02_URL || '').trim(),
  n8nWf03Url: (process.env.N8N_WF03_URL || '').trim(),
  cookieSecure,
};
