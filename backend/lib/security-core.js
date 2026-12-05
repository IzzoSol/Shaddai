'use strict';
/**
 * security-core.js — PIKADON security primitives (local implementation).
 *
 * Implements the hash guidance in
 * ~/workspace/repos/shaddai-mcp/knowledge/pikadon-hash-security.md:
 * SHA-256 for integrity, HMAC-SHA-256 for authenticity, salted
 * commitments for low-entropy values, hash-chained receipts, and
 * replay protection for signed API requests.
 *
 * No secret values live in this file. Callers pass keys in; keys are
 * never logged, returned, or persisted here. A hash proves a record
 * matches itself; authenticity needs the HMAC/signature checks below.
 */
const crypto = require('crypto');

const GENESIS_HASH = crypto.createHash('sha256')
  .update('shaddai:receipt-chain:genesis:v1')
  .digest('hex');

const SECRET_KEY_RE = /password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?token|credential|jwt|bearer|client[_-]?secret|private[_-]?key|mnemonic|seed[_-]?phrase/i;

function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('non-finite numbers cannot be canonicalised');
    return JSON.stringify(value);
  }
  if (t === 'string' || t === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (t === 'object') {
    const keys = Object.keys(value).sort();
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
  }
  throw new TypeError('value cannot be canonicalised: ' + t);
}

function toBytes(data) {
  if (Buffer.isBuffer(data)) return data;
  if (typeof data === 'string') return Buffer.from(data, 'utf8');
  return Buffer.from(stableStringify(data), 'utf8');
}

function encodeFields(domain, fields) {
  const parts = [String(domain || 'shaddai:record:v1')];
  for (const [name, value] of fields) {
    const n = String(name);
    const v = typeof value === 'string' ? value : stableStringify(value);
    parts.push(Buffer.byteLength(n) + ':' + n + '=' + Buffer.byteLength(v) + ':' + v + ';');
  }
  return Buffer.from(parts.join('\0'), 'utf8');
}

function canonicalBytes(domain, value) {
  return Buffer.concat([Buffer.from(String(domain || 'shaddai:record:v1') + '\0', 'utf8'), toBytes(value)]);
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(toBytes(data)).digest('hex');
}

function hashRecord(domain, record, fieldOrder) {
  if (Array.isArray(fieldOrder) && fieldOrder.length) {
    return sha256Hex(encodeFields(domain, fieldOrder.map((f) => [f, record ? record[f] : undefined])));
  }
  return sha256Hex(canonicalBytes(domain, record));
}

function secretBytes(secret) {
  if (Buffer.isBuffer(secret)) {
    if (secret.length < 32) throw new TypeError('signing secret must be at least 32 bytes');
    return secret;
  }
  if (typeof secret === 'string' && Buffer.byteLength(secret) >= 32) return Buffer.from(secret, 'utf8');
  throw new TypeError('signing secret must be at least 32 bytes');
}

function hmacSha256Hex(secret, data) {
  return crypto.createHmac('sha256', secretBytes(secret)).update(toBytes(data)).digest('hex');
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function findSecretFields(value, basePath = '', out = []) {
  if (!value || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => findSecretFields(v, basePath + '[' + i + ']', out));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    const p = basePath ? basePath + '.' + k : k;
    if (SECRET_KEY_RE.test(k)) out.push(p);
    else findSecretFields(v, p, out);
  }
  return out;
}

function redactSecrets(value) {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SECRET_KEY_RE.test(k) ? '[redacted]' : redactSecrets(v);
  }
  return out;
}

/* ---------------- signed API requests + replay protection ---------------- */

function createNonceStore({ ttlMs = 10 * 60 * 1000 } = {}) {
  const seen = new Map();
  function prune(now = Date.now()) {
    for (const [k, exp] of seen) if (exp <= now) seen.delete(k);
  }
  return {
    checkAndAdd(key, now = Date.now()) {
      prune(now);
      const k = String(key || '');
      if (!k) return false;
      if (seen.has(k)) return false;
      seen.set(k, now + ttlMs);
      return true;
    },
    has(key, now = Date.now()) {
      prune(now);
      return seen.has(String(key || ''));
    },
    prune,
    size() { return seen.size; },
  };
}

function requestCanonical({ keyId = 'default', method, path, timestamp, nonce, body }) {
  const bodyHash = sha256Hex(body == null ? '' : body);
  return encodeFields('shaddai:api-sign:v1', [
    ['keyId', String(keyId || 'default')],
    ['method', String(method || '').toUpperCase()],
    ['path', String(path || '')],
    ['timestamp', String(timestamp)],
    ['nonce', String(nonce || '')],
    ['bodyHash', bodyHash],
  ]);
}

function signRequest({ secret, keyId = 'default', method, path, timestamp = Date.now(), nonce, body } = {}) {
  const n = nonce || crypto.randomBytes(16).toString('hex');
  const canonical = requestCanonical({ keyId, method, path, timestamp, nonce: n, body });
  return {
    keyId: String(keyId || 'default'),
    timestamp: Number(timestamp),
    nonce: n,
    bodyHash: sha256Hex(body == null ? '' : body),
    signature: hmacSha256Hex(secret, canonical),
  };
}

function verifySignedRequest({ secret, keyId = 'default', method, path, timestamp, nonce, body, signature, now = Date.now(), maxSkewMs = 5 * 60 * 1000, nonceStore } = {}) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, code: 'BAD_TIMESTAMP' };
  if (Math.abs(now - ts) > maxSkewMs) return { ok: false, code: 'STALE_TIMESTAMP' };
  if (typeof nonce !== 'string' || nonce.length < 16) return { ok: false, code: 'BAD_NONCE' };
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return { ok: false, code: 'BAD_SIGNATURE' };
  let expected;
  try {
    expected = hmacSha256Hex(secret, requestCanonical({ keyId, method, path, timestamp: ts, nonce, body }));
  } catch (_) {
    return { ok: false, code: 'SIGNING_NOT_CONFIGURED' };
  }
  if (!timingSafeEqualHex(signature, expected)) return { ok: false, code: 'BAD_SIGNATURE' };
  if (nonceStore) {
    const replayKey = String(keyId || 'default') + ':' + nonce;
    if (!nonceStore.checkAndAdd(replayKey, now)) return { ok: false, code: 'REPLAYED_NONCE' };
  }
  return { ok: true, code: 'OK' };
}

/**
 * Express middleware for sensitive routes. Enforcement is opt-in so local
 * development keeps working; when enforced, a missing secret fails closed.
 * Secret source: options.secret or process.env[secretEnv]. The secret value
 * is never logged or returned.
 */
function requireSignedRequest(options = {}) {
  const nonceStore = options.nonceStore || createNonceStore();
  const enforceEnv = options.enforceEnv || 'SHADDAI_REQUIRE_REQUEST_SIGNING';
  const secretEnv = options.secretEnv || 'SHADDAI_REQUEST_SIGNING_SECRET';
  return (req, res, next) => {
    const enforced = options.enforce === true || process.env[enforceEnv] === '1';
    if (!enforced) return next();
    const secret = options.secret || process.env[secretEnv];
    if (!secret) return res.status(503).json({ ok: false, error: 'request signing not configured', code: 'SIGNING_NOT_CONFIGURED' });
    const path = req.originalUrl ? String(req.originalUrl).split('?')[0] : (req.path || req.url || '');
    const body = req.rawBody != null ? req.rawBody : req.body;
    const verdict = verifySignedRequest({
      secret,
      keyId: req.headers['x-shaddai-key-id'] || 'default',
      method: req.method,
      path,
      timestamp: req.headers['x-shaddai-timestamp'],
      nonce: req.headers['x-shaddai-nonce'],
      body,
      signature: req.headers['x-shaddai-signature'],
      maxSkewMs: options.maxSkewMs,
      nonceStore,
    });
    if (!verdict.ok) return res.status(401).json({ ok: false, error: 'signed request required', code: verdict.code });
    req.signedRequestVerified = true;
    return next();
  };
}

/* ---------------- commitments + sealed records ---------------- */

function commitValue(value, { salt, saltBytes = 32, domain = 'shaddai:commitment:v1' } = {}) {
  const s = salt || crypto.randomBytes(Math.max(16, saltBytes)).toString('hex');
  if (typeof s !== 'string' || s.length < 32) throw new TypeError('commitment salt must be at least 128 bits');
  const commitment = sha256Hex(encodeFields(domain, [['salt', s], ['value', stableStringify(value)]]));
  return { commitment, salt: s };
}

function verifyCommitment(value, salt, commitment, { domain = 'shaddai:commitment:v1' } = {}) {
  try {
    const expected = commitValue(value, { salt, domain }).commitment;
    return timingSafeEqualHex(String(commitment || ''), expected);
  } catch (_) {
    return false;
  }
}

function sealRecord(domain, record, { secret } = {}) {
  const clean = redactSecrets(record || {});
  const hash = hashRecord(domain, clean);
  const integrity = { alg: 'sha256', hash };
  if (secret) integrity.auth = hmacSha256Hex(secret, encodeFields(domain + ':auth', [['hash', hash]]));
  return { ...clean, integrity };
}

function verifySealedRecord(domain, sealed, { secret } = {}) {
  if (!sealed || typeof sealed !== 'object' || !sealed.integrity) return { ok: false, code: 'NO_INTEGRITY' };
  const { integrity, ...record } = sealed;
  const expected = hashRecord(domain, record);
  if (!timingSafeEqualHex(String(integrity.hash || ''), expected)) return { ok: false, code: 'HASH_MISMATCH' };
  if (secret) {
    let auth;
    try { auth = hmacSha256Hex(secret, encodeFields(domain + ':auth', [['hash', expected]])); }
    catch (_) { return { ok: false, code: 'SIGNING_NOT_CONFIGURED' }; }
    if (!timingSafeEqualHex(String(integrity.auth || ''), auth)) return { ok: false, code: 'AUTH_MISMATCH' };
  }
  return { ok: true, code: 'OK' };
}

/* ---------------- hash-chained receipts ---------------- */

function receiptData(receipt) {
  const { seq, prevHash, hash, auth, ...data } = receipt || {};
  return data;
}

function receiptHash(domain, seq, prevHash, data) {
  return sha256Hex(encodeFields(domain, [
    ['seq', String(seq)],
    ['prevHash', String(prevHash || GENESIS_HASH)],
    ['data', stableStringify(data || {})],
  ]));
}

function chainReceipt(record, receipts = [], { secret, domain = 'shaddai:paybox:receipt:v1' } = {}) {
  const list = Array.isArray(receipts) ? receipts : [];
  const last = list.length ? list[list.length - 1] : null;
  const seq = last && Number.isInteger(last.seq) ? last.seq + 1 : list.length + 1;
  const prevHash = last && typeof last.hash === 'string' ? last.hash : GENESIS_HASH;
  const data = redactSecrets(record || {});
  const hash = receiptHash(domain, seq, prevHash, data);
  const sealed = { ...data, seq, prevHash, hash };
  if (secret) sealed.auth = hmacSha256Hex(secret, encodeFields(domain + ':auth', [['hash', hash]]));
  return sealed;
}

function verifyReceiptChain(receipts, { secret, domain = 'shaddai:paybox:receipt:v1', allowPartial = false } = {}) {
  const errors = [];
  if (!Array.isArray(receipts)) return { ok: false, errors: [{ index: -1, code: 'NOT_AN_ARRAY' }] };
  let prevHash = GENESIS_HASH;
  let prevSeq = 0;
  receipts.forEach((receipt, index) => {
    if (!receipt || typeof receipt !== 'object') { errors.push({ index, code: 'BAD_RECEIPT' }); return; }
    const seq = receipt.seq;
    if (!Number.isInteger(seq) || seq < 1) { errors.push({ index, code: 'BAD_SEQ' }); return; }
    if (index === 0) {
      if (!allowPartial && seq !== 1) errors.push({ index, code: 'BAD_FIRST_SEQ' });
      if (!allowPartial && receipt.prevHash !== GENESIS_HASH) errors.push({ index, code: 'BAD_GENESIS' });
      prevHash = receipt.prevHash;
      prevSeq = seq - 1;
    }
    if (seq !== prevSeq + 1) errors.push({ index, code: 'SEQ_GAP' });
    if (index > 0 && receipt.prevHash !== prevHash) errors.push({ index, code: 'PREV_HASH_MISMATCH' });
    const expected = receiptHash(domain, seq, receipt.prevHash, receiptData(receipt));
    if (!timingSafeEqualHex(String(receipt.hash || ''), expected)) errors.push({ index, code: 'HASH_MISMATCH' });
    if (secret) {
      let auth;
      try { auth = hmacSha256Hex(secret, encodeFields(domain + ':auth', [['hash', expected]])); }
      catch (_) { errors.push({ index, code: 'SIGNING_NOT_CONFIGURED' }); return; }
      if (!timingSafeEqualHex(String(receipt.auth || ''), auth)) errors.push({ index, code: 'AUTH_MISMATCH' });
    }
    prevHash = receipt.hash;
    prevSeq = seq;
  });
  return { ok: errors.length === 0, errors, count: receipts.length, headHash: receipts.length ? receipts[receipts.length - 1].hash : GENESIS_HASH };
}

function createReceiptChain({ secret, domain = 'shaddai:paybox:receipt:v1', receipts = [] } = {}) {
  const list = Array.isArray(receipts) ? receipts.slice() : [];
  return {
    append(record) {
      const sealed = chainReceipt(record, list, { secret, domain });
      list.push(sealed);
      return sealed;
    },
    verify() { return verifyReceiptChain(list, { secret, domain }); },
    list() { return list.slice(); },
    headHash() { return list.length ? list[list.length - 1].hash : GENESIS_HASH; },
  };
}

module.exports = {
  GENESIS_HASH,
  SECRET_KEY_RE,
  stableStringify,
  encodeFields,
  canonicalBytes,
  sha256Hex,
  hashRecord,
  hmacSha256Hex,
  timingSafeEqualHex,
  findSecretFields,
  redactSecrets,
  createNonceStore,
  signRequest,
  verifySignedRequest,
  requireSignedRequest,
  commitValue,
  verifyCommitment,
  sealRecord,
  verifySealedRecord,
  chainReceipt,
  verifyReceiptChain,
  createReceiptChain,
};
