/* S2 WEBHOOK DELIVERY — unit tests (audit 2026-12-10, slice A4;
 * mf8 replay protection 2026-12-11).
 * Proves the signing helper, the replay check, and the delivery path
 * of backend/lib/webhook-delivery.js without any network:
 *   - X-Shaddai-Signature is v1=HMAC-SHA256 over `${timestamp}.${body}`
 *   - deliveries carry X-Shaddai-Timestamp + the signature, POST,
 *     no redirects
 *   - verifyWebhookSignature refuses stale timestamps (>300s either
 *     way), tampered bodies, wrong secrets, and malformed signatures
 *   - non-2xx and transport failures throw (caller records them)
 *
 *   TMPDIR=$HOME/tmp node --test backend/tests/s2-webhook-delivery.test.js < /dev/null */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
  SIGNATURE_HEADER, TIMESTAMP_HEADER, SIGNATURE_VERSION,
  REPLAY_TOLERANCE_SECONDS,
  signWebhookPayload, verifyWebhookSignature,
  buildWebhookDelivery, deliverWebhook,
} = require('../lib/webhook-delivery');

const SECRET = 'whsec-unit-test-only';
const EVENT = 'job:created';
const PAYLOAD = { jobId: 'j-1', title: 'unit probe' };
const TS = 1796990400; // fixed Unix seconds for deterministic signing tests

function hmacV1(secret, timestamp, body) {
  return 'v1=' + crypto.createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(String(timestamp) + '.', 'utf8'), Buffer.from(body)]))
    .digest('hex');
}

test('mf8 delivery: signature is v1=HMAC-SHA256 over `${timestamp}.${body}`', () => {
  const body = '{"a":1}';
  assert.equal(signWebhookPayload(SECRET, TS, body), hmacV1(SECRET, TS, body));
  assert.match(signWebhookPayload(SECRET, TS, body), /^v1=[0-9a-f]{64}$/);
  // Signature binds the payload, the timestamp, and the secret.
  assert.notEqual(signWebhookPayload(SECRET, TS, '{"a":2}'), signWebhookPayload(SECRET, TS, body));
  assert.notEqual(signWebhookPayload(SECRET, TS + 1, body), signWebhookPayload(SECRET, TS, body));
  assert.notEqual(signWebhookPayload('other-secret', TS, body), signWebhookPayload(SECRET, TS, body));
  // Buffer body signs identically to the same string bytes.
  assert.equal(signWebhookPayload(SECRET, TS, Buffer.from(body)), signWebhookPayload(SECRET, TS, body));
});

test('mf8 delivery: build carries X-Shaddai-Timestamp + v1 signature, body parses, signature verifies', () => {
  const wh = { url: 'https://example.invalid/hook', secret: SECRET };
  const { body, headers } = buildWebhookDelivery(wh, EVENT, PAYLOAD);
  assert.equal(headers['X-Shaddai-Event'], EVENT);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.match(headers[TIMESTAMP_HEADER], /^\d+$/, 'timestamp header is integer Unix seconds');
  assert.match(headers[SIGNATURE_HEADER], /^v1=[0-9a-f]{64}$/);
  assert.equal(
    headers[SIGNATURE_HEADER],
    signWebhookPayload(SECRET, headers[TIMESTAMP_HEADER], body),
    'signature must match the exact bytes + timestamp sent'
  );
  const parsed = JSON.parse(body);
  assert.equal(parsed.event, EVENT);
  assert.deepEqual(parsed.payload, PAYLOAD);
  assert.ok(parsed.timestamp, 'delivery body carries a timestamp');
  const v = verifyWebhookSignature(SECRET, headers[TIMESTAMP_HEADER], body, headers[SIGNATURE_HEADER]);
  assert.deepEqual(v, { ok: true }, 'a fresh build verifies against its own headers');
});

test('mf8 delivery: no secret -> no signature and no timestamp header (unsigned delivery)', () => {
  const { headers } = buildWebhookDelivery({ url: 'https://example.invalid/hook' }, EVENT, PAYLOAD);
  assert.equal(SIGNATURE_HEADER in headers, false);
  assert.equal(TIMESTAMP_HEADER in headers, false);
});

test('mf8 delivery: deliverWebhook POSTs signed JSON with maxRedirects 0', async () => {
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
  assert.equal(
    headers[SIGNATURE_HEADER],
    signWebhookPayload(SECRET, headers[TIMESTAMP_HEADER], seen[0].opts.data),
    'signature must verify against the exact bytes + timestamp sent'
  );
  assert.deepEqual(
    verifyWebhookSignature(SECRET, headers[TIMESTAMP_HEADER], seen[0].opts.data, headers[SIGNATURE_HEADER]),
    { ok: true },
    'delivered bytes verify on the receiver side'
  );
  assert.equal(JSON.parse(seen[0].opts.data).event, EVENT);
});

test('mf8 delivery: non-2xx throws so the caller records a failed delivery', async () => {
  const stub = async () => ({ status: 500, headers: {}, data: Buffer.from('err') });
  await assert.rejects(
    deliverWebhook({ url: 'https://example.invalid/hook', secret: SECRET }, EVENT, PAYLOAD, stub),
    /HTTP 500/
  );
});

test('mf8 delivery: transport failure propagates', async () => {
  const stub = async () => { throw new Error('boom-test-only'); };
  await assert.rejects(
    deliverWebhook({ url: 'https://example.invalid/hook', secret: SECRET }, EVENT, PAYLOAD, stub),
    /boom-test-only/
  );
});

test('mf8 replay: stale timestamp is refused; 300s boundary accepted both ways', () => {
  const body = '{"a":1}';
  const now = TS;
  const opts = { nowSeconds: now };
  // 301s old -> refused. 300s old -> accepted (boundary inclusive).
  assert.deepEqual(
    verifyWebhookSignature(SECRET, now - 301, body, signWebhookPayload(SECRET, now - 301, body), opts),
    { ok: false, reason: 'stale timestamp' }
  );
  assert.deepEqual(
    verifyWebhookSignature(SECRET, now - 300, body, signWebhookPayload(SECRET, now - 300, body), opts),
    { ok: true }
  );
  // Future-skewed timestamps are refused the same way.
  assert.deepEqual(
    verifyWebhookSignature(SECRET, now + 301, body, signWebhookPayload(SECRET, now + 301, body), opts),
    { ok: false, reason: 'stale timestamp' }
  );
  assert.deepEqual(
    verifyWebhookSignature(SECRET, now + 300, body, signWebhookPayload(SECRET, now + 300, body), opts),
    { ok: true }
  );
  // Tolerance constant is the documented 300s.
  assert.equal(REPLAY_TOLERANCE_SECONDS, 300);
});

test('mf8 replay: tampered body or wrong secret is refused', () => {
  const body = '{"a":1}';
  const sig = signWebhookPayload(SECRET, TS, body);
  const opts = { nowSeconds: TS };
  assert.deepEqual(
    verifyWebhookSignature(SECRET, TS, '{"a":2}', sig, opts),
    { ok: false, reason: 'signature mismatch' }
  );
  assert.deepEqual(
    verifyWebhookSignature('other-secret', TS, body, sig, opts),
    { ok: false, reason: 'signature mismatch' }
  );
});

test('mf8 replay: malformed timestamp or signature is refused, never throws', () => {
  const body = '{"a":1}';
  const sig = signWebhookPayload(SECRET, TS, body);
  const opts = { nowSeconds: TS };
  assert.deepEqual(verifyWebhookSignature(SECRET, undefined, body, sig, opts),
    { ok: false, reason: 'missing timestamp' });
  assert.deepEqual(verifyWebhookSignature(SECRET, null, body, sig, opts),
    { ok: false, reason: 'missing timestamp' });
  assert.deepEqual(verifyWebhookSignature(SECRET, 'not-a-number', body, sig, opts),
    { ok: false, reason: 'invalid timestamp' });
  assert.deepEqual(verifyWebhookSignature(SECRET, 1796990400.5, body, sig, opts),
    { ok: false, reason: 'invalid timestamp' });
  assert.deepEqual(verifyWebhookSignature(SECRET, TS, body, undefined, opts),
    { ok: false, reason: 'invalid signature' });
  // Truncated signature (same prefix, wrong length) -> mismatch, not a crash.
  assert.deepEqual(verifyWebhookSignature(SECRET, TS, body, sig.slice(0, 20), opts),
    { ok: false, reason: 'signature mismatch' });
});

test('mf8 replay: old body-only sha256= scheme no longer verifies', () => {
  const body = '{"a":1}';
  const oldSig = 'sha256=' + crypto.createHmac('sha256', SECRET).update(body).digest('hex');
  const opts = { nowSeconds: TS };
  assert.deepEqual(verifyWebhookSignature(SECRET, TS, body, oldSig, opts),
    { ok: false, reason: 'invalid signature' });
  assert.equal(SIGNATURE_VERSION, 'v1');
});
