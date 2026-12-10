'use strict';
/**
 * Lead Desk slice 5 — private expiring share links.
 *
 * The snapshot is encrypted in the browser (AES-GCM). The decryption key
 * lives only in the URL fragment (#<id>.<key>), which browsers never send
 * to the server, so this module only ever stores ciphertext. An optional
 * passcode wraps the key client-side (PBKDF2 + AES-GCM in share.html);
 * the server never sees the key or the passcode.
 *
 * Storage is an in-memory Map with TTL. Links reset if the server
 * restarts — the UI says so plainly. No disk writes.
 *
 * Draft-first: nothing here contacts anyone. Creating a link only stores
 * ciphertext the owner chose to share; a human copies and sends the link.
 */
const crypto = require('crypto');

const TTL_HOURS_ALLOWED = [1, 24, 72, 168];
const MAX_CIPHERTEXT_BYTES = 256 * 1024;
const MAX_LINKS_PER_IP_PER_DAY = 5;
const MAX_LEADS = 200;

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}
function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}
function timingSafeEqualHex(a, b) {
  const ba = Buffer.from(String(a), 'hex');
  const bb = Buffer.from(String(b), 'hex');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/**
 * Pure store so tests can drive time and IPs without HTTP.
 * now: () => ms epoch.
 */
function createShareStore({ now = () => Date.now() } = {}) {
  const entries = new Map(); // id -> entry (tombstones kept until expiry)
  const creations = new Map(); // ip + '|' + utcDay -> count

  function prune() {
    const t = now();
    for (const [id, e] of entries) {
      if (e.expiresAt <= t) entries.delete(id);
    }
  }

  function create({ ciphertext, iv, ttlHours = 72, hasPasscode = false, ip = 'unknown' }) {
    prune();
    if (!TTL_HOURS_ALLOWED.includes(ttlHours)) {
      return { error: 'ttlHours must be one of 1, 24, 72, 168', status: 400 };
    }
    if (typeof ciphertext !== 'string' || !ciphertext) {
      return { error: 'ciphertext is required', status: 400 };
    }
    if (typeof iv !== 'string' || !iv) {
      return { error: 'iv is required', status: 400 };
    }
    let cipherBytes;
    let ivBytes;
    try {
      cipherBytes = Buffer.from(ciphertext, 'base64url');
      ivBytes = Buffer.from(iv, 'base64url');
    } catch {
      return { error: 'ciphertext and iv must be base64url', status: 400 };
    }
    if (!cipherBytes.length || cipherBytes.length > MAX_CIPHERTEXT_BYTES) {
      return { error: 'snapshot too large (max 256 KB)', status: 413 };
    }
    if (ivBytes.length !== 12) {
      return { error: 'iv must be 12 bytes', status: 400 };
    }
    const day = new Date(now()).toISOString().slice(0, 10);
    const quotaKey = ip + '|' + day;
    const used = creations.get(quotaKey) || 0;
    if (used >= MAX_LINKS_PER_IP_PER_DAY) {
      return { error: 'daily share-link limit reached (5 per day)', status: 429 };
    }
    creations.set(quotaKey, used + 1);

    const id = b64url(crypto.randomBytes(12));
    const ownerToken = b64url(crypto.randomBytes(24));
    const createdAt = now();
    const expiresAt = createdAt + ttlHours * 3600 * 1000;
    entries.set(id, {
      id,
      ciphertext,
      iv,
      hasPasscode: !!hasPasscode,
      ownerTokenHash: sha256Hex(ownerToken),
      createdAt,
      expiresAt,
      revoked: false,
    });
    return { id, ownerToken, expiresAt, ttlHours };
  }

  function get(id) {
    prune();
    const e = entries.get(String(id));
    if (!e) return { error: 'not found', status: 404 };
    if (e.revoked) return { error: 'revoked', status: 410, expiresAt: e.expiresAt };
    return {
      id: e.id,
      ciphertext: e.ciphertext,
      iv: e.iv,
      hasPasscode: e.hasPasscode,
      createdAt: e.createdAt,
      expiresAt: e.expiresAt,
    };
  }

  function revoke(id, ownerToken) {
    prune();
    const e = entries.get(String(id));
    if (!e) return { error: 'not found', status: 404 };
    if (!ownerToken || !timingSafeEqualHex(sha256Hex(ownerToken), e.ownerTokenHash)) {
      return { error: 'owner token required', status: 403 };
    }
    e.revoked = true;
    e.ciphertext = '';
    return { id: e.id, revoked: true };
  }

  return { create, get, revoke, _entries: entries };
}

/**
 * Express router. Mounted by the leads router (slice 2) at /api/leads,
 * giving POST/GET/DELETE /api/leads/share[/:id]. Kept dependency-light:
 * uses only req/res methods Express provides.
 */
function createShareRouter({ store = createShareStore(), express } = {}) {
  const exp = express || require('express');
  const router = exp.Router();
  const json = exp.json({ limit: '400kb' });

  function guard(res) {
    res.set('Cache-Control', 'no-store');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Robots-Tag', 'noindex, nofollow');
  }

  router.post('/share', json, (req, res) => {
    guard(res);
    const body = req.body || {};
    // The key and passcode must never reach the server. Reject payloads
    // that try to send them so a buggy client fails loudly, not silently.
    if ('key' in body || 'passcode' in body || 'plaintext' in body || 'leads' in body) {
      return res.status(400).json({
        error: 'send ciphertext only — the key stays in the link fragment',
      });
    }
    const out = store.create({
      ciphertext: body.ciphertext,
      iv: body.iv,
      ttlHours: body.ttlHours === undefined ? 72 : body.ttlHours,
      hasPasscode: !!body.hasPasscode,
      ip: req.ip || (req.socket && req.socket.remoteAddress) || 'unknown',
    });
    if (out.error) return res.status(out.status).json({ error: out.error });
    return res.status(201).json({
      id: out.id,
      ownerToken: out.ownerToken,
      expiresAt: out.expiresAt,
      ttlHours: out.ttlHours,
      storage: 'memory',
      note: 'Links reset if the server restarts.',
    });
  });

  router.get('/share/:id', (req, res) => {
    guard(res);
    const out = store.get(req.params.id);
    if (out.error) return res.status(out.status).json({ error: out.error, expiresAt: out.expiresAt || null });
    return res.json(out);
  });

  router.delete('/share/:id', json, (req, res) => {
    guard(res);
    const token = req.get('x-owner-token') || (req.body && req.body.ownerToken);
    const out = store.revoke(req.params.id, token);
    if (out.error) return res.status(out.status).json({ error: out.error });
    return res.json(out);
  });

  return router;
}

module.exports = {
  createShareStore,
  createShareRouter,
  TTL_HOURS_ALLOWED,
  MAX_CIPHERTEXT_BYTES,
  MAX_LINKS_PER_IP_PER_DAY,
  MAX_LEADS,
};
