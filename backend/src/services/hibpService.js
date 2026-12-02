const crypto = require('crypto');
const { safeExternalFetch } = require('../utils/ssrfGuard');
const { AppError } = require('../utils/errors');

async function checkPasswordPwned(password) {
  const sha1 = crypto
    .createHash('sha1')
    .update(String(password || ''), 'utf8')
    .digest('hex')
    .toUpperCase();

  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);

  try {
    const res = await safeExternalFetch(
      `https://api.pwnedpasswords.com/range/${prefix}`,
      {
        headers: {
          'Add-Padding': 'true',
          'User-Agent': 'VerticeCR-SecurityCheck/1.0',
        },
      },
      4000
    );

    if (!res.ok) {
      return { compromised: false, occurrences: 0, skipped: true };
    }

    const body = await res.text();
    const lines = body.split(/\r?\n/);

    for (const line of lines) {
      const [hashSuffix, countStr] = line.split(':');
      if (hashSuffix && hashSuffix.trim().toUpperCase() === suffix) {
        const occurrences = Number.parseInt(countStr, 10) || 0;
        if (occurrences > 0) {
          return { compromised: true, occurrences, skipped: false };
        }
      }
    }

    return { compromised: false, occurrences: 0, skipped: false };
  } catch {
    // Fail-open seguro si la API externa está caída o sin red
    return { compromised: false, occurrences: 0, skipped: true };
  }
}

async function assertPasswordNotCompromised(password) {
  const result = await checkPasswordPwned(password);
  if (result.compromised) {
    throw new AppError(
      'Esta contraseña apareció en filtraciones públicas conocidas. Elegí una contraseña distinta.',
      400,
      'COMPROMISED_PASSWORD'
    );
  }
}

module.exports = {
  checkPasswordPwned,
  assertPasswordNotCompromised,
};
