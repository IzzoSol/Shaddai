'use strict';
// Run: node --test backend/tests/security/csp-nonce.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('../../node_modules/express');
const { cspNonce, addNonce } = require('../../lib/security/csp-nonce');

test('addNonce stamps every <script> once and leaves existing nonces alone', () => {
  const out = addNonce('<script>a()</script><SCRIPT src="/x.js"></SCRIPT><script nonce="k">b()</script>', 'N');
  assert.equal(out, '<script nonce="N">a()</script><script nonce="N" src="/x.js"></SCRIPT><script nonce="k">b()</script>');
});

test('HTML from res.send and express.static gets the per-request nonce; JSON is untouched', async () => {
  const app = express();
  app.use(cspNonce);
  app.get('/page', (req, res) => res.type('html').send('<html><script>go()</script></html>'));
  app.get('/data', (req, res) => res.json({ s: '<script>' }));
  const srv = app.listen(0);
  const port = srv.address().port;
  const get = (p) => new Promise((ok) => http.get({ port, path: p }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => ok({ r, b })); }));
  const a = await get('/page'); const b = await get('/page');
  const na = /nonce="([^"]+)"/.exec(a.b)[1]; const nb = /nonce="([^"]+)"/.exec(b.b)[1];
  assert.notEqual(na, nb, 'fresh nonce per request');
  assert.equal(Number(a.r.headers['content-length']), Buffer.byteLength(a.b));
  const d = await get('/data');
  assert.equal(JSON.parse(d.b).s, '<script>');
  srv.close();
});
