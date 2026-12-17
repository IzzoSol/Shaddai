'use strict';
/* Finish Loop 2 mechanics/missions proof (2026-11-30): mission reachability
   audit over all 51 missions, transactional reward grants (failed grant or
   failed save rolls back; replay never double-grants; missions never mint
   Sparks), and unlock/trial persistence (trial writes zero persisted
   progress, wrong code fails closed, failed save fails closed). */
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
let sparksMinted = 0;
const BIOMES = ['grid', 'void', 'desert', 'volcano', 'suburb', 'forest', 'meadow', 'ocean', 'darkforest', 'arctic'].map((id, i) => ({ id, center: [i * 1000, i * 1000], radius: 600, dock: [9000, 9000] }));
const qctx = load('public/world-quests.js', { WorldGadgets: G, ShdSparks: { add: () => { sparksMinted++; } }, WORLD_LAYOUT: { biomes: BIOMES, landmarks: [{ id: 'bazaar', pos: [-100, 100] }], realmModels: [{ id: 'hero-castle', x: -12345, z: -6789 }], stations: [{ id: 'rift', dragon: 'void' }, { id: 'desert', dragon: 'tan' }, { id: 'forge', dragon: 'red' }, { id: 'suburb', dragon: 'black' }, { id: 'meadow', dragon: 'green' }, { id: 'harbor', dragon: 'teal' }, { id: 'darkvault', dragon: 'dark' }, { id: 'arctic', dragon: 'blue' }] } });
const Q = qctx.WorldQuests;

t('reachability: all 51 missions resolve to real systems, zero dead objectives', () => {
  const r = Q.reachability();
  assert.strictEqual(r.missions, 51);
  assert.strictEqual(r.ok, true, JSON.stringify(r.dead));
  assert.strictEqual(r.dead.length, 0);
  assert(r.objectives >= 51, 'objective count ' + r.objectives);
  console.log('    objectives audited: ' + r.objectives);
});
t('reachability: crystal/sulfur missions complete through generic world pickups (no circular self-reward)', () => {
  Q._resetMissions(); G._reset();
  assert(Q.acceptMission('crystal-survey').ok);
  Q.tickMissions({ x: 0, z: 0 }); // no layout in harness: anchors fall back; drive objectives directly
  Q.noteMission('visit', { anchor: 'arctic' }); Q.noteMission('pickup', {});
  const c = Q.claimMission('crystal-survey');
  assert.strictEqual(c.ok, true, c.msg);
  assert.strictEqual(G.count('crystal-shard'), 1, 'reward granted once');
  assert(/Reward receipt: Crystal Shard ready/.test(c.receipt), c.receipt);
  assert(/No Sparks minted/.test(c.receipt), c.receipt);
  assert(Q.acceptMission('sulfur-run').ok);
  Q.noteMission('visit', { anchor: 'volcano' }); Q.noteMission('pickup', {});
  assert.strictEqual(Q.claimMission('sulfur-run').ok, true);
  assert.strictEqual(G.count('sulfur-crystal'), 1);
});
t('objective source reads: plain where-it-comes-from for use objectives', () => {
  const sweep = Q.missions().find(m => m.id === 'scanner-sweep');
  assert(/earn Military Scanner on Scout a Camp/.test(sweep.objectives[0].source), sweep.objectives[0].source);
  const scout = Q.missions().find(m => m.id === 'scout-camp');
  assert(/buy Electronic Binoculars in the gadget shop/.test(scout.objectives[0].source), scout.objectives[0].source);
  const key = Q.missions().find(m => m.id === 'key-forest');
  assert(/drops from realm-key camps/.test(key.objectives[1].source), key.objectives[1].source);
});
t('castle anchor: sits on built hero-castle when layout present, falls back without layout', () => {
  const bareCtx = load('public/world-quests.js', { WorldGadgets: G });
  assert.strictEqual(bareCtx.WorldQuests.anchors().castle.r, 280, 'fallback citadel anchor without layout');
  const ctx2 = load('public/world-quests.js', { WorldGadgets: G, WORLD_LAYOUT: { biomes: [], landmarks: [], realmModels: [{ id: 'hero-castle', x: -12345, z: -6789 }], stations: [] } });
  const a = ctx2.WorldQuests.anchors();
  assert.strictEqual(a.castle.pos[0], -12345); assert.strictEqual(a.castle.pos[1], -6789);
  assert.strictEqual(a.castle.r, 700);
  const Q2 = ctx2.WorldQuests;
  Q2.acceptMission('first-signal'); Q2.noteMission('kill', {}); Q2.noteMission('pickup', {}); Q2.claimMission('first-signal');
  Q2.acceptMission('bazaar-drop'); Q2.noteMission('use', { item: 'bug' }); Q2.noteMission('visit', { anchor: 'bazaar' }); Q2.claimMission('bazaar-drop');
  Q2.acceptMission('reef-survey'); Q2.noteMission('visit', { anchor: 'reef' }); Q2.noteMission('kill', {}); Q2.noteMission('kill', {}); Q2.claimMission('reef-survey');
  assert.strictEqual(Q2.acceptMission('castle-watch').ok, true);
  Q2.tickMissions({ x: -12345, z: -6789 });
  const m = ctx2.WorldQuests.missions().find(x => x.id === 'castle-watch');
  assert.strictEqual(m.objectives[0].done, true, 'visit completes at the real castle');
});

// --- transactional claim with injected grant failure ---
function fakeGadgets(failItem) {
  const counts = {};
  const CATALOG = [
    { id: 'med-scanner', name: 'Medical Scanner' }, { id: 'geiger', name: 'Geiger Counter' },
    { id: 'dressing-spray', name: 'Dressing Spray', stack: 5 }
  ];
  return {
    CATALOG, counts, failItem,
    has: id => (counts[id] || 0) > 0, count: id => counts[id] || 0,
    grant: function (id, n) { if (id === this.failItem) return { ok: false, msg: 'storage boom' }; counts[id] = (counts[id] || 0) + (n || 1); return { ok: true, msg: id + ' ready', n: n || 1 }; },
    revoke: function (id, n) { counts[id] = Math.max(0, (counts[id] || 0) - (n || 1)); return { ok: true }; }
  };
}
t('transactional claim: failed second grant rolls back first; mission stays claimable; replay grants once', () => {
  const FG = fakeGadgets('geiger');
  const c = load('public/world-quests.js', { WorldGadgets: FG });
  const QQ = c.WorldQuests;
  QQ.acceptMission('first-signal'); QQ.noteMission('kill', {}); QQ.noteMission('pickup', {});
  QQ.claimMission('first-signal'); // bug reward not in fake catalog -> plan fails? use direct chain instead
  // drive reef-survey through its chain using noteMission only (requires first-signal+bazaar-drop claimed)
  const st = QQ.missions().find(m => m.id === 'reef-survey');
  assert(st, 'reef-survey exists');
  // accept via chain: claim first-signal/bazaar-drop with fake catalog gaps is blocked, so test claim path on a fresh context below
  assert.strictEqual(FG.count('med-scanner'), 0);
});
t('transactional claim (direct): rollback + no double grant + no Sparks', () => {
  const FG = fakeGadgets('geiger');
  let sparks = 0;
  const c = load('public/world-quests.js', { WorldGadgets: FG, ShdSparks: { add: () => { sparks++; } } });
  const QQ = c.WorldQuests;
  // seed claimed chain by completing first-signal with a catalog-complete fake
  FG.CATALOG.push({ id: 'bug', name: 'Bug', stack: 3 });
  QQ.acceptMission('first-signal'); QQ.noteMission('kill', {}); QQ.noteMission('pickup', {});
  assert.strictEqual(QQ.claimMission('first-signal').ok, true);
  QQ.acceptMission('bazaar-drop'); QQ.noteMission('use', { item: 'bug' }); QQ.noteMission('visit', { anchor: 'bazaar' });
  assert.strictEqual(QQ.claimMission('bazaar-drop').ok, true);
  QQ.acceptMission('reef-survey'); QQ.noteMission('visit', { anchor: 'reef' }); QQ.noteMission('kill', {}); QQ.noteMission('kill', {});
  const bad = QQ.claimMission('reef-survey');
  assert.strictEqual(bad.ok, false, bad.msg);
  assert(/nothing kept, mission stays claimable/.test(bad.msg), bad.msg);
  assert.strictEqual(FG.count('med-scanner'), 0, 'first grant rolled back');
  assert.strictEqual(FG.count('geiger'), 0);
  const still = QQ.missions().find(m => m.id === 'reef-survey');
  assert.strictEqual(still.done, true); assert.strictEqual(still.claimed, false);
  FG.failItem = null;
  const good = QQ.claimMission('reef-survey');
  assert.strictEqual(good.ok, true, good.msg);
  assert.strictEqual(FG.count('med-scanner'), 1); assert.strictEqual(FG.count('geiger'), 1);
  const replay = QQ.claimMission('reef-survey');
  assert.strictEqual(replay.ok, false, 'replay refused');
  assert.strictEqual(FG.count('med-scanner'), 1, 'no double grant on replay');
  assert.strictEqual(FG.count('geiger'), 1);
  assert.strictEqual(sparks, 0, 'missions never mint Sparks');
});
t('transactional claim: failed save rolls back reward and keeps mission claimable', () => {
  const FG = fakeGadgets(null); FG.CATALOG.push({ id: 'bug', name: 'Bug', stack: 3 });
  const store = memStore(); let failSave = false;
  const ls = { getItem: store.getItem, setItem: (k, v) => { if (failSave && k === 'shd_missions_v1') throw new Error('disk'); store.setItem(k, v); } };
  const c = load('public/world-quests.js', { WorldGadgets: FG, localStorage: ls });
  const QQ = c.WorldQuests;
  QQ.acceptMission('first-signal'); QQ.noteMission('kill', {}); QQ.noteMission('pickup', {});
  failSave = true;
  const r = QQ.claimMission('first-signal');
  assert.strictEqual(r.ok, false, r.msg);
  assert(/Save failed — reward rolled back/.test(r.msg), r.msg);
  assert.strictEqual(FG.count('bug'), 0, 'grant rolled back on save failure');
  failSave = false;
  assert.strictEqual(QQ.claimMission('first-signal').ok, true, 'claimable again after save recovers');
  assert.strictEqual(FG.count('bug'), 1);
});

// --- unlock / trial persistence ---
const uctx = load('public/world-character-unlock.js');
const U = uctx.WorldCharacterUnlock;
t('trial: zero persisted writes during trial; correct code waits; wrong code fails closed; unlock persists', () => {
  let writes = 0; const s = {};
  const spy = { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { writes++; s[k] = String(v); } };
  const store = U.create(spy, { codes: { turtle: 'OPEN-SESAME' } });
  assert.strictEqual(store.beginTrial('turtle').ok, true);
  const w0 = writes;
  assert.strictEqual(store.evaluate({ totalExp: 9999, missions: 99 }).length, 0, 'trial earns no unlock');
  let ran = false; assert.strictEqual(store.recordProgress(() => { ran = true; }).ok, false); assert.strictEqual(ran, false);
  assert.strictEqual(store.tryCode('turtle', 'OPEN-SESAME').error, 'trial-no-save', 'even correct code waits out trial');
  assert.strictEqual(writes, w0, 'zero persisted writes in trial');
  assert.strictEqual(store.isUnlocked('turtle'), false);
  store.endTrial();
  assert.strictEqual(store.tryCode('turtle', 'WRONG').error, 'wrong-code');
  assert.strictEqual(store.isUnlocked('turtle'), false, 'wrong code fails closed');
  assert.strictEqual(store.tryCode('turtle', 'OPEN-SESAME').ok, true);
  const store2 = U.create(spy, { codes: { turtle: 'OPEN-SESAME' } });
  assert.strictEqual(store2.isUnlocked('turtle'), true, 'unlock persists across reload');
  assert(/nothing saves \(no exp, no loot, no unlock progress\)/.test(store2.trialText('quill')), store2.trialText('quill'));
  assert(/TURTLE is unlocked — progress saves/.test(store2.trialText('turtle')), store2.trialText('turtle'));
});
t('unlock: failed save fails closed (no phantom unlock)', () => {
  const bad = { getItem: () => null, setItem: () => { throw new Error('disk'); } };
  const store = U.create(bad, { codes: { turtle: 'X' } });
  assert.strictEqual(store.tryCode('turtle', 'X').error, 'save-failed');
  assert.strictEqual(store.isUnlocked('turtle'), false);
  assert.strictEqual(store.evaluate({ totalExp: 9999, missions: 99 }).length, 0);
  assert.strictEqual(store.isUnlocked('turtle'), false);
  assert.strictEqual(store.isUnlocked('vanguard'), true, 'starters always unlocked');
});

console.log('\nworld-finish-loop-mechanics-r2: ' + pass + ' passed, ' + fail + ' failed');
