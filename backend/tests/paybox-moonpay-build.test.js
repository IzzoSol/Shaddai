'use strict';
/**
 * PayBox + MoonPay build completeness tests (2026-11-30).
 * Local SIM only: no provider calls, no credentials, no money moved.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { JsonStore } = require('../lib/json-store');
const { createPayboxPermissionService } = require('../lib/paybox-permissions');
const { makePayboxPermissionRouter } = require('../paybox-permission-routes');
const makeWallets = require('../lib/paybox-agent-wallets');
const { PayboxProvider, MoonPayProvider } = require('../payment-providers');

const webhookSecret = 'test-webhook-secret-for-local-hmac-only';
function makeService(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paybox-loop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = Date.parse('2026-11-30T15:30:00Z');
  const service = createPayboxPermissionService({
    store: new JsonStore(path.join(dir, 'paybox.json'), { permissions: {}, quotes: {}, receipts: [], events: {}, commerce: {} }),
    now: () => clock,
    webhookSecret,
    receiptSecret: 'test-receipt-secret-that-is-at-least-32-bytes',
  });
  return { service, dir, advance: (ms) => { clock += ms; } };
}
function permissionInput(over = {}) {
  return {
    agentId: 'ZEROX',
    walletRef: 'paybox-wallet-ref',
    scopes: ['wallet:read', 'quote:create', 'checkout:request', 'checkout:execute', 'commerce:paylink', 'commerce:deposit', 'commerce:subscription'],
    conditions: {
      perCallCapCents: 2500,
      dailyCapCents: 5000,
      approvalThresholdCents: 1000,
      allowedRails: ['paybox', 'moonpay-widget', 'moonpay-platform'],
      allowedActions: ['buy', 'resell', 'paylink', 'deposit', 'subscription'],
    },
    ...over,
  };
}
function sign(raw) {
  return crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex');
}

test('permission layer is scoped, conditional, revocable, and refuses secrets', async (t) => {
  const { service } = makeService(t);
  const bad = await service.createPermission('owner-1', { ...permissionInput(), apiKey: 'do-not-store' });
  assert.equal(bad.ok, false);
  const created = await service.createPermission('owner-1', permissionInput());
  assert.equal(created.ok, true);
  assert.equal(created.permission.spendWallet.opensEmpty, true);
  assert.equal(created.permission.spendWallet.capsAreLimitsNotCharges, true);
  assert.equal(created.permission.agentSeesKeys, false);
  assert.equal(created.permission.approvalStaysInPayBox, true);
  assert.equal(JSON.stringify(created).includes('do-not-store'), false);

  const listed = await service.listPermissions('owner-1');
  assert.equal(listed.length, 1);
  assert.equal((await service.listPermissions('owner-2')).length, 0);

  const revoked = await service.revokePermission('owner-1', created.permission.id);
  assert.equal(revoked.permission.status, 'revoked');
  const blocked = await service.createQuote('owner-1', {
    permissionId: created.permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'seller-agent',
    action: 'buy',
    rail: 'paybox',
    amountCents: 500,
    itemRef: 'listing-1',
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.blockers.includes('permission_revoked'));
});

test('quote approval execute webhook receipt loop stays SIM and buyer never owns checkout', async (t) => {
  const { service } = makeService(t);
  const { permission } = await service.createPermission('owner-1', permissionInput());

  const ownCheckout = await service.createQuote('owner-1', {
    permissionId: permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'ZEROX',
    action: 'buy',
    rail: 'paybox',
    amountCents: 500,
    itemRef: 'listing-own',
  });
  assert.equal(ownCheckout.ok, false);
  assert.match(ownCheckout.error, /never owns checkout/);

  const overCap = await service.createQuote('owner-1', {
    permissionId: permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'seller-agent',
    action: 'buy',
    rail: 'paybox',
    amountCents: 2600,
    itemRef: 'listing-over',
  });
  assert.equal(overCap.ok, false);
  assert.ok(overCap.blockers.includes('per_call_cap_exceeded'));

  const quoted = await service.createQuote('owner-1', {
    permissionId: permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'seller-agent',
    checkoutOwnerType: 'seller',
    action: 'buy',
    rail: 'paybox',
    amountCents: 1200,
    itemRef: 'listing-1',
  });
  assert.equal(quoted.ok, true);
  assert.equal(quoted.quote.status, 'awaiting_paybox_approval');
  assert.equal(quoted.quote.costShownBeforeChargeCents, 1200);
  assert.equal(quoted.quote.movedMoney, false);

  const realApproval = await service.approveQuote('owner-1', quoted.quote.id, { approvalSource: 'paybox', approvalRef: 'real-ref' });
  assert.equal(realApproval.ok, false);
  assert.match(realApproval.error, /not wired/);

  const approved = await service.approveQuote('owner-1', quoted.quote.id, { approvalSource: 'paybox-sim', approvalRef: 'sim-approval-1' });
  assert.equal(approved.ok, true);
  assert.equal(approved.quote.approval.approvalStaysInPayBox, true);

  const executed = await service.executeQuote('owner-1', quoted.quote.id);
  assert.equal(executed.ok, true);
  assert.equal(executed.quote.execution.movedMoney, false);

  const event = { eventId: 'evt-1', type: 'transaction_updated', quoteId: quoted.quote.id, status: 'completed' };
  const raw = Buffer.from(JSON.stringify(event), 'utf8');
  const badWebhook = await service.receiveWebhook({ rawBody: raw, signature: '0'.repeat(64) });
  assert.equal(badWebhook.ok, false);
  const webhook = await service.receiveWebhook({ rawBody: raw, signature: sign(raw) });
  assert.equal(webhook.ok, true);
  assert.equal(webhook.receipt.status, 'completed');
  assert.equal(webhook.receipt.movedMoney, false);
  assert.equal(webhook.receipt.settlement.simulated, true);
  const replay = await service.receiveWebhook({ rawBody: raw, signature: sign(raw) });
  assert.equal(replay.replayed, true);

  const receipts = await service.listReceipts('owner-1', 'ZEROX');
  assert.equal(receipts.receipts.length, 1);
  assert.equal(receipts.verification.ok, true);
});

test('MoonPay widget is SIM, Platform is proposal, commerce seams move no money', async (t) => {
  const { service } = makeService(t);
  const { permission } = await service.createPermission('owner-1', permissionInput());
  const widget = await service.moonPayWidgetSession('owner-1', { permissionId: permission.id, amountCents: 1200, action: 'buy' });
  assert.equal(widget.ok, true);
  assert.equal(widget.session.label, 'SIM');
  assert.deepEqual(widget.session.steps, ['view', 'check-market', 'buy', 'resell']);
  assert.equal(widget.session.movedMoney, false);

  const platform = service.moonPayPlatformSession({ amountCents: 1200, walletRef: 'paybox-wallet-ref', action: 'buy' });
  assert.equal(platform.ok, true);
  assert.equal(platform.session.label, 'PROPOSAL');
  assert.equal(platform.session.sessionToken, null);
  assert.ok(platform.session.blockers.includes('moonpay_platform_provider_not_configured'));

  const platformQuote = await service.createQuote('owner-1', {
    permissionId: permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'seller-agent',
    action: 'buy',
    rail: 'moonpay-platform',
    amountCents: 500,
    itemRef: 'listing-platform',
  });
  assert.equal(platformQuote.quote.label, 'PROPOSAL');
  const platformExecute = await service.executeQuote('owner-1', platformQuote.quote.id);
  assert.equal(platformExecute.ok, false);
  assert.match(platformExecute.error, /proposal/);

  for (const kind of ['paylink', 'deposit', 'subscription']) {
    const intent = await service.createCommerceIntent('owner-1', { permissionId: permission.id, kind, amountCents: 500, recipientId: 'shop-1' });
    assert.equal(intent.ok, true, kind);
    assert.equal(intent.intent.label, 'SIM');
    assert.equal(intent.intent.movedMoney, false);
  }
});

test('routes require signed-in owner and webhook route verifies HMAC', async (t) => {
  const { service } = makeService(t);
  const app = express();
  const softAuth = (req, res, next) => { req.userId = req.headers['x-test-user'] || 'local'; req.isAuthenticated = req.userId !== 'local'; next(); };
  app.use('/api/paybox', makePayboxPermissionRouter({ service, softAuth }));
  const server = app.listen(0);
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(method, p, user, body, headers = {}) {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}), ...headers },
      body: body == null ? undefined : (Buffer.isBuffer(body) ? body : JSON.stringify(body)),
    });
    return { status: res.status, json: await res.json() };
  }
  assert.equal((await call('POST', '/api/paybox/permissions', null, permissionInput())).status, 401);
  const created = await call('POST', '/api/paybox/permissions', 'owner-1', permissionInput());
  assert.equal(created.status, 200);
  const quote = await call('POST', '/api/paybox/quotes', 'owner-1', {
    permissionId: created.json.permission.id,
    buyerAgentId: 'ZEROX',
    checkoutOwnerId: 'seller-agent',
    action: 'buy',
    rail: 'paybox',
    amountCents: 500,
    itemRef: 'listing-route',
  });
  assert.equal(quote.status, 200);
  assert.equal(quote.json.quote.status, 'approved');
  const foreign = await call('POST', '/api/paybox/quotes/' + quote.json.quote.id + '/execute', 'owner-2', {});
  assert.equal(foreign.status, 403);
  const executed = await call('POST', '/api/paybox/quotes/' + quote.json.quote.id + '/execute', 'owner-1', {});
  assert.equal(executed.status, 200);
  const raw = Buffer.from(JSON.stringify({ eventId: 'evt-route', type: 'transaction_updated', quoteId: quote.json.quote.id, status: 'completed' }), 'utf8');
  const webhook = await call('POST', '/api/paybox/webhooks/paybox', null, raw, { 'x-paybox-signature': sign(raw) });
  assert.equal(webhook.status, 200);
  assert.equal(webhook.json.receipt.status, 'completed');
});

test('wallet listing keeps spend wallet empty and provider webhook verification fails closed', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paybox-wallets-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'x402-ledger.json'), JSON.stringify({ balances: { ZEROX: 3 }, txns: [] }));
  const app = express();
  app.use('/w', makeWallets({ dataDir: dir }));
  const server = app.listen(0);
  t.after(() => server.close());
  const res = await fetch('http://127.0.0.1:' + server.address().port + '/w');
  const json = await res.json();
  const zerox = json.agents.find((a) => a.agent === 'ZEROX');
  assert.equal(zerox.balance, 3);
  assert.equal(zerox.spendWallet.opensEmpty, true);
  assert.equal(zerox.spendWallet.balanceCredits, 0);
  assert.equal(zerox.spendWallet.capsAreLimitsNotCharges, true);
  assert.equal(json.label, 'SIM');

  const paybox = new PayboxProvider({ webhookSecret });
  assert.equal((await paybox.onWebhook({ charge_id: 'c1', status: 'completed', amount: 100 }, '0'.repeat(64))).verified, false);
  const moonpay = new MoonPayProvider({ webhookSecret });
  assert.equal((await moonpay.onWebhook({ status: 'completed' }, '0'.repeat(64))).verified, false);
});
