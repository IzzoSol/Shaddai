// node tools/tests/world-dark-realm-grants.test.cjs — DarkRealm siege grant
// once-per-siege integrity across reloads and re-sieges (lane 16R11).
// Reload = fresh vm context sharing localStorage + durable grant ledger.
// Deterministic Math.random: 0.5 => campfire SIEGE SUPPLIES roll, basement
// potion roll false. Locks: campfire cache grants once across reloads
// (16R11 fix), per-siege re-arm of every grant path, ward announce once,
// poolSparks reload no-double-count, bounty/cosmetics once per victory.
// 16R12 hardening: endSiege inactive guard (double-call / idle call grants
// nothing) and forest once-per-enemy kill guard (duplicate hook cannot
// double-count kills/pool or re-grant camp-pack gold).
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const combatSrc = fs.readFileSync(path.join(__dirname, '../../public/combat.js'), 'utf8');
const drSrc = fs.readFileSync(path.join(__dirname, '../../public/dark-realm.js'), 'utf8');

function makeWorld() {
  const ls = new Map();
  const durable = { gold: 0, potion: 0, sparks: 0 };
  const fetches = [];
  const world = { ls, durable, fetches, rand: 0.5, boot };
  ls.set('shaddai.moat', JSON.stringify({ level: 0, savedTs: Date.now() }));
  const localStorage = {
    getItem: k => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: k => ls.delete(k),
  };
  const M = {};
  Object.getOwnPropertyNames(Math).forEach(k => { M[k] = Math[k]; });
  M.random = () => world.rand;
  function boot() {
    const toasts = [];
    const panel = { classList: { contains: () => false, add() {}, remove() {} }, style: {}, innerHTML: '', textContent: '' };
    const sandbox = {
      console, setTimeout, clearTimeout, Date, Math: M, JSON, localStorage,
      document: { getElementById: () => panel, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { appendChild() {} } },
      toast: m => toasts.push(String(m)), addFloat: () => {}, updateHP: () => {}, walkable: () => true,
      fetch: (url, opts) => { fetches.push({ url, body: opts && opts.body }); return Promise.resolve({ json: () => Promise.resolve({ awarded: 0 }) }); },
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
    return { sandbox, DR: sandbox.DarkRealm, Combat: sandbox.Combat, player, toasts };
  }
  return world;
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
function win(w) { toChains(w); for (let c = 0; c < 4; c++) for (let i = 0; i < 6; i++) w.DR.attackChain(c); w.DR.update(16, w.player, w.sandbox.enemies); w.DR.attackDragon(100000); }
const CF = [[22, 42], [10, 38], [6, 26], [14, 16], [28, 20], [42, 14]];
function search(w, idx) { w.player.col = CF[idx][0]; w.player.row = CF[idx][1]; return w.DR.searchCampfireCache(w.player); }
const announce = w => w.toasts.filter(t => t.includes('All Tower Knights fallen')).length;
const persisted = ls => JSON.parse(ls.get('shaddai.darkRealm') || 'null');
const rewards = ls => JSON.parse(ls.get('shaddai.drRewards') || '[]');

let pass = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

t('campfire cache grants exactly once across reloads (16R11 duplicate-grant fix)', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege();
  const drop = search(w, 0);
  assert(drop && drop.sparks === 100);
  assert.strictEqual(W.durable.gold, 100); // cache sparks roll credits wallet.add
  assert.strictEqual(search(w, 0), null, 'same-session re-search blocked');
  assert.deepStrictEqual(persisted(W.ls).cacheSearched, [true, false, false, false, false, false]);
  w = W.boot();
  assert.strictEqual(search(w, 0), null, 'reload #1 must not re-grant cache');
  assert.strictEqual(W.durable.gold, 100);
  w = W.boot();
  assert.strictEqual(search(w, 0), null, 'reload #2 must not re-grant cache');
  assert.strictEqual(W.durable.gold, 100);
});

t('campfire HP cache grants once across reload; unsearched caches stay searchable', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege();
  W.rand = 0.0; // RATION +25 HP
  w.sandbox.playerHP = 50; w.sandbox.playerMaxHP = 100;
  search(w, 1);
  assert.strictEqual(w.sandbox.playerHP, 75);
  w = W.boot();
  w.sandbox.playerHP = 50; w.sandbox.playerMaxHP = 100;
  assert.strictEqual(search(w, 1), null, 'searched cache stays searched after reload');
  assert.strictEqual(w.sandbox.playerHP, 50, 'no duplicate HP grant');
  const drop = search(w, 2);
  assert(drop && drop.hp === 25, 'unsearched cache still grants after reload');
  assert.strictEqual(w.sandbox.playerHP, 75);
});

t('new siege re-arms campfire caches (per-siege reset preserved)', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege();
  search(w, 0);
  w.DR.endSiege('defeat'); w.DR.openSiege();
  const drop = search(w, 0);
  assert(drop && drop.sparks === 100);
  assert.strictEqual(W.durable.gold, 200);
});

t('ward-clear announce fires once per siege and again in the next siege', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege(); forest(w, 144);
  knights(w).forEach(k => kill(w, k));
  assert.strictEqual(announce(w), 1);
  toChains(w); basement(w).forEach(m => kill(w, m));
  assert.strictEqual(announce(w), 1, 'basement kills must not re-announce');
  w = W.boot();
  assert.strictEqual(announce(w), 0, 'reload must not re-announce');
  w.DR.endSiege('defeat'); w.DR.openSiege(); forest(w, 144);
  knights(w).forEach(k => kill(w, k));
  assert.strictEqual(announce(w), 1, 'second siege announces legitimately');
});

t('second siege re-grants ward + ambush + chest legitimately (294/154)', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege(); forest(w, 144);
  knights(w).forEach(k => kill(w, k)); toChains(w); basement(w).forEach(m => kill(w, m)); chest(w);
  assert.strictEqual(W.durable.gold, 294); assert.strictEqual(W.durable.sparks, 154);
  win(w);
  assert.strictEqual(W.durable.gold, 444); assert.strictEqual(W.durable.sparks, 204);
  w.DR.openSiege(); forest(w, 144);
  knights(w).forEach(k => kill(w, k)); toChains(w); basement(w).forEach(m => kill(w, m)); chest(w);
  assert.strictEqual(W.durable.gold, 444 + 294);
  assert.strictEqual(W.durable.sparks, 204 + 154);
});

t('poolSparks: forest reload does not double-count the march (5040 either way)', () => {
  const A = makeWorld(); const wa = A.boot(); wa.DR.openSiege(); forest(wa, 144);
  assert.strictEqual(persisted(A.ls).poolSparks, 5040);
  const B = makeWorld(); let wb = B.boot(); wb.DR.openSiege(); forest(wb, 100);
  wb = B.boot(); forest(wb, 144);
  assert.strictEqual(persisted(B.ls).poolSparks, 5040, 'reloaded march counts once');
  wb = B.boot();
  assert.strictEqual(persisted(B.ls).poolSparks, 5040, 'gate reload keeps pool stable');
});

t('victory bounty + cosmetics fire once across reloads; second victory pays its tier once', () => {
  const W = makeWorld(); let w = W.boot(); w.DR.openSiege(); forest(w, 144); win(w);
  assert.strictEqual(W.durable.gold, 150); assert.strictEqual(W.durable.sparks, 50);
  assert.strictEqual(rewards(W.ls).length, 3);
  w = W.boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  w = W.boot(); w.DR.update(16, w.player, w.sandbox.enemies);
  assert.strictEqual(W.durable.gold, 150, 'no second bounty after victory reloads');
  assert.strictEqual(rewards(W.ls).length, 3, 'no duplicate cosmetics after reloads');
  w.DR.openSiege(); forest(w, 144); win(w);
  assert.strictEqual(W.durable.gold, 180, 'second victory pays next tier once (+30)');
  assert.strictEqual(rewards(W.ls).length, 5);
  const siegeFetches = W.fetches.filter(f => f.url === '/api/siege/reward');
  assert.strictEqual(siegeFetches.length, 2, 'one reward report per victory');
  assert.strictEqual(JSON.parse(siegeFetches[1].body).poolSparks, 10080, 'pool carry is cumulative (ruling item, locked as-is)');
});

t('endSiege double-call after victory grants nothing twice (16R12 hardening)', () => {
  const W = makeWorld(); const w = W.boot(); w.DR.openSiege(); forest(w, 144); win(w);
  assert.strictEqual(W.durable.gold, 150); assert.strictEqual(W.durable.sparks, 50);
  assert.strictEqual(rewards(W.ls).length, 3);
  const fetches0 = W.fetches.filter(f => f.url === '/api/siege/reward').length;
  assert.strictEqual(fetches0, 1);
  w.DR.endSiege('victory'); w.DR.endSiege('defeat');
  assert.strictEqual(W.durable.gold, 150, 'second endSiege must not re-pay the bounty');
  assert.strictEqual(W.durable.sparks, 50, 'second endSiege must not re-pay Sparks');
  assert.strictEqual(rewards(W.ls).length, 3, 'second endSiege must not re-append cosmetics');
  assert.strictEqual(W.fetches.filter(f => f.url === '/api/siege/reward').length, 1, 'no second reward report');
  assert.strictEqual(w.DR.phase, 'victory', 'outcome must not be overwritten by a repeat call');
  assert.strictEqual(w.DR.active, false);
});

t('endSiege with no active siege is a no-op; moat drains once per siege (16R12 hardening)', () => {
  const idle = makeWorld(); const wi = idle.boot();
  assert.strictEqual(wi.DR.active, false); assert.strictEqual(wi.DR.phase, 'idle');
  wi.DR.endSiege('victory');
  assert.strictEqual(idle.durable.gold, 0, 'idle endSiege grants no gold');
  assert.strictEqual(idle.durable.sparks, 0, 'idle endSiege grants no Sparks');
  assert.strictEqual(rewards(idle.ls).length, 0, 'idle endSiege earns no cosmetics');
  assert.strictEqual(idle.fetches.filter(f => f.url === '/api/siege/reward').length, 0, 'idle endSiege sends no report');
  assert.strictEqual(wi.DR.phase, 'idle');
  const W = makeWorld();
  W.ls.set('shaddai.moat', JSON.stringify({ level: 10, savedTs: Date.now() }));
  const w = W.boot(); w.DR.openSiege();
  const moatBefore = w.DR.moatLevel;
  assert.ok(Math.abs(moatBefore - 10) < 0.01, 'seeded moat loads at ~10 (natural-drain epsilon allowed)');
  w.DR.endSiege('defeat');
  assert.strictEqual(w.DR.moatLevel, Math.max(0, moatBefore - 5), 'completed siege drains the moat once');
  assert.strictEqual(w.DR.phase, 'defeat');
  const moatAfterFirst = w.DR.moatLevel;
  w.DR.endSiege('defeat');
  assert.strictEqual(w.DR.moatLevel, moatAfterFirst, 'repeat endSiege must not drain the moat again');
  assert.strictEqual(W.fetches.filter(f => f.url === '/api/siege/reward').length, 1, 'repeat endSiege sends no second report');
  w.DR.openSiege(); w.DR.endSiege('defeat');
  assert.strictEqual(w.DR.moatLevel, 0, 'next siege ends legitimately (guard re-arms via openSiege)');
  assert.strictEqual(W.fetches.filter(f => f.url === '/api/siege/reward').length, 2);
});

t('forest duplicate kill hook counts each enemy once: killCount/pool/contrib (16R12 hardening)', () => {
  const W = makeWorld(); const w = W.boot(); w.DR.openSiege();
  for (let i = 0; i < 10; i++) {
    const e = w.Combat.makeEnemy('shade', 27, 20);
    w.sandbox.enemies = [e]; kill(w, e); w.DR.onEnemyKill(e); // duplicate hook
    w.DR.update(16, w.player, w.sandbox.enemies);
  }
  assert.strictEqual(w.DR.phase, 'forest');
  w.DR.endSiege('defeat');
  assert.strictEqual(persisted(W.ls).killCount, 10, '10 enemies double-hooked count as 10 kills');
  const report = JSON.parse(W.fetches.filter(f => f.url === '/api/siege/reward')[0].body);
  assert.strictEqual(report.kills, 10, 'contrib kills count each enemy once');
  assert.strictEqual(report.poolSparks, 100, 'pool accumulates once per enemy (10 x 10 zone-1)');
});

t('forest duplicate hooks cannot reach the gate early; 144 distinct kills still do (16R12 hardening)', () => {
  const W = makeWorld(); const w = W.boot(); w.DR.openSiege();
  for (let i = 0; i < 72; i++) {
    const e = w.Combat.makeEnemy('shade', 27, 20);
    w.sandbox.enemies = [e]; kill(w, e); w.DR.onEnemyKill(e); // duplicate hook
    w.DR.update(16, w.player, w.sandbox.enemies);
  }
  assert.strictEqual(w.DR.phase, 'forest', '72 distinct kills double-hooked must not open the gate');
  forest(w, 72);
  assert.strictEqual(w.DR.phase, 'gate', '144 distinct kills reach the gate');
  assert.strictEqual(persisted(W.ls).poolSparks, 5040, 'march pool identical to a clean 144-kill march');
});

t('camp-pack gold grants once per wolf; distinct wolves still grant (16R12 hardening)', () => {
  const W = makeWorld(); const w = W.boot(); w.DR.openSiege();
  const wolf1 = w.Combat.makeEnemy('wolf', 27, 20); wolf1.campPack = true;
  w.sandbox.enemies = [wolf1]; kill(w, wolf1);
  assert.strictEqual(W.durable.gold, 3, 'zone-1 camp wolf grants 3 gold');
  w.DR.onEnemyKill(wolf1); // duplicate hook
  assert.strictEqual(W.durable.gold, 3, 'duplicate hook must not re-grant camp gold');
  const wolf2 = w.Combat.makeEnemy('wolf', 27, 20); wolf2.campPack = true;
  w.sandbox.enemies = [wolf2]; kill(w, wolf2);
  assert.strictEqual(W.durable.gold, 6, 'a distinct camp wolf grants legitimately');
});

console.log(pass + ' passed');
