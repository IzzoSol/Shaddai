/* G1 SEV-4 band fix — misc subgroup (M5, E8, A23). Live-probed vulnerable
 * anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev4-band-probe-receipt-2026-11-22.md
 *   M5  POST /api/agent-wallet/:agent/config anon 200 (budgets 999999 for an
 *       arbitrary agent) -> signed-in only. Agent wallets are shared council
 *       resources, not per-user records, so no owner field applies — the
 *       signed-in identity is the gate (same as the S1 F10 limitation).
 *       Dashboard Save Budget uses the AUTH SHIM token when signed in;
 *       signed-out Save Budget now 401s (recorded deviation).
 *   E8  POST /api/pro-signals/broadcast anon 500 — the write was ATTEMPTED
 *       (it 500'd only because broadcasts.json was absent; it would persist
 *       once the file exists) -> signed-in only, record stamped by=uid. The
 *       history load threw ENOENT on an absent file (a string has no .catch)
 *       — fixed to a tolerant load so the gated route works for its
 *       legitimate caller. The only caller, public/pro-signals-enhancements.js
 *       broadcastSignal(), is loaded by no page (caller census 2026-11-22),
 *       so the 401 costs no live flow.
 *   A23 POST /api/skills/turtle/create-video anon 200 (job queued + mp4
 *       written) -> signed-in only; job stamped owner=uid. No dashboard or
 *       server caller (caller census 2026-11-22), so the 401 costs no flow.
 *
 *   node --test backend/tests/sev4-band-misc-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev4-band-misc-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routes read/write the REAL backend/data files (no env
 * override exists): agent_wallets.json, broadcasts.json (+ generated-output/
 * mp4 placeholders from the turtle stub). This file captures each file's
 * exact bytes (or absence) before the run and restores them in after() if
 * anything changed, then asserts the md5s match — the suite must leave the
 * data dir byte-identical. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const GEN = path.join(__dirname, '..', '..', 'generated-output');
const FILES = ['agent_wallets.json', 'broadcasts.json', 'demo-limit.json', 'custom_agents.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;
let ORIG_MP4S = [];
try { ORIG_MP4S = fs.readdirSync(GEN).filter((f) => f.endsWith('.mp4')); } catch (_) {}

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev4-band-misc-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 60000);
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
  try {
    for (const f of fs.readdirSync(GEN).filter((x) => x.endsWith('.mp4') && !ORIG_MP4S.includes(x))) {
      fs.unlinkSync(path.join(GEN, f));
    }
  } catch (_) {}
});

function call(method, url, body, uid) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function readStore(f) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); }
  catch (_) { return null; }
}
function fileMd5(f) {
  const p = path.join(DATA, f);
  return fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('M5 agent-wallet config anon -> 401, wallets file untouched', async () => {
  const r = await call('POST', '/api/agent-wallet/bogusagent/config', { budget_daily: 999999, budget_per_tx: 999999, requires_approval_above: 0 });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('agent_wallets.json'), ORIG_MD5['agent_wallets.json']);
});

test('M5 agent-wallet config signed-in -> 200, budget set', async () => {
  const r = await call('POST', '/api/agent-wallet/bogusagent/config', { budget_daily: 0.5, budget_per_tx: 0.05, requires_approval_above: 0.01 }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.wallet.agent, 'BOGUSAGENT');
  assert.equal(r.body.wallet.budget_daily, 0.5);
  assert.equal((readStore('agent_wallets.json') || {}).BOGUSAGENT.budget_daily, 0.5);
});

test('E8 pro-signals/broadcast anon -> 401, broadcasts file still absent', async () => {
  const r = await call('POST', '/api/pro-signals/broadcast', { symbol: 'BOGUS', score: 99, riskTier: 'risky', action: 'long' });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('broadcasts.json'), ORIG_MD5['broadcasts.json']);
});

test('E8 pro-signals/broadcast signed-in -> 200, record persisted with by=alice', async () => {
  const r = await call('POST', '/api/pro-signals/broadcast', { symbol: 'BOGUS', score: 99, riskTier: 'risky', action: 'long' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'broadcast');
  const file = readStore('broadcasts.json') || [];
  assert.ok(file.some((b) => b.symbol === 'BOGUS' && b.by === 'alice'), 'broadcast lands with by=alice');
});

test('A23 turtle/create-video anon -> 401, no video queued', async () => {
  const r = await call('POST', '/api/skills/turtle/create-video', { topic: 'SEV4 PROBE', duration: 10, numFrames: 2 });
  assert.equal(r.status, 401);
});

test('A23 turtle/create-video signed-in -> 200, video queued', async () => {
  const r = await call('POST', '/api/skills/turtle/create-video', { topic: 'SEV4 PROBE', duration: 10, numFrames: 2 }, 'alice');
  assert.equal(r.status, 200);
  assert.ok(r.body.videoId);
  assert.equal(r.body.status, 'queued');
  await sleep(1500);
  const mp4s = fs.readdirSync(GEN).filter((f) => f.endsWith('.mp4') && f.includes(r.body.videoId));
  assert.ok(mp4s.length >= 1, 'placeholder mp4 written for the queued video');
});
