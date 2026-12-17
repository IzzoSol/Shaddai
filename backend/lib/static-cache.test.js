'use strict';
/* Cache-Control policy: unit table + live Express integration (headers, gzip, 304s). */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sc = require('./static-cache');

test('cacheControlFor policy table', () => {
  const cases = [
    // [filePath, opts, expected]
    ['/public/enter.html', {}, sc.HTML],
    ['/public/sw.js', {}, sc.HTML],
    ['/public/sw-heal.js', {}, sc.HTML],
    ['/public/js/shd-modules.js', { versioned: true }, sc.IMMUTABLE],
    ['/public/shd-chat.js', { versioned: true }, sc.IMMUTABLE],
    ['/public/assets/enter/entry.jpg', { versioned: true }, sc.IMMUTABLE],
    ['/public/dist/boot-3.1a2b3c4d.js', {}, sc.IMMUTABLE],
    ['/public/realms/assets/index-a1b2c3d4.js', {}, sc.IMMUTABLE],
    ['/public/assets/enter/entry.jpg', {}, sc.ASSETS], // unversioned: NOT immutable
    ['/public/assets/models/hero.glb', {}, sc.ASSETS],
    ['/public/js/enter-intro.js', {}, sc.CODE],
    ['/public/css/app.css', {}, sc.CODE],
    ['/public/favicon.ico', {}, sc.MEDIA],
    ['/public/fonts/x.woff2', {}, sc.MEDIA],
    ['/public/data/notes.txt', {}, null],
    ['/public/enter.html', { versioned: true }, sc.HTML], // version never pins HTML
  ];
  for (const [fp, opts, want] of cases) assert.strictEqual(sc.cacheControlFor(fp, opts), want, fp);
});

// --- integration: same middleware order as server-production.js ---
let server, base, root;
before(async () => {
  const express = require('express');
  const compression = require('compression');
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'static-cache-'));
  const pub = path.join(root, 'public');
  for (const d of ['js', 'assets/enter', 'realms/assets']) fs.mkdirSync(path.join(pub, d), { recursive: true });
  const big = 'x'.repeat(4000);
  fs.writeFileSync(path.join(pub, 'enter.html'), `<html><script>1</script>${big}</html>`);
  fs.writeFileSync(path.join(pub, 'js/shd-modules.js'), `console.log(1);//${big}`);
  fs.writeFileSync(path.join(pub, 'js/enter-intro.js'), `console.log(2);//${big}`);
  fs.writeFileSync(path.join(pub, 'sw-heal.js'), '/*heal*/');
  fs.writeFileSync(path.join(pub, 'assets/enter/entry.jpg'), Buffer.alloc(3000, 7));
  fs.writeFileSync(path.join(pub, 'realms/index.html'), `<html><script>1</script>${big}</html>`);
  fs.writeFileSync(path.join(pub, 'realms/assets/index-a1b2c3d4.js'), `console.log(3);//${big}`);

  const app = express();
  app.use(compression());
  app.use(sc.middleware());
  app.use(require('./security/csp-nonce').cspNonce);
  app.use(express.static(pub, { index: false, setHeaders: sc.setHeaders }));
  app.use('/realms', express.static(path.join(pub, 'realms'), { index: 'index.html', setHeaders: sc.setHeaders }));
  app.get('/', (req, res) => sc.sendHtml(res, path.join(pub, 'enter.html')));
  app.get('/dashboard', (req, res) => sc.sendHtml(res, path.join(pub, 'enter.html')));
  await new Promise(r => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });

async function head(u, headers) {
  const r = await fetch(base + u, { headers });
  const body = await r.text();
  return { status: r.status, cc: r.headers.get('cache-control'), etag: r.headers.get('etag'),
           lm: r.headers.get('last-modified'), enc: r.headers.get('content-encoding'), body };
}

test('headers over HTTP', async () => {
  assert.strictEqual((await head('/')).cc, sc.HTML);
  assert.strictEqual((await head('/dashboard')).cc, sc.HTML); // was public, max-age=0
  assert.strictEqual((await head('/enter.html')).cc, sc.HTML);
  assert.strictEqual((await head('/js/shd-modules.js?v=20261025b')).cc, sc.IMMUTABLE); // was max-age=0
  assert.strictEqual((await head('/js/enter-intro.js')).cc, sc.CODE);
  assert.strictEqual((await head('/assets/enter/entry.jpg')).cc, sc.ASSETS);
  assert.strictEqual((await head('/assets/enter/entry.jpg?v=2')).cc, sc.IMMUTABLE);
  assert.strictEqual((await head('/sw-heal.js')).cc, sc.HTML);
  assert.strictEqual((await head('/realms/')).cc, sc.HTML); // was max-age=86400
  assert.strictEqual((await head('/realms/assets/index-a1b2c3d4.js')).cc, sc.IMMUTABLE);
});

test('HTML carries no validators (nonce safety), revalidation is a full 200', async () => {
  const first = await head('/');
  assert.strictEqual(first.etag, null);
  assert.strictEqual(first.lm, null);
  const again = await head('/', { 'if-modified-since': new Date(Date.now() + 864e5).toUTCString() });
  assert.strictEqual(again.status, 200);
});

test('unversioned code revalidates by ETag (304)', async () => {
  const first = await head('/js/enter-intro.js');
  assert.ok(first.etag);
  // raw http: undici fetch rewrites conditional headers and masks the 304
  const status = await new Promise((resolve, reject) => {
    require('http').get(base + '/js/enter-intro.js', { headers: { 'if-none-match': first.etag } },
      res => { res.resume(); res.on('end', () => resolve(res.statusCode)); }).on('error', reject);
  });
  assert.strictEqual(status, 304);
});

test('compression still applies to text, not to jpeg', async () => {
  const js = await head('/js/shd-modules.js?v=1', { 'accept-encoding': 'gzip' });
  assert.strictEqual(js.enc, 'gzip');
  const jpg = await head('/assets/enter/entry.jpg', { 'accept-encoding': 'gzip' });
  assert.strictEqual(jpg.enc, null);
});
