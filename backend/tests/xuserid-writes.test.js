/* G1 X-USER-ID write-side + billing disclosure (2026-11-23): the four
 * sites the read-side sweep (xuserid-reads.test.js, sibling lane, same
 * night) left in backend/api-proxy-routes.js still trusted caller-supplied
 * identity — live-proven or live-provable in deployed posture
 * (NODE_ENV=production, REQUIRE_AUTH unset) — see receipt:
 * goals/.../hidden_files/g1-xuserid-writes-2026-11-23.md
 *   PRE-FIX:  anon POST /api/collectibles/mint + header x-user-id: victim
 *             (+ body owner victim) -> 200, entry written owner='victim'
 *             (B6, proven 2026-11-21: minted #25 owned by the victim);
 *             anon POST /api/collectibles/trade the same way -> ownership
 *             transferred to the named victim; anon GET /api/webhook/log +
 *             header victim -> the victim's webhook receipts; anon GET
 *             /api/billing/status?userId=victim -> the victim's plan tier
 *             (and with no ?userId=, the FIRST customer in the file).
 *   POST-FIX: mint as victim -> 401 (G1 valid-payload gate 2026-11-24,
 *             signed-in only; signed-in mint stamps the session uid);
 *             trade as victim -> buyer 'anon', never the victim;
 *             webhook/log as victim -> []; billing/status?userId=victim ->
 *             free (the caller's own session identity is the only lookup).
 * Fix: billing/status transplanted verbatim from branch
 * realm-g1-sev4sib-2026-11-22 (IDENTITY SWEEP 2026-11-20); webhook/log,
 * mint, trade fixed the same way in this tree (session identity ONLY, anon
 * -> 'anon' bucket / empty, matching the task-receipt stamp pattern).
 * events/recent (same file) was fixed the same night by the same run —
 * session only; no event carries an owner today, so it is covered here by
 * a smoke assertion only.
 *
 *   node --test backend/tests/xuserid-writes.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *
 * SAFETY: the webhook-log route reads DATA_DIR, which the test points at an
 * isolated tmp dir seeded with BOGUS-PROBE-* records. The collectibles and
 * billing routes use hardcoded REAL paths, so this file snapshots their
 * exact bytes before the run and restores them in after(), then asserts the
 * md5 matches — the suite must leave the data dir byte-identical. Booting
 * the router also rewrites three other tracked runtime files (inbox.json,
 * demo-limit.json, webhooks.json); those are snapshotted and restored the
 * same way (precedent: inbox-identity.test.js, xuserid-reads.test.js).
 * All probe data here is BOGUS-PROBE-* / probe-xuserid-writes-* — never a
 * real user, never a real secret. */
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
// Hardcoded-path files the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [
  path.join(DATA, 'collectibles.json'),
  path.join(DATA, 'collectible-trades.json'),
  path.join(BACKEND, 'customers.json'),
];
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

const VICTIM = 'victim-test';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'xuserid-writes-test-'));
const TRADE_ID = 424242;

function readJSON(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; }
}

function seed() {
  fs.writeFileSync(path.join(TMP, 'webhook_log.json'), JSON.stringify([
    { id: 'probe-xuserid-writes-hook', workflow: 'market-brief', trigger: 'test', data: {}, owner: VICTIM, received: '2026-11-23T23:30:00.000Z', ip: '127.0.0.1' },
  ], null, 2));
  // Trade fixture: a probe item listed by a probe seller in the REAL
  // collectibles file (hardcoded path — snapshotted above, restored after).
  fs.writeFileSync(path.join(DATA, 'collectibles.json'), JSON.stringify([
    { id: TRADE_ID, name: 'PROBE-TRADE-ITEM', rarity: 'common', owner: 'seller-probe', mintedAt: '2026-11-23T23:30:00.000Z', signature: 'probe', listing: { priceCredits: 10, listedAt: '2026-11-23T23:30:00.000Z' } },
  ], null, 2));
  fs.writeFileSync(path.join(DATA, 'collectible-trades.json'), JSON.stringify([], null, 2));
  // Billing fixture: victim is a pro customer on disk (hardcoded path).
  fs.writeFileSync(path.join(BACKEND, 'customers.json'), JSON.stringify({
    [VICTIM]: { tier: 'pro', status: 'active' },
    'other-probe': { tier: 'builder', status: 'active' },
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
  child = fork(path.join(__dirname, 'xuserid-writes-server.js'), [], {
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

test('anon webhook/log as victim discloses nothing (header is not identity)', async () => {
  const r = await call('GET', '/api/webhook/log', null, { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 0);
  assert.deepEqual(r.body.log, []);
});

test('anon webhook/log with no header discloses nothing', async () => {
  const r = await call('GET', '/api/webhook/log');
  assert.equal(r.status, 200);
  assert.equal(r.body.count, 0);
});

test('anon billing/status?userId=victim returns free, never the victim plan', async () => {
  const r = await call('GET', '/api/billing/status?userId=' + VICTIM);
  assert.equal(r.status, 200);
  assert.equal(r.body.tier, 'free');
  assert.notEqual(r.body.plan, 'pro');
});

test('anon billing/status with no userId returns free, never the first customer', async () => {
  const r = await call('GET', '/api/billing/status');
  assert.equal(r.status, 200);
  assert.equal(r.body.tier, 'free');
});

test('anon mint as victim -> 401, no entry, victim untouched (G1 valid-payload gate 2026-11-24)', async () => {
  const r = await call('POST', '/api/collectibles/mint',
    { name: 'PROBE-MINT', rarity: 'common', owner: VICTIM }, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
  const list = readJSON(path.join(DATA, 'collectibles.json'));
  assert.equal((list || []).find((c) => c && c.name === 'PROBE-MINT'), undefined,
    'anon mint must not persist an entry');
});
// NOTE: signed-in mint (session uid stamped, body owner ignored) is covered
// by g1-valid-payload-gating.test.js — this fixture runs NODE_ENV=production,
// where softAuth ignores the raw x-user-id header, so no signed-in call can
// be made here.

test('anon trade as victim -> 401, no trade, listing intact (G1 same-shape gate 2026-11-24)', async () => {
  const r = await call('POST', '/api/collectibles/trade',
    { collectible_id: TRADE_ID, buyer_credits: 10, buyer: VICTIM }, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
  const list = readJSON(path.join(DATA, 'collectibles.json'));
  const item = list.find((c) => c && Number(c.id) === TRADE_ID);
  assert.ok(item, 'probe trade item must exist on disk');
  assert.equal(item.owner, 'seller-probe', 'anon trade must not change ownership');
  assert.ok(item.listing, 'listing must survive a rejected trade');
  assert.equal(item.listing.priceCredits, 10);
  const trades = readJSON(path.join(DATA, 'collectible-trades.json'));
  const rec = (trades || []).find((t) => t && Number(t.collectibleId) === TRADE_ID);
  assert.equal(rec, undefined, 'no trade record may persist from an anon call');
});
// NOTE: signed-in trade (buyer = session uid, body buyer ignored) is covered
// by g1-sameshape-followup.test.js — this fixture runs NODE_ENV=production,
// where softAuth ignores the raw x-user-id header, so no signed-in call can
// be made here.

test('events/recent smoke: 200 with an events array, header ignored', async () => {
  const r = await call('GET', '/api/events/recent', null, { 'x-user-id': VICTIM });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.events));
});

test('seed control: victim records are intact (the test is not passing because seeds vanished)', async () => {
  const hooks = readJSON(path.join(TMP, 'webhook_log.json'));
  assert.equal((hooks || []).filter((h) => h.owner === VICTIM).length, 1);
  const customers = readJSON(path.join(BACKEND, 'customers.json'));
  assert.ok(customers && customers[VICTIM] && customers[VICTIM].tier === 'pro');
});
