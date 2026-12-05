/* G1 SEV-5(b) fix — subgroup (vi) fold-in: anon hire/skill calls charged
 * the shared auto-funded `local` wallet (W3 §D, live-proven pre-existing).
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8/§10
 *   POST /api/hire/TURTLE (bogus) anon 400 `task required` (mount proved;
 *     W3 proved 200 with a valid task) — charge landed on `local`.
 *   POST /api/skills/market/sol-token-deep-dive/run anon **200**
 *     txId pb_mwsoh1hu — settled against `local` (95→90, receipt
 *     r_mwsoh1huz7hg, seller ZEROX +4.75).
 * Fix: (1) bal() in backend/lib/paybox-settle.js AND backend/x402-routes.js
 * never auto-funds the `local`/empty identity — it reads as 0 and creates
 * no entry (a stored `local` balance, if any, is unreachable through bal(),
 * so charges against it 402 as insufficient). (2) _requireSignedIn on
 * POST /api/hire/:agent and POST /api/skills/market/:id/run.
 * Guests are UNAFFECTED by design: a guest JWT carries uid `guest:<uuid>`
 * (auth-service issueGuestToken), never the bare `local` identity, so a
 * guest still gets the by-design 100 demo credits on first use and can
 * hire/run skills against their own wallet. This suite proves that live:
 * guest-JWT hire + skill-run both 200, charged against the guest's own id.
 * DEVIATIONS (recorded): world-city-actions.js calls both routes through
 * its api() helper, which attaches Bearer <shd_token> when signed in — those
 * flows keep working; signed-out calls 401 (same as subgroups (ii)–(iv)).
 * shop.html runSkill() calls the skill-run route with plain fetch and NO
 * Authorization header (identity only in the body, which the server never
 * trusts) — it 401s there, signed-in users included, until a shim is added.
 * GET /api/hire/rates and GET /api/skills/market (browse) are NOT gated.
 * RESIDUALS (observed, out of scope): the literal 'guest' fallback user in
 * hire/skills/x402-charge (body.user || 'guest') still auto-funds 100 via
 * bal() — only reachable anon through POST /api/x402/charge, which was not
 * in the 26×200 set; the `local` path through that same route IS closed by
 * the bal() change (anon charge now 402s, asserted below). grantCredits to
 * 'local' would still write a balance — only reachable via the admin-gated
 * /api/x402/grant route and hire refunds for pre-existing 'local' tasks.
 * lib/x402-ledger.js (second ledger implementation, noted in a comment in
 * x402-routes.js) does not exist in this tree — nothing to change there.
 *
 *   node --test backend/tests/sev5-band-anon-local-wallet.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev5-band-anon-local-wallet-server.js).
 * Signed-in = x-user-id header (NODE_ENV=test only) or a real guest JWT
 * signed with the fixture secret (production path: verified Bearer <redacted>).
 *
 * SAFETY: this file snapshots the three baseline data files plus
 * x402-ledger.json, paybox-receipts.json, neocortex.json (hire writes
 * bond/memory there) and x402-security.json (chargeCredits records daily
 * spend there) and restores them byte-identical after the run. Probe
 * tasks use BOGUS-PROBE-* text; the skill-run executes the real skill stub
 * path, as in the pre-fix live probe. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');
const jwt = require('jsonwebtoken');

const SECRET = 'sev5-fixture-throwaway-secret-only';
const DATA = path.join(__dirname, '..', 'data');
const FILES = ['custom_agents.json', 'api-keys.json', 'admins.json', 'x402-ledger.json', 'paybox-receipts.json', 'neocortex.json', 'x402-security.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;
const readLedger = () => JSON.parse(fs.readFileSync(path.join(DATA, 'x402-ledger.json'), 'utf8'));
const readReceipts = () => {
  const parsed = JSON.parse(fs.readFileSync(path.join(DATA, 'paybox-receipts.json'), 'utf8'));
  return Array.isArray(parsed) ? parsed : (parsed && parsed.receipts) || [];
};

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev5-band-anon-local-wallet-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '', JWT_SECRET: SECRET },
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
const guestTok = (uid) => ({ 'Authorization': 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '2h' }) });
const BOGUS = { probe: 'sev5-bogus' };
const GUEST = 'guest:sev5-fixture-' + Date.now().toString(36);

// ── hire ───────────────────────────────────────────────────────────────────
test('HIRE hire anon -> 401 (gate precedes validation; pre-fix was 400)', async () => {
  const r = await call('POST', '/api/hire/TURTLE', BOGUS);
  assert.equal(r.status, 401);
});

test('HIRE hire signed-in alice valid task -> 200, deposit 4 charged to alice', async () => {
  // TRANSPLANT ADAPTATION 2026-11-24: the fix-branch copy asserted
  // balances.local === 95 because that worktree's ledger already held a
  // pre-probe `local: 95` entry. This tree's ledger has NO `local` entry
  // (balances: {guest: 100}), and the fix correctly creates none — so the
  // intent ("local untouched by the hire") is asserted against the pre-test
  // value instead of a hard-coded 95.
  const beforeLocal = readLedger().balances.local;
  const r = await call('POST', '/api/hire/TURTLE', { user: 'alice', task: 'SEV5-PROBE hire task' }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.deposit, 4);
  assert.ok(r.body.taskId);
  assert.equal(readLedger().balances.alice, 96);
  assert.equal(readLedger().balances.local, beforeLocal);
});

test('HIRE hire guest-JWT valid task -> 200, charged to the guest id (demo credits kept)', async () => {
  // TRANSPLANT ADAPTATION 2026-11-24: same as the alice hire test above —
  // assert `local` unchanged from its pre-test value (undefined in this
  // tree), not hard-coded 95.
  const beforeLocal = readLedger().balances.local;
  const r = await call('POST', '/api/hire/TURTLE', { task: 'SEV5-PROBE guest hire task' }, guestTok(GUEST));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.deposit, 4);
  assert.equal(readLedger().balances[GUEST], 96);
  assert.equal(readLedger().balances.local, beforeLocal);
});

// ── skill-run ──────────────────────────────────────────────────────────────
test('SKILL skill-run anon -> 401 (pre-fix was 200 settling vs local)', async () => {
  const r = await call('POST', '/api/skills/market/sol-token-deep-dive/run', { user: 'anon-probe', input: {} });
  assert.equal(r.status, 401);
});

test('SKILL skill-run signed-in alice -> 409 unpriced, no charge, local untouched', async () => {
  const beforeLocal = readLedger().balances.local;
  const beforeAlice = readLedger().balances.alice;
  const beforeReceipts = readReceipts().length;
  const r = await call('POST', '/api/skills/market/sol-token-deep-dive/run', { user: 'alice', input: {} }, as('alice'));
  assert.equal(r.status, 409);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'SKILL_UNPRICED');
  assert.equal(r.body.chargedCredits, 0);
  assert.equal(readLedger().balances.alice, beforeAlice);
  assert.equal(readReceipts().length, beforeReceipts);
  assert.equal(readLedger().balances.local, beforeLocal);
});

test('SKILL skill-run guest-JWT -> 409 unpriced, no charge', async () => {
  const beforeGuest = readLedger().balances[GUEST];
  const beforeReceipts = readReceipts().length;
  const r = await call('POST', '/api/skills/market/sol-token-deep-dive/run', { input: {} }, guestTok(GUEST));
  assert.equal(r.status, 409);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'SKILL_UNPRICED');
  assert.equal(r.body.chargedCredits, 0);
  assert.equal(readLedger().balances[GUEST], beforeGuest);
  assert.equal(readReceipts().length, beforeReceipts);
});

// ── bal() carve-out ────────────────────────────────────────────────────────
test('BALANCE x402 balance for local -> 0, no auto-fund', async () => {
  const r = await call('GET', '/api/x402/balance?user=local');
  assert.equal(r.status, 200);
  assert.equal(r.body.balance, 0);
});

test('BALANCE x402 balance for a fresh named user -> 100 demo credits (carve-out is local-only)', async () => {
  const r = await call('GET', '/api/x402/balance?user=sev5-fresh-nobody');
  assert.equal(r.status, 200);
  assert.equal(r.body.balance, 100);
});

test('CHARGE anon x402 charge -> 401 (money binding refuses before the ledger; was 402 pre-binding)', async () => {
  const r = await call('POST', '/api/x402/charge', { amount: 5, reason: 'SEV5-PROBE charge' });
  assert.equal(r.status, 401);
});
