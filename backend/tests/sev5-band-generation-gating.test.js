/* G1 SEV-5(b) fix — subgroup (iv) generation surfaces.
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8
 *   GET  /api/rooms/generate       anon 200 (generated room, not persisted)
 *   POST /api/pnl/generate         anon 200 (SVG art, ai:false, no paid call)
 *   POST /api/pnl-imagery/generate anon 200 {"error":"Missing symbol"}
 *   POST /api/media-gen/music      anon 200 {"ok":false,"error":"prompt required"}
 *   POST /api/media-gen/video      anon 200 {"ok":false,"needsKey":true}
 * Fix: all five behind _requireSignedIn (verified session, never anon
 * 'local'). What each spends once past validation: rooms = local only;
 * pnl/generate = server AceDataCloud Flux key when configured, else local
 * SVG; pnl-imagery/generate = REAL paid HF FLUX render on a cache miss
 * (the file's own PIKADON note flags it); media-gen/music = server HF key
 * pool; media-gen/video = caller's own fal.ai key (BYOK — no platform
 * cost, still a generation surface). The suite probes with BOGUS payloads
 * only: no valid symbol/prompt/key is ever sent, so no paid render and no
 * provider call is triggered by any test.
 * DEVIATIONS (recorded): brain.html calls /rooms/generate with plain fetch
 * and NO auth shim — it 401s there until a shim is added. pro-signals.html
 * calls /pnl/generate with plain fetch and NO auth shim — the PnL modal
 * 401s there until a shim is added (signed-in users included, since the
 * page never attaches a token).
 *
 *   node --test backend/tests/sev5-band-generation-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev5-band-generation-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: none of these routes writes to backend/data on a bogus payload
 * (validation fails first, or the work is in-memory/local). This file still
 * snapshots the three baseline data files and asserts them byte-identical
 * after the run. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['custom_agents.json', 'api-keys.json', 'admins.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev5-band-generation-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 120000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
  base = 'http://127.0.0.1:' + port;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 500));
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, url, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close', ...(extraHeaders || {}) };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed, text: chunks });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const as = (uid) => ({ 'x-user-id': uid });
const BOGUS = { probe: 'sev5-bogus' };

// ── rooms/generate ───────────────────────────────────────────────────────────
test('ROOMS rooms/generate anon -> 401', async () => {
  const r = await call('GET', '/api/rooms/generate?agent=SHADDAI');
  assert.equal(r.status, 401);
});

test('ROOMS rooms/generate signed-in -> 200 room JSON', async () => {
  const r = await call('GET', '/api/rooms/generate?agent=SHADDAI', null, as('alice'));
  assert.equal(r.status, 200);
  assert.ok(r.body.id && r.body.name);
});

// ── pnl/generate ─────────────────────────────────────────────────────────────
test('PNL pnl/generate anon -> 401', async () => {
  const r = await call('POST', '/api/pnl/generate', BOGUS);
  assert.equal(r.status, 401);
});

test('PNL pnl/generate signed-in -> 200 SVG art (bogus body, local render)', async () => {
  const r = await call('POST', '/api/pnl/generate', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.ai, false);
});

// ── pnl-imagery/generate ─────────────────────────────────────────────────────
test('PNLIMG pnl-imagery/generate anon -> 401', async () => {
  const r = await call('POST', '/api/pnl-imagery/generate', BOGUS);
  assert.equal(r.status, 401);
});

test('PNLIMG pnl-imagery/generate signed-in bogus -> 200 validation error, no render', async () => {
  const r = await call('POST', '/api/pnl-imagery/generate', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.error, 'Missing symbol');
});

// ── media-gen/music ──────────────────────────────────────────────────────────
test('MUSIC media-gen/music anon -> 401', async () => {
  const r = await call('POST', '/api/media-gen/music', BOGUS);
  assert.equal(r.status, 401);
});

test('MUSIC media-gen/music signed-in bogus -> 200 prompt-required, no HF call', async () => {
  const r = await call('POST', '/api/media-gen/music', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'prompt required');
});

// ── media-gen/video ──────────────────────────────────────────────────────────
test('VIDEO media-gen/video anon -> 401', async () => {
  const r = await call('POST', '/api/media-gen/video', BOGUS);
  assert.equal(r.status, 401);
});

test('VIDEO media-gen/video signed-in bogus -> 200 needsKey, no fal call', async () => {
  const r = await call('POST', '/api/media-gen/video', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.needsKey, true);
});
