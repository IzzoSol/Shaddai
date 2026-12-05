// backend/tests/library-gallery-surface.test.js
// Lane 41 (2026-11-27): library add/scan/retrieve -> output uses
// the retrieved fact; gallery image landing; owner-bound reads;
// honest empty states. SIM/local, pure lib (no express/network).
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { createLibraryStore, scanFacts, galleryLanding } = require('../lib/library-gallery-surface');

const alice = { userId: 'alice', tokenVerified: true };
const bob = { userId: 'bob', isAuthenticated: true };
const anon = { userId: 'local' };
const guest = { userId: 'guest:abc', isAuthenticated: true };
const unverified = { userId: 'alice' };

test('scan splits text into capped facts', () => {
  const facts = scanFacts('lib_x', 'Sparks cost one dollar each. Usage is metered per run! Short. Founder plots earn revenue share?');
  assert.ok(facts.length >= 3);
  assert.strictEqual(facts[0].id, 'lib_x:f1');
  assert.match(facts[0].text, /Sparks cost one dollar/);
  assert.deepStrictEqual(scanFacts('lib_x', '   '), []);
});

test('add is owner-bound: anon/guest/unverified 401, foreign named 403', () => {
  const s = createLibraryStore();
  assert.strictEqual(s.add(anon, { title: 't', text: 'A fact worth keeping here.' }).status, 401);
  assert.strictEqual(s.add(guest, { title: 't', text: 'A fact worth keeping here.' }).status, 401);
  assert.strictEqual(s.add(unverified, { title: 't', text: 'A fact worth keeping here.' }).status, 401);
  assert.strictEqual(s.add(alice, { user: 'bob', title: 't', text: 'A fact worth keeping here.' }).status, 403);
  assert.strictEqual(s.items.length, 0, 'refused adds write nothing');
});

test('add scans and retrieve returns the owner fact only', () => {
  const s = createLibraryStore();
  const r = s.add(alice, { title: 'Pricing', text: 'Sparks cost one dollar each. Plans are nine, nineteen, and forty-nine dollars.' });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.label, 'SIM');
  assert.ok(r.scanned >= 2);
  s.add(bob, { title: 'Bob notes', text: 'Sparks are mentioned by bob too.' });
  const hit = s.retrieve(alice, 'sparks dollar');
  assert.ok(hit.facts.length >= 1);
  assert.ok(hit.facts.every((f) => f.title === 'Pricing'), 'bob facts never leak into alice retrieve');
});

test('compose output uses the retrieved fact verbatim with citation', () => {
  const s = createLibraryStore();
  s.add(alice, { title: 'Pricing', text: 'Sparks cost one dollar each. Usage is metered per run.' });
  const out = s.compose(alice, 'sparks dollar');
  assert.strictEqual(out.answer, 'Sparks cost one dollar each.');
  assert.strictEqual(out.citations.length, 1);
  assert.match(out.citations[0].factId, /:f1$/);
});

test('honest empty states: empty library and no-match fabricate nothing', () => {
  const s = createLibraryStore();
  const emptyLib = s.compose(alice, 'sparks');
  assert.strictEqual(emptyLib.answer, null);
  assert.strictEqual(emptyLib.empty.kind, 'library');
  s.add(alice, { title: 'Pricing', text: 'Sparks cost one dollar each.' });
  const noMatch = s.compose(alice, 'quantum bananas');
  assert.strictEqual(noMatch.answer, null);
  assert.strictEqual(noMatch.empty.kind, 'no-match');
  assert.deepStrictEqual(noMatch.citations, []);
});

test('list is owner-bound and reports its own empty state', () => {
  const s = createLibraryStore();
  assert.strictEqual(s.list(anon).status, 401);
  const empty = s.list(alice);
  assert.strictEqual(empty.count, 0);
  assert.strictEqual(empty.empty.kind, 'library');
  s.add(alice, { title: 'A', text: 'Alice keeps this fact.' });
  assert.strictEqual(s.list(bob).count, 0, 'bob sees none of alice items');
});

test('gallery landing: owner sees all cards, public sees listed only, empty is honest', () => {
  const items = [
    { id: 'g1', user: 'alice', agent: 'TURTLE', type: 'image', title: 'Sunset', url: 'https://x.invalid/s.png', listed: false, createdAt: 1 },
    { id: 'g2', user: 'alice', agent: 'QUILL', type: 'image', title: 'Listed art', url: 'https://x.invalid/l.png', listed: true, price: 25, createdAt: 2 },
  ];
  const own = galleryLanding(items, { owner: true });
  assert.strictEqual(own.count, 2);
  assert.strictEqual(own.cards[0].thumb, 'https://x.invalid/s.png');
  const pub = galleryLanding(items, { owner: false });
  assert.strictEqual(pub.count, 1);
  assert.strictEqual(pub.cards[0].id, 'g2');
  const none = galleryLanding([], { owner: true });
  assert.strictEqual(none.count, 0);
  assert.strictEqual(none.empty.kind, 'gallery');
});
