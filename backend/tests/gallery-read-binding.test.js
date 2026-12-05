// backend/tests/gallery-read-binding.test.js
// G1(iii) pin (2026-11-26): GET /api/gallery trusted ?user= and
// returned ALL of the named user's items (unlisted urls/meta
// included) to any anonymous caller; GET /api/gallery/stats with
// no user returned a global aggregate over the whole store.
// Fix: resolveGalleryView — verified owner sees everything, anyone
// else naming a user sees LISTED items only (the 2026-11-25 bazaar
// public view), no user + no session stays empty;
// resolveGalleryStatsUser — anonymous 401, foreign 403.
// Lane 41 (2026-11-27): resolveGalleryWriteActor — writes act for
// the verified session only (401 anon/guest/unverified, 403
// foreign named); gallery GET carries landing cards + empty state.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveGalleryView, resolveGalleryStatsUser, resolveGalleryWriteActor } = require('../lib/gallery-read-binding');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'gallery-routes.js'), 'utf8');

const alice = { userId: 'alice', tokenVerified: true };
const bob = { userId: 'bob', isAuthenticated: true };
const anon = { userId: 'local' };
const guest = { userId: 'guest:abc', isAuthenticated: true };

test('owner viewing own gallery (named or defaulted) is owner', () => {
  assert.deepStrictEqual(resolveGalleryView(alice, 'alice'), { ok: true, userId: 'alice', owner: true });
  assert.deepStrictEqual(resolveGalleryView(alice, ''), { ok: true, userId: 'alice', owner: true });
  assert.deepStrictEqual(resolveGalleryView(alice, undefined), { ok: true, userId: 'alice', owner: true });
});

test('foreign and anonymous viewers get the listed-only public view', () => {
  assert.deepStrictEqual(resolveGalleryView(bob, 'alice'), { ok: true, userId: 'alice', owner: false });
  assert.deepStrictEqual(resolveGalleryView(anon, 'alice'), { ok: true, userId: 'alice', owner: false });
  assert.deepStrictEqual(resolveGalleryView(guest, 'alice'), { ok: true, userId: 'alice', owner: false });
  assert.deepStrictEqual(resolveGalleryView({}, 'alice'), { ok: true, userId: 'alice', owner: false });
});

test('no user and no verified session stays an empty view', () => {
  assert.deepStrictEqual(resolveGalleryView(anon, ''), { ok: true, userId: '', owner: false });
  assert.deepStrictEqual(resolveGalleryView({}, undefined), { ok: true, userId: '', owner: false });
});

test('unverified userId never counts as the owner', () => {
  assert.strictEqual(resolveGalleryView({ userId: 'alice' }, 'alice').owner, false);
  assert.strictEqual(resolveGalleryView({ userId: 'alice', tokenVerified: false, isAuthenticated: false }, 'alice').owner, false);
});

test('stats bind to the verified session only', () => {
  assert.deepStrictEqual(resolveGalleryStatsUser(alice, ''), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveGalleryStatsUser(alice, 'alice'), { ok: true, userId: 'alice' });
  assert.strictEqual(resolveGalleryStatsUser(anon, '').status, 401);
  assert.strictEqual(resolveGalleryStatsUser({}, 'alice').status, 401);
  assert.strictEqual(resolveGalleryStatsUser(guest, '').status, 401);
  assert.strictEqual(resolveGalleryStatsUser(bob, 'alice').status, 403);
});

test('write actor binds to the verified session only', () => {
  assert.deepStrictEqual(resolveGalleryWriteActor(alice, ''), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveGalleryWriteActor(alice, 'alice'), { ok: true, userId: 'alice' });
  assert.strictEqual(resolveGalleryWriteActor(anon, 'victim').status, 401);
  assert.strictEqual(resolveGalleryWriteActor(guest, '').status, 401);
  assert.strictEqual(resolveGalleryWriteActor({ userId: 'alice' }, '').status, 401);
  assert.strictEqual(resolveGalleryWriteActor(alice, 'bob').status, 403);
});

test('G1: gallery GET filters unlisted items for non-owners', () => {
  const start = SRC.indexOf("router.get('/api/gallery'");
  const end = SRC.indexOf("router.get('/api/gallery/stats'", start);
  const b = SRC.slice(start, end);
  assert.match(b, /resolveGalleryView\(req, req\.query\.user\)/, 'view resolved from the verified session');
  assert.match(b, /view\.owner \|\| it\.listed/, 'non-owners see listed items only');
  assert.ok(!/req\.query\.user \|\|/.test(b), 'no raw ?user= trust remains');
});

test('lane 41: gallery GET carries landing cards and an honest empty state', () => {
  const start = SRC.indexOf("router.get('/api/gallery'");
  const end = SRC.indexOf("router.get('/api/gallery/stats'", start);
  const b = SRC.slice(start, end);
  assert.match(b, /galleryLanding\(/, 'landing cards built for the dashboard');
  assert.match(b, /emptyState\('gallery'\)/, 'empty gallery says so honestly');
});

test('G1: gallery stats refuse anonymous/foreign and never aggregate globally', () => {
  const start = SRC.indexOf("router.get('/api/gallery/stats'");
  const end = SRC.indexOf("router.post('/api/gallery/:id/list'", start);
  const b = SRC.slice(start, end);
  assert.match(b, /resolveGalleryStatsUser\(req, req\.query\.user\)/, 'stats resolved from the verified session');
  assert.match(b, /actor\.status/, '401/403 returned from the resolver');
  assert.ok(!/: db\.items/.test(b), 'no whole-store aggregate fallback');
});

test('lane 41: every gallery write resolves the verified actor first', () => {
  for (const marker of ["router.post('/api/gallery/save'", "router.post('/api/gallery/:id/list'", "router.delete('/api/gallery/:id'", "router.post('/api/gallery/:id/mint'"]) {
    const start = SRC.indexOf(marker);
    assert.ok(start >= 0, marker + ' exists');
    const b = SRC.slice(start, start + 700);
    assert.match(b, /resolveGalleryWriteActor\(req,/, marker + ' binds the write actor');
    assert.ok(!/req\.userId === 'local'/.test(b), marker + ' no longer trusts a bare userId check');
  }
});
