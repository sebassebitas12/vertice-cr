'use strict';

const dns = require('dns').promises;
const { AppError } = require('./errors');

const MX_TIMEOUT_MS = 2500;

async function hasValidMxRecord(domain) {
  const lookup = dns.resolveMx(domain).then((records) => Array.isArray(records) && records.length > 0);
  const timeout = new Promise((resolve) => setTimeout(() => resolve(true), MX_TIMEOUT_MS));
  return Promise.race([lookup, timeout]);
}

async function assertEmailDomainHasMx(email) {
  if (process.env.NODE_ENV === 'test') return;

  const domain = String(email || '').trim().toLowerCase().split('@')[1];
  if (!domain || !domain.includes('.')) {
    throw new AppError(
      'Ingresá un correo electrónico válido.',
      400,
      'INVALID_EMAIL_DOMAIN'
    );
  }

  try {
    const valid = await hasValidMxRecord(domain);
    if (!valid) {
      throw new AppError(
        'El dominio de ese correo no existe o no puede recibir correos. Revisá que esté bien escrito.',
        400,
        'INVALID_EMAIL_DOMAIN'
      );
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err && ['ENOTFOUND', 'ENODATA', 'ESERVFAIL', 'EREFUSED'].includes(err.code)) {
      throw new AppError(
        'El dominio de ese correo no existe o no puede recibir correos. Revisá que esté bien escrito.',
        400,
        'INVALID_EMAIL_DOMAIN'
      );
    }
    // Fail-open solo si hay error temporal de red local
  }
}

module.exports = { assertEmailDomainHasMx };
