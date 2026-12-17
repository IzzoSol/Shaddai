'use strict';
/* Finish-loop mechanics/missions/items proof (2026-11-30): resource spend exits,
   practice panel reads, farming reset fix, unlock next-read, mission counts,
   cooking exp feed. Thresholds stay PROPOSAL; no Sparks minted by gameplay. */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function load(file, extra) {
  const ctx = Object.assign({ console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore() }, extra || {});
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  return ctx;
}
const invStub = () => { const bag = {}; return { bag, get: k => bag[k] || 0, add: (k, n) => { bag[k] = (bag[k] || 0) + (n || 1); }, take: (k, n) => { if ((bag[k] || 0) < (n || 1)) return false; bag[k] -= (n || 1); return true; }, saveOk: () => true, perk: () => 0, setPerk() {} }; };

const gctx = load('public/world-gadgets.js', { ShdInv: invStub() });
const G = gctx.WorldGadgets;

t('resource spend: declared exit spends transactionally with plain read', () => {
  G._reset();
  assert.strictEqual(G.grant('ember-shard', 3).ok, true);
  const r = G.spend('ember-shard', 1, 'forge-fuel');
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.left, 2);
  assert(/Spent 1 Ember Shard as forge fuel — 2 left/.test(r.msg), r.msg);
  assert.strictEqual(G.count('ember-shard'), 2);
});
t('resource spend: wrong exit, bazaar-trade, and short stock all refuse without spending', () => {
  assert.strictEqual(G.spend('ember-shard', 1, 'consumable').ok, false, 'ember has no consumable exit');
  assert.strictEqual(G.spend('ember-shard', 1, 'bazaar-trade').ok, false, 'trade is not a spend');
  assert.strictEqual(G.spend('ember-shard', 9, 'building').ok, false, 'short stock');
  assert.strictEqual(G.spend('radar', 1, 'building').ok, false, 'non-resource refused');
  assert.strictEqual(G.count('ember-shard'), 2, 'nothing spent on refusals');
});
t('resource reads + use read: plain exits, use spends nothing', () => {
  const reads = G.resourceReads();
  assert.strictEqual(reads.length, 8);
  const ember = reads.find(r => r.id === 'ember-shard');
  assert(/Ember Shard x2 — goes to: forge fuel, building material, Marketplace trade/.test(ember.text), ember.text);
  const u = G.use('ember-shard', {});
  assert.strictEqual(u.ok, true); assert.strictEqual(u.resource, true);
  assert.strictEqual(G.count('ember-shard'), 2, 'use read spends nothing');
});

const pctx = load('public/world-practice.js');
const P = pctx.WorldPractice;
t('practice panel data: toNext, progress, effect reads', () => {
  P._reset(); P.record('swim', 34);
  assert.strictEqual(P.toNext('swim'), 41, '75-34');
  const p = P.progress('swim');
  assert.strictEqual(p.tier, 2); assert(p.pct > 0 && p.pct < 100);
  assert(/Swim speed \+12%/.test(P.effectRead('swim')), P.effectRead('swim'));
  const el = { innerHTML: '' }; P.render(el);
  assert(/Practice/.test(el.innerHTML) && /metres swum/.test(el.innerHTML) && /proposal/i.test(el.innerHTML), 'panel reads plain + PROPOSAL');
  P.record('swim', 1000);
  assert.strictEqual(P.progress('swim').top, true); assert.strictEqual(P.toNext('swim'), 0);
});

const mctx = load('public/world-move-upgrades.js');
const M = mctx.WorldMoveUpgrades;
t('move upgrades: farming survives reset; ice read states 1 second; progress helper', () => {
  M._reset();
  const g = M.gainExp('farming', 10);
  assert.strictEqual(g.tier, 1, 'farming gains after reset (reset bug fixed)');
  assert.strictEqual(M.exp('farming'), 10);
  const ice = M.MOVES.find(m => m.id === 'elemental-style');
  assert(/freezes for 1 second/.test(ice.tiers[2]), ice.tiers[2]);
  const pr = M.progress('farming');
  assert.strictEqual(pr.tier, 1); assert.strictEqual(pr.toNext, 20);
  assert.strictEqual(M.gainExp('farming', Infinity).exp, 10, 'non-finite exp ignored');
});

const qctx = load('public/world-quests.js', { WorldGadgets: G });
const Q = qctx.WorldQuests;
t('mission counts: countable truth from code', () => {
  const c = Q.counts();
  assert.strictEqual(c.total, 51);
  assert.strictEqual(JSON.stringify(c.byChain), JSON.stringify({ main: 5, side: 20, key: 10, dragon: 8, village: 4, dungeon: 4 }));
  assert.strictEqual(c.dailyPool, 8);
  assert.strictEqual(c.claimed + c.active >= 0, true);
});

const uctx = load('public/world-character-unlock.js');
const U = uctx.WorldCharacterUnlock;
t('unlock: progressFrom counts farming; nextUnlock plain read', () => {
  const p = U.progressFrom({ moveUpgrades: { exp: k => ({ combat: 10, swim: 20, fishing: 5, forging: 5, cooking: 0, farming: 7 })[k] }, quests: { missions: () => [{ claimed: true }] } });
  assert.strictEqual(p.totalExp, 47, 'farming included');
  const store = U.create(memStore());
  const ready = store.nextUnlock({ totalExp: 40, missions: 1 });
  assert.strictEqual(ready.id, 'turtle', ready.text);
  assert(/ready/.test(ready.text), ready.text);
  store.evaluate({ totalExp: 40, missions: 1 });
  const nx = store.nextUnlock({ totalExp: 40, missions: 1 });
  assert.strictEqual(nx.id, 'quill', nx.text);
  assert(/35 more exp and 1 more mission/.test(nx.text), nx.text);
  store.evaluate({ totalExp: 9999, missions: 99 });
  assert.strictEqual(store.nextUnlock({ totalExp: 9999, missions: 99 }), null, 'all unlocked -> null');
});

t('cooking feeds cooking exp on a successful cook only', () => {
  const bag = { 'raw-fish': 1, 'grilled-fish': 0 }; const perks = {};
  const inv = { get: k => bag[k] || 0, take: (k, n) => { if ((bag[k] || 0) < n) return false; bag[k] -= n; return true; }, perk: k => perks[k] || 0, exchange: spec => { for (const k in spec.take) if ((bag[k] || 0) < spec.take[k]) return { ok: false }; for (const k in spec.take) bag[k] -= spec.take[k]; for (const k in spec.add) bag[k] = (bag[k] || 0) + spec.add[k]; Object.assign(perks, spec.perks || {}); return { ok: true, receipt: {} }; } };
  const mu = { calls: 0, gainExp: (kind, n) => { mu.calls++; return { exp: n, tier: 0, leveled: false, notice: '+' + n + ' exp — Cooking' }; } };
  const cctx = load('public/world-cooking.js', { ShdInv: inv, WorldMoveUpgrades: mu, WorldBuffs: { DEFS: { rested: { name: 'Rested', note: 'hazard stamina drain -20%' } }, add() {} } });
  const cook = cctx.WorldCooking.create({ getPlayer: () => ({ pos: { x: 0, z: 0 } }), getCookingSpots: () => [{ x: 0, z: 0, r: 100, label: 'Test fire' }], inventory: inv, autoTick: false });
  assert.strictEqual(cook.startCook().ok, true);
  for (let i = 0; i < 20; i++) cook.tick(0.25);
  assert.strictEqual(bag['grilled-fish'], 1, 'cooked');
  assert.strictEqual(mu.calls, 1, 'exp fed once');
  assert.strictEqual(cook.state().lastCook.expNotice, '+1 exp — Cooking');
});

console.log('\nworld-finish-loop-mechanics: ' + pass + ' passed, ' + fail + ' failed');
