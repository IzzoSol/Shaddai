'use strict';
/* Missions/items/upgrades expansion proof (2026-11-30). */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function load(file, extra) {
  const ctx = Object.assign({ console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore(), document: { createElement: () => ({ style: {}, appendChild() {}, set innerHTML(v) {}, get innerHTML() { return ''; } }), body: { appendChild() {} } } }, extra || {});
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  return ctx;
}
const qctx = load('public/world-quests.js');
const Q = qctx.WorldQuests;
const gctx = load('public/world-gadgets.js', { ShdInv: { get: () => 0, add() {}, take: () => true, saveOk: () => true } });
const G = gctx.WorldGadgets;
const uctx = load('public/world-move-upgrades.js');
const U = uctx.WorldMoveUpgrades;

t('missions expanded: 51 total with village + dungeon chains', () => {
  assert.strictEqual(Q.MISSIONS.length, 51, 'count ' + Q.MISSIONS.length);
  const by = {}; Q.MISSIONS.forEach(m => { by[m.chain] = (by[m.chain] || 0) + 1; });
  assert.strictEqual(by.village, 4); assert.strictEqual(by.dungeon, 4); assert.strictEqual(by.dragon, 8);
  const ids = new Set(Q.MISSIONS.map(m => m.id)); assert.strictEqual(ids.size, 51, 'unique ids');
});
t('mission rewards reference real catalog items only', () => {
  const cat = new Set(G.CATALOG.map(c => c.id));
  Q.MISSIONS.forEach(m => (m.reward || []).forEach(r => assert(cat.has(r.item), m.id + ' reward ' + r.item)));
});
t('new items: 8 resources, each with >=3 exits, no invented price', () => {
  const res = G.CATALOG.filter(c => c.exits);
  assert.strictEqual(res.length, 8);
  res.forEach(c => { assert(c.exits.length >= 3, c.id); assert.strictEqual(c.price, undefined, c.id + ' no price'); assert.deepStrictEqual(G.exitsFor(c.id), c.exits); });
  assert.strictEqual(G.CATALOG.length, 46);
});
t('upgrades expanded: 12 moves incl farming family', () => {
  const list = U.list();
  assert.strictEqual(list.length, 12, 'moves ' + list.length);
  const ids = list.map(x => x.move || x.id);
  assert(list.some(x => (x.move || x.id) === 'hover-strike') || JSON.stringify(list).includes('Hover Strike'));
  const g = U.gainExp('farming', 10);
  assert.strictEqual(g.tier, 1);
});
console.log('\nworld-missions-items-upgrades: ' + pass + ' passed, ' + fail + ' failed');
