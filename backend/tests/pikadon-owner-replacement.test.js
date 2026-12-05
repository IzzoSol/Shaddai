'use strict';
/**
 * PIKADON prerequisite harness (SIM only, 2026-11-27): verified-session
 * owner replacement contract. Stub sessions and in-memory stub handlers
 * only — no route file or server-production.js is edited, required, or
 * mounted here, and MOUNT_STATUS stays SIM_NOT_MOUNTED.
 *
 * Contract under test (MOUNT-PLAN.md prerequisite 2):
 * - The verified session actor is the only owner source; it wins over any
 *   caller-named body/query actor field (user/owner/seller/addedBy).
 * - A caller-named actor that differs from the verified session is
 *   rejected 403 ACTOR_MISMATCH before any mutation.
 * - No verified session (missing, unverified, guest/local/anon) is 401.
 * - The bazaar mount requires softAuth at mount time (descriptor-level).
 * - Gallery save stamps the session owner; gallery stats are owner-scoped.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const binding = require('../lib/pikadon-audit-gate-route-binding');
const galleryBinding = require('../lib/gallery-read-binding');
const BACKEND = path.join(__dirname, '..');

const OWNER = 'user_owner_1';
const FOREIGN = 'user_foreign_2';
const CLAIM_FIELDS = ['user', 'owner', 'seller', 'addedBy'];
const vreq = (id, body = {}, query = {}) => ({ userId: id, tokenVerified: true, body, query });
const fakeRes = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
async function run(mw, req) { const res = fakeRes(); let next = false; await mw(req, res, () => { next = true; }); return { req, res, next }; }

// Caller-named actor claims from body fields plus query.user. The shared
// 'local'/'guest' sentinels name no actor (same rule as the gallery
// resolvers); every other non-empty claim must equal the session actor.
function actorClaims(req) {
  const body = (req && req.body) || {};
  const query = (req && req.query) || {};
  const raw = CLAIM_FIELDS.map((f) => body[f]).concat([query.user]);
  return raw
    .map((v) => (v == null ? '' : String(v).trim()))
    .filter((v) => v && v !== 'local' && v !== 'guest');
}

// SIM owner-replacement middleware: the mount-step shape MOUNT-PLAN.md
// requires in front of every gate point, after softAuth.
function ownerReplacement() {
  return (req, res, next) => {
    const session = binding.sessionOwnerId(req);
    if (!session) {
      return res.status(401).json({ ok: false, error: 'sign in to use an audited asset', code: 'NO_VERIFIED_SESSION', status: binding.MOUNT_STATUS });
    }
    if (actorClaims(req).some((claim) => claim !== session)) {
      return res.status(403).json({ ok: false, error: 'caller-named actor does not match the verified session', code: 'ACTOR_MISMATCH', status: binding.MOUNT_STATUS });
    }
    req.pikadonOwnerId = session;
    req.verifiedOwnerId = session;
    return next();
  };
}

// In-memory gallery stubs mirroring gallery-routes.js save/stats shapes;
// persistence is a plain array, never the real store.
function makeGallerySave(db) {
  const mw = ownerReplacement();
  return async (req, res) => {
    let next = false;
    await mw(req, res, () => { next = true; });
    if (!next) return;
    const { agent, type, title, url, meta } = req.body || {};
    const item = {
      id: 'gal_stub_' + (db.items.length + 1),
      user: req.pikadonOwnerId,
      agent: String(agent || 'OPERATOR').toUpperCase(),
      type: String(type || 'image').toLowerCase(),
      title: String(title || '(untitled)'),
      url: String(url || ''),
      meta: meta && typeof meta === 'object' ? meta : {},
      listed: false,
    };
    db.items.unshift(item);
    return res.status(200).json({ ok: true, item, total: db.items.length });
  };
}
function makeGalleryStats(db) {
  const mw = ownerReplacement();
  return async (req, res) => {
    let next = false;
    await mw(req, res, () => { next = true; });
    if (!next) return;
    const mine = db.items.filter((it) => it.user === req.pikadonOwnerId);
    const byType = {}; const byAgent = {}; let listed = 0;
    mine.forEach((it) => { byType[it.type] = (byType[it.type] || 0) + 1; byAgent[it.agent] = (byAgent[it.agent] || 0) + 1; if (it.listed) listed++; });
    return res.status(200).json({ ok: true, total: mine.length, byType, byAgent, listed });
  };
}
async function call(handler, req) { const res = fakeRes(); await handler(req, res); return { req, res }; }

test('PIKADON session owner matches gallery verified-session owner on stub sessions', () => {
  const sessions = [
    { userId: OWNER, tokenVerified: true },
    { userId: OWNER, isAuthenticated: true },
    { userId: OWNER },
    { userId: 'guest', tokenVerified: true },
    { userId: 'guest:abc', tokenVerified: true },
    { userId: 'guest-abc', tokenVerified: true },
    { userId: 'local', tokenVerified: true },
    { userId: 'anon', tokenVerified: true },
    { userId: '', tokenVerified: true },
    {},
    null,
  ];
  for (const s of sessions) assert.equal(binding.sessionOwnerId(s), galleryBinding.verifiedUserId(s), JSON.stringify(s));
  assert.equal(binding.sessionOwnerId(sessions[0]), OWNER);
  assert.equal(binding.sessionOwnerId(sessions[2]), '');
});

test('session actor wins over caller-named fields when the claim matches or names no actor', async () => {
  const mw = ownerReplacement();
  for (const field of CLAIM_FIELDS) {
    const equal = await run(mw, vreq(OWNER, { [field]: OWNER }));
    assert.equal(equal.next, true, field);
    assert.equal(equal.req.pikadonOwnerId, OWNER, field);
    const absent = await run(mw, vreq(OWNER, {}));
    assert.equal(absent.next, true, field);
    assert.equal(absent.req.pikadonOwnerId, OWNER, field);
    const sentinel = await run(mw, vreq(OWNER, { [field]: 'guest' }));
    assert.equal(sentinel.next, true, field);
    assert.equal(sentinel.req.pikadonOwnerId, OWNER, field);
  }
  const viaQuery = await run(mw, vreq(OWNER, {}, { user: OWNER }));
  assert.equal(viaQuery.next, true);
  assert.equal(viaQuery.req.verifiedOwnerId, OWNER);
});

test('caller-named actor mismatch is 403 ACTOR_MISMATCH and never reaches next', async () => {
  const mw = ownerReplacement();
  for (const field of CLAIM_FIELDS) {
    const out = await run(mw, vreq(OWNER, { [field]: FOREIGN }));
    assert.equal(out.next, false, field);
    assert.equal(out.res.statusCode, 403, field);
    assert.equal(out.res.body.code, 'ACTOR_MISMATCH', field);
    assert.equal(out.req.pikadonOwnerId, undefined, field);
  }
  const viaQuery = await run(mw, vreq(OWNER, {}, { user: FOREIGN }));
  assert.equal(viaQuery.next, false);
  assert.equal(viaQuery.res.statusCode, 403);
  assert.equal(viaQuery.res.body.code, 'ACTOR_MISMATCH');
});

test('no verified session is 401 and never reaches next', async () => {
  const mw = ownerReplacement();
  const noSessions = [
    { body: { user: OWNER } },
    { userId: OWNER, body: { user: OWNER } },
    { userId: 'guest', tokenVerified: true, body: {} },
    { userId: 'local', tokenVerified: true, body: {} },
    { userId: 'anon', isAuthenticated: true, body: {} },
  ];
  for (const req of noSessions) {
    const out = await run(mw, req);
    assert.equal(out.next, false, JSON.stringify(req));
    assert.equal(out.res.statusCode, 401, JSON.stringify(req));
    assert.equal(out.req.pikadonOwnerId, undefined, JSON.stringify(req));
  }
});

test('per-binding owner replacement: descriptor names the replaced field, harness enforces it', async () => {
  const fieldByBinding = {
    'library.note.create': 'owner',
    'library.book.create': 'addedBy',
    'gallery.save': 'user',
    'bazaar.listItem': 'seller',
  };
  const mw = ownerReplacement();
  for (const [bindingId, field] of Object.entries(fieldByBinding)) {
    const descriptor = binding.bindingById(bindingId);
    assert.ok(descriptor, bindingId);
    assert.match(descriptor.ownerSource, /verified session only/, bindingId);
    assert.match(descriptor.ownerSource, new RegExp('replace body\\.' + field), bindingId);
    assert.equal((await run(mw, vreq(OWNER, { [field]: OWNER }))).req.pikadonOwnerId, OWNER, bindingId);
    assert.equal((await run(mw, vreq(OWNER, { [field]: FOREIGN }))).res.body.code, 'ACTOR_MISMATCH', bindingId);
    assert.equal((await run(mw, { body: { [field]: OWNER } })).res.statusCode, 401, bindingId);
  }
});

test('gallery save stub stamps the session owner; mismatch and no-session write nothing', async () => {
  const db = { items: [] };
  const save = makeGallerySave(db);
  const ok = await call(save, vreq(OWNER, { user: OWNER, agent: 'QUILL', type: 'article', title: 'Notes', url: 'https://example.com/notes', meta: {} }));
  assert.equal(ok.res.statusCode, 200);
  assert.equal(ok.res.body.item.user, OWNER);
  assert.equal(db.items.length, 1);
  const noClaim = await call(save, vreq(OWNER, { agent: 'QUILL', type: 'article', title: 'More', url: 'https://example.com/more', meta: {} }));
  assert.equal(noClaim.res.body.item.user, OWNER);
  assert.equal(db.items.length, 2);
  const mismatch = await call(save, vreq(OWNER, { user: FOREIGN, agent: 'QUILL', type: 'article', title: 'Forged', url: 'https://example.com/forged', meta: {} }));
  assert.equal(mismatch.res.statusCode, 403);
  assert.equal(mismatch.res.body.code, 'ACTOR_MISMATCH');
  assert.equal(db.items.length, 2);
  const anon = await call(save, { body: { user: OWNER, agent: 'QUILL', type: 'article', title: 'Anon', url: 'https://example.com/anon', meta: {} } });
  assert.equal(anon.res.statusCode, 401);
  assert.equal(db.items.length, 2);
  assert.ok(db.items.every((it) => it.user === OWNER));
});

test('gallery stats stub is owner-scoped; foreign claim 403, anonymous 401', async () => {
  const db = { items: [
    { id: 'g1', user: OWNER, agent: 'QUILL', type: 'article', listed: true },
    { id: 'g2', user: OWNER, agent: 'ZEROX', type: 'image', listed: false },
    { id: 'g3', user: FOREIGN, agent: 'QUILL', type: 'article', listed: true },
    { id: 'g4', user: FOREIGN, agent: 'QUILL', type: 'article', listed: true },
    { id: 'g5', user: FOREIGN, agent: 'TURTLE', type: 'music', listed: false },
  ] };
  const stats = makeGalleryStats(db);
  const mine = await call(stats, vreq(OWNER, {}, {}));
  assert.equal(mine.res.statusCode, 200);
  assert.equal(mine.res.body.total, 2);
  assert.equal(mine.res.body.listed, 1);
  assert.deepEqual(mine.res.body.byAgent, { QUILL: 1, ZEROX: 1 });
  const theirs = await call(stats, vreq(FOREIGN, {}, {}));
  assert.equal(theirs.res.body.total, 3);
  const foreignClaim = await call(stats, vreq(OWNER, {}, { user: FOREIGN }));
  assert.equal(foreignClaim.res.statusCode, 403);
  assert.equal(foreignClaim.res.body.code, 'ACTOR_MISMATCH');
  const anon = await call(stats, { query: {} });
  assert.equal(anon.res.statusCode, 401);
  // Status parity with the gallery stats resolver the live route uses.
  assert.equal(galleryBinding.resolveGalleryStatsUser(vreq(OWNER), FOREIGN).status, 403);
  assert.equal(galleryBinding.resolveGalleryStatsUser({ query: {} }).status, 401);
  assert.equal(galleryBinding.resolveGalleryStatsUser(vreq(OWNER), OWNER).userId, OWNER);
});

test('bazaar mount requires softAuth at descriptor level; district/gallery mounts already carry it', () => {
  const bazaar = binding.bindingById('bazaar.listItem');
  assert.ok(bazaar);
  assert.match(bazaar.mountAfter, /softAuth/);
  assert.match(bazaar.mountAfter, /must be added for bazaar-routes/);
  assert.ok(binding.MOUNT_PLAN.prerequisites.some((p) => /softAuth/.test(p) && /bazaar-routes/.test(p)));
  for (const b of binding.ROUTE_BINDINGS) assert.match(b.mountAfter, /softAuth/, b.id);
  const server = fs.readFileSync(path.join(BACKEND, 'server-production.js'), 'utf8');
  const mountLine = (file) => server.split('\n').find((line) => line.includes("require('./" + file + "')")) || '';
  assert.match(mountLine('district-routes'), /softAuth/);
  assert.match(mountLine('gallery-routes'), /softAuth/);
  const bazaarLine = mountLine('bazaar-routes');
  assert.ok(bazaarLine.includes("app.use(require('./bazaar-routes'))"), bazaarLine);
  assert.ok(!/softAuth/.test(bazaarLine), bazaarLine);
});

test('SIM_NOT_MOUNTED stays: descriptors unmounted and mount grep clean', () => {
  assert.equal(binding.MOUNT_STATUS, 'SIM_NOT_MOUNTED');
  for (const b of binding.ROUTE_BINDINGS) assert.equal(b.status, 'SIM_NOT_MOUNTED', b.id);
  const gateRefs = /pikadon-audit-gate|pikadon-scanurl|createGateMiddleware|auditUploadHook|auditUrlFields|MOUNT_STATUS/;
  for (const file of ['server-production.js', 'district-routes.js', 'gallery-routes.js', 'bazaar-routes.js']) {
    const src = fs.readFileSync(path.join(BACKEND, file), 'utf8');
    assert.ok(!gateRefs.test(src), file);
  }
});
