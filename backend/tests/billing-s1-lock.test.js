'use strict';
// S1 BILLING LOCK (audit 2026-12-10, slice A1) — Jest suite.
// Proves a client can NEVER self-grant a paid tier or credits:
//   - POST /customer with tier:"elite" creates a FREE customer.
//   - POST /upgrade with newTier:"elite" answers 402 (Checkout) and changes
//     nothing — tier stays free, credits unchanged.
//   - updateSubscription() rethrows Stripe failures instead of swallowing
//     them and granting anyway.
//
// Stripe is stubbed in-repo (tests/fixtures/stripe-stub.js, jest.mock
// below — vendored 2026-12-16; it previously lived only in a ~/tmp deps
// dir that disk-guard prunes): customers.create +
// checkout.sessions.create succeed, subscriptions.* throw. The mock is
// virtual so the suite also passes where the real stripe package is not
// installed at all (backend/package.json has no stripe dependency).
// Stripe env keys are set BEFORE requiring billing-service because
// STRIPE_PRICES is read at module load.
jest.mock('stripe', () => require('./fixtures/stripe-stub'), { virtual: true });
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.SHADDAI_DATA_DIR = fs.mkdtempSync(path.join(os.homedir(), 'tmp', 's1-billing-'));
process.env.STRIPE_SECRET_KEY = 'sk_test_s1lock';
process.env.STRIPE_PRICE_PRO = 'price_test_pro';
process.env.STRIPE_PRICE_ELITE = 'price_test_elite';
delete process.env.REQUIRE_AUTH;
delete process.env.FIREBASE_SERVICE_ACCOUNT;
delete process.env.ADMIN_TOKEN;

const express = require('express');
const request = require('supertest');

const billingService = require('../billing-service');
const billingRouter = require('../billing-routes').router;

const FREE_CREDITS = billingService.TIER_CONFIG.free.monthlyCredits;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/billing', billingRouter);
  return app;
}

describe('S1 billing lock — client cannot self-grant tier/credits', () => {
  let app;

  beforeAll(() => {
    app = buildApp();
  });

  test('POST /customer with tier:"elite" creates a FREE customer (0 paid credits)', async () => {
    const res = await request(app)
      .post('/api/billing/customer')
      .set('x-user-id', 's1-cust-1')
      .send({ email: 's1-cust-1@example.com', name: 'S1 Cust 1', tier: 'elite' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('created');
    expect(res.body.customer.tier).toBe('free');
    expect(res.body.customer.creditsRemaining).toBe(FREE_CREDITS);
    expect(res.body.customer.creditsMonthly).toBe(FREE_CREDITS);
    expect(res.body.customer.subscriptionId).toBeNull();
  });

  test('POST /customer again with tier:"elite" leaves the existing FREE record untouched', async () => {
    const before = billingService.getCustomer('s1-cust-1');
    expect(before.tier).toBe('free');

    const res = await request(app)
      .post('/api/billing/customer')
      .set('x-user-id', 's1-cust-1')
      .send({ email: 's1-cust-1@example.com', name: 'S1 Cust 1', tier: 'elite' });

    expect(res.status).toBe(200);
    expect(res.body.customer.tier).toBe('free');
    expect(res.body.customer.creditsRemaining).toBe(before.creditsRemaining);
  });

  test('createCustomer() ignores opts.tier at the service layer', async () => {
    const cust = await billingService.createCustomer('s1-cust-2', 's1-cust-2@example.com', 'S1 Cust 2', { tier: 'elite' });
    expect(cust.tier).toBe('free');
    expect(cust.creditsRemaining).toBe(FREE_CREDITS);
    expect(cust.creditsMonthly).toBe(FREE_CREDITS);
  });

  test('POST /upgrade with newTier:"elite" answers 402 and changes NOTHING', async () => {
    await billingService.createCustomer('s1-up-1', 's1-up-1@example.com', 'S1 Up 1');
    const before = billingService.getCustomer('s1-up-1');
    expect(before.tier).toBe('free');
    const creditsBefore = before.creditsRemaining;

    const res = await request(app)
      .post('/api/billing/upgrade')
      .set('x-user-id', 's1-up-1')
      .send({ newTier: 'elite' });

    expect(res.status).toBe(402);
    expect(res.body.status).toBe('payment_required');
    expect(res.body.tier).toBe('elite');
    expect(typeof res.body.checkoutUrl).toBe('string');
    expect(res.body.checkoutUrl).toMatch(/^https:\/\/checkout\.stripe\.test\//);

    const bal = await request(app).get('/api/billing/balance').set('x-user-id', 's1-up-1');
    expect(bal.status).toBe(200);
    expect(bal.body.tier).toBe('free');
    expect(bal.body.creditsRemaining).toBe(creditsBefore);

    const after = billingService.getCustomer('s1-up-1');
    expect(after.tier).toBe('free');
    expect(after.creditsRemaining).toBe(creditsBefore);
    expect(after.subscriptionId).toBeNull();
  });

  test('POST /upgrade refuses free and unknown tiers with 400', async () => {
    await billingService.createCustomer('s1-up-2', 's1-up-2@example.com', 'S1 Up 2');

    const freeRes = await request(app)
      .post('/api/billing/upgrade')
      .set('x-user-id', 's1-up-2')
      .send({ newTier: 'free' });
    expect(freeRes.status).toBe(400);

    const bogusRes = await request(app)
      .post('/api/billing/upgrade')
      .set('x-user-id', 's1-up-2')
      .send({ newTier: 'bogus' });
    expect(bogusRes.status).toBe(400);

    expect(billingService.getCustomer('s1-up-2').tier).toBe('free');
  });

  test('updateSubscription() rethrows a Stripe failure and grants NOTHING', async () => {
    await billingService.createCustomer('s1-up-3', 's1-up-3@example.com', 'S1 Up 3');
    // Pretend a Stripe subscription exists so the Stripe path is exercised.
    billingService.getCustomer('s1-up-3').subscriptionId = 'sub_s1test';

    await expect(billingService.updateSubscription('s1-up-3', 'elite'))
      .rejects.toThrow('stripe unavailable');

    const after = billingService.getCustomer('s1-up-3');
    expect(after.tier).toBe('free');
    expect(after.creditsRemaining).toBe(FREE_CREDITS);
    expect(after.creditsMonthly).toBe(FREE_CREDITS);
  });

  test('POST /checkout still starts a real Checkout session (no regression from the shared helper)', async () => {
    await billingService.createCustomer('s1-co-1', 's1-co-1@example.com', 'S1 Co 1');

    const res = await request(app)
      .post('/api/billing/checkout')
      .set('x-user-id', 's1-co-1')
      .send({ tier: 'elite' });

    expect(res.status).toBe(200);
    expect(res.body.configured).toBe(true);
    expect(res.body.url).toMatch(/^https:\/\/checkout\.stripe\.test\//);
    expect(res.body.sessionId).toBe('cs_s1test');
    // Starting checkout alone grants nothing.
    expect(billingService.getCustomer('s1-co-1').tier).toBe('free');
  });
});
