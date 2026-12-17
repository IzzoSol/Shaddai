'use strict';
/* Finish Loop 4 mechanics/missions journey proof (2026-11-30): one end-to-end
   journey across the production surfaces — accept mission -> progress objective
   -> claim reward (receipt read) -> practice counters move -> upgrade list
   reflects exp -> unlock progress reflects missions+exp -> trial read.
   Loop4 seam fixes under test: kills/harvests feed combat/farming exp (no
   producer existed before); practice-backed exp no longer silently drops when
   WorldPractice is absent. Daily-quest Sparks untouched (Israel ruling item). */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function loadAll(files, extra) {
  const ctx = Object.assign({ console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore() }, extra || {});
  ctx.window = ctx; vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx));
  return ctx;
}
const invStub = () => { const bag = {}; return { bag, get: k => bag[k] || 0, add: (k, n) => { bag[k] = (bag[k] || 0) + (n || 1); }, take: (k, n) => { if ((bag[k] || 0) < (n || 1)) return false; bag[k] -= (n || 1); return true; }, saveOk: () => true, perk: () => 0, setPerk() {} }; };
const BIOMES = ['grid', 'void', 'desert', 'volcano', 'suburb', 'forest', 'meadow', 'ocean', 'darkforest', 'arctic'].map((id, i) => ({ id, center: [i * 1000, i * 1000], radius: 600, dock: [9000, 9000] }));
const LAYOUT = { biomes: BIOMES, landmarks: [{ id: 'bazaar', pos: [-100, 100] }], realmModels: [{ id: 'hero-castle', x: -12345, z: -6789 }], stations: [{ id: 'rift', dragon: 'void' }, { id: 'desert', dragon: 'tan' }, { id: 'forge', dragon: 'red' }, { id: 'suburb', dragon: 'black' }, { id: 'meadow', dragon: 'green' }, { id: 'harbor', dragon: 'teal' }, { id: 'darkvault', dragon: 'dark' }, { id: 'arctic', dragon: 'blue' }] };
const ctx = loadAll(['public/world-gadgets.js', 'public/world-practice.js', 'public/world-move-upgrades.js', 'public/world-quests.js', 'public/world-character-unlock.js'], { ShdInv: invStub(), WORLD_LAYOUT: LAYOUT });
const G = ctx.WorldGadgets, P = ctx.WorldPractice, MU = ctx.WorldMoveUpgrades, Q = ctx.WorldQuests, U = ctx.WorldCharacterUnlock;
const store = U.create(memStore(), {});
const mOf = id => Q.missions().filter(m => m.id === id)[0];

t('journey 1: accept mission — First Signal active at 0/2, counts agree', () => {
  const r = Q.acceptMission('first-signal');
  assert.strictEqual(r.ok, true, r.msg);
  const m = mOf('first-signal');
  assert.strictEqual(m.active, true); assert.strictEqual(m.done, false);
  assert.strictEqual(m.objectives[0].have, 0); assert.strictEqual(m.objectives[1].have, 0);
  assert.strictEqual(Q.counts().active, 1); assert.strictEqual(Q.counts().claimed, 0);
});

t('journey 2: progress objectives — kill feeds combat exp, pickup completes the mission', () => {
  Q.noteMission('kill', { type: 'wolf' });
  assert.strictEqual(mOf('first-signal').objectives[0].have, 1);
  assert.strictEqual(MU.exp('combat'), 1, 'kill must feed combat exp (Loop4 seam)');
  Q.noteMission('pickup', { item: 'bug', source: 'camp' });
  assert.strictEqual(mOf('first-signal').done, true);
  assert.strictEqual(Q.counts().ready, 1);
});

t('journey 3: claim reward — Bug in bag, receipt read, no Sparks minted, replay refused', () => {
  const r = Q.claimMission('first-signal');
  assert.strictEqual(r.ok, true, r.msg);
  assert(/Reward receipt: .*Bug.* — in your bag\. No Sparks minted\./.test(r.receipt), r.receipt);
  assert.strictEqual(Q.lastReceipt(), r.receipt);
  assert.strictEqual(G.has('bug'), true);
  assert.strictEqual(Q.counts().claimed, 1);
  const replay = Q.claimMission('first-signal');
  assert.strictEqual(replay.ok, false, 'claimed mission must never re-grant');
});

t('journey 4: practice counters move — swim/fishing agree between practice and exp', () => {
  P.record('swim', 34);
  MU.gainExp('fishing', 12);
  MU.gainExp('cooking', 3);
  Q.noteMission('harvest', { watered: true });
  assert.strictEqual(P.count('swim'), 34); assert.strictEqual(P.tier('swim'), 2);
  assert.strictEqual(MU.exp('swim'), P.count('swim'), 'swim exp must equal practice count');
  assert.strictEqual(MU.exp('fishing'), P.count('fishing'), 'fishing exp must equal practice count');
  assert.strictEqual(MU.exp('cooking'), 3);
  assert.strictEqual(MU.exp('farming'), 1, 'harvest must feed farming exp (Loop4 seam)');
  assert.strictEqual(P.progress('swim').pct, MU.progress('swim').pct, 'progress bars must agree');
});

t('journey 5: upgrade list reflects exp — rows read the same exp/tier as the counters', () => {
  const swim = MU.list('swim');
  assert.strictEqual(swim[0].exp, 34); assert.strictEqual(swim[0].tier, 2);
  assert.strictEqual(swim[0].improves, 'Stronger stroke (+12%)');
  const combat = MU.list('combat');
  assert(combat.every(r => r.exp === 1), 'combat rows must read the kill-fed exp');
  const farm = MU.list('farming');
  assert.strictEqual(farm[0].exp, 1);
  assert.strictEqual(MU.list().length, 12);
});

t('journey 6: unlock progress reflects missions+exp — TURTLE unlocks, QUILL is next', () => {
  const prog = U.progressFrom({ moveUpgrades: MU, quests: Q });
  assert.strictEqual(prog.missions, Q.counts().claimed, 'unlock missions must equal board claimed count');
  assert.strictEqual(prog.missions, 1);
  assert.strictEqual(prog.totalExp, 1 + 34 + 12 + 3 + 1, 'totalExp = sum of six families');
  const fresh = store.evaluate(prog, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(fresh)), ['turtle']);
  assert.strictEqual(store.isUnlocked('turtle'), true);
  const nx = store.nextUnlock(prog);
  assert.strictEqual(nx.id, 'quill'); assert(/Next unlock: QUILL/.test(nx.text), nx.text);
});

t('journey 7: trial read — trial persists zero writes and reads plainly', () => {
  const before = U.progressFrom({ moveUpgrades: MU, quests: Q });
  assert.strictEqual(store.beginTrial('quill').ok, true);
  assert(/Trial: play QUILL for fun — nothing saves/.test(store.trialText('quill')), store.trialText('quill'));
  const w = store.recordProgress(() => MU.gainExp('combat', 50));
  assert.strictEqual(w.ok, false); assert.strictEqual(w.error, 'trial-no-save');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(store.evaluate({ totalExp: 9999, missions: 99 }, 2))), []);
  assert.strictEqual(store.tryCode('quill', 'anything').error, 'trial-no-save');
  store.endTrial();
  const after = U.progressFrom({ moveUpgrades: MU, quests: Q });
  assert.strictEqual(after.totalExp, before.totalExp, 'trial must move zero exp');
  assert.strictEqual(after.missions, before.missions);
  assert.strictEqual(store.isUnlocked('quill'), false);
});

t('seam: practice-backed exp survives a missing WorldPractice module (fallback counter)', () => {
  const bare = loadAll(['public/world-move-upgrades.js'], {});
  const B = bare.WorldMoveUpgrades;
  const r = B.gainExp('swim', 5);
  assert.strictEqual(r.exp, 5, 'exp must not silently drop without the practice module');
  assert.strictEqual(B.exp('swim'), 5);
  assert.strictEqual(B.list('swim')[0].exp, 5);
});

t('seam: with WorldPractice present the fallback never double-counts', () => {
  const both = loadAll(['public/world-practice.js', 'public/world-move-upgrades.js'], {});
  both.WorldMoveUpgrades.gainExp('swim', 10);
  assert.strictEqual(both.WorldMoveUpgrades.exp('swim'), 10);
  assert.strictEqual(both.WorldPractice.count('swim'), 10);
});

console.log('\nworld-finish-loop-mechanics-r4: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
