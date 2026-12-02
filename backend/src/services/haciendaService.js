const { ExchangeRate } = require('../models');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { AppError } = require('../utils/errors');

const HACIENDA_TC_URL = 'https://api.hacienda.go.cr/indicadores/tc/dolar';
const HACIENDA_FE_URL = 'https://api.hacienda.go.cr/fe/ae';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function getExchangeRate({ forceRefresh = false } = {}) {
  const latest = await ExchangeRate.findOne({
    order: [
      ['fetched_at', 'DESC'],
      ['id', 'DESC'],
    ],
  });

  if (
    !forceRefresh &&
    latest &&
    !latest.is_fallback &&
    Date.now() - new Date(latest.fetched_at).getTime() < CACHE_TTL_MS
  ) {
    return {
      source: latest.source,
      buyRate: Number(latest.buy_rate),
      sellRate: Number(latest.sell_rate),
      fetchedAt: latest.fetched_at,
      isFallback: false,
    };
  }

  try {
    const res = await safeExternalFetch(HACIENDA_TC_URL, {}, 6000);
    if (!res.ok) {
      throw new Error(`Hacienda HTTP ${res.status}`);
    }
    const data = await res.json();
    const buyVal = Number(data?.compra?.valor ?? data?.compra);
    const sellVal = Number(data?.venta?.valor ?? data?.venta);

    if (!Number.isFinite(buyVal) || !Number.isFinite(sellVal) || buyVal <= 0 || sellVal <= 0) {
      throw new Error('Respuesta de tipo de cambio inválida');
    }

    const saved = await ExchangeRate.create({
      source: 'HACIENDA_CR',
      buy_rate: buyVal,
      sell_rate: sellVal,
      fetched_at: new Date(),
      is_fallback: false,
    });

    return {
      source: saved.source,
      buyRate: Number(saved.buy_rate),
      sellRate: Number(saved.sell_rate),
      fetchedAt: saved.fetched_at,
      isFallback: false,
    };
  } catch {
    if (latest) {
      return {
        source: latest.source,
        buyRate: Number(latest.buy_rate),
        sellRate: Number(latest.sell_rate),
        fetchedAt: latest.fetched_at,
        isFallback: true,
      };
    }

    const fallback = await ExchangeRate.create({
      source: 'HACIENDA_CR',
      buy_rate: 504.5,
      sell_rate: 512.0,
      fetched_at: new Date(),
      is_fallback: true,
    });

    return {
      source: fallback.source,
      buyRate: Number(fallback.buy_rate),
      sellRate: Number(fallback.sell_rate),
      fetchedAt: fallback.fetched_at,
      isFallback: true,
    };
  }
}

async function lookupTaxpayer(rawCedula) {
  const clean = String(rawCedula || '').replace(/\D+/g, '');
  if (clean.length < 9 || clean.length > 12) {
    throw new AppError(
      'Cédula física o jurídica inválida (9 a 12 dígitos)',
      400,
      'INVALID_TAX_ID'
    );
  }

  const url = `${HACIENDA_FE_URL}?identificacion=${encodeURIComponent(clean)}`;
  const res = await safeExternalFetch(url, {}, 7000);

  if (res.status === 404) {
    return {
      found: false,
      taxId: clean,
      name: null,
      regime: null,
      activities: [],
    };
  }

  if (!res.ok) {
    throw new AppError(
      'El servicio de contribuyentes de Hacienda CR no respondió',
      502,
      'HACIENDA_UNAVAILABLE'
    );
  }

  const data = await res.json();
  return {
    found: true,
    taxId: clean,
    name: data.nombre || null,
    taxpayerType: data.tipoIdentificacion || null,
    regime: data.regimen?.descripcion || null,
    situation: data.situacion?.estado || null,
    activities: Array.isArray(data.actividades)
      ? data.actividades.map((a) => ({
          code: a.codigo,
          description: a.descripcion,
          state: a.estado,
        }))
      : [],
  };
}

module.exports = {
  HACIENDA_TC_URL,
  HACIENDA_FE_URL,
  getExchangeRate,
  lookupTaxpayer,
};
