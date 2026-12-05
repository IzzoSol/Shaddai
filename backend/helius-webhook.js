// helius-webhook.js — auth for POST /api/helius/webhook (G1 SEV-4 band, S5).
//
// Helius does NOT sign webhook payloads. Helius's own Webhooks FAQ
// (docs.helius.dev/docs/faqs/webhooks, updated 2026-04-14, read 2026-11-23):
// "Set an authorization header when creating or updating the webhook. Helius
// echoes this value in the `Authorization` header when sending data to your
// webhook endpoint, allowing you to verify the request's authenticity."
// The only auth is the optional `authHeader` you set when creating the
// webhook, sent verbatim as the `Authorization` header on every delivery.
// There is no HMAC, no `x-helius-signature`, no signing secret anywhere in
// Helius's docs — a generic HMAC recipe (codeguides) is NOT Helius-
// documented and would reject genuine Helius deliveries, so it is NOT used.
// The payload's `signature` field is the Solana transaction signature, not a
// webhook signature, and must never be treated as one.
//
// Scheme: compare the whole `Authorization` header value against
// HELIUS_AUTH_HEADER (the exact authHeader string registered on the Helius
// webhook, e.g. `Bearer <redacted>`) in constant time. Fail closed: 503 when no
// credential is configured (no live Helius webhook exists for this
// deployment), 401 on a missing/wrong header.
'use strict';

const { timingSafeTokenMatch } = require('./auth-guard');

function heliusWebhookAuth(req, res, next) {
  const expected = process.env.HELIUS_AUTH_HEADER || '';
  if (!expected) return res.status(503).json({ ok: false, error: 'helius webhook auth not configured' });
  const got = req.headers['authorization'] || '';
  if (!timingSafeTokenMatch(got, expected)) return res.status(401).json({ ok: false, error: 'unauthorized' });
  return next();
}

// Same ack-then-async-dispatch shape as the pre-fix handler: Helius requires
// a 200 within 1 second, so acknowledge immediately and process async.
function heliusWebhookHandler(helius) {
  return (req, res) => {
    res.sendStatus(200);
    setImmediate(() => helius.handle(req.body).catch(() => {}));
  };
}

module.exports = { heliusWebhookAuth, heliusWebhookHandler };
