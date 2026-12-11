/* S2 WEBHOOK DELIVERY — unit tests (audit 2026-12-10, slice A4).
 * Proves the signing helper and the delivery path of
 * backend/lib/webhook-delivery.js without any network:
 *   - X-Shaddai-Signature is HMAC-SHA256 over the exact body bytes
 *   - deliveries carry X-Shaddai-Event + the signature, POST, no redirects
 *   - non-2xx and transport failures throw (caller records them)
 *
 *   TMPDIR=$HOME/tmp node --test backend/tests/s2-webhook-delivery.test.js < /dev/null */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { SIGNATURE_HEADER, signWebhookPayload, buildWebhookDelivery, deliverWebhook } = require('../lib/webhook-delivery');

const SECRET = 'whsec-unit-test-only';
const EVENT = 'job:created';
const PAYLOAD = { jobId: 'j-1', title: 'unit probe' };

test('S2 delivery: signature is HMAC-SHA256 over the exact body bytes', () => {
  const body = '{"a":1}';
  const expected = 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');
  assert.equal(signWebhookPayload(SECRET, body), expected);
  assert.match(signWebhookPayload(SECRET, body), /^sha256=[0-9a-f]{64}$/);
  // A different body signs differently (signature binds the payload).
  assert.notEqual(signWebhookPayload(SECRET, '{"a":2}'), signWebhookPayload(SECRET, body));
  // A different secret signs differently.
  assert.notEqual(signWebhookPayload('other-secret', body), signWebhookPayload(SECRET, body));
});

test('S2 delivery: build carries X-Shaddai-Signature + X-Shaddai-Event, body parses', () => {
  const wh = { url: 'https://example.invalid/hook', secret: SECRET };
  const { body, headers } = buildWebhookDelivery(wh, EVENT, PAYLOAD);
  assert.equal(headers['X-Shaddai-Event'], EVENT);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers[SIGNATURE_HEADER], signWebhookPayload(SECRET, body));
  const parsed = JSON.parse(body);
  assert.equal(parsed.event, EVENT);
  assert.deepEqual(parsed.payload, PAYLOAD);
  assert.ok(parsed.timestamp, 'delivery body carries a timestamp');
});

test('S2 delivery: no secret -> no signature header (unsigned delivery)', () => {
  const { headers } = buildWebhookDelivery({ url: 'https://example.invalid/hook' }, EVENT, PAYLOAD);
  assert.equal(SIGNATURE_HEADER in headers, false);
});

test('S2 delivery: deliverWebhook POSTs signed JSON with maxRedirects 0', async () => {
  const seen = [];
  const stub = async (url, opts) => {
    seen.push({ url, opts });
    return { status: 200, headers: {}, data: Buffer.from('ok') };
  };
  const wh = { url: 'https://example.invalid/hook', secret: SECRET };
  const r = await deliverWebhook(wh, EVENT, PAYLOAD, stub);
  assert.deepEqual(r, { ok: true, status: 200 });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, wh.url);
  assert.equal(seen[0].opts.method, 'POST');
  assert.equal(seen[0].opts.maxRedirects, 0, 'deliveries never follow redirects');
  assert.equal(seen[0].opts.timeoutMs, 5000);
  const headers = seen[0].opts.headers;
  assert.equal(headers['X-Shaddai-Event'], EVENT);
  assert.equal(headers[SIGNATURE_HEADER], signWebhookPayload(SECRET, seen[0].opts.data),
    'signature must verify against the exact bytes sent');
  assert.equal(JSON.parse(seen[0].opts.data).event, EVENT);
});

test('S2 delivery: non-2xx throws so the caller records a failed delivery', async () => {
  const stub = async () => ({ status: 500, headers: {}, data: Buffer.from('err') });
  await assert.rejects(
    deliverWebhook({ url: 'https://example.invalid/hook', secret: SECRET }, EVENT, PAYLOAD, stub),
    /HTTP 500/
  );
});

test('S2 delivery: transport failure propagates', async () => {
  const stub = async () => { throw new Error('boom-test-only'); };
  await assert.rejects(
    deliverWebhook({ url: 'https://example.invalid/hook', secret: SECRET }, EVENT, PAYLOAD, stub),
    /boom-test-only/
  );
});
