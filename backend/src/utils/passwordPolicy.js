'use strict';

// Política de contraseñas alineada a NIST SP 800-63B rev.4 y OWASP ASVS V2:
// longitud > reglas de composición, sin caracteres obligatorios, se permite pegar y cualquier Unicode,
// bloqueo de contraseñas comunes/contextuales, y verificación contra filtraciones (hibpService).
const MIN_LEN_NO_MFA = 8;
const MIN_LEN_WITH_MFA = 8;
const MAX_BYTES = 72; // límite real de bcrypt: más allá se trunca en silencio

const COMMON = [
  'password', 'contrasena', 'contraseña', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'iloveyou',
  'letmein', 'welcome', 'admin', 'administrator', 'changeme', 'abc123', 'monkey', 'dragon',
  'football', 'futbol', 'saprissa', 'heredia', 'alajuela', 'costarica', 'puravida', 'pura vida',
  'vertice', 'verticecr', 'impresion3d', 'taller', 'sebastian', '123456789', '1234567890',
  '0987654321', 'qazwsx', '1q2w3e4r', 'passw0rd', 'p@ssw0rd', 'teamo', 'tequiero',
];

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function isRepetitiveOrSequential(pw) {
  const n = normalize(pw);
  if (n.length < 6) return false;
  if (/^(.)\1+$/.test(n)) return true;
  // Patrón corto repetido (abcabcabc, 121212...)
  for (let size = 1; size <= 4; size += 1) {
    const unit = n.slice(0, size);
    if (unit.repeat(Math.ceil(n.length / size)).slice(0, n.length) === n) return true;
  }
  const seqs = '0123456789012345678901234567890 abcdefghijklmnopqrstuvwxyz qwertyuiopasdfghjklzxcvbnm'.split(' ');
  const ratio = (s) => {
    let covered = 0;
    for (let i = 0; i <= n.length - 4; i += 1) {
      const chunk = n.slice(i, i + 4);
      if (s.includes(chunk) || s.split('').reverse().join('').includes(chunk)) covered += 1;
    }
    return covered / Math.max(1, n.length - 3);
  };
  return seqs.some((s) => ratio(s) > 0.7);
}

/**
 * Devuelve la lista de problemas (vacía si pasa). `context` = { email, fullName }
 */
function evaluatePassword(password, { email = '', fullName = '', mfa = false } = {}) {
  const issues = [];
  const pw = typeof password === 'string' ? password : '';
  const minLen = mfa ? MIN_LEN_WITH_MFA : MIN_LEN_NO_MFA;

  if (pw.length < minLen) {
    issues.push({
      code: 'TOO_SHORT',
      message: `Usá al menos ${minLen} caracteres.`,
    });
  }
  if (Buffer.byteLength(pw, 'utf8') > MAX_BYTES) {
    issues.push({
      code: 'TOO_LONG',
      message: `Máximo ${MAX_BYTES} bytes (unos 70 caracteres normales).`,
    });
  }

  if (!/[A-ZÁÉÍÓÚÑ]/.test(pw)) issues.push({ code: 'NO_UPPER', message: 'Agregá al menos una letra mayúscula.' });
  if (!/[a-záéíóúñ]/.test(pw)) issues.push({ code: 'NO_LOWER', message: 'Agregá al menos una letra minúscula.' });
  if (!/[0-9]/.test(pw)) issues.push({ code: 'NO_DIGIT', message: 'Agregá al menos un número.' });
  if (!/[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ\s]/.test(pw)) issues.push({ code: 'NO_SYMBOL', message: 'Agregá al menos un símbolo (por ejemplo ! @ # $ %).' });

  const n = normalize(pw);
  const emailLocal = normalize(String(email).split('@')[0]);
  if (emailLocal.length >= 4 && n.includes(emailLocal)) {
    issues.push({ code: 'CONTAINS_EMAIL', message: 'No uses tu correo dentro de la contraseña.' });
  }
  const nameTokens = String(fullName)
    .split(/\s+/)
    .map(normalize)
    .filter((t) => t.length >= 4);
  if (nameTokens.some((t) => n.includes(t))) {
    issues.push({ code: 'CONTAINS_NAME', message: 'No uses tu nombre dentro de la contraseña.' });
  }
  if (COMMON.some((c) => n === normalize(c) || (normalize(c).length >= 6 && n.includes(normalize(c))))) {
    issues.push({ code: 'COMMON', message: 'Es una contraseña muy común o relacionada con la tienda.' });
  }
  if (isRepetitiveOrSequential(pw)) {
    issues.push({ code: 'PATTERN', message: 'Evitá repeticiones o secuencias como 123456 o abcabc.' });
  }
  if (pw.length > 0 && pw.trim().length === 0) {
    issues.push({ code: 'BLANK', message: 'No puede ser solo espacios.' });
  }
  return issues;
}

module.exports = { evaluatePassword, MIN_LEN_NO_MFA, MIN_LEN_WITH_MFA, MAX_BYTES };

