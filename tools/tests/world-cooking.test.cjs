// node tools/tests/world-cooking.test.cjs — campfire cooking: raw fish -> grilled fish, practice, eat buff, transactional rollback
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function storage(failKeys) {
  const map = new Map(), fail = new Set(failKeys || []);
  return {
    map, fail,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { if (fail.has(k)) throw new Error('storage full'); map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}
function load(store, extra) {
  const ctx = { console, Date, Math, JSON, Object, Array, Number, String, Boolean, Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, localStorage: store, document: undefined, addEventListener() {}, removeEventListener() {} };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  ['public/world-inventory.js', 'public/world-buffs.js', 'public/world-cooking.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  return ctx;
}
function seededInv(store, items, perks) {
  store.map.set('shd_inv_v1', JSON.stringify({ items: items || {}, perks: perks || {}, receipts: [], seq: 0 }));
}
function host(ctx, opts) {
  const P = { pos: { x: 0, z: 0 } };
  const actions = [], hooks = [];
  const h = ctx.WorldCooking.create(Object.assign({
    getPlayer: () => P,
    getCampfire: () => ({ fires: () => [{ x: 0, z: 0, U: 1, phase: 'burning' }] }),
    onAction: k => actions.push(k),
    onPractice: hook => hooks.push(hook),
    autoTick: false
  }, opts || {}));
  return { h, P, actions, hooks };
}
function cookToDone(h) {
  let s = h.state();
  for (let i = 0; i < 40 && s.phase === 'cooking'; i++) s = h.tick(0.25);
  return s;
}

t('cooking ranks and Atheneum hook are plain practice progression, with no completion claim', () => {
  const ctx = load(storage());
  const C = ctx.WorldCooking;
  assert.strictEqual(C.rankFor(0).rank, 'Novice');
  assert.strictEqual(C.rankFor(1).rank, 'Camp Cook');
  assert.strictEqual(C.rankFor(3).rank, 'Grill Hand');
  assert.strictEqual(C.rankFor(10).nextRank, null);
  const hook = C.learningHook(2);
  assert.strictEqual(hook.skillId, 'cooking-fish');
  assert.strictEqual(hook.atheneum, '/dashboard?view=skills');
  assert.strictEqual(hook.skillsApi, '/api/school/skills');
  assert(/no Atheneum completion receipt is claimed/.test(hook.note));
  assert.strictEqual(C.cookRead(1, 1), 'Cooked: grilled fish +1 (bag x1) · Cooking practice 1 · Camp Cook');
});

t('cooking requires raw fish and a burning spot, then swaps raw -> grilled and records practice', () => {
  const store = storage(); seededInv(store, { 'raw-fish': 2 }, { cookingPractice: 2 });
  const ctx = load(store); const { h, actions, hooks } = host(ctx);
  assert.strictEqual(h.state().canCook, true);
  assert(h.startCook().ok);
  assert.deepStrictEqual(actions, ['work']);
  const s = cookToDone(h);
  assert.strictEqual(s.phase, 'idle');
  assert.strictEqual(ctx.ShdInv.get('raw-fish'), 1);
  assert.strictEqual(ctx.ShdInv.get('grilled-fish'), 1);
  assert.strictEqual(ctx.ShdInv.perk('cookingPractice'), 3);
  assert.strictEqual(s.skill.rank, 'Grill Hand');
  assert.strictEqual(s.lastCook.text, 'Cooked: grilled fish +1 (bag x1) · Cooking practice 3 · Grill Hand');
  assert.strictEqual(s.lastCook.receipt.action, 'cook-fish');
  assert.strictEqual(s.lastCook.receipt.saveOk, true);
  assert.strictEqual(hooks.length, 1);
  assert.strictEqual(hooks[0].practice, 3);
});

t('leaving the fire cancels cooking and keeps the raw fish', () => {
  const store = storage(); seededInv(store, { 'raw-fish': 1 }, {});
  const ctx = load(store); const { h, P } = host(ctx);
  assert(h.startCook().ok);
  h.tick(0.25);
  P.pos.x = 100;
  const s = h.tick(0.25);
  assert.strictEqual(s.phase, 'idle');
  assert(/stay by the fire/.test(s.message), s.message);
  assert.strictEqual(ctx.ShdInv.get('raw-fish'), 1);
  assert.strictEqual(ctx.ShdInv.get('grilled-fish'), 0);
  assert.strictEqual(ctx.ShdInv.perk('cookingPractice') || 0, 0);
});

t('a failed exchange save rolls back items and cooking practice together', () => {
  const store = storage(); seededInv(store, { 'raw-fish': 1 }, { cookingPractice: 2 });
  const ctx = load(store); const { h } = host(ctx);
  assert(h.startCook().ok);
  store.fail.add('shd_inv_v1');
  const s = cookToDone(h);
  assert.strictEqual(s.phase, 'idle');
  assert(/did not save/.test(s.message), s.message);
  assert.strictEqual(ctx.ShdInv.get('raw-fish'), 1);
  assert.strictEqual(ctx.ShdInv.get('grilled-fish'), 0);
  assert.strictEqual(ctx.ShdInv.perk('cookingPractice'), 2);
  assert.strictEqual(ctx.ShdInv.lastReceipt().action, 'cook-fish');
  assert.strictEqual(ctx.ShdInv.lastReceipt().ok, false);
  assert.strictEqual(ctx.ShdInv.lastReceipt().saveOk, false);
});

t('eating grilled fish consumes one and applies the existing Rested food buff', () => {
  const store = storage(); seededInv(store, { 'grilled-fish': 2 }, { cookingPractice: 1 });
  const ctx = load(store); const { h, actions } = host(ctx);
  ctx.WorldBuffs._setClock(() => 1000000);
  const r = h.eat();
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(ctx.ShdInv.get('grilled-fish'), 1);
  assert.deepStrictEqual(actions, ['consume']);
  assert(/Ate grilled fish — Rested: hazard stamina drain -20%/.test(r.msg), r.msg);
  assert(ctx.WorldBuffs.active().some(b => b.id === 'rested'), JSON.stringify(ctx.WorldBuffs.active()));
  assert.strictEqual(h.state().effect.source, 'existing WorldBuffs food pattern');
});

t('eating refuses without the food-effect system and keeps the grilled fish', () => {
  const store = storage(); seededInv(store, { 'grilled-fish': 1 }, {});
  const ctx = load(store);
  const { h } = host(ctx, { buffs: null });
  const r = h.eat();
  assert.strictEqual(r.ok, false);
  assert.strictEqual(ctx.ShdInv.get('grilled-fish'), 1);
});

t('host page and world-main wire cooking to the campfire, actions, and practice hook', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/SHADDAI-WORLD-3D.html'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'public/world-main.js'), 'utf8');
  assert(html.includes('/world-cooking.js'), 'realm page loads cooking');
  assert(main.includes('bootCooking'), 'world-main boots cooking');
  assert(main.includes('getCampfire: function(){ return window.__campfire; }'), 'cooking reads the live campfire');
  assert(main.includes('__playPlayerInteraction'), 'cooking/eating use existing interaction poses');
  assert(main.includes('__cookingLearningHook'), 'practice hook is exposed for Atheneum-style learning');
});

console.log(pass + ' passed');
