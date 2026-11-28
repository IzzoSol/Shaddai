// REFERENCE ONLY (external drop) — SUPERSEDED by backend/lib/api-vault.js (669-line BYOK
// vault, scrypt-derived per-user keys). Do not import. Gaps documented in ../OPUS-REVIEW.md (R2).
const crypto = require('crypto');
const ALGO = 'aes-256-gcm';
const KEY = process.env.CREDENTIALS_VAULT_KEY; // 32 bytes base64

if (!KEY) throw new Error('CREDENTIALS_VAULT_KEY not set');

function encrypt(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, Buffer.from(KEY, 'base64'), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
}

function decrypt(ciphertextB64) {
  const raw = Buffer.from(ciphertextB64, 'base64');
  const iv = raw.slice(0, 12);
  const tag = raw.slice(12, 28);
  const encrypted = raw.slice(28);
  const decipher = crypto.createDecipheriv(ALGO, Buffer.from(KEY, 'base64'), iv);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return out.toString('utf8');
}

module.exports = { encrypt, decrypt };
