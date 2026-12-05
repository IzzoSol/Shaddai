'use strict';
/**
 * City boost binding (Release Gate G1 trust, 2026-11-27).
 * POST /api/city/boost must record a boost for the VERIFIED
 * session identity only: softAuth leaves anonymous callers as
 * the shared 'local' sentinel, and a raw x-user-id / body uid
 * fallback let anyone record a boost as someone else (or pile
 * anonymous boosts onto the sentinel). Anonymous -> 401 and
 * persists nothing. No Sparks move on this route; the record
 * itself is the trust surface. Stores isolated via
 * SHADDAI_BOOST_FILE (+ auction/economy seams the router loads).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpTag = 'city-boost-test-' + process.pid;
process.env.SHADDAI_BOOST_FILE = path.join(os.tmpdir(), tmpTag + '-boosts.json');
process.env.SHADDAI_AUCTIONS_FILE = path.join(os.tmpdir(), tmpTag + '-auctions.json');
process.env.ECONOMY_FILE = path.join(os.tmpdir(), tmpTag + '-economy.json');
delete process.env.NODE_ENV;
for (const f of [process.env.SHADDAI_BOOST_FILE, process.env.SHADDAI_AUCTIONS_FILE, process.env.ECONOMY_FILE]) {
  try { fs.unlinkSync(f); } catch (e) {}
}

// ── Source pin: boost section binds to the verified session ──

test('router: city boost resolves identity via verifiedUserId only', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'dashboard-patches.js'), 'utf8');
  const start = src.indexOf('// ── City boost ──');
  const end = src.indexOf('// ── News sentiment analyze ──');
  assert.ok(start >= 0 && end > start, 'city boost section present');
  const section = src.slice(start, end);
  assert.match(section, /const uid = verifiedUserId\(req\);/);
  assert.match(section, /sign in to boost/);
  assert.doesNotMatch(section, /x-user-id/);
  assert.doesNotMatch(section, /req\.body\.uid|req\.body && req\.body\.uid/);
});

// ── HTTP: real router ──

const express = require('express');
const router = require('../dashboard-patches');

let server, base;
test.before(async () => {
  const app = express();
  app.use('/api', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());

async function boost(body, headers) {
  const res = await fetch(base + '/api/city/boost', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
    body: JSON.stringify(body || {}),
  });
  return { status: res.status, body: await res.json() };
}
function storedBoosts() {
  try { return JSON.parse(fs.readFileSync(process.env.SHADDAI_BOOST_FILE, 'utf8')); }
  catch (e) { return null; }
}

test('http: anonymous boost is 401 and persists nothing', async () => {
  const r = await boost({ amount: 5 });
  assert.equal(r.status, 401); assert.equal(r.body.ok, false);
  assert.equal(storedBoosts(), null);
});

test('http: body uid cannot name the booster', async () => {
  const r = await boost({ amount: 5, uid: 'victim-user' });
  assert.equal(r.status, 401); assert.equal(r.body.ok, false);
  assert.equal(storedBoosts(), null);
});

test('http: guest sentinel is not a booster', async () => {
  const r = await boost({ amount: 5 }, { 'x-user-id': 'guest' });
  assert.equal(r.status, 401); assert.equal(r.body.ok, false);
  assert.equal(storedBoosts(), null);
});

test('http: verified session boosts as itself, body uid ignored', async () => {
  const r = await boost({ amount: 7, uid: 'victim-user' }, { 'x-user-id': 'alice' });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  assert.equal(r.body.amount, 7); assert.equal(r.body.count, 1);
  const stored = storedBoosts();
  assert.deepEqual(Object.keys(stored), ['alice']);
  const r2 = await boost({ amount: 3 }, { 'x-user-id': 'alice' });
  assert.equal(r2.status, 200); assert.equal(r2.body.count, 2);
  assert.deepEqual(Object.keys(storedBoosts()), ['alice']);
});
