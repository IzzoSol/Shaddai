'use strict';
// Run: node --test backend/tests/security/forge-upload.test.js
// S-1 forge-upload lockdown: auth, size cap, glTF validation, quota,
// non-public storage, and safe serving.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { validateGlb, validateGltfJson, createForgeUploadHandlers, MAX_GLB_BYTES, UPLOADS_PER_HOUR } = require('../../lib/gltf-validate');
const { requireUser } = require('../../auth-guard');

function makeGlb(jsonOverrides = {}) {
  const json = { asset: { version: '2.0' }, scenes: [{ nodes: [] }], ...jsonOverrides };
  let jsonText = JSON.stringify(json);
  while (jsonText.length % 4 !== 0) jsonText += ' ';
  const jsonChunk = Buffer.alloc(8 + jsonText.length);
  jsonChunk.writeUInt32LE(jsonText.length, 0);
  jsonChunk.writeUInt32LE(0x4e4f534a, 4); // 'JSON'
  jsonChunk.write(jsonText, 8, 'utf8');
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + jsonChunk.length, 8);
  return Buffer.concat([header, jsonChunk]);
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    sentFile: null,
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    sendFile(p) { this.sentFile = p; return this; },
  };
}

function authedReq(body, headers = {}) {
  return {
    userId: 'user-123',
    isAuthenticated: true,
    headers: { 'content-type': 'model/gltf-binary', ...headers },
    body,
    params: {},
  };
}

function freshHandlers(opts = {}) {
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-upload-test-'));
  return { storeDir, handlers: createForgeUploadHandlers({ storeDir, ...opts }) };
}

test('validateGlb accepts a minimal valid GLB', () => {
  const verdict = validateGlb(makeGlb());
  assert.equal(verdict.ok, true);
});

test('validateGlb rejects bad magic bytes', () => {
  const buf = makeGlb();
  buf.writeUInt32LE(0xdeadbeef, 0);
  const verdict = validateGlb(buf);
  assert.equal(verdict.ok, false);
  assert.match(verdict.error, /magic/);
});

test('validateGlb rejects a length mismatch and external resource URIs', () => {
  const buf = makeGlb();
  buf.writeUInt32LE(buf.length + 4, 8);
  assert.equal(validateGlb(buf).ok, false);
  const external = makeGlb({ images: [{ uri: 'https://example.invalid/x.png' }] });
  const verdict = validateGlb(external);
  assert.equal(verdict.ok, false);
  assert.match(verdict.error, /external/);
});

test('unauthenticated upload is rejected by requireUser and by the handler', () => {
  const res = mockRes();
  let nextCalled = false;
  requireUser({ userId: null, isAuthenticated: false }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);

  const { handlers } = freshHandlers();
  const res2 = mockRes();
  handlers.upload({ userId: null, isAuthenticated: false, headers: {}, body: makeGlb(), params: {} }, res2);
  assert.equal(res2.statusCode, 401);
});

test('wrong content type is rejected with 415', () => {
  const { handlers } = freshHandlers();
  const res = mockRes();
  handlers.upload(authedReq(makeGlb(), { 'content-type': 'application/octet-stream' }), res);
  assert.equal(res.statusCode, 415);
});

test('bad magic bytes are rejected with 422', () => {
  const { handlers } = freshHandlers();
  const buf = makeGlb();
  buf.writeUInt32LE(0x01020304, 0);
  const res = mockRes();
  handlers.upload(authedReq(buf), res);
  assert.equal(res.statusCode, 422);
});

test('oversize upload is rejected with 413', () => {
  const { handlers } = freshHandlers({ maxBytes: 32 });
  const res = mockRes();
  handlers.upload(authedReq(makeGlb()), res);
  assert.equal(res.statusCode, 413);
  assert.equal(MAX_GLB_BYTES, 25 * 1024 * 1024);
});

test('valid GLB from a signed-in user is stored outside public/ and served safely', () => {
  const { storeDir, handlers } = freshHandlers();
  const res = mockRes();
  handlers.upload(authedReq(makeGlb()), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.match(res.body.url, /^\/api\/forge\/models\/[a-z0-9-]+\.glb$/);

  const stored = [];
  for (const dir of fs.readdirSync(storeDir)) {
    const abs = path.join(storeDir, dir);
    if (fs.statSync(abs).isDirectory()) stored.push(...fs.readdirSync(abs).map((f) => path.join(abs, f)));
  }
  assert.equal(stored.length, 1);
  assert.ok(stored[0].startsWith(storeDir));
  assert.ok(!stored[0].includes(path.join('public', 'assets')));

  const serveRes = mockRes();
  const req = authedReq(null);
  req.params = { file: res.body.id + '.glb' };
  handlers.serve(req, serveRes);
  assert.equal(serveRes.headers['Content-Type'], 'model/gltf-binary');
  assert.equal(serveRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(serveRes.headers['Content-Disposition'], /inline; filename="/);
  assert.equal(serveRes.sentFile, stored[0]);
});

test('per-user quota is enforced', () => {
  const { handlers } = freshHandlers({ maxModels: 1 });
  const first = mockRes();
  handlers.upload(authedReq(makeGlb()), first);
  assert.equal(first.statusCode, 200);
  const second = mockRes();
  handlers.upload(authedReq(makeGlb()), second);
  assert.equal(second.statusCode, 413);
  assert.match(second.body.error, /quota/);
});

test('serve rejects unknown ids and traversal attempts', () => {
  const { handlers } = freshHandlers();
  for (const file of ['nope.glb', '../manifest.json', '..%2fsecret.glb', 'x.txt']) {
    const res = mockRes();
    const req = authedReq(null);
    req.params = { file };
    handlers.serve(req, res);
    assert.equal(res.statusCode, 404, file);
    assert.equal(res.sentFile, null, file);
  }
});

test('server route is locked down (source pins)', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', '..', 'server-production.js'), 'utf8');
  assert.ok(!server.includes('open for now'), 'old open-upload comment must be gone');
  const routeAt = server.indexOf("app.post('/api/forge/upload'");
  assert.ok(routeAt !== -1, 'upload route exists');
  const routeLine = server.slice(routeAt, server.indexOf('\n', routeAt));
  assert.match(routeLine, /requireUser/);
  assert.match(routeLine, /rateLimit/);
  assert.ok(server.includes("limit: '25mb'"), '25 MB raw cap');
  assert.match(routeLine, /windowMs: 3600000, max: 10/, 'route rate limit is 10 per hour');
  assert.ok(server.includes("req.headers['content-length']"), 'size checked on Content-Length before body read');
  assert.ok(server.includes("path.join(__dirname, 'data', 'forge-uploads')"), 'uploads stored in non-public data dir');
  assert.ok(server.includes("app.get('/api/forge/models/:file'"), 'serve route exists');
});

test('stored filename is a random UUID, never the client name', () => {
  const { handlers } = freshHandlers();
  const res = mockRes();
  handlers.upload(authedReq(makeGlb(), { 'x-filename': '../../evil.glb' }), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(res.body.url, '/api/forge/models/' + res.body.id + '.glb');
});

test('per-user rate limit: 10 uploads/hour/user, other users unaffected', () => {
  assert.equal(UPLOADS_PER_HOUR, 10);
  const { handlers } = freshHandlers({ uploadsPerHour: 2, maxModels: 50 });
  for (let i = 0; i < 2; i += 1) {
    const res = mockRes();
    handlers.upload(authedReq(makeGlb()), res);
    assert.equal(res.statusCode, 200);
  }
  const blocked = mockRes();
  handlers.upload(authedReq(makeGlb()), blocked);
  assert.equal(blocked.statusCode, 429);
  const other = mockRes();
  const otherReq = authedReq(makeGlb());
  otherReq.userId = 'user-456';
  handlers.upload(otherReq, other);
  assert.equal(other.statusCode, 200);
});

test('validateGltfJson accepts a valid .gltf and rejects bad version / external URIs', () => {
  const good = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scenes: [] }), 'utf8');
  assert.equal(validateGltfJson(good).ok, true);
  const badVersion = Buffer.from(JSON.stringify({ asset: { version: '1.0' } }), 'utf8');
  assert.equal(validateGltfJson(badVersion).ok, false);
  const notJson = Buffer.from('not json', 'utf8');
  assert.equal(validateGltfJson(notJson).ok, false);
  for (const uri of ['https://example.invalid/a.bin', 'file:///etc/passwd', '../secret.bin', 'textures/a.png']) {
    const external = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri, byteLength: 4 }] }), 'utf8');
    const verdict = validateGltfJson(external);
    assert.equal(verdict.ok, false, uri);
    assert.match(verdict.error, /external/, uri);
  }
});

test('valid .gltf upload is stored as UUID.gltf and served as model/gltf+json', () => {
  const { handlers } = freshHandlers();
  const body = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, scenes: [] }), 'utf8');
  const res = mockRes();
  handlers.upload(authedReq(body, { 'content-type': 'model/gltf+json' }), res);
  assert.equal(res.statusCode, 200);
  assert.match(res.body.url, /^\/api\/forge\/models\/[0-9a-f-]{36}\.gltf$/);
  const serveRes = mockRes();
  const req = authedReq(null);
  req.params = { file: res.body.id + '.gltf' };
  handlers.serve(req, serveRes);
  assert.equal(serveRes.headers['Content-Type'], 'model/gltf+json');
  assert.equal(serveRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.ok(serveRes.sentFile.endsWith(res.body.id + '.gltf'));
});

test('.gltf with an external image URI is rejected with 422', () => {
  const { handlers } = freshHandlers();
  const body = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, images: [{ uri: 'https://example.invalid/x.png' }] }), 'utf8');
  const res = mockRes();
  handlers.upload(authedReq(body, { 'content-type': 'model/gltf+json' }), res);
  assert.equal(res.statusCode, 422);
});
