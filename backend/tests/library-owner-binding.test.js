// backend/tests/library-owner-binding.test.js
// G1(iii) pin (2026-11-26): the QUILL Library in district-routes.js
// trusted caller-named identity on every per-user surface:
// - POST /api/library/note stamped `owner` from the body, so anyone
//   could file notes as any user (and anonymous spam could evict
//   real notes from the shared 500-note store).
// - GET /api/library/search returned every note's snippet to any
//   caller, ignoring `owner` entirely.
// - POST /api/library/borrow took the borrower from the body, so
//   anyone could borrow (and block) books as any user.
// - POST /api/library/return had no ownership check at all.
// - GET /api/library/loans trusted ?user= and returned ALL loans
//   when it was absent.
// Fix: identity is the verified session only (softAuth at the
// mount). Note create / borrow / return / loans / search require a
// signed-in caller (anonymous 'local' -> 401); owner/borrower is
// stamped from req.userId; return is borrower-only; loans and
// search read the caller's own records only. The public book
// catalog (list/read) and the ORACLE tier gate are unchanged;
// book shelving stays open to guests but stamps 'guest' instead
// of a caller-named addedBy.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'district-routes.js'), 'utf8');
const PANEL = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'library-panel.js'), 'utf8');

function block(startMarker, endMarker) {
  const start = SRC.indexOf(startMarker);
  assert.ok(start >= 0, `route registration exists: ${startMarker}`);
  const end = SRC.indexOf(endMarker, start);
  assert.ok(end > start, `end marker follows: ${endMarker}`);
  return SRC.slice(start, end);
}

test('library actor is the verified session only, never local', () => {
  assert.match(SRC, /function libraryActor\(req\)/, 'pure resolver exists');
  const b = block('function libraryActor(req)', '// ── NEXUS');
  assert.match(b, /req\.isAuthenticated/, 'keys on the verified-session flag');
  assert.match(b, /!== 'local'/, "the 'local' sentinel never counts as an owner");
});

test('note create refuses anonymous and stamps the verified owner', () => {
  const b = block("router.post('/api/library/note'", "router.get('/api/library/search'");
  assert.match(b, /libraryActor\(req\)/, 'identity from the session resolver');
  assert.match(b, /401/, '401 for anonymous');
  assert.ok(b.indexOf('401') < b.indexOf('writeLib'), 'gate precedes the persisted write');
  assert.match(b, /owner: actor/, 'owner bound to the verified uid, not the body');
  assert.doesNotMatch(b, /owner \|\| 'guest'/, 'body owner no longer trusted');
});

test('note search reads only the caller own notes', () => {
  const b = block("router.get('/api/library/search'", '// ── ORACLE');
  assert.match(b, /libraryActor\(req\)/, 'identity from the session resolver');
  assert.match(b, /401/, '401 for anonymous');
  assert.match(b, /n\.owner === actor/, 'results scoped to the caller');
});

test('borrow stamps the verified borrower, never the body user', () => {
  const b = block("router.post('/api/library/borrow'", '// return a book');
  assert.match(b, /libraryActor\(req\)/, 'identity from the session resolver');
  assert.match(b, /401/, '401 for anonymous');
  assert.ok(b.indexOf('401') < b.indexOf('writeLib'), 'gate precedes the persisted write');
  assert.match(b, /book\.borrowedBy = actor/, 'borrower bound to the verified uid');
  assert.doesNotMatch(b, /\{\s*bookId,\s*user\s*\}/, 'body user no longer destructured as identity');
});

test('return is borrower-only', () => {
  const b = block("router.post('/api/library/return'", '// my current loans');
  assert.match(b, /libraryActor\(req\)/, 'identity from the session resolver');
  assert.match(b, /401/, '401 for anonymous');
  assert.match(b, /book\.borrowedBy !== actor/, 'only the borrower may return');
  assert.match(b, /403/, '403 for a foreign return');
  assert.ok(b.indexOf('403') < b.indexOf('writeLib'), 'gate precedes the persisted write');
});

test('loans read only the caller own loans', () => {
  const b = block("router.get('/api/library/loans'", 'module.exports');
  assert.match(b, /libraryActor\(req\)/, 'identity from the session resolver');
  assert.match(b, /401/, '401 for anonymous');
  assert.match(b, /b\.borrowedBy === actor/, 'results scoped to the caller');
  assert.doesNotMatch(b, /req\.query\.user/, '?user= no longer names the reader');
});

test('book shelving stamps session-or-guest, never a named addedBy', () => {
  const b = block("router.post('/api/library/books'", '// read one book');
  assert.match(b, /libraryActor\(req\) \|\| 'guest'/, 'addedBy from the session or guest');
  assert.doesNotMatch(b, /addedBy \|\| 'guest'/, 'body addedBy no longer trusted');
});

test('library panel sends the session Bearer token', () => {
  assert.match(PANEL, /shd_token/, 'panel reads the stored session token');
  assert.match(PANEL, /Authorization/, 'panel sends it as a Bearer header');
});
