'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../lib/pikadon-audit-gate');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const BACKEND = path.join(__dirname, '..');

const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';
const CLEAN = 'A friendly skill card: summarise my notes every morning.';
const DIRTY = 'hello <script>alert(1)</script>';
const vreq = (id, body = {}, params = {}) => ({ userId: id, tokenVerified: true, body, params });
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(mw, req) { const res = fakeRes(); let next = false; await mw(req, res, () => { next = true; }); return { req, res, next }; }
function receiptFor(bindingId, assetId, payload, asset = null, o = {}) {
  return gate.auditUpload({ ownerId: OWNER, assetId, kind: 'text', content: binding.canonicalContentForBinding(bindingId, payload, asset), ...o });
}

test('session owner binding ignores caller-named owner fields and unverified is 401', async () => {
  const store = binding.createAsyncReceiptStore();
  const hook = binding.auditUploadHook({ store });
  const req = vreq(OWNER, { ownerId: FOREIGN, user: FOREIGN, seller: FOREIGN, assetId: 'asset_1', kind: 'text', content: CLEAN });
  const out = await run(hook, req);
  assert.equal(out.next, true);
  assert.equal(req.pikadonReceipt.ownerId, OWNER);
  assert.equal(await store.getForOwner(req.pikadonReceiptId, FOREIGN), null);
  const bad = await run(hook, { userId: OWNER, body: { assetId: 'asset_2', kind: 'text', content: CLEAN } });
  assert.equal(bad.res.statusCode, 401);
  assert.equal(await store.size(), 1);
});

test('durable receipt store shape is async, owner-scoped, restart-readable, fail-closed', async () => {
  const backing = [];
  const opts = { load: async () => backing, save: async (rows) => { backing.splice(0, backing.length, ...rows); } };
  const store = binding.createAsyncReceiptStore(opts);
  assert.equal(binding.assertDurableReceiptStoreShape(store).ok, true);
  const r = receiptFor('library.note.create', 'note_1', { title: 'T', body: CLEAN });
  assert.equal(await store.put(r), true);
  assert.equal(await store.put({ ...r, verdict: 'FAIL' }), false);
  const restarted = binding.createAsyncReceiptStore(opts);
  assert.equal((await restarted.getForOwner(r.receiptId, OWNER)).receiptId, r.receiptId);
  assert.equal(await restarted.getForOwner(r.receiptId, FOREIGN), null);
  assert.equal((await restarted.getForGate(r.receiptId)).ownerId, OWNER);
  assert.equal((await restarted.getLatestForAsset(OWNER, 'note_1')).receiptId, r.receiptId);
  assert.equal(await restarted.getLatestForAsset(FOREIGN, 'note_1'), null);
  const down = binding.createAsyncReceiptStore({ load: async () => { throw new Error('down'); } });
  assert.equal(await down.put(r), false);
  assert.equal(await down.getForOwner(r.receiptId, OWNER), null);
});

test('upload hook PASS next, FAIL 403, UNKNOWN 503, store-down 503', async () => {
  const store = binding.createAsyncReceiptStore();
  const hook = binding.auditUploadHook({ store });
  const pass = await run(hook, vreq(OWNER, { assetId: 'asset_1', kind: 'text', content: CLEAN }));
  assert.equal(pass.next, true);
  const fail = await run(hook, vreq(OWNER, { assetId: 'asset_2', kind: 'text', content: DIRTY }));
  assert.equal(fail.res.statusCode, 403);
  assert.equal(fail.res.body.pikadon.verdict, 'FAIL');
  const unknownHook = binding.auditUploadHook({ store, audit: (args) => gate.auditUpload({ ...args, scan: () => { throw new Error('down'); } }) });
  const unknown = await run(unknownHook, vreq(OWNER, { assetId: 'asset_3', kind: 'text', content: CLEAN }));
  assert.equal(unknown.res.statusCode, 503);
  const downStore = binding.createAsyncReceiptStore({ save: async () => { throw new Error('down'); } });
  const down = await run(binding.auditUploadHook({ store: downStore }), vreq(OWNER, { assetId: 'asset_4', kind: 'text', content: CLEAN }));
  assert.equal(down.res.statusCode, 503);
});

test('Library wiring stub: PASS opens, swap/foreign 403, unverified 401, missing 503', async () => {
  const store = binding.createAsyncReceiptStore();
  const payload = { title: 'Morning', body: CLEAN };
  const r = receiptFor('library.note.create', 'note_1', payload);
  await store.put(r);
  const mw = binding.createGateMiddleware({ bindingId: 'library.note.create', store });
  const ok = await run(mw, vreq(OWNER, { ...payload, assetId: 'note_1', pikadonReceiptId: r.receiptId }));
  assert.equal(ok.next, true);
  assert.equal((await run(mw, vreq(OWNER, { title: 'Morning', body: 'swapped', assetId: 'note_1', pikadonReceiptId: r.receiptId }))).res.statusCode, 403);
  assert.equal((await run(mw, vreq(FOREIGN, { ...payload, assetId: 'note_1', pikadonReceiptId: r.receiptId }))).res.statusCode, 403);
  assert.equal((await run(mw, { userId: OWNER, body: { ...payload, assetId: 'note_1', pikadonReceiptId: r.receiptId } })).res.statusCode, 401);
  const missing = binding.createGateMiddleware({ bindingId: 'library.note.create', store: binding.createAsyncReceiptStore() });
  assert.equal((await run(missing, vreq(OWNER, { ...payload, assetId: 'note_1' }))).res.statusCode, 503);
});

test('Gallery wiring stub: save uses library surface, list uses stored receipt and bazaar surface', async () => {
  const store = binding.createAsyncReceiptStore();
  const payload = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: { topic: 'morning' } };
  const r = receiptFor('gallery.save', 'gal_1', payload);
  await store.put(r);
  const saveMw = binding.createGateMiddleware({ bindingId: 'gallery.save', store });
  assert.equal((await run(saveMw, vreq(OWNER, { ...payload, assetId: 'gal_1', pikadonReceiptId: r.receiptId }))).next, true);
  const item = { id: 'gal_1', user: OWNER, ...payload, pikadonReceiptId: r.receiptId };
  const listMw = binding.createGateMiddleware({ bindingId: 'gallery.list', store, loadAsset: async () => item });
  assert.equal((await run(listMw, vreq(OWNER, { price: 10 }, { id: 'gal_1' }))).next, true);
  assert.equal((await run(listMw, vreq(FOREIGN, { price: 10 }, { id: 'gal_1' }))).res.statusCode, 403);
  const changedMw = binding.createGateMiddleware({ bindingId: 'gallery.list', store, loadAsset: async () => ({ ...item, title: 'Changed' }) });
  assert.equal((await run(changedMw, vreq(OWNER, { price: 10 }, { id: 'gal_1' }))).res.statusCode, 403);
  const missingMw = binding.createGateMiddleware({ bindingId: 'gallery.list', store, loadAsset: async () => null });
  assert.equal((await run(missingMw, vreq(OWNER, { price: 10 }, { id: 'gal_missing' }))).res.statusCode, 404);
});

test('Bazaar wiring stub: seller field ignored, PASS opens, FAIL and wrong asset 403', async () => {
  const store = binding.createAsyncReceiptStore();
  const payload = { name: 'Morning notes skill', kind: 'skill', desc: CLEAN, image: null };
  const r = receiptFor('bazaar.listItem', 'bz_draft_1', payload);
  await store.put(r);
  const mw = binding.createGateMiddleware({ bindingId: 'bazaar.listItem', store });
  const ok = await run(mw, vreq(OWNER, { ...payload, assetId: 'bz_draft_1', seller: FOREIGN, pikadonReceiptId: r.receiptId }));
  assert.equal(ok.next, true);
  assert.equal(ok.req.pikadonReceiptId, r.receiptId);
  assert.equal((await run(mw, vreq(OWNER, { ...payload, assetId: 'bz_other', pikadonReceiptId: r.receiptId }))).res.statusCode, 403);
  const dirtyPayload = { ...payload, desc: DIRTY };
  const dirty = receiptFor('bazaar.listItem', 'bz_draft_2', dirtyPayload);
  await store.put(dirty);
  assert.equal((await run(mw, vreq(OWNER, { ...dirtyPayload, assetId: 'bz_draft_2', pikadonReceiptId: dirty.receiptId }))).res.statusCode, 403);
});

test('mount plan descriptors are SIM_NOT_MOUNTED and point at real route files', () => {
  assert.equal(binding.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  const ids = binding.ROUTE_BINDINGS.map((b) => b.id);
  for (const id of ['upload.audit', 'library.note.create', 'library.book.create', 'gallery.save', 'gallery.list', 'gallery.mint', 'bazaar.listItem']) assert.ok(ids.includes(id), id);
  for (const b of binding.ROUTE_BINDINGS) {
    assert.equal(b.status, 'SIM_NOT_MOUNTED');
    assert.ok(b.surface === null || gate.SURFACES.includes(b.surface), b.id);
    assert.equal(fs.existsSync(path.join(BACKEND, b.sourceFile)), true, b.sourceFile);
  }
  for (const field of ['receiptId', 'ownerId', 'assetId', 'contentHash', 'verdict', 'digest']) assert.ok(binding.DURABLE_RECEIPT_STORE_SHAPE.requiredFields.includes(field), field);
  assert.match(JSON.stringify(binding.MOUNT_PLAN), /softAuth/);
  assert.match(JSON.stringify(binding.MOUNT_PLAN), /scanUrl/);
});
