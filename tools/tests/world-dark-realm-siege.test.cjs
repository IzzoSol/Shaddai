// node tools/tests/world-dark-realm-siege.test.cjs — DarkRealm castle-siege ward flow:
// forest 144 kills -> gate -> 4 Tower Knights -> knightsDown clears ward once ->
// gate shatters -> basement ambush (2 wolves + guard) -> vault chest grants once.
// Grant paths (wallet gold / potions / __sparks) must fire exactly once per kill.
const assert = require('assert');

// ---- host stubs (mirror public/game.html wiring) ----
global.window = global;
const _ls = new Map();
global.localStorage = {
  getItem: k => (_ls.has(k) ? _ls.get(k) : null),
  setItem: (k, v) => _ls.set(k, String(v)),
  removeItem: k => _ls.delete(k),
};
// moat already dry so forest completion goes straight to the gates
_ls.set('shaddai.moat', JSON.stringify({ level: 0, savedTs: Date.now() }));

const _panel = { classList: { contains: () => false, add() {}, remove() {} }, style: {}, innerHTML: '' };
global.document = { getElementById: id => (id === 'darkRealmPanel' ? _panel : null), createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} } };

const toasts = [];
global.toast = m => toasts.push(String(m));
global.addFloat = () => {};
global.updateHP = () => {};
global.walkable = () => true;
window.GW = 52; window.GH = 52;
window.regionSel = 'darkforest';
window.playerHP = 1000; window.playerMaxHP = 1000;
window.enemies = [];

const grants = { gold: 0, potion: 0, sparks: 0, sparksCalls: [] };
window.wallet = {
  add(n) { grants.gold += n; },
  addInv(id, amt) { if (id === 'potion') grants.potion += amt; },
};
window.__sparks = { add(kind, n, why) { grants.sparks += n; grants.sparksCalls.push([kind, n, why]); } };

require('../../public/combat.js');
require('../../public/dark-realm.js');
const Combat = window.Combat, DR = window.DarkRealm;
const player = { col: 27, row: 20 };
window.player = player;

let pass = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const wardToasts = () => toasts.filter(m => m.includes('All Tower Knights fallen')).length;

function killViaCombat(e) {
  player.col = e.col - 0.5; player.row = e.row;
  const res = Combat.playerAttack([e], player, 50);
  assert(res.dead.includes(e), 'playerAttack should kill ' + e.kind);
  DR.onEnemyKill(e);
}

DR.init();
DR.openSiege();

t('persisted dried moat (level 0) stays dry on load; siege opens in forest phase, active', () => {
  assert.strictEqual(DR.moatLevel, 0);
  assert.strictEqual(DR.active, true);
  assert.strictEqual(DR.phase, 'forest');
});

t('144 forest kills reach the gates (moat dry) and spawn exactly 4 Tower Knights', () => {
  for (let i = 0; i < 144; i++) {
    const e = Combat.makeEnemy('shade', 27, 20);
    window.enemies = [e];
    killViaCombat(e);
    DR.update(16, player, window.enemies);
  }
  assert.strictEqual(DR.phase, 'gate');
  const knights = window.enemies.filter(e => e.towerKnight);
  assert.strictEqual(knights.length, 4);
  knights.forEach(k => {
    assert.strictEqual(k.kind, 'tower_knight');
    assert.strictEqual(k.maxhp, 240);
    assert.strictEqual(k.dmg, 26);
  });
  const spots = knights.map(k => k.col + ',' + k.row).sort();
  assert.deepStrictEqual(spots, ['22.5,13.5', '22.5,6.5', '32.5,13.5', '32.5,6.5']);
});

const knights = window.enemies.filter(e => e.towerKnight);

t('each Tower Knight kill grants +50 gold, +25 Sparks, +1 potion exactly once', () => {
  assert.strictEqual(knights.length, 4);
  knights.forEach((k, i) => {
    const g0 = grants.gold, s0 = grants.sparks, p0 = grants.potion;
    killViaCombat(k);
    assert.strictEqual(grants.gold - g0, 50, 'knight ' + i + ' gold');
    assert.strictEqual(grants.sparks - s0, 25, 'knight ' + i + ' sparks');
    assert.strictEqual(grants.potion - p0, 1, 'knight ' + i + ' potion');
    if (i === 0) {
      // duplicate kill hook for the same enemy must not re-grant or re-count
      const g1 = grants.gold, s1 = grants.sparks, p1 = grants.potion;
      DR.onEnemyKill(k);
      assert.strictEqual(grants.gold - g1, 0, 'duplicate onEnemyKill gold');
      assert.strictEqual(grants.sparks - s1, 0, 'duplicate onEnemyKill sparks');
      assert.strictEqual(grants.potion - p1, 0, 'duplicate onEnemyKill potion');
    }
  });
});

t('ward clears exactly once when the 4th knight falls', () => {
  assert.strictEqual(wardToasts(), 1);
});

t('shattering the gate enters chains phase and springs the basement ambush (2 wolves + guard)', () => {
  DR.attackGate(3000);
  DR.update(16, player, window.enemies);
  assert.strictEqual(DR.phase, 'chains');
  const mobs = window.enemies.filter(e => e.basementMob);
  assert.strictEqual(mobs.length, 3);
  const wolves = mobs.filter(e => e.kind === 'wolf');
  const guard = mobs.filter(e => e.kind === 'basement_guard');
  assert.strictEqual(wolves.length, 2);
  assert.strictEqual(guard.length, 1);
  wolves.forEach(w => { assert.strictEqual(w.maxhp, 55); assert.strictEqual(w.dmg, 12); });
  assert.strictEqual(guard[0].maxhp, 140);
  assert.strictEqual(guard[0].dmg, 20);
});

t('each basement kill grants +18 gold, +8 Sparks once, and never re-announces the ward clear', () => {
  const mobs = window.enemies.filter(e => e.basementMob);
  mobs.forEach(m => {
    const g0 = grants.gold, s0 = grants.sparks;
    killViaCombat(m);
    assert.strictEqual(grants.gold - g0, 18, m.kind + ' gold');
    assert.strictEqual(grants.sparks - s0, 8, m.kind + ' sparks');
  });
  assert.strictEqual(wardToasts(), 1, 'ward-clear toast must fire once total');
});

t('basement vault chest grants +40 gold, +30 Sparks, +2 potions exactly once', () => {
  player.col = 31.5; player.row = 11.5;
  const g0 = grants.gold, s0 = grants.sparks, p0 = grants.potion;
  DR.update(16, player, window.enemies);
  DR.update(16, player, window.enemies);
  DR.update(16, player, window.enemies);
  assert.strictEqual(grants.gold - g0, 40);
  assert.strictEqual(grants.sparks - s0, 30);
  assert.strictEqual(grants.potion - p0, 2);
});

t('flow totals: 294 gold and 154 Sparks across ward + ambush + chest', () => {
  assert.strictEqual(grants.gold, 4 * 50 + 3 * 18 + 40);
  assert.strictEqual(grants.sparks, 4 * 25 + 3 * 8 + 30);
  assert(grants.sparksCalls.every(c => c[0] === 'siege'));
});

console.log(pass + ' passed');
