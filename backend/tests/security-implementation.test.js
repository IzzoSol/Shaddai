'use strict';
/**
 * Security implementation harness (2026-11-30).
 * Proves hashed session storage/rotation/revocation, HMAC request
 * signing with replay protection, PayBox receipt-chain tamper failure,
 * wallet commitments/seals, and marketplace anti-scam trade proofs.
 * Local only: no network, no live money movement, no real secrets.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const core = require('../lib/security-core');
const sessions = require('../lib/session-store');
const market = require('../lib/marketplace-security');
const paybox = require('../lib/paybox-settle');

const SCRATCH_ROOT = path.join(__dirname, '..', '..', '..', 'scratch', 'security-implementation');
function makeDir(t) {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(SCRATCH_ROOT, 'case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const secret = () => crypto.randomBytes(32);

test('session store persists hashes only and restores by raw token', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'sessions.json');
  let now = 1_700_000_000_000;
  const store = sessions.createSessionStore({ file, now: () => now, ttlMs: 60_000 });
  const created = store.create({ userId: 'alice', displayName: 'Alice', tier: 'free' });
  assert.ok(created.token.length >= 64);
  const onDisk = fs.readFileSync(file, 'utf8');
  assert.equal(onDisk.includes(created.token), false);
  assert.equal(onDisk.includes(sessions.hashSessionToken(created.token)), true);
  assert.equal(created.session.tokenHash, undefined);
  const restored = sessions.createSessionStore({ file, now: () => now, ttlMs: 60_000 });
  assert.equal(restored.getPublicByToken(created.token).userId, 'alice');
  now += 61_000;
  assert.equal(restored.getPublicByToken(created.token), null);
  assert.equal(restored.lookup(created.token).status, 'expired');
});

test('session rotation revokes the old token and preserves absolute expiry', () => {
  let now = 1_700_000_000_000;
  const store = sessions.createSessionStore({ now: () => now, ttlMs: 10_000, absoluteTtlMs: 25_000 });
  const first = store.create({ userId: 'bob' });
  now += 5_000;
  const rotated = store.rotate(first.token);
  assert.ok(rotated.token);
  assert.notEqual(rotated.token, first.token);
  assert.equal(store.getPublicByToken(first.token), null);
  assert.equal(store.lookup(first.token).status, 'revoked');
  assert.equal(store.getPublicByToken(rotated.token).userId, 'bob');
  assert.equal(rotated.record.absoluteExpiresAt, first.record.absoluteExpiresAt);
  now += 21_000;
  assert.equal(store.rotate(rotated.token), null);
});

test('session revocation and revoke-all fail closed', () => {
  const store = sessions.createSessionStore({ now: () => 1_700_000_000_000 });
  const a = store.create({ userId: 'carol' });
  const b = store.create({ userId: 'carol' });
  const c = store.create({ userId: 'dave' });
  assert.equal(store.revoke(a.token), true);
  assert.equal(store.getPublicByToken(a.token), null);
  assert.equal(store.revokeAll('carol'), 1);
  assert.equal(store.getPublicByToken(b.token), null);
  assert.equal(store.getPublicByToken(c.token).userId, 'dave');
});

test('legacy raw-token sessions migrate in memory and persist hashes on write', (t) => {
  const dir = makeDir(t);
  const file = path.join(dir, 'sessions.json');
  const raw = 'legacy-raw-token-value';
  const now = 1_700_000_000_000;
  fs.writeFileSync(file, JSON.stringify({
    [raw]: { token: raw, userId: 'legacy-user', displayName: 'Legacy', tier: 'free', createdAt: new Date(now).toISOString(), expiresAt: now + 60_000, lastActive: now },
  }));
  const before = fs.readFileSync(file, 'utf8');
  const store = sessions.createSessionStore({ file, now: () => now });
  assert.equal(fs.readFileSync(file, 'utf8'), before); // load alone rewrites nothing
  assert.equal(store.getPublicByToken(raw, { touch: false }).userId, 'legacy-user');
  store.create({ userId: 'new-user' });
  const after = fs.readFileSync(file, 'utf8');
  assert.equal(after.includes(raw), false);
  assert.equal(after.includes(sessions.hashSessionToken(raw)), true);
});

test('signed requests verify, and tamper/stale/replay all fail', () => {
  const key = secret();
  const nonceStore = core.createNonceStore();
  const now = 1_700_000_000_000;
  const signed = core.signRequest({ secret: key, method: 'POST', path: '/api/billing/upgrade', timestamp: now, body: { token: 'x', newTier: 'pro' } });
  const base = { secret: key, method: 'POST', path: '/api/billing/upgrade', timestamp: signed.timestamp, nonce: signed.nonce, body: { token: 'x', newTier: 'pro' }, signature: signed.signature, now, nonceStore };
  assert.equal(core.verifySignedRequest(base).ok, true);
  assert.equal(core.verifySignedRequest(base).code, 'REPLAYED_NONCE');
  const tampered = core.signRequest({ secret: key, method: 'POST', path: '/api/billing/upgrade', timestamp: now, body: { token: 'x', newTier: 'pro' } });
  assert.equal(core.verifySignedRequest({ ...base, nonce: tampered.nonce, signature: tampered.signature, body: { token: 'x', newTier: 'enterprise' } }).code, 'BAD_SIGNATURE');
  const stale = core.signRequest({ secret: key, method: 'POST', path: '/api/billing/upgrade', timestamp: now - 10 * 60 * 1000, body: {} });
  assert.equal(core.verifySignedRequest({ secret: key, method: 'POST', path: '/api/billing/upgrade', timestamp: stale.timestamp, nonce: stale.nonce, body: {}, signature: stale.signature, now, nonceStore }).code, 'STALE_TIMESTAMP');
});

test('signed-request middleware enforces only when switched on', () => {
  const key = secret();
  const mw = core.requireSignedRequest({ enforce: true, secret: key });
  const body = { ok: true };
  const signed = core.signRequest({ secret: key, method: 'POST', path: '/api/session/abc/rotate', body });
  const mkReq = () => ({
    method: 'POST',
    originalUrl: '/api/session/abc/rotate',
    body,
    headers: {
      'x-shaddai-timestamp': String(signed.timestamp),
      'x-shaddai-nonce': signed.nonce,
      'x-shaddai-signature': signed.signature,
    },
  });
  const mkRes = () => ({ code: 200, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } });
  let next = false;
  mw(mkReq(), mkRes(), () => { next = true; });
  assert.equal(next, true);
  const res2 = mkRes();
  mw(mkReq(), res2, () => { next = true; });
  assert.equal(res2.code, 401);
  assert.equal(res2.body.code, 'REPLAYED_NONCE');
});

test('receipt chain verifies and tamper/deletion/forged-auth fail', () => {
  const key = secret();
  const chain = core.createReceiptChain({ secret: key });
  chain.append({ id: 'r1', amount: 10, user: 'alice' });
  chain.append({ id: 'r2', amount: 20, user: 'bob' });
  chain.append({ id: 'r3', amount: 30, user: 'carol' });
  assert.equal(chain.verify().ok, true);
  const tampered = chain.list();
  tampered[1] = { ...tampered[1], amount: 999 };
  const tamperVerdict = core.verifyReceiptChain(tampered, { secret: key });
  assert.equal(tamperVerdict.ok, false);
  assert.ok(tamperVerdict.errors.some((e) => e.code === 'HASH_MISMATCH'));
  const deleted = chain.list();
  deleted.splice(1, 1);
  assert.equal(core.verifyReceiptChain(deleted, { secret: key }).ok, false);
  const forged = chain.list();
  forged[0] = { ...forged[0], auth: '0'.repeat(64) };
  assert.ok(core.verifyReceiptChain(forged, { secret: key }).errors.some((e) => e.code === 'AUTH_MISMATCH'));
});

test('paybox receipt chain is gated off by default and verifies when built', () => {
  assert.equal(paybox.receiptChainEnabled({}), false);
  assert.equal(paybox.receiptChainEnabled({ SHADDAI_PAYBOX_RECEIPT_CHAIN: '1' }), true);
  const key = secret();
  const receipts = [];
  receipts.push(paybox.chainPayboxReceipt({ id: 'p1', amount: 5, user: 'alice', seller: 'ZEROX' }, receipts, { secret: key }));
  receipts.push(paybox.chainPayboxReceipt({ id: 'p2', amount: 7, user: 'bob', seller: 'ZEROX' }, receipts, { secret: key }));
  assert.equal(paybox.verifyPayboxReceipts(receipts, { secret: key }).ok, true);
  const bad = receipts.map((r) => ({ ...r }));
  bad[0].amount = 500;
  assert.equal(paybox.verifyPayboxReceipts(bad, { secret: key }).ok, false);
});

test('commitments hide low-entropy values and seals fail on tamper', () => {
  const value = { user: 'alice', balance: 42, at: '2026-11-30T00:00:00.000Z' };
  const { commitment, salt } = core.commitValue(value);
  assert.equal(core.verifyCommitment(value, salt, commitment), true);
  assert.equal(core.verifyCommitment({ ...value, balance: 43 }, salt, commitment), false);
  const sealed = paybox.sealWalletRecord('security-test-user', { at: '2026-11-30T00:00:00.000Z' });
  assert.equal(paybox.verifyWalletRecord(sealed).ok, true);
  assert.equal(paybox.verifyWalletRecord({ ...sealed, balance: sealed.balance + 1 }).ok, false);
});

test('marketplace audit passes clean listings and fails secrets/hash changes', () => {
  const listing = { id: 'bz_test', seller: 'alice', name: 'Test skill', kind: 'skill', skillId: 'tool-protocol', price: 25, desc: 'fixture', image: null, status: 'live', at: 1_700_000_000_000 };
  const sealed = market.sealListing(listing);
  assert.equal(market.verifyListing(sealed, { buyerId: 'bob' }).ok, true);
  assert.equal(market.verifyListing({ ...sealed, price: 1 }, { buyerId: 'bob' }).ok, false);
  const secretAudit = market.auditListing(listing, { raw: { apiKey: 'do-not-store-this' } });
  assert.equal(secretAudit.ok, false);
  assert.ok(secretAudit.blockers.includes('SECRET_FIELD_PRESENT'));
  assert.equal(JSON.stringify(secretAudit).includes('do-not-store-this'), false);
  assert.ok(market.auditListing(listing, { buyerId: 'alice' }).blockers.includes('SELF_DEALING'));
});

test('trade offers reset accepts on change and settle only on current hash', () => {
  const listing = { id: 'bz_trade', seller: 'alice', name: 'Trade fixture', kind: 'item', price: 25, desc: '', image: null, status: 'live', at: 1_700_000_000_000 };
  const offer = market.createTradeOffer({ listing, buyerId: 'bob', sellerId: 'alice', terms: { price: 25 } });
  assert.equal(market.acceptTradeOffer(offer, 'buyer', '0'.repeat(64)).code, 'STALE_OFFER');
  assert.equal(market.acceptTradeOffer(offer, 'seller', offer.offerHash).ok, true);
  assert.equal(market.acceptTradeOffer(offer, 'buyer', offer.offerHash).ok, true);
  assert.equal(market.canSettleTrade(offer, { listing }).ok, true);
  const changed = market.changeTradeOffer(offer, { terms: { price: 24 } });
  assert.equal(changed.accepts.buyer, false);
  assert.equal(changed.accepts.seller, false);
  assert.equal(market.canSettleTrade(changed, { listing }).ok, false);
  assert.equal(market.acceptTradeOffer(changed, 'buyer', offer.offerHash).code, 'STALE_OFFER');
});

test('trade receipts verify party proofs and fail on tamper', () => {
  const listing = { id: 'bz_receipt', seller: 'alice', name: 'Receipt fixture', kind: 'item', price: 25, desc: '', image: null, status: 'live', at: 1_700_000_000_000 };
  const offer = market.createTradeOffer({ listing, buyerId: 'bob', sellerId: 'alice', terms: { price: 25 } });
  market.acceptTradeOffer(offer, 'seller', offer.offerHash);
  market.acceptTradeOffer(offer, 'buyer', offer.offerHash);
  const receipt = market.createTradeReceipt(offer, { txId: 'tx_test', amount: 25, fee: 1.25, net: 23.75, at: '2026-11-30T00:00:00.000Z' });
  assert.equal(market.verifyTradeReceipt(receipt).ok, true);
  assert.equal(market.verifyTradeReceipt({ ...receipt, amount: 1 }).ok, false);
  assert.equal(market.verifyTradeReceipt({ ...receipt, partyProofs: { ...receipt.partyProofs, buyer: '0'.repeat(64) } }).code, 'BUYER_PROOF_MISMATCH');
});
