'use strict';
/* ══════════════════════════════════════════════════════════════════
   webhook-delivery.js — S2 (audit 2026-12-10, slice A4).

   Signed, SSRF-safe delivery for the /api/webhooks registry.

   - Every delivery is HMAC-SHA256 signed over the exact body bytes with
     the webhook's per-webhook secret. Receivers verify
     `X-Shaddai-Signature: sha256=<hex>`.
   - Delivery goes through lib/ssrf-guard.safeFetch with NO redirects
     (maxRedirects: 0): a redirect hop is refused, never followed, and
     every hop is re-validated against public DNS (no rebinding).
   - Non-2xx is a failed delivery (throw), so the caller records it.

   fetchImpl is injectable for tests; production always passes safeFetch.
   ══════════════════════════════════════════════════════════════════ */
const crypto = require('crypto');
const { safeFetch } = require('./ssrf-guard');

const SIGNATURE_HEADER = 'X-Shaddai-Signature';
const DELIVERY_TIMEOUT_MS = 5000;

/** HMAC-SHA256 over the exact delivery body bytes. Returns `sha256=<hex>`. */
function signWebhookPayload(secret, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  return 'sha256=' + crypto.createHmac('sha256', String(secret)).update(buf).digest('hex');
}

/** Build the exact bytes + headers for one delivery. */
function buildWebhookDelivery(webhook, eventType, payload) {
  const body = JSON.stringify({ event: eventType, payload, timestamp: new Date().toISOString() });
  const headers = { 'Content-Type': 'application/json', 'X-Shaddai-Event': eventType };
  if (webhook && webhook.secret) headers[SIGNATURE_HEADER] = signWebhookPayload(webhook.secret, body);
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

module.exports = { SIGNATURE_HEADER, DELIVERY_TIMEOUT_MS, signWebhookPayload, buildWebhookDelivery, deliverWebhook };
