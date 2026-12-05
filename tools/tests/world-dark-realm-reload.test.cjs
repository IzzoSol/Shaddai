// node tools/tests/world-dark-realm-reload.test.cjs — DarkRealm siege persistence
// across page reload. Reload = fresh vm context (new DarkRealm/Combat, fresh
// enemies) sharing localStorage + durable grant ledger (host: wallet grants
// saveEcon immediately; __sparks writes shaddai.sparks). Locks: no soft-lock
// at any reload point, chest grants exactly once across reloads (16R10 fix),
// ward grants banked pre-reload are kept, victory bounty fires once.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const combatSrc = fs.readFileSync(path.join(__dirname, '../../public/combat.js'), 'utf8');
const drSrc = fs.readFileSync(path.join(__dirname, '../../public/dark-realm.js'), 'utf8');

function makeWorld() {
  const ls = new Map();
  const durable = { gold: 0, potion: 0, sparks: 0 };
  ls.set('shaddai.moat', JSON.stringify({ level: 0, savedTs: Date.now() }));
  const localStorage = {
    getItem: k => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: k => ls.delete(k),
  };
  function boot() {
    const panel = { classList: { contains: () => false, add() {}, remove() {} }, style: {}, innerHTML: '', textContent: '' };
    const sandbox = {
      console, setTimeout, clearTimeout, Date, Math, JSON, localStorage,
      document: { getElementById: () => panel, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} } },
      toast: () => {}, addFloat: () => {}, updateHP: () => {}, walkable: () => true,
      fetch: () => Promise.reject(new Error('offline test')),
    };
    sandbox.window = sandbox; sandbox.globalThis = sandbox;
    sandbox.GW = 52; sandbox.GH = 52; sandbox.regionSel = 'darkforest';
    sandbox.playerHP = 100000; sandbox.playerMaxHP = 100000; sandbox.enemies = [];
    sandbox.wallet = { add(n) { durable.gold += n; }, addInv(id, amt) { if (id === 'potion') durable.potion += amt; } };
    sandbox.__sparks = { add(kind, n) { durable.sparks += n; } };
    vm.createContext(sandbox);
    vm.runInContext(combatSrc, sandbox);
    vm.runInContext(drSrc, sandbox);
    const player = { col: 27, row: 20 };
    sandbox.player = player;
    sandbox.DarkRealm.init();
    return { sandbox, DR: sandbox.DarkRealm, Combat: sandbox.Combat, player };
  }
  return { ls, durable, boot };
}
function kill(w, e) {
  w.player.col = e.col - 0.5; w.player.row = e.row;
  assert(w.Combat.playerAttack([e], w.player, 50).dead.includes(e), 'kill ' + e.kind);
  w.DR.onEnemyKill(e);
}
function forest(w, kills) {
  for (let i = 0; i < kills; i++) {
    const e = w.Combat.makeEnemy('shade', 27, 20);
    w.sandbox.enemies = [e]; kill(w, e); w.DR.update(16, w.player, w.sandbox.enemies);
  }
}
const knights = w => w.sandbox.enemies.filter(e => e.towerKnight);
const basement = w => w.sandbox.enemies.filter(e => e.basementMob);
function chest(w) { w.player.col = 31.5; w.player.row = 11.5; w.DR.update(16, w.player, w.sandbox.enemies); }
function toChains(w) { w.DR.attackGate(3000); w.DR.update(16, w.player, w.sandbox.enemies); assert.strictEqual(w.DR.phase, 'chains'); }

let pass = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

t('forest reload restarts the march cleanly and still reaches the gate (no soft-lock)', () => {
  const { boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 100);
  w = boot();
  assert.strictEqual(w.DR.phase, 'forest');
  assert.strictEqual(w.DR.active, true);
  forest(w, 144);
  assert.strictEqual(w.DR.phase, 'gate');
  assert.strictEqual(knights(w).length, 4);
});

t('gate reload (0 knights down): ward does not respawn, gate still shatters to chains + ambush', () => {
  const { boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144);
  w = boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(w.DR.phase, 'gate');
  assert.strictEqual(knights(w).length, 0);
  toChains(w);
  assert.strictEqual(basement(w).length, 3);
});

t('gate reload (2 knights down): banked grants kept, flow completes without duplicates', () => {
  const { durable, boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144);
  knights(w).slice(0, 2).forEach(k => kill(w, k));
  assert.strictEqual(durable.gold, 100); assert.strictEqual(durable.sparks, 50);
  w = boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  toChains(w);
  basement(w).forEach(m => kill(w, m)); chest(w);
  assert.strictEqual(durable.gold, 194); // 294 - 2 forfeited knights
  assert.strictEqual(durable.sparks, 104);
});

t('chains reload (ambush alive): ambush does not respawn, chest still grants once', () => {
  const { durable, boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144); toChains(w);
  w = boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(w.DR.phase, 'chains');
  assert.strictEqual(basement(w).length, 0);
  const g0 = durable.gold, s0 = durable.sparks, p0 = durable.potion;
  chest(w); chest(w);
  assert.strictEqual(durable.gold - g0, 40);
  assert.strictEqual(durable.sparks - s0, 30);
  assert.strictEqual(durable.potion - p0, 2);
});

t('chest grants exactly once across reloads (16R10 duplicate-grant fix)', () => {
  const { durable, boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144);
  knights(w).forEach(k => kill(w, k)); toChains(w);
  basement(w).forEach(m => kill(w, m)); chest(w);
  assert.strictEqual(durable.gold, 294); assert.strictEqual(durable.sparks, 154);
  w = boot(); chest(w);
  assert.strictEqual(durable.gold, 294, 'reload #1 must not re-grant chest gold');
  assert.strictEqual(durable.sparks, 154, 'reload #1 must not re-grant chest Sparks');
  w = boot(); chest(w);
  assert.strictEqual(durable.gold, 294, 'reload #2 must not re-grant chest gold');
  assert.strictEqual(durable.sparks, 154, 'reload #2 must not re-grant chest Sparks');
});

t('new siege re-arms the chest (per-siege reset preserved)', () => {
  const { durable, boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144); toChains(w); chest(w);
  w.DR.endSiege('victory');
  w.DR.openSiege(); forest(w, 144); toChains(w);
  const g0 = durable.gold, s0 = durable.sparks;
  chest(w);
  assert.strictEqual(durable.gold - g0, 40);
  assert.strictEqual(durable.sparks - s0, 30);
});

t('final-phase reload resumes the dragon fight; victory bounty fires once across reloads', () => {
  const { durable, boot } = makeWorld();
  let w = boot(); w.DR.openSiege(); forest(w, 144); toChains(w);
  for (let c = 0; c < 4; c++) for (let i = 0; i < 6; i++) w.DR.attackChain(c);
  w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(w.DR.phase, 'final');
  w.DR.attackDragon(4000);
  w = boot();
  assert.strictEqual(w.DR.phase, 'final');
  const g0 = durable.gold, s0 = durable.sparks;
  w.DR.attackDragon(100000);
  assert.strictEqual(durable.gold - g0, 150);
  assert.strictEqual(durable.sparks - s0, 50);
  w = boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(w.DR.active, false);
  assert.strictEqual(durable.gold - g0, 150, 'no second bounty after victory reload');
});

t('moat-phase reload resumes: drought dries the moat, gate + ward spawn', () => {
  const { ls, boot } = makeWorld();
  ls.set('shaddai.moat', JSON.stringify({ level: 10, savedTs: Date.now() }));
  let w = boot(); w.DR.openSiege(); forest(w, 144);
  assert.strictEqual(w.DR.phase, 'moat');
  w = boot();
  assert.strictEqual(w.DR.phase, 'moat');
  for (let i = 0; i < 5; i++) w.DR.addDrought(1);
  w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(w.DR.phase, 'gate');
  assert.strictEqual(knights(w).length, 4);
});

console.log(pass + ' passed');
