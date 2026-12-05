'use strict';
/**
 * PIKADON durable receipt-store backing harness (SIM only, 2026-11-27).
 * Proves MOUNT-PLAN.md prerequisite 3 against a file-backed JSONL store
 * in a temp workspace scratch dir: JSON append + hash-chain verify on
 * load, restart persistence, owner-scoped queries, store-down ->
 * UNKNOWN 503 fail-closed, corrupted tail -> fail-closed with reason.
 * No route file or server-production.js is edited, required, or mounted
 * here, and MOUNT_STATUS stays SIM_NOT_MOUNTED.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../lib/pikadon-audit-gate');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const durable = require('../lib/pikadon-durable-store');

const BACKEND = path.join(__dirname, '..');
const SCRATCH_ROOT = path.join(__dirname, '..', '..', '..', 'scratch', 'pikadon-durable-store');
const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';

function makeDir(t) {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  const dir = fs.mkdtempSync(path.join(SCRATCH_ROOT, 'case-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const at = (iso) => () => new Date(iso);
const safeScan = () => ({ risk: 'safe', reasons: [] });
const blockedScan = () => ({ risk: 'blocked', reasons: ['blocked in test'] });
const downScan = () => { throw new Error('scanner down'); };
function receipt({ owner = OWNER, asset = 'asset_1', content = 'plain clean content', scan = safeScan, when = '2026-11-27T02:40:00.000Z' } = {}) {
  return gate.auditUpload({ ownerId: owner, assetId: asset, kind: 'text', content, scan, now: at(when) });
}
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(mw, req) { const res = fakeRes(); let next = false; await mw(req, res, () => { next = true; }); return { req, res, next }; }
function noteSetup() {
  const payload = { title: 'Garden notes', body: 'Water the tomatoes twice a week.' };
  const content = binding.canonicalContentForBinding('library.note.create', payload);
  const pass = receipt({ asset: 'note_1', content });
  const reqFor = (userId, body = payload) => ({ userId, tokenVerified: true, body: { ...body, assetId: 'note_1', pikadonReceiptId: pass.receiptId } });
  return { payload, pass, reqFor };
}

test('file store shape + JSON append: put/get round-trip, hash-chained entries on disk', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  assert.equal(binding.assertDurableReceiptStoreShape(store).ok, true);
  assert.equal((await store.health()).ok, true);
  assert.equal(await store.size(), 0);
  assert.equal(await store.getForGate('pik_missing'), null);
  const r1 = receipt({ when: '2026-11-27T02:40:00.000Z' });
  const r2 = receipt({ asset: 'asset_2', content: 'second clean content', when: '2026-11-27T02:41:00.000Z' });
  assert.equal(await store.put(r1), true);
  assert.equal(await store.put(r2), true);
  assert.equal(await store.size(), 2);
  const got = await store.getForOwner(r1.receiptId, OWNER);
  assert.deepEqual(got, r1);
  got.verdict = 'FAIL'; // reads are clones: mutating one cannot poison the store
  assert.equal((await store.getForOwner(r1.receiptId, OWNER)).verdict, 'PASS');
  const lines = fs.readFileSync(path.join(dir, durable.RECEIPTS_FILENAME), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  const e1 = JSON.parse(lines[0]); const e2 = JSON.parse(lines[1]);
  assert.equal(e1.seq, 1); assert.equal(e1.prevHash, durable.GENESIS_HASH);
  assert.equal(e2.seq, 2); assert.equal(e2.prevHash, e1.entryHash);
  assert.equal(e1.entryHash, durable.entryHashOf(e1.prevHash, e1.seq, e1.receipt));
  assert.equal(e2.entryHash, durable.entryHashOf(e2.prevHash, e2.seq, e2.receipt));
  assert.equal(gate.receiptIntact(e1.receipt), true);
});

test('restart persistence: new instance re-verifies chain and gate opens for owner only', async (t) => {
  const dir = makeDir(t);
  const { payload, pass, reqFor } = noteSetup();
  assert.equal(await durable.createFileReceiptStore({ dir }).put(pass), true);
  const restarted = durable.createFileReceiptStore({ dir });
  assert.equal(await restarted.size(), 1);
  assert.deepEqual(await restarted.getForOwner(pass.receiptId, OWNER), pass);
  const mw = binding.createGateMiddleware({ bindingId: 'library.note.create', store: restarted });
  const ok = await run(mw, reqFor(OWNER));
  assert.equal(ok.next, true);
  assert.equal(ok.req.pikadonReceiptId, pass.receiptId);
  const foreign = await run(mw, reqFor(FOREIGN));
  assert.equal(foreign.next, false);
  assert.equal(foreign.res.statusCode, 403);
  const swapped = await run(mw, reqFor(OWNER, { ...payload, body: 'Edited after audit.' }));
  assert.equal(swapped.next, false);
  assert.equal(swapped.res.statusCode, 403);
});

test('owner-scope queries: foreign reads null, latest-per-asset and history owner-scoped', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  const older = receipt({ when: '2026-11-27T02:40:00.000Z' });
  const newer = receipt({ content: 'revised clean content', scan: blockedScan, when: '2026-11-27T02:42:00.000Z' });
  const foreign = receipt({ owner: FOREIGN, when: '2026-11-27T02:43:00.000Z' });
  for (const r of [older, newer, foreign]) assert.equal(await store.put(r), true);
  assert.equal(await store.getForOwner(older.receiptId, FOREIGN), null);
  assert.equal((await store.getForGate(older.receiptId)).ownerId, OWNER); // server-side gate lookup only
  assert.equal((await store.getLatestForAsset(OWNER, 'asset_1')).receiptId, newer.receiptId);
  assert.equal((await store.getLatestForAsset(FOREIGN, 'asset_1')).receiptId, foreign.receiptId);
  assert.equal(await store.getLatestForAsset(OWNER, 'no_such_asset'), null);
  const mine = await store.listForOwner(OWNER);
  assert.equal(mine.length, 2);
  assert.ok(mine.every((r) => r.ownerId === OWNER));
  assert.equal(mine[0].receiptId, newer.receiptId);
  assert.equal((await store.listForOwner(FOREIGN)).length, 1);
  assert.deepEqual(await store.listForOwner(''), []);
});

test('put rejects non-intact receipts; FAIL/UNKNOWN stored as evidence but never open gate', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  const pass = receipt({});
  assert.equal(await store.put({ ...pass, verdict: 'FAIL' }), false); // digest no longer matches
  assert.equal(await store.put(null), false);
  assert.equal(await store.size(), 0);
  const fail = receipt({ scan: blockedScan, when: '2026-11-27T02:44:00.000Z' });
  const unknown = receipt({ scan: downScan, when: '2026-11-27T02:45:00.000Z' });
  assert.equal(fail.verdict, 'FAIL'); assert.equal(unknown.verdict, 'UNKNOWN');
  assert.equal(await store.put(fail), true);
  assert.equal(await store.put(unknown), true);
  assert.equal(await store.put(fail), true); // idempotent re-put, no duplicate line
  assert.equal(await store.size(), 2);
  const hash = gate.contentHashOf('plain clean content');
  assert.equal(gate.gateDecision(await store.getForGate(fail.receiptId), { requesterId: OWNER, contentHash: hash, surface: 'library' }).status, 403);
  assert.equal(gate.gateDecision(await store.getForGate(unknown.receiptId), { requesterId: OWNER, contentHash: hash, surface: 'library' }).status, 503);
});

test('hash chain verify on load: tampered middle entry fails closed, no partial prefix served', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  const rs = [receipt({ when: '2026-11-27T02:40:00.000Z' }), receipt({ asset: 'asset_2', when: '2026-11-27T02:41:00.000Z' }), receipt({ asset: 'asset_3', when: '2026-11-27T02:42:00.000Z' })];
  for (const r of rs) assert.equal(await store.put(r), true);
  const file = path.join(dir, durable.RECEIPTS_FILENAME);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const tampered = JSON.parse(lines[1]); tampered.receipt.tier = 'pro'; lines[1] = JSON.stringify(tampered);
  fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
  const reloaded = durable.createFileReceiptStore({ dir });
  const health = await reloaded.health();
  assert.equal(health.ok, false);
  assert.equal(health.status, 503);
  assert.equal(health.verdict, 'UNKNOWN');
  assert.match(health.reason, /corrupted entry at line 2/);
  assert.equal(await reloaded.getForGate(rs[0].receiptId), null); // intact prefix is not trusted either
  assert.equal(await reloaded.put(receipt({ asset: 'asset_4', when: '2026-11-27T02:46:00.000Z' })), false);
  assert.equal(await reloaded.size(), 0);
});

test('corrupted tail fails closed with reason: truncated last line closes the gate 503 UNKNOWN', async (t) => {
  const dir = makeDir(t);
  const { pass, reqFor } = noteSetup();
  assert.equal(await durable.createFileReceiptStore({ dir }).put(pass), true);
  fs.appendFileSync(path.join(dir, durable.RECEIPTS_FILENAME), '{"seq":2,"prevHash":"abc', 'utf8');
  const reloaded = durable.createFileReceiptStore({ dir });
  const health = await reloaded.health();
  assert.equal(health.ok, false);
  assert.equal(health.status, 503);
  assert.equal(health.verdict, 'UNKNOWN');
  assert.match(health.reason, /corrupted tail at line 2/);
  const mw = binding.createGateMiddleware({ bindingId: 'library.note.create', store: reloaded });
  const out = await run(mw, reqFor(OWNER));
  assert.equal(out.next, false); // the stored PASS no longer opens anything
  assert.equal(out.res.statusCode, 503);
  assert.equal(out.res.body.pikadon.verdict, 'UNKNOWN');
});

test('store-down is UNKNOWN 503 fail-closed: hook and gate never call next', async (t) => {
  const dir = makeDir(t);
  const blocker = path.join(dir, 'blocker');
  fs.writeFileSync(blocker, 'not a directory', 'utf8');
  const down = durable.createFileReceiptStore({ filePath: path.join(blocker, durable.RECEIPTS_FILENAME) });
  const health = await down.health();
  assert.equal(health.ok, false);
  assert.equal(health.status, 503);
  assert.equal(health.verdict, 'UNKNOWN');
  assert.match(health.reason, /store unavailable/);
  assert.equal(await down.put(receipt({})), false);
  assert.equal(await down.getForGate('pik_any'), null);
  assert.equal(await down.getForOwner('pik_any', OWNER), null);
  assert.equal(await down.size(), 0);
  const hook = await run(binding.auditUploadHook({ store: down }), { userId: OWNER, tokenVerified: true, body: { assetId: 'asset_hook', content: 'plain text upload' } });
  assert.equal(hook.next, false);
  assert.equal(hook.res.statusCode, 503);
  assert.equal(hook.res.body.pikadon.verdict, 'UNKNOWN');
  const { reqFor } = noteSetup();
  const gated = await run(binding.createGateMiddleware({ bindingId: 'library.note.create', store: down }), reqFor(OWNER));
  assert.equal(gated.next, false);
  assert.equal(gated.res.statusCode, 503);
  assert.equal(gated.res.body.pikadon.verdict, 'UNKNOWN');
  const unconfigured = await durable.createFileReceiptStore({}).health();
  assert.equal(unconfigured.status, 503);
  assert.match(unconfigured.reason, /not configured/);
});

test('missing file loads as empty chain; first put creates the genesis entry', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  const health = await store.health();
  assert.equal(health.ok, true);
  assert.equal(health.entries, 0);
  assert.equal(health.lastHash, durable.GENESIS_HASH);
  assert.equal(fs.existsSync(path.join(dir, durable.RECEIPTS_FILENAME)), false);
  assert.equal(await store.put(receipt({})), true);
  const lines = fs.readFileSync(path.join(dir, durable.RECEIPTS_FILENAME), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).prevHash, durable.GENESIS_HASH);
});

test('append-only: later puts append lines without rewriting earlier entries', async (t) => {
  const dir = makeDir(t);
  const store = durable.createFileReceiptStore({ dir });
  const file = path.join(dir, durable.RECEIPTS_FILENAME);
  assert.equal(await store.put(receipt({ when: '2026-11-27T02:40:00.000Z' })), true);
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(await store.put(receipt({ asset: 'asset_2', when: '2026-11-27T02:41:00.000Z' })), true);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.startsWith(before));
  assert.equal(after.trim().split('\n').length, 2);
});

test('SIM_NOT_MOUNTED stays: durable module unmounted, mount grep clean, no network source', () => {
  assert.equal(durable.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  assert.equal(binding.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  const refs = /pikadon-durable-store|createFileReceiptStore|pikadon-audit-gate|pikadon-scanurl|createGateMiddleware|auditUploadHook|auditUrlFields|MOUNT_STATUS/;
  for (const file of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    assert.ok(!refs.test(fs.readFileSync(path.join(BACKEND, file), 'utf8')), file);
  }
  const src = fs.readFileSync(path.join(BACKEND, 'lib', 'pikadon-durable-store.js'), 'utf8');
  assert.ok(!/require\(['"](?:node:)?(?:http|https|net|dns)['"]\)/.test(src));
  assert.ok(!/fetch\(/.test(src));
});
