'use strict';
/**
 * City boost persist honesty (Release Gate G1 trust, 2026-11-27).
 * The boost route used a catch-all readJSON/writeJSON pair: a
 * corrupt city-boosts.json silently reseeded over recorded counts
 * and a failed write still returned 200. lib/boost-store fails
 * closed instead — missing file is an empty store, corrupt or
 * non-object content is a 503 that records nothing and leaves the
 * file byte-identical, writes are atomic and report failure.
 * Stores isolated via SHADDAI_BOOST_FILE (+ auction/economy seams
 * the router loads).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpTag = 'boost-store-test-' + process.pid;
process.env.SHADDAI_BOOST_FILE = path.join(os.tmpdir(), tmpTag + '-boosts.json');
process.env.SHADDAI_AUCTIONS_FILE = path.join(os.tmpdir(), tmpTag + '-auctions.json');
process.env.ECONOMY_FILE = path.join(os.tmpdir(), tmpTag + '-economy.json');
delete process.env.NODE_ENV;
for (const f of [process.env.SHADDAI_BOOST_FILE, process.env.SHADDAI_AUCTIONS_FILE, process.env.ECONOMY_FILE]) {
  try { fs.unlinkSync(f); } catch (e) {}
}

const boostStore = require('../lib/boost-store');

// ── Store units ──

test('store: missing file loads as empty store', () => {
  const r = boostStore.loadBoosts(path.join(os.tmpdir(), tmpTag + '-absent.json'));
  assert.equal(r.ok, true); assert.deepEqual(r.boosts, {});
});

test('store: corrupt file fails closed', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-corrupt.json');
  fs.writeFileSync(f, '{corrupt json!!');
  const r = boostStore.loadBoosts(f);
  assert.equal(r.ok, false);
});

test('store: non-object JSON fails closed', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-array.json');
  fs.writeFileSync(f, '[1,2,3]');
  assert.equal(boostStore.loadBoosts(f).ok, false);
  fs.writeFileSync(f, '"text"');
  assert.equal(boostStore.loadBoosts(f).ok, false);
});

test('store: persist round-trips and reports failure', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-roundtrip.json');
  assert.equal(boostStore.persistBoosts(f, { alice: { amount: 5, at: 1, count: 1 } }), true);
  const r = boostStore.loadBoosts(f);
  assert.equal(r.ok, true); assert.equal(r.boosts.alice.count, 1);
  // A path under a regular file can never be written.
  const blocker = path.join(os.tmpdir(), tmpTag + '-blocker');
  fs.writeFileSync(blocker, 'x');
  assert.equal(boostStore.persistBoosts(path.join(blocker, 'boosts.json'), {}), false);
});

// ── Source pin: route persists through the honest store ──

test('router: city boost loads/persists via boost-store with 503s', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'dashboard-patches.js'), 'utf8');
  const start = src.indexOf('// ── City boost ──');
  const end = src.indexOf('// ── News sentiment analyze ──');
  assert.ok(start >= 0 && end > start, 'city boost section present');
  const section = src.slice(start, end);
  assert.match(section, /boostStore\.loadBoosts\(BOOST_FILE\)/);
  assert.match(section, /boostStore\.persistBoosts\(BOOST_FILE, boosts\)/);
  assert.match(section, /boost store unavailable/);
  assert.doesNotMatch(section, /readJSON\(BOOST_FILE/);
  assert.doesNotMatch(section, /writeJSON\(BOOST_FILE/);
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

test('http: corrupt store 503s and stays byte-identical', async () => {
  fs.writeFileSync(process.env.SHADDAI_BOOST_FILE, '{corrupt json!!');
  const before = fs.readFileSync(process.env.SHADDAI_BOOST_FILE, 'utf8');
  const r = await boost({ amount: 5 }, { 'x-user-id': 'alice' });
  assert.equal(r.status, 503); assert.equal(r.body.ok, false);
  assert.equal(fs.readFileSync(process.env.SHADDAI_BOOST_FILE, 'utf8'), before);
});

test('http: healthy store still records verified boosts', async () => {
  fs.writeFileSync(process.env.SHADDAI_BOOST_FILE, '{}');
  const r = await boost({ amount: 5 }, { 'x-user-id': 'alice' });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.count, 1);
  const stored = JSON.parse(fs.readFileSync(process.env.SHADDAI_BOOST_FILE, 'utf8'));
  assert.deepEqual(Object.keys(stored), ['alice']);
});
