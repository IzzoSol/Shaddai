'use strict';
// Server-side PIN gate (replaces the client-side '4444' checks) + per-route rate-limit buckets.
// Run: node --test backend/tests/security/page-gate.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const nodeCrypto = require('crypto');

process.env.JWT_SECRET = nodeCrypto.randomBytes(32).toString('hex');
const gate = require('../../lib/security/page-gate');
const { rateLimit } = require('../../auth-guard');

async function withApp(app, fn) {
  let server;
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
function gatedApp() {
  const app = express();
  app.use(express.json());
  app.use(gate.middleware());
  app.use('/api/page-gate', gate.router(express));
  app.get('/pro-signals.html', (req, res) => res.send('SECRET PAGE'));
  app.get('/codex', (req, res) => res.send('SECRET CODEX'));
  app.get('/api/signal-analysis', (req, res) => res.json({ ok: true, data: 'secret' }));
  app.get('/open.html', (req, res) => res.send('PUBLIC'));
  return app;
}

test('gate off when PAGE_GATE_PIN is unset: pages open, status says not required', async () => {
  delete process.env.PAGE_GATE_PIN;
  await withApp(gatedApp(), async (b) => {
    assert.equal(await (await fetch(b + '/pro-signals.html')).text(), 'SECRET PAGE');
    const st = await (await fetch(b + '/api/page-gate/status')).json();
    assert.equal(st.required, false);
  });
});

test('gate on: pages + APIs locked, wrong PIN refused, right PIN sets an HttpOnly cookie', async () => {
  process.env.PAGE_GATE_PIN = '730591';
  await withApp(gatedApp(), async (b) => {
    let r = await fetch(b + '/pro-signals.html');
    assert.equal(r.status, 401);
    const html = await r.text();
    assert.ok(!html.includes('SECRET') && !html.includes('730591'), 'gate page must not leak content or PIN');
    for (const p of ['/pro%2Dsignals.html', '//pro-signals.html', '/PRO-SIGNALS.html', '/codex/', '/x/../codex']) {
      assert.equal((await fetch(b + p)).status, 401, p);
    }
    assert.equal((await fetch(b + '/api/signal-analysis')).status, 401);
    assert.equal(await (await fetch(b + '/open.html')).text(), 'PUBLIC');

    r = await fetch(b + '/api/page-gate/unlock', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '4444' }) });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get('set-cookie'), null);

    r = await fetch(b + '/api/page-gate/unlock', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: '730591' }) });
    assert.equal(r.status, 200);
    const sc = r.headers.get('set-cookie');
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);
    const cookie = sc.split(';')[0];
    assert.equal(await (await fetch(b + '/pro-signals.html', { headers: { cookie } })).text(), 'SECRET PAGE');
    assert.equal((await fetch(b + '/api/signal-analysis', { headers: { cookie } })).status, 200);
    const st = await (await fetch(b + '/api/page-gate/status', { headers: { cookie } })).json();
    assert.deepEqual([st.required, st.unlocked], [true, true]);

    // Forged / tampered cookies are rejected.
    const [name, val] = cookie.split('=');
    const [exp] = val.split('.');
    for (const bad of [`${name}=${exp}.AAAA`, `${name}=${Number(exp) + 9e9}.${val.split('.')[1]}`, `${name}=1`]) {
      assert.equal((await fetch(b + '/pro-signals.html', { headers: { cookie: bad } })).status, 401, bad);
    }
  });
});

test('gate on: PIN guessing is rate limited (5/min per IP)', async () => {
  process.env.PAGE_GATE_PIN = '730591';
  await withApp(gatedApp(), async (b) => {
    const codes = [];
    for (let i = 0; i < 7; i++) {
      const r = await fetch(b + '/api/page-gate/unlock', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pin: String(1000 + i) }) });
      codes.push(r.status);
    }
    assert.deepEqual(codes.slice(0, 5), [403, 403, 403, 403, 403]);
    assert.equal(codes[5], 429);
  });
  delete process.env.PAGE_GATE_PIN;
});

test('rateLimit: each limiter has its own bucket (one route cannot exhaust another)', async () => {
  const app = express();
  app.get('/a', rateLimit({ windowMs: 60000, max: 2 }), (req, res) => res.send('a'));
  app.get('/b', rateLimit({ windowMs: 60000, max: 2 }), (req, res) => res.send('b'));
  await withApp(app, async (b) => {
    const a = [];
    for (let i = 0; i < 3; i++) a.push((await fetch(b + '/a')).status);
    assert.deepEqual(a, [200, 200, 429]);
    assert.equal((await fetch(b + '/b')).status, 200, '/b must not inherit /a hits');
    const r = await fetch(b + '/a');
    assert.ok(Number(r.headers.get('retry-after')) >= 1);
  });
});
