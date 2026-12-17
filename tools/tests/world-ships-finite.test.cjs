'use strict';
/* world-ships persisted-state fail-closed pins (2026-12-05).
 * Persisted ship state is untrusted input (same standard as shops/inventory):
 * non-array owned/lost, unknown ids, out-of-range upgrade levels and a
 * storage write failure must never throw after a spend, mint free stats,
 * or charge Sparks for a ship that was not stored. */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const SRC = fs.readFileSync('public/world-ships.js', 'utf8');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + (e && e.message)); } }

// fresh module load over a seeded store; spend/add mimic ShdSparks semantics
// (spend: n<=0 reads true, insufficient reads false; add returns the balance).
function load(seed, opts) {
  opts = opts || {};
  const store = {};
  if (seed !== undefined) store.shd_ships_v1 = typeof seed === 'string' ? seed : JSON.stringify(seed);
  const w = { sparks: opts.sparks || 0, spent: [], added: [] };
  const ctx = {
    console, Date,
    localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { if (opts.failSave) throw new Error('quota'); store[k] = String(v); }
    },
    ShdSparks: {
      spend: (n, k, id) => { n = Math.round((n || 0) * 100) / 100; if (n <= 0) return true; if (w.sparks < n) return false; w.sparks -= n; w.spent.push([n, k, id]); return true; },
      add: (n, k, id) => { w.sparks += n; w.added.push([n, k, id]); return w.sparks; }
    }
  };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return { W: ctx.WorldShips, w, store };
}

t('non-array owned does not brick the store', () => {
  const { W } = load({ owned: 'galleon-1', lost: [], sel: null, lv: {} });
  assert.strictEqual(W.has('galleon-1'), false);
  assert.strictEqual(W.owned().length, 0);
  assert.strictEqual(W.selected(), null);
});

t('non-array lost: buy charges once, stores, never throws after spend', () => {
  const { W, w, store } = load({ owned: [], lost: 'galleon-1', sel: null, lv: {} }, { sparks: 5000 });
  const r = W.buy('galleon-1');
  assert.strictEqual(r.ok, true); assert.strictEqual(w.sparks, 4500);
  assert.strictEqual(W.has('galleon-1'), true);
  assert.strictEqual(JSON.parse(store.shd_ships_v1).owned.length, 1);
});

t('unknown owned ids and bogus selection are dropped', () => {
  const { W } = load({ owned: [{ id: 'bogus-9', at: 1 }, { id: 'skimmer-1', at: 2 }, { id: 'skimmer-1', at: 3 }], lost: ['nope-1'], sel: 'bogus-9', lv: {} });
  assert.strictEqual(W.owned().map(o => o.id).join(','), 'skimmer-1');
  assert.strictEqual(W.selected(), 'skimmer-1');
  assert.strictEqual(W.lost().length, 0);
  assert.strictEqual(W.lose('bogus-9'), false);
});

t('out-of-range upgrade levels read 0, never free or negative stats', () => {
  [999, -5, 1.5, 'x', null].forEach(v => {
    const { W } = load({ owned: [], lost: [], sel: null, lv: { engine: v } });
    assert.strictEqual(W.level('engine'), 0, 'lv=' + v);
    const m = W.mult('galleon-1');
    assert.strictEqual(m.speed, 1, 'lv=' + v);
    assert.ok(isFinite(m.speed) && isFinite(m.turn) && isFinite(m.hp), 'lv=' + v);
  });
  const ok = load({ owned: [], lost: [], sel: null, lv: { engine: 2 } });
  assert.strictEqual(ok.W.level('engine'), 2);
  assert.ok(Math.abs(ok.W.mult('galleon-1').speed - 1.12) < 1e-9);
});

t('upgrade from a cleaned level charges the real next cost', () => {
  const { W, w } = load({ owned: [], lost: [], sel: null, lv: { engine: -5 } }, { sparks: 10000 });
  const r = W.upgrade('engine');
  assert.strictEqual(r.ok, true); assert.strictEqual(r.paid, 300); assert.strictEqual(W.level('engine'), 1);
  assert.strictEqual(w.sparks, 9700);
});

t('storage failure on buy: no ship kept, exact refund, honest refusal', () => {
  const { W, w } = load(undefined, { sparks: 5000, failSave: true });
  const r = W.buy('galleon-1');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(W.has('galleon-1'), false);
  assert.strictEqual(w.sparks, 5000, 'spend refunded in full');
  assert.strictEqual(JSON.stringify(w.added), JSON.stringify([[500, 'ship-refund', 'galleon-1']]));
});

t('storage failure on upgrade: level unchanged, exact refund', () => {
  const { W, w } = load(undefined, { sparks: 5000, failSave: true });
  const r = W.upgrade('hull');
  assert.strictEqual(r.ok, false); assert.strictEqual(W.level('hull'), 0); assert.strictEqual(w.sparks, 5000);
});

t('storage failure on lose/select rolls the in-memory change back', () => {
  const seed = { owned: [{ id: 'galleon-1', at: 1 }, { id: 'skimmer-1', at: 2 }], lost: [], sel: 'galleon-1', lv: {} };
  const { W } = load(seed, { failSave: true });
  assert.strictEqual(W.select('skimmer-1'), false); assert.strictEqual(W.selected(), 'galleon-1');
  assert.strictEqual(W.lose('galleon-1'), false); assert.strictEqual(W.has('galleon-1'), true);
});

t('valid persisted state survives untouched (no downgrade)', () => {
  const seed = { owned: [{ id: 'galleon-2', at: 123 }], lost: ['skimmer-1'], sel: 'galleon-2', lv: { engine: 3, handling: 1, hull: 0 } };
  const { W, w } = load(seed, { sparks: 5000 });
  assert.strictEqual(W.has('galleon-2'), true); assert.strictEqual(W.selected(), 'galleon-2');
  assert.strictEqual(W.replaceCost('skimmer-1'), Math.round(400 * 0.85));
  assert.strictEqual(W.level('engine'), 3); assert.strictEqual(W.level('handling'), 1);
  const r = W.buy('skimmer-1'); assert.strictEqual(r.ok, true); assert.strictEqual(r.paid, 340); assert.strictEqual(w.sparks, 4660);
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
