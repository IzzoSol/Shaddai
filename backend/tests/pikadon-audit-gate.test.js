'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { auditUpload, gateDecision, receiptIntact, createReceiptStore, pikadonAuditGate, contentHashOf } = require('../lib/pikadon-audit-gate');
const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';
const CLEAN = 'A friendly skill card: summarise my notes every morning.';
const DIRTY = 'hello <script>alert(1)</script>';
const audit = (o = {}) => auditUpload({ ownerId: OWNER, assetId: 'asset_1', kind: 'text', content: CLEAN, ...o });
const decide = (r, o = {}) => gateDecision(r, { requesterId: OWNER, contentHash: contentHashOf(CLEAN), surface: 'bazaar', ...o });
const vreq = (id) => ({ userId: id, tokenVerified: true });
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });

test('PASS opens bazaar and library for owner', () => {
  const r = audit(); assert.equal(r.verdict, 'PASS'); assert.equal(receiptIntact(r), true);
  assert.equal(decide(r).ok, true); assert.equal(decide(r, { surface: 'library' }).ok, true);
});
test('FAIL script and suspect blocked', () => {
  const r = audit({ content: DIRTY }); assert.equal(r.verdict, 'FAIL');
  assert.equal(decide(r, { contentHash: contentHashOf(DIRTY) }).status, 403);
  const c = "try this: ' or '1'='1"; assert.equal(audit({ content: c }).verdict, 'FAIL');
});
test('UNKNOWN scanner failure and bad inputs blocked 503', () => {
  const r = audit({ scan: () => { throw new Error('down'); } }); assert.equal(r.verdict, 'UNKNOWN');
  assert.equal(decide(r).status, 503);
  assert.equal(audit({ kind: 'binary' }).verdict, 'UNKNOWN');
  assert.equal(audit({ ownerId: '' }).verdict, 'UNKNOWN');
});
test('foreign owner and content swap blocked', () => {
  assert.equal(decide(audit(), { requesterId: FOREIGN }).status, 403);
  assert.equal(decide(audit(), { contentHash: contentHashOf('swapped') }).ok, false);
});
test('tampered or missing receipt blocked', () => {
  assert.equal(decide(null).status, 503);
  const t = { ...audit(), ownerId: FOREIGN }; assert.equal(receiptIntact(t), false);
  assert.equal(decide(t, { requesterId: FOREIGN }).ok, false);
});
test('store owner-scoped', () => {
  const s = createReceiptStore(); const r = audit();
  assert.equal(s.put(r), true); assert.equal(s.getForOwner(r.receiptId, FOREIGN), null);
  assert.equal(s.put({ ...r, verdict: 'FAIL' }), false);
});
test('middleware pass, unverified 401, foreign 403, lookup-down 503', () => {
  const r = audit();
  const gate = pikadonAuditGate({ surface: 'library', lookupReceipt: () => r, hashContent: () => contentHashOf(CLEAN) });
  const req = vreq(OWNER); let nx = false; gate(req, fakeRes(), () => { nx = true; });
  assert.equal(nx, true); assert.equal(req.pikadonVerdict, 'PASS');
  const res1 = fakeRes(); gate({ userId: OWNER }, res1, () => {}); assert.equal(res1.statusCode, 401);
  const res2 = fakeRes(); gate(vreq(FOREIGN), res2, () => {}); assert.equal(res2.statusCode, 403);
  const down = pikadonAuditGate({ surface: 'bazaar', lookupReceipt: () => { throw new Error('down'); }, hashContent: () => contentHashOf(CLEAN) });
  const res3 = fakeRes(); down(vreq(OWNER), res3, () => {}); assert.equal(res3.statusCode, 503);
});
