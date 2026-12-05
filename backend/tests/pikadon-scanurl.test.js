'use strict';
/**
 * PIKADON scanUrl URL-field coverage (SIM/local, 2026-11-27).
 * SIM_NOT_MOUNTED: exercises lib/pikadon-scanurl.js against the existing
 * audit gate + async receipt store. No real network fetch — hostname
 * resolution is a stub resolver only; scanUrl itself is lexical/pure.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const gate = require('../lib/pikadon-audit-gate');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const scanurl = require('../lib/pikadon-scanurl');
const BACKEND = path.join(__dirname, '..');

const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';
const CLEAN = 'A friendly skill card: summarise my notes every morning.';
const vreq = (id, body = {}, params = {}) => ({ userId: id, tokenVerified: true, body, params });
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(mw, req) { const res = fakeRes(); let next = false; await mw(req, res, () => { next = true; }); return { req, res, next }; }
const decide = (r, bindingId, payload, o = {}) => gate.gateDecision(r, {
  requesterId: OWNER, contentHash: binding.contentHashForBinding(bindingId, payload), surface: 'library', ...o,
});
const textOnlyReceipt = (bindingId, assetId, payload) => gate.auditUpload({
  ownerId: OWNER, assetId, kind: 'text', content: binding.canonicalContentForBinding(bindingId, payload),
});

test('direct scanUrl verdicts: safe PASS opens gate, blocked/suspect FAIL 403', () => {
  const safe = scanurl.auditSingleUrl({ ownerId: OWNER, assetId: 'url_1', url: 'https://example.com/notes' });
  assert.equal(safe.verdict, 'PASS');
  assert.equal(gate.receiptIntact(safe), true);
  const open = gate.gateDecision(safe, { requesterId: OWNER, contentHash: gate.contentHashOf('https://example.com/notes'), surface: 'bazaar' });
  assert.equal(open.ok, true);
  for (const bad of ['javascript:alert(1)', 'http://169.254.169.254/latest/meta-data/', 'http://127.0.0.1/admin', 'https://bit.ly/abc', 'not a url']) {
    const r = scanurl.auditSingleUrl({ ownerId: OWNER, assetId: 'url_bad', url: bad });
    assert.equal(r.verdict, 'FAIL', bad);
    assert.equal(gate.gateDecision(r, { requesterId: OWNER, contentHash: gate.contentHashOf(bad), surface: 'library' }).status, 403, bad);
  }
  assert.equal(scanurl.auditSingleUrl({ ownerId: OWNER, assetId: 'url_empty', url: '' }).verdict, 'UNKNOWN');
});

test('URL-field composite PASS: gallery/book/bazaar safe URLs open the same gate', () => {
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: { topic: 'morning' } };
  const gr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_1', bindingId: 'gallery.save', payload: gal });
  assert.equal(gr.verdict, 'PASS');
  assert.equal(gr.kind, 'text+url');
  assert.equal(decide(gr, 'gallery.save', gal).ok, true);
  assert.equal(decide(gr, 'gallery.save', gal, { surface: 'bazaar' }).ok, true);

  const book = { title: 'Morning', author: 'A', section: 'general', body: CLEAN, url: 'https://example.com/book', cover: 'https://example.com/cover.png' };
  const br = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'book_1', bindingId: 'library.book.create', payload: book });
  assert.equal(br.verdict, 'PASS');
  assert.equal(decide(br, 'library.book.create', book).ok, true);

  const bz = { name: 'Morning notes skill', kind: 'skill', desc: CLEAN, image: 'https://example.com/skill.png' };
  const zr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'bz_1', bindingId: 'bazaar.listItem', payload: bz });
  assert.equal(zr.verdict, 'PASS');
  assert.equal(decide(zr, 'bazaar.listItem', bz, { surface: 'bazaar' }).ok, true);
});

test('URL-field blocked closes gate that text-only audit would have opened', () => {
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'http://169.254.169.254/latest/meta-data/', meta: {} };
  assert.equal(textOnlyReceipt('gallery.save', 'gal_ssrf', gal).verdict, 'PASS', 'text-only gap this slice closes');
  const gr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_ssrf', bindingId: 'gallery.save', payload: gal });
  assert.equal(gr.verdict, 'FAIL');
  assert.match(gr.reasons.join(' '), /url:/);
  assert.equal(decide(gr, 'gallery.save', gal).status, 403);

  const book = { title: 'Morning', author: 'A', section: 'general', body: CLEAN, url: 'https://example.com/book', cover: 'javascript:alert(1)' };
  const br = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'book_bad', bindingId: 'library.book.create', payload: book });
  assert.equal(br.verdict, 'FAIL');
  assert.match(br.reasons.join(' '), /cover:/);

  const bz = { name: 'Skill', kind: 'skill', desc: CLEAN, image: 'http://127.0.0.1/skill.png' };
  const zr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'bz_bad', bindingId: 'bazaar.listItem', payload: bz });
  assert.equal(zr.verdict, 'FAIL');
  assert.equal(decide(zr, 'bazaar.listItem', bz, { surface: 'bazaar' }).status, 403);
});

test('suspect URL fields FAIL: shortener and risky TLD', () => {
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://bit.ly/abc', meta: {} };
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_short', bindingId: 'gallery.save', payload: gal }).verdict, 'FAIL');
  const book = { title: 'Morning', author: 'A', section: 'general', body: CLEAN, url: 'https://example.zip/book', cover: null };
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'book_zip', bindingId: 'library.book.create', payload: book }).verdict, 'FAIL');
});

test('stub resolver only: private result FAIL, public PASS, down/malformed UNKNOWN 503', () => {
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: {} };
  const priv = scanurl.createStubResolver({ 'example.com': ['10.0.0.5'] });
  const pr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_priv', bindingId: 'gallery.save', payload: gal, resolver: priv });
  assert.equal(pr.verdict, 'FAIL');
  assert.match(pr.reasons.join(' '), /internal\/private address 10\.0\.0\.5/);
  assert.deepEqual(priv.calls, ['example.com']);

  const pub = scanurl.createStubResolver({ 'example.com': ['93.184.216.34'] });
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_pub', bindingId: 'gallery.save', payload: gal, resolver: pub }).verdict, 'PASS');
  assert.deepEqual(pub.calls, ['example.com']);

  const down = scanurl.createStubResolver({}, { down: true });
  const dr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_down', bindingId: 'gallery.save', payload: gal, resolver: down });
  assert.equal(dr.verdict, 'UNKNOWN');
  assert.equal(decide(dr, 'gallery.save', gal).status, 503);

  const malformed = () => ({ nope: true });
  const mr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_mal', bindingId: 'gallery.save', payload: gal, resolver: malformed });
  assert.equal(mr.verdict, 'UNKNOWN');
  assert.equal(scanurl.isPrivateAddress('192.168.1.9'), true);
  assert.equal(scanurl.isPrivateAddress('93.184.216.34'), false);
});

test('hook: PASS next, FAIL 403, resolver-down 503, store-down 503 fail-closed, unverified 401', async () => {
  const store = binding.createAsyncReceiptStore();
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: {} };
  const hook = scanurl.auditUrlFieldsHook({ store });
  const pass = await run(hook, vreq(OWNER, { ...gal, bindingId: 'gallery.save', assetId: 'gal_1' }));
  assert.equal(pass.next, true);
  assert.equal(pass.req.pikadonVerdict, 'PASS');
  assert.deepEqual(pass.req.pikadonUrlFields, ['url']);

  const fail = await run(hook, vreq(OWNER, { ...gal, url: 'http://10.0.0.1/x', bindingId: 'gallery.save', assetId: 'gal_2' }));
  assert.equal(fail.next, false);
  assert.equal(fail.res.statusCode, 403);

  const downHook = scanurl.auditUrlFieldsHook({ store, resolver: async () => { throw new Error('stub down'); } });
  const unknown = await run(downHook, vreq(OWNER, { ...gal, bindingId: 'gallery.save', assetId: 'gal_3' }));
  assert.equal(unknown.next, false);
  assert.equal(unknown.res.statusCode, 503);

  const downStore = binding.createAsyncReceiptStore({ save: async () => { throw new Error('down'); } });
  const storeDown = await run(scanurl.auditUrlFieldsHook({ store: downStore }), vreq(OWNER, { ...gal, bindingId: 'gallery.save', assetId: 'gal_4' }));
  assert.equal(storeDown.next, false);
  assert.equal(storeDown.res.statusCode, 503);

  const unverified = await run(hook, { userId: OWNER, body: { ...gal, bindingId: 'gallery.save', assetId: 'gal_5' } });
  assert.equal(unverified.res.statusCode, 401);
  assert.equal(await store.size(), 3, 'PASS, FAIL and UNKNOWN receipts stored as evidence; store-down stored none');
});

test('receipt shape matches durable store shape: intact, owner-scoped, restart-readable', async () => {
  const backing = [];
  const opts = { load: async () => backing, save: async (rows) => { backing.splice(0, backing.length, ...rows); } };
  const store = binding.createAsyncReceiptStore(opts);
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: {} };
  const r = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_1', bindingId: 'gallery.save', payload: gal });
  for (const field of binding.DURABLE_RECEIPT_STORE_SHAPE.requiredFields) assert.ok(field in r, field);
  assert.equal(gate.receiptIntact(r), true);
  assert.equal(await store.put(r), true);
  assert.equal(await store.put({ ...r, verdict: 'FAIL' }), false);
  const restarted = binding.createAsyncReceiptStore(opts);
  assert.equal((await restarted.getForOwner(r.receiptId, OWNER)).receiptId, r.receiptId);
  assert.equal(await restarted.getForOwner(r.receiptId, FOREIGN), null);
  assert.equal((await restarted.getLatestForAsset(OWNER, 'gal_1')).receiptId, r.receiptId);
  assert.equal(await restarted.size(), 1);
});

test('content swap and foreign owner re-close the gate after URL PASS', () => {
  const gal = { agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: {} };
  const r = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'gal_1', bindingId: 'gallery.save', payload: gal });
  assert.equal(r.verdict, 'PASS');
  assert.equal(decide(r, 'gallery.save', { ...gal, url: 'https://example.com/swapped' }).status, 403);
  assert.equal(decide(r, 'gallery.save', gal, { requesterId: FOREIGN }).status, 403);
  assert.equal(decide(r, 'gallery.save', gal, { requesterId: '' }).status, 401);
});

test('empty/null URL fields skip scan; non-string URL field UNKNOWN; bare image ref not a URL claim', () => {
  const book = { title: 'Morning', author: 'A', section: 'general', body: CLEAN, url: null, cover: null };
  const br = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'book_1', bindingId: 'library.book.create', payload: book });
  assert.equal(br.verdict, 'PASS');
  assert.equal(br.kind, 'text');

  const weird = { ...book, url: { href: 'https://example.com/book' } };
  const wr = scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'book_weird', bindingId: 'library.book.create', payload: weird });
  assert.equal(wr.verdict, 'UNKNOWN');
  assert.equal(decide(wr, 'library.book.create', weird).status, 503);

  const bz = { name: 'Skill', kind: 'skill', desc: CLEAN, image: 'cover.png' };
  assert.equal(scanurl.auditUrlFields({ ownerId: OWNER, assetId: 'bz_ref', bindingId: 'bazaar.listItem', payload: bz }).verdict, 'PASS');
  assert.deepEqual(scanurl.extractUrlFields('library.note.create', { title: 'T', body: CLEAN }), []);
  assert.deepEqual(scanurl.extractUrlFields('gallery.list', {}, { url: 'https://example.com/a' }), [{ field: 'url', value: 'https://example.com/a' }]);
});

test('SIM_NOT_MOUNTED descriptors and no-network source guard', () => {
  assert.equal(scanurl.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  assert.equal(scanurl.SCANURL_COVERAGE.status, 'SIM_NOT_MOUNTED');
  assert.deepEqual(scanurl.URL_FIELDS_BY_BINDING['library.book.create'], ['url', 'cover']);
  assert.deepEqual(scanurl.URL_FIELDS_BY_BINDING['bazaar.listItem'], ['image']);
  assert.match(JSON.stringify(scanurl.SCANURL_COVERAGE), /stub resolver/);
  assert.match(JSON.stringify(scanurl.SCANURL_COVERAGE), /softAuth/);
  const src = fs.readFileSync(path.join(BACKEND, 'lib', 'pikadon-scanurl.js'), 'utf8');
  assert.doesNotMatch(src, /require\(['"](node:)?(http|https|net|dns)['"]\)/);
  assert.doesNotMatch(src, /\bfetch\s*\(/);
  for (const f of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    const p = path.join(BACKEND, f);
    if (fs.existsSync(p)) assert.equal(fs.readFileSync(p, 'utf8').includes('pikadon-scanurl'), false, f);
  }
});
