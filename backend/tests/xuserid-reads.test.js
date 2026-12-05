/* G1 X-USER-ID read-side disclosure (2026-11-23): four read routes in
 * backend/api-proxy-routes.js trusted the raw x-user-id header for identity,
 * so any anonymous caller could READ another user's data by naming them —
 * live-proven in deployed posture (NODE_ENV=production, REQUIRE_AUTH unset)
 * on port 8995 before the fix — see receipt:
 * goals/.../hidden_files/g1-xuserid-reads-2026-11-23.md
 *   PRE-FIX:  anon GET /api/tasks/receipts + header x-user-id: victim -> 200
 *             total 2 (victim's receipts disclosed); anon GET /api/pay/list
 *             + header victim -> count 1; anon GET /api/wallet/earnings +
 *             header victim -> $1,234 + job history; same via ?address=victim
 *             with NO header; anon GET /api/jobs/scheduled with NO header ->
 *             the shared 'local' guest bucket's job (every signed-out caller
 *             resolved to the same 'local' owner).
 *   POST-FIX: anon receipts/pay/list/earnings-as-victim -> 0/empty; anon
 *             jobs/scheduled -> empty + sign-in note; anon POST
 *             /jobs/scheduled -> 401. ?address= STILL returns the wallet's
 *             earnings — that is the branch's accepted treatment (the wallet
 *             address is a public on-chain identifier, the dashboard's
 *             designed lookup shape); the header branch is what closed.
 * Fix (branch realm-g1-sev4sib-2026-11-22, IDENTITY SWEEP 2026-11-20):
 * earnings = session uid and/or ?address; receipts read = session only else
 * 'anon'; receipts + tasks/create stamps = 'anon' when unsigned; _jobOwner
 * = session only ('local' now means no identity); pay/list = session only.
 *
 *   node --test backend/tests/xuserid-reads.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *
 * SAFETY: the routes under test read DATA_DIR, which the test points at an
 * isolated tmp dir seeded with BOGUS-PROBE-* records — never real user data.
 * Booting the router still rewrites three tracked runtime files in the REAL
 * data dir (inbox.json is hardcoded; demo-limit.json day rollover;
 * webhooks.json retry counters), so those are snapshotted before the run
 * and restored in after(), then md5-asserted byte-identical (precedent:
 * inbox-identity.test.js). All probe data here is BOGUS-PROBE-* /
 * probe-xuserid-reads-* — never a real user, never a real secret. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['inbox.json', 'demo-limit.json', 'webhooks.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

const VICTIM = 'victim-test';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'xuserid-reads-test-'));

function seed() {
  fs.mkdirSync(path.join(TMP, 'jobs'), { recursive: true });
  fs.writeFileSync(path.join(TMP, 'task_receipts.json'), JSON.stringify([
    { id: 'probe-xuserid-reads-receipt', task_id: 'probe-xuserid-reads-receipt', owner: VICTIM, agent: 'PROBE', task: 'probe', result: 'victim receipt', timestamp: '2026-11-23T23:30:00.000Z' },
  ], null, 2));
  fs.writeFileSync(path.join(TMP, 'solana_payments.json'), JSON.stringify([
    { id: 'probe-xuserid-reads-pay', owner: VICTIM, amount: 5, currency: 'SOL', status: 'paid', timestamp: '2026-11-23T23:30:00.000Z' },
  ], null, 2));
  fs.writeFileSync(path.join(TMP, 'jobs', 'jobs.json'), JSON.stringify([
    { id: 'probe-xuserid-reads-job', status: 'completed', owner: VICTIM, awardedTo: VICTIM, postedBy: VICTIM, address: VICTIM, budget: 1234, title: 'Probe victim job', createdAt: '2026-11-23T23:30:00.000Z', updatedAt: '2026-11-23T23:30:00.000Z' },
  ], null, 2));
  fs.writeFileSync(path.join(TMP, 'scheduled_jobs.json'), JSON.stringify([
    { id: 'probe-xuserid-reads-sched', userId: VICTIM, name: 'Probe victim job', trigger: 'manual', steps: ['a'], created: '2026-11-23T23:30:00.000Z' },
    { id: 'probe-xuserid-reads-sched-local', userId: 'local', name: 'Probe guest-local job', trigger: 'manual', steps: ['a'], created: '2026-11-23T23:30:00.000Z' },
  ], null, 2));
}

function get(port, p, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'GET', headers }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(b) }));
    });
    req.on('error', reject);
    req.end();
  });
}
function post(port, p, body, headers = {}) {
  const data = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(b) }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

let base, child;
test.before(async () => {
  seed();
  child = fork(path.join(__dirname, 'xuserid-reads-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', REQUIRE_AUTH: '', SHADDAI_DATA_DIR: TMP, AURA_DATA_DIR: TMP },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 180000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
  base = port;
});

test.after(async () => {
  if (child && !child.killed) child.kill('SIGTERM');
  fs.rmSync(TMP, { recursive: true, force: true });
  // Restore the three real runtime files the router boot rewrites, then
  // prove the real data dir is byte-identical.
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else fs.writeFileSync(p, ORIG[f]);
  }
  for (const f of FILES) {
    const p = path.join(DATA, f);
    const now = fs.existsSync(p) ? fs.readFileSync(p) : null;
    assert.equal(now ? md5(now) : null, ORIG_MD5[f], `real ${f} changed by the run`);
  }
});

test('anon read of victim receipts via header returns nothing', async () => {
  const r = await get(base, '/api/tasks/receipts?limit=50', { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 0);
});

test('anon read of victim receipts via ?owner= returns nothing', async () => {
  const r = await get(base, '/api/tasks/receipts?limit=50&owner=' + VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.total, 0);
});

test('anon read of victim payments via header returns nothing', async () => {
  const r = await get(base, '/api/pay/list', { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 0);
});

test('anon earnings via header returns zero', async () => {
  const r = await get(base, '/api/wallet/earnings', { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.earnings, 0);
  assert.equal(r.body.jobsCompleted, 0);
});

test('earnings via ?address= still returns the wallet total (branch-accepted: address is public)', async () => {
  const r = await get(base, '/api/wallet/earnings?address=' + VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.earnings, 1234);
  assert.equal(r.body.jobsCompleted, 1);
});

test('anon scheduled-jobs read returns empty, not the shared local bucket', async () => {
  const r = await get(base, '/api/jobs/scheduled');
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 0);
  assert.match(String(r.body.note || ''), /sign in/);
});

test('anon scheduled-jobs read via header returns empty', async () => {
  const r = await get(base, '/api/jobs/scheduled', { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 0);
});

test('anon scheduled-jobs create is refused', async () => {
  const r = await post(base, '/api/jobs/scheduled', { name: 'probe', trigger: 'manual', steps: ['a'] });
  assert.equal(r.status, 401);
});

test('seed control: victim records are intact in the isolated data dir', async () => {
  const receipts = JSON.parse(fs.readFileSync(path.join(TMP, 'task_receipts.json'), 'utf8'));
  assert.equal(receipts.filter((x) => x.owner === VICTIM).length, 1);
  const pays = JSON.parse(fs.readFileSync(path.join(TMP, 'solana_payments.json'), 'utf8'));
  assert.equal(pays.filter((x) => x.owner === VICTIM).length, 1);
});
