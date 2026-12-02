const crypto = require('crypto');
const env = require('../config/env');

function getAesKeyBuffer() {
  if (/^[0-9a-fA-F]{64}$/.test(env.mfaEncryptionKey)) {
    return Buffer.from(env.mfaEncryptionKey, 'hex');
  }
  return crypto.createHash('sha256').update(env.mfaEncryptionKey).digest();
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function randomTokenHex(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function encryptAes256Gcm(plaintext) {
  const key = getAesKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptAes256Gcm(payload) {
  const parts = String(payload).split(':');
  if (parts.length !== 3) {
    throw new Error('Formato cifrado inválido');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getAesKeyBuffer();
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function maskIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') {
    return '0.0.•••.0';
  }
  const cleaned = rawIp.replace(/^::ffff:/, '').trim();
  if (cleaned.includes('.')) {
    const octets = cleaned.split('.');
    if (octets.length === 4) {
      return `${octets[0]}.${octets[1]}.•••.${octets[3]}`;
    }
  }
  if (cleaned.includes(':')) {
    const segments = cleaned.split(':');
    return `${segments.slice(0, 2).join(':')}:••••`;
  }
  return '•••';
}

function generatePkcePair() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  return { verifier, challenge };
}

module.exports = {
  sha256Hex,
  randomTokenHex,
  timingSafeEqualStr,
  encryptAes256Gcm,
  decryptAes256Gcm,
  maskIp,
  generatePkcePair,
};
