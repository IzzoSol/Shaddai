'use strict';
// Stripe webhook retry safety (2026-11-26): the webhook used to swallow
// grant/downgrade failures (try/catch + warn) and then mark the event
// processed anyway, so Stripe received 200, never retried, and a paying
// user silently got no tier/credits/Sparks — or a churned user kept Pro.
// Failed steps must stay unmarked and return 500 so Stripe retries, and
// each grant step must be idempotent so a retry can never double-grant:
// billing.creditOnce (ledger-keyed), founder claim (session-keyed),
// economy.grant (idempotency-keyed), tier re-apply (no double top-up).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const progress = require('../lib/stripe-webhook-progress');
const { planCreditOnce } = require('../lib/credit-once');

test('legacy processed array parses as fully-done ids', () => {
  const s = progress.parseProcessed('["cs_1","evt_2"]');
  assert.equal(progress.isDone(s, 'cs_1'), true);
  assert.equal(progress.isDone(s, 'evt_2'), true);
  assert.equal(progress.isDone(s, 'cs_3'), false);
  assert.deepEqual(progress.remainingSteps(s, 'cs_3', ['tier', 'credits']), ['tier', 'credits']);
});

test('garbage processed file parses as empty state, never throws', () => {
  for (const raw of ['', 'not json', '{"x":1}', '42', null, undefined]) {
    const s = progress.parseProcessed(raw);
    assert.equal(progress.isDone(s, 'cs_1'), false);
  }
});

test('step marks survive a serialize/parse roundtrip and prune on done', () => {
  const s = progress.parseProcessed('');
  progress.markStep(s, 'cs_9', 'customer');
  progress.markStep(s, 'cs_9', 'tier');
  const s2 = progress.parseProcessed(progress.serialize(s));
  assert.deepEqual(progress.remainingSteps(s2, 'cs_9', ['customer', 'tier', 'credits']), ['credits']);
  progress.markDone(s2, 'cs_9');
  const s3 = progress.parseProcessed(progress.serialize(s2));
  assert.equal(progress.isDone(s3, 'cs_9'), true);
  assert.deepEqual(progress.remainingSteps(s3, 'cs_9', ['credits']), []);
});

test('creditOnce plan: applies once per ledger key', () => {
  const key = 'stripe:credits_10:cs_42';
  assert.deepEqual(planCreditOnce([], key), { apply: true });
  assert.deepEqual(planCreditOnce(null, key), { apply: true });
  const entries = [
    { type: 'debit', reason: key },
    { type: 'credit', reason: 'stripe:credits_10:cs_other' },
  ];
  assert.deepEqual(planCreditOnce(entries, key), { apply: true });
  entries.push({ type: 'credit', reason: key });
  assert.deepEqual(planCreditOnce(entries, key), { apply: false });
});

test('checkout decision: unattributable is done, billing-down and paid-unknown retry', () => {
  assert.equal(progress.decideCheckout({ uid: null, billingAvailable: true, grant: {}, amountTotal: 100 }), 'done-unattributable');
  assert.equal(progress.decideCheckout({ uid: 'guest', billingAvailable: true, grant: {}, amountTotal: 100 }), 'done-unattributable');
  assert.equal(progress.decideCheckout({ uid: 'u1', billingAvailable: false, grant: {}, amountTotal: 100 }), 'retry');
  assert.equal(progress.decideCheckout({ uid: 'u1', billingAvailable: true, grant: undefined, amountTotal: 4900 }), 'retry');
  assert.equal(progress.decideCheckout({ uid: 'u1', billingAvailable: true, grant: undefined, amountTotal: 0 }), 'done-no-grant');
  assert.equal(progress.decideCheckout({ uid: 'u1', billingAvailable: true, grant: { tier: 'pro' }, amountTotal: 4900 }), 'run');
});

test('lifecycle decision: missing billing or uid mapping retries, never marks', () => {
  assert.equal(progress.decideLifecycle({ uid: 'u1', billingAvailable: false }), 'retry');
  assert.equal(progress.decideLifecycle({ uid: null, billingAvailable: true }), 'retry');
  assert.equal(progress.decideLifecycle({ uid: 'u1', billingAvailable: true }), 'run');
});

test('checkout steps are ordered and grant-shaped', () => {
  assert.deepEqual(
    progress.checkoutStepsFor({ grant: { tier: 'pro', credits: 26000 }, item: 'founder', sparksToGrant: 0 }),
    ['customer', 'tier', 'credits', 'founder']);
  assert.deepEqual(
    progress.checkoutStepsFor({ grant: { credits: 1000 }, item: 'credits_10', sparksToGrant: 10 }),
    ['customer', 'credits', 'sparks']);
  assert.deepEqual(
    progress.checkoutStepsFor({ grant: { tier: 'pro' }, item: 'pro', sparksToGrant: 0 }),
    ['customer', 'tier']);
});

test('webhook handler: failed steps are not swallowed or marked processed', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'stripe-webhook.js'), 'utf8');
  assert.ok(!src.includes('processed.add('), 'old mark-processed-anyway path must not remain');
  for (const swallow of [
    "console.warn('[stripe-webhook] tier grant failed:'",
    "console.warn('[stripe-webhook] credit grant failed:'",
    "console.warn('[stripe-webhook] downgrade failed:'",
    "console.warn('[stripe-webhook] credit reset failed:'",
    "console.warn('[stripe-webhook] Sparks grant failed:'",
    "console.warn('[stripe-webhook] founder register failed:'",
  ]) {
    assert.ok(!src.includes(swallow), 'swallowed failure must not remain: ' + swallow);
  }
  assert.match(src, /require\('\.\/lib\/stripe-webhook-progress'\)/, 'handler must use the progress ledger');
  assert.match(src, /billing\.creditOnce\(/, 'credit grant must go through creditOnce');
  assert.match(src, /markStep\(/, 'handler must record per-step progress');
  assert.match(src, /markDone\(/, 'handler must mark done only after all steps succeed');
});

test('billing service: creditOnce is ledger-keyed and exported', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'billing-service.js'), 'utf8');
  assert.match(src, /function creditOnce\(/, 'creditOnce must exist');
  assert.match(src, /planCreditOnce\(/, 'creditOnce must consult the ledger plan');
  assert.match(src, /\n\s+creditOnce,/, 'creditOnce must be exported');
});
