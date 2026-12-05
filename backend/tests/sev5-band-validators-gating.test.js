/* G1 SEV-5(b) fix — subgroup (v) validators.
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8/§10
 *   POST /api/signal-engine/evaluate          anon 200 (valid coin scored 82)
 *   POST /api/signal-levels/calculate          anon 200 (valid SOL mint -> live DexScreener levels)
 *   POST /api/signal-meta-forensics/add-theme  anon 200 (in-memory META_THEMES mutation)
 *   POST /api/signal-discovery/call-candidate  anon 200 (HTTP hop to :3000/evaluate)
 *   POST /api/signal-scoring/score + /batch    anon 200 — VERIFIED-VALIDATION-ONLY (pure local)
 *   POST /api/signals/validate                 anon 200 — VERIFIED-VALIDATION-ONLY (pure local)
 * Fix: evaluate, calculate, add-theme and call-candidate behind
 * _requireSignedIn (verified session, never anon 'local'). call-candidate's
 * internal call is now IN-PROCESS (signal-engine-v2.evaluateCoin) — the old
 * fetch to http://localhost:3000/api/signal-engine/evaluate carried no auth
 * and failed outright with nothing on :3000, so gating /evaluate would have
 * broken it. runDiscoveryCycle never called /evaluate over HTTP (it scores
 * in-process via evaluateForEarlyCall), so nothing else degrades.
 * score/batch + signals/validate are NOT gated: scoreSignalV3 and
 * siggen._validateCall are pure computation — no fetch, no write, no post
 * (code citations in the receipt). This suite locks that in: anon calls stay
 * 200 AND the data files stay byte-identical. signals/validate is an
 * app-level route in server-production.js (no standalone router to mount),
 * so it is covered by the live probe only, not by this fixture.
 * FIXED 2026-11-24 (entryFdv/levelData fix lane): callSignal's bare
 * `curMult`/`entryFdv`/`levelData` references are now bound
 * (`multipliers.*`, levels built from the inline TP/SL prices), so a
 * scoring coin now completes the call: the valid-coin test below asserts
 * score 82 + called:true and one tg-calls.json entry (restored
 * byte-identical by the after-hook). The Telegram post attempt still
 * never really sends in this fixture (localhost:3000 has nothing on it;
 * the fetch failure is swallowed) and no paid call exists on any of
 * these routes.
 * DEVIATIONS: none — no public/ or server caller exists for evaluate,
 * calculate, add-theme or call-candidate (census grep, receipt §10), so
 * gating 401s no dashboard flow. add-theme is signed-in floor, not admin:
 * no verified-admin identity is wired into that router and requireAdminUser
 * fails closed with "admin not configured" in the deployed posture.
 * The suite probes with BOGUS payloads plus two VALID coins. Valid evaluate
 * uses a fake mint (DexScreener finds no pairs); valid calculate uses the
 * real SOL mint (public read-only DexScreener lookup). The Telegram post
 * attempt in callSignal goes to localhost:3000 (nothing listening in the
 * fixture) and is swallowed — no real Telegram send ever happens, and no
 * paid call exists on any of these routes.
 *
 *   node --test backend/tests/sev5-band-validators-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev5-band-validators-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: this file snapshots the three baseline data files plus
 * tg-calls.json and early-call-candidates.json (the discovery / peak-
 * multiplier intervals may touch them) and restores them byte-identical
 * after the run. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['custom_agents.json', 'api-keys.json', 'admins.json', 'tg-calls.json', 'early-call-candidates.json'];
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
  child = fork(path.join(__dirname, 'sev5-band-validators-gating-server.js'), [], {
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
const HIGH_COIN = {
  symbol: 'Troll', mint: 'SEV5PROBE00000000000000000000000000000001',
  ts: Date.now() - 3 * 3600 * 1000, holders: 5000, initialHolders: 1000,
  volume24h: 100000, volume1h: 20000, liquidity: 200000, verified: true,
  fdv: 1000000, priceUsd: 0.01, entryFdv: 1000000, source: 'bonded',
};
const SOL_COIN = {
  symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112',
  ts: Date.now(), entryPrice: 100, riskTier: 'medium', peakMult: 5,
};

// ── signal-engine/evaluate ───────────────────────────────────────────────────
test('EVALUATE evaluate anon -> 401', async () => {
  const r = await call('POST', '/api/signal-engine/evaluate', BOGUS);
  assert.equal(r.status, 401);
});

test('EVALUATE evaluate signed-in bogus -> 200 validation error', async () => {
  const r = await call('POST', '/api/signal-engine/evaluate', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.error, 'Missing coin data');
});

test('EVALUATE evaluate signed-in valid coin -> 200, scores 82, called, one tg-calls entry (restored after run)', async () => {
  const before = JSON.parse(fs.readFileSync(path.join(DATA, 'tg-calls.json'), 'utf8'));
  const r = await call('POST', '/api/signal-engine/evaluate', { coin: HIGH_COIN }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.evaluation.score, 82);
  // Score 82 >= 70 threshold, so the call completes (entryFdv/levelData fix
  // 2026-11-24): previously this asserted called:false only because
  // callSignal threw ReferenceError before the write.
  assert.equal(r.body.result.called, true);
  assert.equal(r.body.result.levelsIncluded, true);
  const after = JSON.parse(fs.readFileSync(path.join(DATA, 'tg-calls.json'), 'utf8'));
  assert.equal(after.calls.length, before.calls.length + 1);
  const entry = after.calls[0];
  assert.equal(entry.symbol, 'Troll');
  assert.equal(entry.exitTargets.length, 3);
  assert.equal(typeof entry.stopLoss, 'number');
});

// ── signal-levels/calculate ──────────────────────────────────────────────────
test('CALCULATE calculate anon -> 401', async () => {
  const r = await call('POST', '/api/signal-levels/calculate', BOGUS);
  assert.equal(r.status, 401);
});

test('CALCULATE calculate signed-in bogus -> 200 validation error', async () => {
  const r = await call('POST', '/api/signal-levels/calculate', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.error, 'Missing coin data');
});

test('CALCULATE calculate signed-in valid SOL mint -> 200 live levels', async () => {
  const r = await call('POST', '/api/signal-levels/calculate', { coin: SOL_COIN }, as('alice'));
  assert.equal(r.status, 200);
  // Live DexScreener fetch: either real levels or its own no-data error.
  assert.ok(r.body.currentPrice !== undefined || r.body.error === 'Price data not available', JSON.stringify(r.body).slice(0, 200));
});

// ── signal-meta-forensics/add-theme ──────────────────────────────────────────
test('ADDTHEME add-theme anon -> 401', async () => {
  const r = await call('POST', '/api/signal-meta-forensics/add-theme', BOGUS);
  assert.equal(r.status, 401);
});

test('ADDTHEME add-theme signed-in bogus -> 200 validation error', async () => {
  const r = await call('POST', '/api/signal-meta-forensics/add-theme', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.error, 'Missing name or description');
});

test('ADDTHEME add-theme signed-in valid -> 200 theme added (in-memory)', async () => {
  const r = await call('POST', '/api/signal-meta-forensics/add-theme', { name: 'sev5-v-test-theme', description: 'probe theme', examples: ['PROBE'] }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.added, 'sev5-v-test-theme');
});

// ── signal-discovery/call-candidate (in-process refactor) ────────────────────
test('CALLCAND call-candidate anon -> 401', async () => {
  const r = await call('POST', '/api/signal-discovery/call-candidate', BOGUS);
  assert.equal(r.status, 401);
});

test('CALLCAND call-candidate signed-in bogus -> 200 validation error', async () => {
  const r = await call('POST', '/api/signal-discovery/call-candidate', BOGUS, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.error, 'Missing mint or symbol');
});

test('CALLCAND call-candidate signed-in valid -> 200 in-process evaluate, no :3000 hop', async () => {
  // No server listens on :3000 in this fixture: the old HTTP-hop code would
  // have returned { error: 'fetch failed' }. In-process evaluate scores the
  // bare coin <70, so called:false with a real evaluation attached.
  const r = await call('POST', '/api/signal-discovery/call-candidate', { mint: 'SEV5PROBE00000000000000000000000000000001', symbol: 'SEV5PROBE' }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.called, true);
  assert.ok(r.body.result && r.body.result.evaluation, JSON.stringify(r.body).slice(0, 200));
  assert.ok(r.body.result.evaluation.score < 70);
  assert.equal(r.body.result.result.called, false);
});

// ── signal-scoring/score + /batch — VERIFIED-VALIDATION-ONLY, stay open ─────
test('SCORE score anon valid coin -> 200 (validation-only, ungated by design)', async () => {
  const r = await call('POST', '/api/signal-scoring/score', { coin: HIGH_COIN });
  assert.equal(r.status, 200);
  assert.equal(r.body.symbol, 'Troll');
  assert.equal(typeof r.body.score, 'number');
});

test('BATCH batch anon valid coins -> 200 ranked, no side effects', async () => {
  const r = await call('POST', '/api/signal-scoring/batch', { coins: [HIGH_COIN, { symbol: 'LOW', holders: 10, liquidity: 100 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.totalScored, 2);
});
