'use strict';
// HMAC-SHA256 webhook check over the exact raw bytes. Accepts "sha256=<hex>" or "<hex>".
// Optional timestamp (seconds) must be within toleranceSec. Constant-time compare.
const crypto = require('crypto');
function verifyWebhookHmac({ raw, signature, secret, timestamp, toleranceSec = 300, now = Date.now() }) {
  if (!secret) return { ok: false, reason: 'not_configured' };
  if (timestamp != null && timestamp !== '' && !(Math.abs(now / 1000 - Number(timestamp)) <= toleranceSec)) return { ok: false, reason: 'stale' };
  const expect = Buffer.from(crypto.createHmac('sha256', secret).update(raw || Buffer.alloc(0)).digest('hex'));
  const got = Buffer.from(String(signature || '').replace(/^sha256=/i, '').trim().toLowerCase());
  return got.length === expect.length && crypto.timingSafeEqual(expect, got) ? { ok: true } : { ok: false, reason: 'bad_signature' };
}
module.exports = { verifyWebhookHmac };
