'use strict';
/* sparks-earn-allowlist.test.cjs — lane 03R7 (2026-11-29).
   Proves the realm Sparks faucets ('mob-kill', 'quest') are allow-listed on BOTH
   earn routes with caps derived from the existing payout tables, and that a
   signed-in kill's credit is KEPT end-to-end (real sparks-ledger.js client in
   server mode against the real adapter router over HTTP — no rollback). */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
process.chdir(__dirname + '/../..');

let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const ta = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

/* express lives in backend/node_modules (no root node_modules on a fresh
   checkout): server/sparksRoutes.js requires it at load time, so resolve
   'express' from backend/ here in the harness instead of crashing before
   any test runs (polish-audit 2026-12-16). */
const Module = require('module'), path = require('path');
const _resolve = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  try { return _resolve.call(this, req, ...rest); }
  catch (e) {
    if (req === 'express') return _resolve.call(this, path.join(__dirname, '../../backend/node_modules/express'), ...rest);
    throw e;
  }
};
const adapter = require('../../backend/sparks-adapter-routes');
const serverRules = require('../../server/sparksRoutes').EARN_RULES;

t('both earn allow-lists carry mob-kill + quest, identical rules', () => {
  assert.deepStrictEqual(adapter.EARN_RULES, serverRules);
  assert(adapter.EARN_RULES['mob-kill'] && adapter.EARN_RULES.quest);
});

t('mob-kill perCall 87 is derived: max mob loot hi x full-night factor, from world-mobs.js', () => {
  const src = fs.readFileSync('public/world-mobs.js', 'utf8');
  const his = [...src.matchAll(/loot: \[(\d+), (\d+)\]/g)].map(m => +m[2]);
  assert(his.length >= 20, 'loot table parsed: ' + his.length);
  assert.strictEqual(Math.max(...his), 58, 'gate_guardian hi');
  assert(/\(1 \+ 0\.5 \* nt\)/.test(src), 'night factor 0.5 in roll');
  assert.strictEqual(adapter.EARN_RULES['mob-kill'].perCall, Math.round(58 * 1.5));
});

t('quest caps are derived: perCall = max POOL reward, perDay = richest 3-kind draw, from world-quests.js', () => {
  const src = fs.readFileSync('public/world-quests.js', 'utf8');
  const pool = [...src.matchAll(/\{ id: '(\w+)', kind: '(\w+)', n: \d+, title: '[^']+', reward: (\d+) \}/g)]
    .map(m => ({ id: m[1], kind: m[2], reward: +m[3] }));
  assert.strictEqual(pool.length, 8, 'POOL parsed');
  const byKind = {}; pool.forEach(q => { byKind[q.kind] = Math.max(byKind[q.kind] || 0, q.reward); });
  const top3 = Object.values(byKind).sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0);
  assert.strictEqual(adapter.EARN_RULES.quest.perCall, Math.max(...pool.map(q => q.reward)));
  assert.strictEqual(adapter.EARN_RULES.quest.perDay, top3); // 80 kill + 70 race + 60 harvest = 210
});

/* ---- end-to-end: real client ledger (server mode) -> real adapter router ---- */
function stubSvc() {
  const bal = new Map(), txs = [], keys = new Set();
  return {
    async getBalance(uid) { return bal.get(uid) || 0; },
    async grantSparks(uid, sparks, reason, key) {
      if (key && keys.has(key)) return { balance: bal.get(uid) || 0, replayed: true };
      if (key) keys.add(key);
      const units = Math.round(sparks * 100);
      bal.set(uid, (bal.get(uid) || 0) + units);
      txs.push({ userId: uid, reason, amount: units, created_at: new Date().toISOString(), ref_id: key });
      return { balance: bal.get(uid) };
    },
    async spendSparks(uid, sparks, reason, key) {
      const units = Math.round(sparks * 100);
      bal.set(uid, (bal.get(uid) || 0) - units);
      txs.push({ userId: uid, reason, amount: -units, created_at: new Date().toISOString(), ref_id: key });
      return { balance: bal.get(uid) };
    },
    async grantItem() { return {}; },
    async getTransactions(uid, limit) { return txs.filter(x => x.userId === uid).slice(-(limit || 50)); },
    async getSummary() { return { entries: txs.length, minted: 0, burned: 0, net: 0, byKind: {} }; },
  };
}

(async () => {
  // express lives in backend/node_modules; resolve there when run from repo root/tools.
  let express; try { express = require('express'); } catch (_) { express = require('../../backend/node_modules/express'); }
  const app = express();
  app.use('/sparks', adapter.createRouter(stubSvc()));
  const srv = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = 'http://127.0.0.1:' + srv.address().port;
  const post = (path, body, uid) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-user-id': uid || 'harness-user' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, j: await r.json() }));

  await ta('signed-in kill credit is accepted server-side (mob-kill 87 = night boss max)', async () => {
    const r = await post('/sparks/earn', { amount: 87, kind: 'mob-kill', note: 'Gate Guardian' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.j));
    assert.strictEqual(r.j.balance, 0, 'no signup, gameplay = XP not Sparks'); assert.strictEqual(r.j.xp, 87); assert.strictEqual(r.j.sparks, 0);
  });
  await ta('quest claim accepted (80 = kill12 max)', async () => {
    const r = await post('/sparks/earn', { amount: 80, kind: 'quest', note: 'kill12' });
    assert.strictEqual(r.j.success, true, JSON.stringify(r.j));
    assert.strictEqual(r.j.balance, 0); assert.strictEqual(r.j.xp, 80);
  });
  await ta('over-range mob-kill claim refused (88 > derived 87)', async () => {
    const r = await post('/sparks/earn', { amount: 88, kind: 'mob-kill' });
    assert.strictEqual(r.status, 400);
  });
  await ta('quest daily cap is the derived 210 (80+70+60 kept, next 1 refused)', async () => {
    const u = 'quest-cap-user';
    for (const n of [80, 70, 60]) { const r = await post('/sparks/earn', { amount: n, kind: 'quest' }, u); assert.strictEqual(r.j.success, true, JSON.stringify(r.j)); }
    const r = await post('/sparks/earn', { amount: 1, kind: 'quest' }, u);
    assert.strictEqual(r.status, 429);
  });
  await ta('unlisted kinds still refused (naval unchanged by this lane)', async () => {
    const r = await post('/sparks/earn', { amount: 10, kind: 'naval' });
    assert.strictEqual(r.status, 403);
  });

  /* real client: sparks-ledger.js in server mode — the exact rollback path from lane 03R6 */
  const store = new Map();
  const ctx = {
    console, setTimeout, setInterval, clearTimeout, fetch, AbortController, CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } },
    location: { hostname: '127.0.0.1' },
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    addEventListener: () => {}, dispatchEvent: () => {},
  };
  ctx.window = ctx; ctx.window.SHD_MMO_API = base; ctx.window.SHD_AUTH = { user: { uid: 'client-user' } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/sparks-ledger.js', 'utf8'), ctx);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  await ta('CLIENT: signed-in kill -> credit kept after server round-trip (no rollback)', async () => {
    await ctx.ShdSparks.sync();
    assert.strictEqual(ctx.ShdSparks.mode(), 'server');
    assert.strictEqual(ctx.ShdSparks.get(), 0, 'no signup grant');
    ctx.ShdSparks.add(12, 'mob-kill', 'Ember Imp');       // world-main.js onKill shape
    assert.strictEqual(ctx.ShdSparks.get(), 0, 'gameplay reward is XP, balance unchanged');
    await wait(150);
    assert.strictEqual(ctx.ShdSparks.get(), 0, 'XP kept, Sparks still 0 after server confirm');
    ctx.ShdSparks.add(45, 'quest', 'kill5');               // world-quests.js claim shape
    await wait(150);
    assert.strictEqual(ctx.ShdSparks.get(), 0, 'quest XP, Sparks still 0');
    const bal = await fetch(base + '/sparks/balance', { headers: { 'x-user-id': 'client-user' } }).then(r => r.json());
    assert.strictEqual(bal.balance, 0, 'server ledger agrees: 0 Sparks');
  });

  srv.close();
  console.log('\nsparks-earn-allowlist: ' + pass + ' passed' + (process.exitCode ? ' (FAILURES above)' : ''));
  process.exit(process.exitCode || 0);
})().catch(e => { console.log('HARNESS ERROR: ' + e.stack); process.exit(1); });
