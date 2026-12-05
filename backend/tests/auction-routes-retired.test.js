'use strict';
/**
 * Retired legacy auction router (G1(iii) bind-or-retire, 2026-11-26).
 * The old auction-routes.js trusted caller-named uids, never held
 * Sparks, and read backend/data/auctions.json in a shape incompatible
 * with the mounted dashboard auction. It is retired: mounting it must
 * fail closed with 410 and touch no store.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const router = require('../auction-routes');

let server, base;
test.before(async () => {
  const app = express();
  app.use('/api/auction', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());

test('retired auction router refuses every legacy route with 410', async () => {
  for (const [method, p, body] of [
    ['GET', '/api/auction', undefined],
    ['POST', '/api/auction/list', { uid: 'alice', slot: 1 }],
    ['POST', '/api/auction/bid', { uid: 'alice', slot: 1, amount: 100 }],
    ['POST', '/api/auction/settle/1', {}],
    ['GET', '/api/auction/history', undefined],
  ]) {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.equal(res.status, 410, method + ' ' + p);
    const d = await res.json();
    assert.equal(d.ok, false);
  }
});
