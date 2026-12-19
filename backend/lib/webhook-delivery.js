'use strict';
/* ══════════════════════════════════════════════════════════════════
   webhook-delivery.js — S2 (audit 2026-12-10, slice A4; mf8 replay
   protection 2026-12-11).

   Signed, SSRF-safe delivery for the /api/webhooks registry, with
   replay protection (mf8).

   - Every delivery is HMAC-SHA256 signed over `${timestamp}.${body}`
     with the webhook's per-webhook secret, where `timestamp` is Unix
     epoch seconds. Receivers verify
     `X-Shaddai-Signature: v1=<hex>` and
     `X-Shaddai-Timestamp: <unix seconds>`.
   - REPLAY TOLERANCE: 300 seconds. A receiver MUST refuse any
     delivery whose timestamp differs from its own clock by more than
     300s in either direction (stale or future-skewed). See
     verifyWebhookSignature() — it enforces this window.
   - The previous body-only scheme (`sha256=<hex>`, no timestamp) is
     NOT accepted by verifyWebhookSignature(): a signature without a
     fresh timestamp cannot be replay-checked, so it is refused.
   - Delivery goes through lib/ssrf-guard.safeFetch with NO redirects
     (maxRedirects: 0): a redirect hop is refused, never followed, and
     every hop is re-validated against public DNS (no rebinding).
   - Non-2xx is a failed delivery (throw), so the caller records it.

   fetchImpl is injectable for tests; production always passes safeFetch.
   ══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const { safeFetch } = require('./ssrf-guard');

const SIGNATURE_HEADER = 'X-Shaddai-Signature';
const TIMESTAMP_HEADER = 'X-Shaddai-Timestamp';
const SIGNATURE_VERSION = 'v1';
const REPLAY_TOLERANCE_SECONDS = 300;
const DELIVERY_TIMEOUT_MS = 5000;

/**
 * HMAC-SHA256 over `${timestamp}.${body}` (exact body bytes).
 * Returns `v1=<hex>`. `timestamp` is Unix epoch seconds (integer).
 */
function signWebhookPayload(secret, timestamp, body) {
  const ts = String(timestamp);
  const bodyBuf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const signedBytes = Buffer.concat([Buffer.from(ts + '.', 'utf8'), bodyBuf]);
  return SIGNATURE_VERSION + '=' +
    crypto.createHmac('sha256', String(secret)).update(signedBytes).digest('hex');
}

/**
 * Receiver-side verification for one delivery.
 * Returns { ok: true } or { ok: false, reason } — never throws.
 * Refuses, in order: missing/invalid timestamp, timestamp outside the
 * 300s tolerance window (stale or future-skewed), missing/wrong-version
 * signature, and any signature that does not timing-safe-match the
 * expected HMAC over `${timestamp}.${body}`.
 * `opts.nowSeconds` injects the receiver clock (tests only).
 */
function verifyWebhookSignature(secret, timestamp, body, signature, opts) {
  const now = opts && typeof opts.nowSeconds === 'number'
    ? opts.nowSeconds
    : Math.floor(Date.now() / 1000);
  if (timestamp === undefined || timestamp === null || timestamp === '') {
    return { ok: false, reason: 'missing timestamp' };
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || !Number.isInteger(ts)) {
    return { ok: false, reason: 'invalid timestamp' };
  }
  if (Math.abs(now - ts) > REPLAY_TOLERANCE_SECONDS) {
    return { ok: false, reason: 'stale timestamp' };
  }
  if (typeof signature !== 'string' || !signature.startsWith(SIGNATURE_VERSION + '=')) {
    return { ok: false, reason: 'invalid signature' };
  }
  const expected = signWebhookPayload(secret, ts, body);
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return { ok: false, reason: 'signature mismatch' };
  if (!crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'signature mismatch' };
  return { ok: true };
}

/** Build the exact bytes + headers for one delivery. */
function buildWebhookDelivery(webhook, eventType, payload) {
  const body = JSON.stringify({ event: eventType, payload, timestamp: new Date().toISOString() });
  const headers = { 'Content-Type': 'application/json', 'X-Shaddai-Event': eventType };
  if (webhook && webhook.secret) {
    const ts = Math.floor(Date.now() / 1000);
    headers[TIMESTAMP_HEADER] = String(ts);
    headers[SIGNATURE_HEADER] = signWebhookPayload(webhook.secret, ts, body);
  }
  return { body, headers };
}

/**
 * Deliver one event to one webhook.
 * → { ok: true, status } on 2xx. Throws on transport failure, SSRF block,
 * redirect attempt, or non-2xx status.
 */
async function deliverWebhook(webhook, eventType, payload, fetchImpl) {
  const fetch = fetchImpl || safeFetch;
  const { body, headers } = buildWebhookDelivery(webhook, eventType, payload);
  const r = await fetch(webhook.url, {
    method: 'POST', headers, data: body, timeoutMs: DELIVERY_TIMEOUT_MS, maxRedirects: 0,
  });
  const status = r && typeof r.status === 'number' ? r.status : 0;
  if (status < 200 || status >= 300) {
    const e = new Error('webhook delivery failed: HTTP ' + status);
    e.status = status;
    throw e;
  }
  return { ok: true, status };
}

module.exports = {
  SIGNATURE_HEADER, TIMESTAMP_HEADER, SIGNATURE_VERSION,
  REPLAY_TOLERANCE_SECONDS, DELIVERY_TIMEOUT_MS,
  signWebhookPayload, verifyWebhookSignature, buildWebhookDelivery, deliverWebhook,
};
