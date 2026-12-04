'use strict';
/**
 * security/crypto.js — the ONE crypto module for ShaddaiAI.
 *
 * Crypto-agile by design: every output carries an algorithm/version tag so we
 * can move to stronger primitives without a flag day. Nothing here is
 * hand-rolled — it only composes Node's built-in, audited OpenSSL primitives.
 *
 *   Passwords      Argon2id (RFC 9106) via node:crypto.argon2 (Node >= 24.7),
 *                  falling back to the maintained `argon2` npm package if
 *                  present. OWASP 2025 baseline: m=19 MiB, t=2, p=1.
 *                  Output is a standard PHC string. Legacy bcrypt hashes
 *                  verify and report needsRehash.
 *   Encryption     AES-256-GCM with 96-bit random nonces and AAD binding.
 *   At rest        Envelope encryption: a fresh 256-bit data key (DEK) per
 *                  record, wrapped by a key-encryption key (KEK) from env.
 *                  KEKs carry ids, so rotation = add a new key, re-wrap.
 *   Hashing        SHA-384 by default (SHA-512 / SHA3-512 available).
 *   MAC            HMAC-SHA-384.
 *
 * Post-quantum posture (see docs/security/CRYPTO.md):
 *   - Symmetric crypto (AES-256, SHA-384+) is already PQ-safe at its key sizes.
 *   - TLS: terminate with a stack that negotiates the X25519MLKEM768 hybrid
 *     group (OpenSSL 3.5+, Cloudflare, recent Node). Nothing to change in app
 *     code; capabilities() reports what the runtime supports.
 *   - Key wrapping: the KEK lives in env today. The PQ path is to wrap DEKs
 *     with a hybrid X25519 + ML-KEM-768 KEM (FIPS 203) once a KMS offers it;
 *     the envelope format reserves `kw` (key-wrap alg) for exactly that.
 *   - Signatures: ML-DSA-65 (FIPS 204) helpers below use Node's native
 *     implementation when available, for signing receipts/manifests.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENVELOPE_PREFIX = 'shd.env1.';
const DEFAULT_DIGEST = 'sha384';

/* ── small helpers ─────────────────────────────────────────────────────── */
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ha = crypto.createHash(DEFAULT_DIGEST).update(a).digest();
  const hb = crypto.createHash(DEFAULT_DIGEST).update(b).digest();
  // compare fixed-length digests so length differences leak nothing
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

function digest(data, alg = DEFAULT_DIGEST) {
  return crypto.createHash(alg).update(data).digest('hex');
}

function hmac(key, data, alg = DEFAULT_DIGEST) {
  return crypto.createHmac(alg, key).update(data).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/* ── AES-256-GCM ───────────────────────────────────────────────────────── */
function aeadEncrypt(key, plaintext, aad) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('aeadEncrypt: 32-byte key required');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(Buffer.isBuffer(plaintext) ? plaintext : Buffer.from(String(plaintext), 'utf8')), c.final()]);
  return { iv, ct, tag: c.getAuthTag() };
}

function aeadDecrypt(key, { iv, ct, tag }, aad) {
  if (!Buffer.isBuffer(tag) || tag.length !== 16) throw new Error('aeadDecrypt: 16-byte tag required');
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  if (aad) d.setAAD(Buffer.from(aad));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

/* ── Key-encryption keys (KEKs) from env ───────────────────────────────── */
// DATA_ENCRYPTION_KEYS="k2026b:<base64 32 bytes>,k2026a:<base64 32 bytes>"
// DATA_ENCRYPTION_ACTIVE_KEY_ID=k2026b   (defaults to the first entry)
let _devKeyCache = null;
function _parseKeys() {
  const raw = String(process.env.DATA_ENCRYPTION_KEYS || '').trim();
  const keys = new Map();
  if (raw) {
    for (const part of raw.split(',')) {
      const i = part.indexOf(':');
      if (i < 1) continue;
      const kid = part.slice(0, i).trim();
      const key = Buffer.from(part.slice(i + 1).trim(), 'base64');
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(kid) || key.length !== 32) {
        throw new Error('DATA_ENCRYPTION_KEYS: each entry must be <id>:<base64 of 32 random bytes>');
      }
      keys.set(kid, key);
    }
  }
  return keys;
}

function _devKey() {
  if (_devKeyCache) return _devKeyCache;
  // Off-prod only: a per-checkout key in the gitignored data dir so local data
  // survives restarts. Tests get an in-memory key.
  let key = null;
  if (process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID) {
    const file = path.join(__dirname, '..', '..', 'data', '.dev-encryption-key');
    try { key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64'); } catch (_) { /* create */ }
    if (!key || key.length !== 32) {
      key = crypto.randomBytes(32);
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, key.toString('base64'), { mode: 0o600 }); } catch (_) { /* memory only */ }
    }
  }
  _devKeyCache = { kid: 'dev', key: key || crypto.randomBytes(32) };
  return _devKeyCache;
}

function keyring() {
  const keys = _parseKeys();
  if (keys.size === 0 && process.env.KEY_STORE_SECRET && String(process.env.KEY_STORE_SECRET).length >= 32) {
    // Derive the KEK from KEY_STORE_SECRET with HKDF-SHA-384 (domain-separated).
    // DATA_ENCRYPTION_KEYS, when set, takes precedence and enables rotation.
    const kek = Buffer.from(crypto.hkdfSync('sha384', Buffer.from(String(process.env.KEY_STORE_SECRET), 'utf8'), Buffer.from('shaddai-kek-v1'), Buffer.from('envelope-kek'), 32));
    keys.set('ks1', kek);
    return { keys, activeKid: 'ks1' };
  }
  if (keys.size === 0) {
    if (process.env.NODE_ENV === 'production') {
      const e = new Error('KEY_STORE_SECRET (or DATA_ENCRYPTION_KEYS) is not configured — refusing to store secrets in production');
      e.code = 'NO_KEK';
      throw e;
    }
    const d = _devKey();
    keys.set(d.kid, d.key);
    return { keys, activeKid: d.kid };
  }
  const want = String(process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID || '').trim();
  const activeKid = want && keys.has(want) ? want : keys.keys().next().value;
  return { keys, activeKid };
}

/* ── Envelope encryption ───────────────────────────────────────────────── */
/**
 * envelopeEncrypt(plaintext, context) → opaque string.
 * `context` (e.g. "user-key:<uid>:OPENAI_API_KEY") is bound as AAD, so a
 * ciphertext copied to another user/slot fails to decrypt.
 */
function envelopeEncrypt(plaintext, context = '') {
  const { keys, activeKid } = keyring();
  const kek = keys.get(activeKid);
  const dek = crypto.randomBytes(32);
  const body = aeadEncrypt(dek, plaintext, 'data|' + context);
  const wrapped = aeadEncrypt(kek, dek, 'dek|' + activeKid + '|' + context);
  dek.fill(0);
  const rec = {
    v: 1, alg: 'A256GCM', kw: 'A256GCMKW', kid: activeKid,
    wiv: b64u(wrapped.iv), wdek: b64u(wrapped.ct), wtag: b64u(wrapped.tag),
    iv: b64u(body.iv), ct: b64u(body.ct), tag: b64u(body.tag)
  };
  return ENVELOPE_PREFIX + b64u(JSON.stringify(rec));
}

function _parseEnvelope(str) {
  if (typeof str !== 'string' || !str.startsWith(ENVELOPE_PREFIX)) throw new Error('not an envelope');
  const rec = JSON.parse(unb64u(str.slice(ENVELOPE_PREFIX.length)).toString('utf8'));
  if (rec.v !== 1 || rec.alg !== 'A256GCM' || rec.kw !== 'A256GCMKW') throw new Error('unsupported envelope version');
  return rec;
}

function envelopeDecrypt(str, context = '') {
  const rec = _parseEnvelope(str);
  const { keys } = keyring();
  const kek = keys.get(rec.kid);
  if (!kek) { const e = new Error('unknown key id ' + rec.kid + ' (was it rotated out?)'); e.code = 'UNKNOWN_KID'; throw e; }
  const dek = aeadDecrypt(kek, { iv: unb64u(rec.wiv), ct: unb64u(rec.wdek), tag: unb64u(rec.wtag) }, 'dek|' + rec.kid + '|' + context);
  try {
    return aeadDecrypt(dek, { iv: unb64u(rec.iv), ct: unb64u(rec.ct), tag: unb64u(rec.tag) }, 'data|' + context).toString('utf8');
  } finally { dek.fill(0); }
}

/** Re-wrap an envelope's data key under the active KEK (key rotation). */
function envelopeRewrap(str, context = '') {
  const rec = _parseEnvelope(str);
  const { activeKid } = keyring();
  if (rec.kid === activeKid) return str;
  return envelopeEncrypt(envelopeDecrypt(str, context), context);
}

function envelopeKeyId(str) {
  try { return _parseEnvelope(str).kid; } catch (_) { return null; }
}

function isEnvelope(str) {
  return typeof str === 'string' && str.startsWith(ENVELOPE_PREFIX);
}

/* ── Argon2id password hashing ─────────────────────────────────────────── */
const ARGON2 = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

function _argon2Raw(password, salt, p) {
  return new Promise((resolve, reject) => {
    if (typeof crypto.argon2 === 'function') {
      crypto.argon2('argon2id', { message: Buffer.from(String(password), 'utf8'), nonce: salt, parallelism: p.parallelism, tagLength: p.tagLength, memory: p.memory, passes: p.passes },
        (err, key) => (err ? reject(err) : resolve(Buffer.from(key))));
      return;
    }
    let lib;
    try { lib = require('argon2'); } catch (_) {
      reject(new Error('Argon2id unavailable: run on Node >= 24.7 or install the `argon2` package'));
      return;
    }
    lib.hash(String(password), { type: lib.argon2id, raw: true, salt, memoryCost: p.memory, timeCost: p.passes, parallelism: p.parallelism, hashLength: p.tagLength })
      .then((k) => resolve(Buffer.from(k)), reject);
  });
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 1024) {
    throw new Error('password must be 8-1024 characters');
  }
  const salt = crypto.randomBytes(16);
  const h = await _argon2Raw(password, salt, ARGON2);
  const b = (x) => x.toString('base64').replace(/=+$/, '');
  return `$argon2id$v=19$m=${ARGON2.memory},t=${ARGON2.passes},p=${ARGON2.parallelism}$${b(salt)}$${b(h)}`;
}

/** → { ok, needsRehash } — accepts Argon2id PHC strings and legacy bcrypt. */
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return { ok: false, needsRehash: false };
  const m = stored.match(/^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/);
  if (m) {
    const p = { memory: +m[1], passes: +m[2], parallelism: +m[3] };
    const salt = Buffer.from(m[4], 'base64');
    const expected = Buffer.from(m[5], 'base64');
    const got = await _argon2Raw(password, salt, { ...p, tagLength: expected.length });
    const ok = got.length === expected.length && crypto.timingSafeEqual(got, expected);
    const weaker = p.memory < ARGON2.memory || p.passes < ARGON2.passes;
    return { ok, needsRehash: ok && weaker };
  }
  if (/^\$2[aby]\$/.test(stored)) {
    try {
      const ok = await require('bcryptjs').compare(password, stored);
      return { ok, needsRehash: ok };
    } catch (_) { return { ok: false, needsRehash: false }; }
  }
  return { ok: false, needsRehash: false };
}

/* ── Post-quantum signatures (ML-DSA, FIPS 204) when the runtime has them ─ */
function _supports(type) {
  try { crypto.generateKeyPairSync(type); return true; } catch (_) { return false; }
}
let _caps = null;
function capabilities() {
  if (_caps) return _caps;
  _caps = {
    node: process.versions.node,
    openssl: process.versions.openssl,
    argon2id: typeof crypto.argon2 === 'function',
    aes256gcm: crypto.getCiphers().includes('aes-256-gcm'),
    sha384: crypto.getHashes().includes('sha384'),
    sha3_512: crypto.getHashes().includes('sha3-512'),
    x25519: _supports('x25519'),
    mlKem768: _supports('ml-kem-768'),
    mlDsa65: _supports('ml-dsa-65'),
  };
  _caps.hybridKemReady = _caps.x25519 && _caps.mlKem768;
  return _caps;
}

function generateSigningKeyPair() {
  const type = capabilities().mlDsa65 ? 'ml-dsa-65' : 'ed25519';
  return { type, ...crypto.generateKeyPairSync(type) };
}
function sign(data, privateKey) { return crypto.sign(null, Buffer.from(data), privateKey).toString('base64url'); }
function verifySignature(data, sigB64u, publicKey) {
  try { return crypto.verify(null, Buffer.from(data), publicKey, Buffer.from(sigB64u, 'base64url')); } catch (_) { return false; }
}

module.exports = {
  digest, hmac, randomToken, timingSafeEqualStr,
  aeadEncrypt, aeadDecrypt,
  envelopeEncrypt, envelopeDecrypt, envelopeRewrap, envelopeKeyId, isEnvelope, keyring,
  hashPassword, verifyPassword, ARGON2,
  capabilities, generateSigningKeyPair, sign, verifySignature,
  _resetForTests() { _devKeyCache = null; _caps = null; },
};
