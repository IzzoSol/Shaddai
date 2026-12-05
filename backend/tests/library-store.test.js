// backend/tests/library-store.test.js
// G1 trust pin (2026-11-27): the QUILL Library store in
// district-routes.js loaded library.json with a catch-all reseed
// ({notes: []} on any read failure) and swallowed write errors,
// so a corrupt store was silently replaced by the next write —
// books, loans, and notes wiped behind 200s. Fix: lib/library-store
// fails closed (missing file = empty store; corrupt/non-object/
// wrong-shaped = 503 with nothing recorded; atomic persist reports
// failure -> 503). SHADDAI_LIBRARY_FILE is the test seam.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadLibrary, persistLibrary } = require('../lib/library-store');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'district-routes.js'), 'utf8');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'library-store-'));
const LIBFILE = path.join(tmpRoot, 'library.json');
process.env.SHADDAI_LIBRARY_FILE = LIBFILE;

let server;
let base;
before(async () => {
  const express = require('express');
  const router = require('../district-routes');
  const app = express();
  app.use((req, res, next) => {
    const u = req.headers['x-test-user'];
    if (u) { req.isAuthenticated = true; req.userId = u; }
    next();
  });
  app.use(router);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

async function call(method, p, { user, body } = {}) {
  const headers = {};
  if (user) headers['x-test-user'] = user;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const r = await fetch(base + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}

test('missing file loads as an empty store (first boot only)', () => {
  const r = loadLibrary(path.join(tmpRoot, 'absent.json'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { notes: [], books: [], loans: [] });
});

test('corrupt JSON fails closed', () => {
  const f = path.join(tmpRoot, 'corrupt.json');
  fs.writeFileSync(f, '{"notes": [broken');
  assert.equal(loadLibrary(f).ok, false);
});

test('non-object store fails closed', () => {
  const f = path.join(tmpRoot, 'array.json');
  fs.writeFileSync(f, '[]');
  assert.equal(loadLibrary(f).ok, false);
});

test('wrong-shaped field fails closed instead of silently resetting', () => {
  const f = path.join(tmpRoot, 'shape.json');
  fs.writeFileSync(f, JSON.stringify({ notes: {}, books: [], loans: [] }));
  assert.equal(loadLibrary(f).ok, false);
});

test('round-trip preserves records and unknown keys', () => {
  const f = path.join(tmpRoot, 'round.json');
  const data = { notes: [{ id: 'n1' }], books: [{ id: 'bk_1' }], loans: [], extra: 7 };
  assert.equal(persistLibrary(f, data), true);
  const r = loadLibrary(f);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, data);
});

test('persist failure reports false', () => {
  const blocker = path.join(tmpRoot, 'blocker');
  fs.writeFileSync(blocker, 'x');
  assert.equal(persistLibrary(path.join(blocker, 'library.json'), { notes: [], books: [], loans: [] }), false);
});

test('router has no reseed fallback and surfaces 503', () => {
  assert.doesNotMatch(SRC, /catch \(e\) \{ return \{ notes: \[\] \}; \}/, 'catch-all reseed gone');
  assert.match(SRC, /library store unavailable/, '503 surface present');
  assert.match(SRC, /SHADDAI_LIBRARY_FILE/, 'test seam present');
  assert.match(SRC, /if \(!writeLib\(db\)\) return libUnavailable\(res\)/, 'persist failure checked');
});

test('HTTP: corrupt store 503s everywhere and stays byte-identical', async () => {
  const corrupt = '{"notes": [broken json';
  fs.writeFileSync(LIBFILE, corrupt);
  assert.equal((await call('POST', '/api/library/note', { user: 'alice', body: { title: 't', body: 'b' } })).status, 503);
  assert.equal((await call('GET', '/api/library/search?q=x', { user: 'alice' })).status, 503);
  assert.equal((await call('GET', '/api/library/books')).status, 503);
  assert.equal((await call('POST', '/api/library/borrow', { user: 'alice', body: { bookId: 'bk_1' } })).status, 503);
  assert.equal((await call('GET', '/api/library/loans', { user: 'alice' })).status, 503);
  assert.equal(fs.readFileSync(LIBFILE, 'utf8'), corrupt, 'corrupt file untouched');
});

test('HTTP: missing store is a healthy first boot', async () => {
  fs.rmSync(LIBFILE, { force: true });
  const books = await call('GET', '/api/library/books');
  assert.equal(books.status, 200);
  assert.equal(books.json.count, 0);
  const note = await call('POST', '/api/library/note', { user: 'alice', body: { title: 'first', body: 'hello' } });
  assert.equal(note.status, 200);
  assert.equal(loadLibrary(LIBFILE).ok, true, 'store created by the write');
});

test('HTTP: healthy store flows still work end to end', async () => {
  fs.writeFileSync(LIBFILE, JSON.stringify({ notes: [], books: [], loans: [] }));
  const shelve = await call('POST', '/api/library/books', { user: 'alice', body: { title: 'Dune', author: 'Herbert' } });
  assert.equal(shelve.status, 200);
  const bookId = shelve.json.book.id;
  const borrow = await call('POST', '/api/library/borrow', { user: 'alice', body: { bookId } });
  assert.equal(borrow.status, 200);
  assert.equal(borrow.json.borrowedBy, 'alice');
  const loans = await call('GET', '/api/library/loans', { user: 'alice' });
  assert.equal(loans.json.count, 1);
  const ret = await call('POST', '/api/library/return', { user: 'alice', body: { bookId } });
  assert.equal(ret.status, 200);
  await call('POST', '/api/library/note', { user: 'alice', body: { title: 'memo', body: 'findme' } });
  const search = await call('GET', '/api/library/search?q=findme', { user: 'alice' });
  assert.equal(search.json.count, 1);
});
