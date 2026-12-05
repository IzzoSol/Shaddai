'use strict';
/**
 * PIKADON hash-stamp / re-audit-on-edit harness (SIM only, 2026-11-27).
 * Proves the hash-stamp slice without mounting anything: each receipt
 * stamps the audited content hash, the gate compares the stamp with the
 * current content hash, edited content is refused as STALE_AUDIT until a
 * fresh audit stamps the new hash, the stamp survives a durable-store
 * restart, and a tampered stamp fails closed. MOUNT_STATUS stays
 * SIM_NOT_MOUNTED; no route file or server-production.js is edited,
 * required, or mounted here. Temp dirs live under
 * ~/workspace/scratch/pikadon-durable-store/ and are removed per test.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../lib/pikadon-audit-gate');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const durable = require('../lib/pikadon-durable-store');

const BACKEND = path.join(__dirname, '..');
const SCRATCH_ROOT = path.join(__dirname, '..', '..', '..', 'scratch', 'pikadon-durable-store');
const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';
const V1 = 'Garden notes: water the tomatoes twice a week.';
const V2 = 'Garden notes: water the tomatoes three times a week.';

function makeDir(t) {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(SCRATCH_ROOT, 'hash-stamp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const at = (iso) => () => new Date(iso);
function audit(content, { asset = 'asset_1', when = '2026-11-27T02:45:00.000Z', scan } = {}) {
  return gate.auditUpload({ ownerId: OWNER, assetId: asset, kind: 'text', content, scan, now: at(when) });
}
function decide(receipt, content, o = {}) {
  return gate.gateDecision(receipt, { requesterId: OWNER, contentHash: gate.contentHashOf(content), surface: 'library', ...o });
}
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(mw, req) { const res = fakeRes(); let next = false; await mw(req, res, () => { next = true; }); return { req, res, next }; }
function forgedDigest(receipt) {
  return crypto.createHash('sha256').update(JSON.stringify({
    receiptId: receipt.receiptId,
    ownerId: receipt.ownerId,
    assetId: receipt.assetId,
    kind: receipt.kind,
    tier: receipt.tier,
    contentHash: receipt.contentHash,
    verdict: receipt.verdict,
    reasons: receipt.reasons,
    issuedAt: receipt.issuedAt,
  })).digest('hex');
}

test('hash stamp binds audited content: unchanged PASS opens owner-only', () => {
  const r = audit(V1);
  assert.equal(r.verdict, 'PASS');
  assert.equal(gate.receiptIntact(r), true);
  assert.equal(gate.stampedContentHash(r), gate.contentHashOf(V1));
  assert.equal(gate.isStaleAudit(r, gate.contentHashOf(V1)), false);
  const open = decide(r, V1);
  assert.equal(open.ok, true);
  assert.equal(open.status, 200);
  assert.equal(open.verdict, 'PASS');
  assert.equal(decide(r, V1, { surface: 'bazaar' }).ok, true);
  const foreign = decide(r, V1, { requesterId: FOREIGN });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.status, 403);
  assert.equal(foreign.code, 'FOREIGN_OWNER');
});

test('edited content refused STALE_AUDIT: prior PASS no longer opens', () => {
  const r = audit(V1);
  assert.equal(gate.isStaleAudit(r, gate.contentHashOf(V2)), true);
  const stale = decide(r, V2);
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 403);
  assert.equal(stale.code, gate.STALE_AUDIT);
  assert.equal(stale.reason, 'STALE_AUDIT');
  assert.equal(stale.requiresReaudit, true);
  assert.equal(stale.auditedContentHash, gate.contentHashOf(V1));
  assert.equal(stale.currentContentHash, gate.contentHashOf(V2));
  assert.match(stale.message, /re-audit required/);
  // Direct gate middleware surfaces the same distinct code.
  const mw = gate.pikadonAuditGate({ surface: 'library', lookupReceipt: () => r, hashContent: () => gate.contentHashOf(V2) });
  const res = fakeRes();
  let next = false;
  mw({ userId: OWNER, tokenVerified: true }, res, () => { next = true; });
  assert.equal(next, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.pikadon.code, 'STALE_AUDIT');
  assert.equal(res.body.pikadon.requiresReaudit, true);
});

test('re-audit after edit stamps new hash and opens; stamps are content-specific', () => {
  const r1 = audit(V1, { when: '2026-11-27T02:45:00.000Z' });
  const r2 = audit(V2, { when: '2026-11-27T02:46:00.000Z' });
  assert.equal(r2.verdict, 'PASS');
  assert.equal(gate.stampedContentHash(r2), gate.contentHashOf(V2));
  assert.notEqual(r2.receiptId, r1.receiptId);
  assert.equal(decide(r2, V2).ok, true);
  // The old stamp still refuses the edited content, and the new stamp
  // refuses the old content: each PASS covers only its audited hash.
  assert.equal(decide(r1, V2).code, 'STALE_AUDIT');
  assert.equal(decide(r2, V1).code, 'STALE_AUDIT');
  assert.equal(decide(r1, V1).ok, true);
});

test('route middleware surfaces STALE_AUDIT; re-audit reopens via latest receipt', async () => {
  const store = binding.createAsyncReceiptStore();
  const payloadV1 = { title: 'Garden notes', body: 'Water the tomatoes twice a week.' };
  const payloadV2 = { title: 'Garden notes', body: 'Water the tomatoes three times a week.' };
  const r1 = gate.auditUpload({
    ownerId: OWNER, assetId: 'note_1', kind: 'text',
    content: binding.canonicalContentForBinding('library.note.create', payloadV1),
    now: at('2026-11-27T02:45:00.000Z'),
  });
  assert.equal(await store.put(r1), true);
  const mw = binding.createGateMiddleware({ bindingId: 'library.note.create', store });
  const reqFor = (userId, payload, extra = {}) => ({ userId, tokenVerified: true, body: { ...payload, assetId: 'note_1', ...extra } });
  assert.equal((await run(mw, reqFor(OWNER, payloadV1, { pikadonReceiptId: r1.receiptId }))).next, true);
  const stale = await run(mw, reqFor(OWNER, payloadV2, { pikadonReceiptId: r1.receiptId }));
  assert.equal(stale.next, false);
  assert.equal(stale.res.statusCode, 403);
  assert.equal(stale.res.body.pikadon.code, 'STALE_AUDIT');
  assert.equal(stale.res.body.pikadon.requiresReaudit, true);
  // Re-audit the edited payload through the upload hook, then the gate
  // opens for the edited content (explicit new receipt and latest lookup).
  const hook = binding.auditUploadHook({ store, now: at('2026-11-27T02:46:00.000Z') });
  const reaudit = await run(hook, { userId: OWNER, tokenVerified: true, body: { ...payloadV2, bindingId: 'library.note.create', assetId: 'note_1' } });
  assert.equal(reaudit.next, true);
  assert.equal(reaudit.req.pikadonContentHash, binding.contentHashForBinding('library.note.create', payloadV2));
  assert.equal((await run(mw, reqFor(OWNER, payloadV2, { pikadonReceiptId: reaudit.req.pikadonReceiptId }))).next, true);
  assert.equal((await run(mw, reqFor(OWNER, payloadV2))).next, true);
  // The superseded receipt remains stale for the edited content.
  assert.equal((await run(mw, reqFor(OWNER, payloadV2, { pikadonReceiptId: r1.receiptId }))).res.body.pikadon.code, 'STALE_AUDIT');
});

test('hash stamp survives durable-store restart: reopen unchanged, stale on edit', async (t) => {
  const dir = makeDir(t);
  const r = audit(V1);
  assert.equal(await durable.createFileReceiptStore({ dir }).put(r), true);
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, durable.RECEIPTS_FILENAME), 'utf8').trim().split('\n')[0]);
  assert.equal(onDisk.receipt.contentHash, gate.contentHashOf(V1));
  const restarted = durable.createFileReceiptStore({ dir });
  const got = await restarted.getForOwner(r.receiptId, OWNER);
  assert.deepEqual(got, r);
  assert.equal(gate.stampedContentHash(got), gate.contentHashOf(V1));
  assert.equal(decide(got, V1).ok, true);
  assert.equal(decide(got, V2).code, 'STALE_AUDIT');
  assert.equal(await restarted.getForOwner(r.receiptId, FOREIGN), null);
});

test('tampered stamp fails closed: naive edit, forged digest, durable put rejected', async (t) => {
  const r = audit(V1);
  const naive = { ...r, contentHash: gate.contentHashOf(V2) };
  assert.equal(gate.receiptIntact(naive), false);
  assert.equal(decide(naive, V2).status, 503);
  assert.equal(decide(naive, V2).code, 'NO_INTACT_RECEIPT');
  // Recomputing the digest over the forged stamp still fails: the stamp
  // is also bound into the derived receiptId.
  const forged = { ...naive };
  forged.digest = forgedDigest(forged);
  assert.equal(gate.receiptIntact(forged), false);
  assert.equal(decide(forged, V2).ok, false);
  assert.equal(gate.isStaleAudit(forged, gate.contentHashOf(V2)), false); // not stale: not evidence at all
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  assert.equal(await store.put(naive), false);
  assert.equal(await store.put(forged), false);
  assert.equal(await store.size(), 0);
  // Editing the stamp inside the stored chain also fails closed on load.
  assert.equal(await store.put(r), true);
  const file = path.join(dir, durable.RECEIPTS_FILENAME);
  const entry = JSON.parse(fs.readFileSync(file, 'utf8').trim());
  entry.receipt.contentHash = gate.contentHashOf(V2);
  fs.writeFileSync(file, JSON.stringify(entry) + '\n', 'utf8');
  const reloaded = durable.createFileReceiptStore({ dir });
  assert.equal((await reloaded.health()).status, 503);
  assert.equal(await reloaded.getForGate(r.receiptId), null);
});

test('foreign, missing, UNKNOWN, FAIL statuses preserved under edits', () => {
  const pass = audit(V1);
  // Owner check precedes the stamp check: a foreign requester never
  // learns STALE_AUDIT, edited or not.
  assert.equal(decide(pass, V2, { requesterId: FOREIGN }).code, 'FOREIGN_OWNER');
  assert.equal(decide(pass, V2, { requesterId: FOREIGN }).status, 403);
  assert.equal(decide(null, V1).status, 503);
  assert.equal(decide(pass, V1, { requesterId: '' }).status, 401);
  const unknown = audit(V1, { when: '2026-11-27T02:47:00.000Z', scan: () => { throw new Error('scanner down'); } });
  assert.equal(unknown.verdict, 'UNKNOWN');
  assert.equal(decide(unknown, V1).status, 503);
  assert.equal(decide(unknown, V2).status, 503); // UNKNOWN evidence stays 503, never opens
  const fail = audit(V1, { when: '2026-11-27T02:48:00.000Z', scan: () => ({ risk: 'blocked', reasons: ['blocked in test'] }) });
  assert.equal(fail.verdict, 'FAIL');
  assert.equal(decide(fail, V1).status, 403);
  assert.equal(decide(fail, V1).verdict, 'FAIL');
  // A FAIL stamp does not cover edited content either: stale, still 403.
  assert.equal(decide(fail, V2).status, 403);
  assert.equal(decide(fail, V2).code, 'STALE_AUDIT');
});

test('SIM_NOT_MOUNTED stays: hash-stamp slice unmounted, mount grep clean, no network source', () => {
  assert.equal(binding.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  assert.equal(durable.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  const refs = /pikadon-durable-store|createFileReceiptStore|pikadon-audit-gate|pikadon-scanurl|pikadon-hash-stamp|createGateMiddleware|auditUploadHook|auditUrlFields|MOUNT_STATUS|STALE_AUDIT/;
  for (const file of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    assert.ok(!refs.test(fs.readFileSync(path.join(BACKEND, file), 'utf8')), file);
  }
  for (const file of ['pikadon-audit-gate.js', 'pikadon-audit-gate-route-binding.js']) {
    const src = fs.readFileSync(path.join(BACKEND, 'lib', file), 'utf8');
    assert.ok(!/require\(['"](?:node:)?(?:http|https|net|dns)['"]\)/.test(src), file);
    assert.ok(!/fetch\(/.test(src), file);
  }
});
