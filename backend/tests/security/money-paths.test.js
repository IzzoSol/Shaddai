'use strict';
// Money paths: PayBox guard (caps, approvals, live flag, dry-run, idempotency), PayBox routes
// (session-only buyer, idempotent tips, fail-closed admin, webhook HMAC), wallet SIWS checks.
// Run: node --test backend/tests/security/money-paths.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const nodeCrypto = require('crypto');
process.env.NODE_ENV = 'production';
process.env.PAYBOX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-pbx-'));
process.env.JWT_SECRET = nodeCrypto.randomBytes(32).toString('hex');
process.env.ADMIN_TOKEN = nodeCrypto.randomBytes(32).toString('hex');
process.env.X402_DEMO_CREDITS = '50';
delete process.env.PAYBOX_LIVE_ENABLED;
delete process.env.PAYBOX_DRY_RUN;

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const authGuard = require('../../auth-guard');
const pbx = require('../../paybox-guard');

const tokenFor = (uid) => jwt.sign({ uid }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
const ADMIN = { 'x-shaddai-admin': process.env.ADMIN_TOKEN };

test('guard: off by default, live flag required even when enabled', async () => {
  let r = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { amount_usd: 0.5 }, est_cost_usd: 0.5 });
  assert.equal(r.refused, true);
  pbx.setConfig({ enabled: true });
  r = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { amount_usd: 0.5 }, est_cost_usd: 0.5 });
  assert.equal(r.refused, true); assert.match(r.reason, /PAYBOX_LIVE_ENABLED/);
  assert.equal(pbx.mode(), 'off');
});

test('guard: dry-run runs the checks and calls nothing', async () => {
  const r = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { amount_usd: 0.5 }, est_cost_usd: 0.5, dry_run: true });
  assert.equal(r.ok, true); assert.equal(r.dry_run, true); assert.equal(r.would, 'call');
});

test('guard: NaN / negative estimates are refused; args value wins over a low estimate', async () => {
  for (const est of ['abc', -1]) {
    const r = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { amount_usd: 1 }, est_cost_usd: est, dry_run: true });
    assert.equal(r.refused, true);
  }
  const big = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { amount_usd: 400 }, est_cost_usd: 0, dry_run: true });
  assert.equal(big.refused, true); assert.match(big.reason, /per-call cap/);
  assert.equal(pbx.derivedUsd({ token: 'USDC', amount: '3' }), 3);
  assert.equal(pbx.derivedUsd({ token: 'SOL', amount: '3' }), null);
});

test('guard: unknown USD value always needs approval; approvals are bound to the call and single-use', async () => {
  process.env.PAYBOX_LIVE_ENABLED = '1';
  try {
    const args = { token: 'SOL', amount: 1, to: 'x' };
    const r = await pbx.guardedPayboxCall({ tool: 'request_transfer', args, est_cost_usd: 0.1 });
    assert.equal(r.pending, true);
    // not approved yet
    let r2 = await pbx.guardedPayboxCall({ tool: 'request_transfer', args, est_cost_usd: 0.1, approval_id: r.approval_id });
    assert.equal(r2.refused, true);
    pbx.setPendingStatus(r.approval_id, 'approved');
    // different args with the same approval
    r2 = await pbx.guardedPayboxCall({ tool: 'request_transfer', args: { ...args, amount: 50 }, est_cost_usd: 0.1, approval_id: r.approval_id });
    assert.equal(r2.refused, true); assert.match(r2.reason, /does not match/);
    // matching call goes through the gate (no API key on CI, so the upstream call itself fails, nothing recorded)
    r2 = await pbx.guardedPayboxCall({ tool: 'request_transfer', args, est_cost_usd: 0.1, approval_id: r.approval_id });
    assert.equal(r2.ok, false); assert.match(r2.reason, /nothing recorded/);
    // approval is now used
    r2 = await pbx.guardedPayboxCall({ tool: 'request_transfer', args, est_cost_usd: 0.1, approval_id: r.approval_id });
    assert.equal(r2.refused, true);
    assert.equal(pbx.spentToday(), 0);
  } finally { delete process.env.PAYBOX_LIVE_ENABLED; }
});

let server, base;
test.before(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { if (req.url.startsWith('/api/billing/webhook/')) req.rawBody = Buffer.from(buf); } }));
  app.use(authGuard.identityContext);
  app.use('/api/paybox', require('../../paybox-routes'));
  app.use(require('../../wallet-routes'));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());
const call = (method, p, body, headers = {}) => fetch(base + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined })
  .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test('agent-tip: needs a session, ignores body buyer, needs an Idempotency-Key, replays safely', async () => {
  let r = await call('POST', '/api/paybox/agent-tip', { buyerUserId: 'victim', agentCodename: 'ZEROX', amountCredits: 5 });
  assert.equal(r.status, 401);
  const auth = { authorization: 'Bearer ' + tokenFor('user_alice') };
  r = await call('POST', '/api/paybox/agent-tip', { buyerUserId: 'victim', agentCodename: 'ZEROX', amountCredits: 5 }, { ...auth, 'idempotency-key': 'tip_abcdefgh' });
  assert.equal(r.status, 400);
  r = await call('POST', '/api/paybox/agent-tip', { agentCodename: 'ZEROX', amountCredits: 5 }, auth);
  assert.equal(r.status, 400);
  r = await call('POST', '/api/paybox/agent-tip', { agentCodename: 'ZEROX', amountCredits: 2.5 }, { ...auth, 'idempotency-key': 'tip_abcdefgh' });
  assert.equal(r.status, 400);
  const ok = await call('POST', '/api/paybox/agent-tip', { agentCodename: 'ZEROX', amountCredits: 5 }, { ...auth, 'idempotency-key': 'tip_abcdefgh' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.ok, true);
  const again = await call('POST', '/api/paybox/agent-tip', { agentCodename: 'ZEROX', amountCredits: 5 }, { ...auth, 'idempotency-key': 'tip_abcdefgh' });
  assert.equal(again.status, 200); assert.equal(again.body.txId, ok.body.txId);
  assert.equal(again.body.buyerBalance, ok.body.buyerBalance);
});

test('paybox admin routes fail closed; status exposes mode only', async () => {
  for (const [m, p] of [['GET', '/api/paybox/orders'], ['GET', '/api/paybox/approvals'], ['POST', '/api/paybox/approvals/x'], ['POST', '/api/paybox/confirm-order'], ['POST', '/api/paybox/credit/topup']]) {
    assert.ok([401, 403].includes((await call(m, p, m === 'GET' ? null : { decision: 'approved' })).status), p);
  }
  assert.equal((await call('GET', '/api/paybox/approvals', null, ADMIN)).status, 200);
  const s = await call('GET', '/api/paybox/status');
  assert.equal(s.status, 200); assert.ok(['off', 'dry-run', 'live'].includes(s.body.mode));
  assert.equal((await call('GET', '/api/paybox/credit/balance?address=not-an-address')).status, 400);
});

test('wallet SIWS: valid signature works once; altered message and replays fail; bad debit input refused', async () => {
  const { ed25519 } = require('@noble/curves/ed25519');
  const bs58 = require('bs58'); const enc = bs58.encode || bs58.default.encode;
  const sk = ed25519.utils.randomPrivateKey ? ed25519.utils.randomPrivateKey() : ed25519.utils.randomSecretKey();
  const pk = enc(ed25519.getPublicKey(sk));
  const n = (await call('GET', '/api/wallet/nonce')).body;
  const sign = (m) => enc(ed25519.sign(new TextEncoder().encode(m), sk));
  const bad = await call('POST', '/api/wallet/session', { wallet_address: pk, message: n.message + '\nTransfer all', signature: sign(n.message + '\nTransfer all') });
  assert.equal(bad.status, 401);
  const n2 = (await call('GET', '/api/wallet/nonce')).body;
  const good = await call('POST', '/api/wallet/session', { wallet_address: pk, message: n2.message, signature: sign(n2.message) });
  assert.equal(good.status, 200); assert.equal(good.body.verified, true);
  const replay = await call('POST', '/api/wallet/session', { wallet_address: pk, message: n2.message, signature: sign(n2.message) });
  assert.equal(replay.status, 401);
  const tok = good.body.session_token;
  assert.equal((await call('GET', '/api/wallet/me', null, { authorization: 'Bearer ' + jwt.sign({ wallet: pk }, 'shaddai-dev-secret') })).status, 401);
  const d = await call('POST', '/api/wallet/debit', { amount: -5 }, { authorization: 'Bearer ' + tok });
  assert.equal(d.status, 400);
  const c = await call('POST', '/api/wallet/debit', { amount: 1, chain: 'eth' }, { authorization: 'Bearer ' + tok });
  assert.equal(c.status, 400);
});

test('webhook HMAC: exact bytes, prefix ok, wrong secret / tampered body / stale timestamp refused', () => {
  const { verifyWebhookHmac } = require('../../lib/security/webhook-hmac');
  const raw = Buffer.from('{"status":"completed","order_id":"pbo_1"}');
  const sig = nodeCrypto.createHmac('sha256', 's3cret').update(raw).digest('hex');
  assert.equal(verifyWebhookHmac({ raw, signature: sig, secret: 's3cret' }).ok, true);
  assert.equal(verifyWebhookHmac({ raw, signature: 'sha256=' + sig, secret: 's3cret' }).ok, true);
  assert.equal(verifyWebhookHmac({ raw, signature: sig, secret: 'other' }).ok, false);
  assert.equal(verifyWebhookHmac({ raw: Buffer.from(raw.toString().replace('pbo_1', 'pbo_2')), signature: sig, secret: 's3cret' }).ok, false);
  assert.equal(verifyWebhookHmac({ raw, signature: sig, secret: 's3cret', timestamp: Math.floor(Date.now() / 1000) - 3600 }).reason, 'stale');
  assert.equal(verifyWebhookHmac({ raw, signature: 'short', secret: 's3cret' }).ok, false);
  assert.equal(verifyWebhookHmac({ raw, signature: sig, secret: '' }).reason, 'not_configured');
});
