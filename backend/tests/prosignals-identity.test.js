/* G1 X-USER-ID pro-signals identity (2026-11-23): GET /api/pro-signals/feed
 * and POST /api/pro-signals/prefs trusted the raw x-user-id header, so any
 * anonymous caller could READ another user's saved signal prefs and
 * OVERWRITE them on disk — live-proven pre-fix in deployed posture
 * (NODE_ENV=production, REQUIRE_AUTH unset): GET /feed as victim returned
 * the victim's {strictness:99}; POST /prefs as victim rewrote the victim's
 * entry to strictness 1 in backend/data/user-prefs.json. See receipt:
 * goals/continuous-cross-project-learning-loop/hidden_files/
 *   g1-prosignals-identity-2026-11-23.md
 *   PRE-FIX:  anon GET /feed + header victim -> 200 userId=victim,
 *             prefs strictness 99 (victim's); anon POST /prefs + header
 *             victim -> 200, victim's entry overwritten on disk.
 *   POST-FIX: both routes run softAuth; identity = verified session uid,
 *             else the shared 'local' bucket (the identity softAuth already
 *             assigns signed-out callers — the dashboard's signed-out prefs
 *             key is unchanged). Anon-as-victim sees 'local' + defaults and
 *             its writes land on 'local', never on the victim.
 * Fix: backend/routes/pro-signals.js — softAuth on /feed + /prefs,
 * _sessionUid() helper. No other file changed.
 * SEV-5(b) (iii) transplant 2026-11-24: POST /prefs is now signed-in only
 * (_requireSignedIn), so the anon-prefs test asserts 401 + nothing written
 * instead of a write landing on 'local'. /feed stays softAuth-only (anon
 * still sees 'local' + defaults), and _sessionUid() is kept verbatim.
 *
 *   node --test backend/tests/prosignals-identity.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *
 * SAFETY: user-prefs.json is a hardcoded REAL path (routes/pro-signals.js
 * DATA_DIR ignores SHADDAI_DATA_DIR), so this file snapshots its exact
 * bytes before the run and restores them in after(), then asserts the md5
 * matches — the suite must leave the data dir byte-identical. Booting the
 * router also rewrites three other tracked runtime files (inbox.json,
 * demo-limit.json, webhooks.json); those are snapshotted and restored the
 * same way (precedent: xuserid-writes.test.js). All probe data here is
 * BOGUS-PROBE-* / victim-2026-11-23 — never a real user, never a real
 * secret. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const BACKEND = path.join(__dirname, '..');
const DATA = path.join(BACKEND, 'data');
// Hardcoded-path file the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [path.join(DATA, 'user-prefs.json')];
// Runtime files the router boot rewrites even with an isolated DATA_DIR.
const BOOT = ['inbox.json', 'demo-limit.json', 'webhooks.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const SNAP = {};
function snap(p) { SNAP[p] = fs.existsSync(p) ? fs.readFileSync(p) : null; }
function restore(p) {
  if (SNAP[p] === null) { try { fs.unlinkSync(p); } catch (_) {} }
  else fs.writeFileSync(p, SNAP[p]);
}
for (const p of [...HARDCODED, ...BOOT.map((f) => path.join(DATA, f))]) snap(p);
const SNAP_MD5 = {};
for (const p of Object.keys(SNAP)) SNAP_MD5[p] = SNAP[p] ? md5(SNAP[p]) : null;

const VICTIM = 'victim-2026-11-23';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'prosignals-identity-test-'));

function readJSON(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

function seed() {
  fs.writeFileSync(path.join(DATA, 'user-prefs.json'), JSON.stringify({
    [VICTIM]: { strictness: 99, riskFilter: 'safe', showQuickXs: false },
  }, null, 2));
}

function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const h = { 'Connection': 'close', ...headers };
    if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request({ host: '127.0.0.1', port: base, path: p, method, agent: false, headers: h }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(b || '{}'); } catch { parsed = {}; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

let base, child;
test.before(async () => {
  seed();
  child = fork(path.join(__dirname, 'prosignals-identity-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', REQUIRE_AUTH: '', SHADDAI_DATA_DIR: TMP, AURA_DATA_DIR: TMP },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  base = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 180000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
});

test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  fs.rmSync(TMP, { recursive: true, force: true });
  for (const p of Object.keys(SNAP)) restore(p);
  for (const p of Object.keys(SNAP)) {
    const now = fs.existsSync(p) ? fs.readFileSync(p) : null;
    assert.equal(now ? md5(now) : null, SNAP_MD5[p], p + ' must be byte-identical after the run');
  }
});

test('anon feed as victim sees local + defaults, never the victim prefs', async () => {
  const r = await call('GET', '/api/pro-signals/feed?limit=1', null, { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.userId, 'local');
  assert.equal(r.body.prefs.strictness, 50);
  assert.equal(r.body.prefs.riskFilter, 'all');
  assert.notEqual(r.body.prefs.strictness, 99);
});

test('anon feed with no header sees local + defaults', async () => {
  const r = await call('GET', '/api/pro-signals/feed?limit=1');
  assert.equal(r.status, 200);
  assert.equal(r.body.userId, 'local');
  assert.equal(r.body.prefs.strictness, 50);
});

test('anon prefs as victim -> 401, victim record untouched, nothing written (SEV-5 gate)', async () => {
  // SEV-5(b) (iii) transplant 2026-11-24: POST /prefs is now signed-in only.
  // The G1 2026-11-23 assertion (anon write lands on 'local', never on the
  // victim) is superseded — anon no longer writes at all. Intent preserved:
  // the victim's entry is never overwritten by an anonymous caller.
  const r = await call('POST', '/api/pro-signals/prefs',
    { strictness: 1, riskFilter: 'all', showQuickXs: true }, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
  const onDisk = readJSON(path.join(DATA, 'user-prefs.json'));
  assert.equal(onDisk[VICTIM].strictness, 99);
  assert.equal(onDisk[VICTIM].riskFilter, 'safe');
  assert.equal(onDisk.local, undefined);
});

test('seed control: victim record is intact (the test is not passing because seeds vanished)', async () => {
  const onDisk = readJSON(path.join(DATA, 'user-prefs.json'));
  assert.ok(onDisk && onDisk[VICTIM], 'victim seed must still be on disk');
  assert.equal(onDisk[VICTIM].strictness, 99);
});
