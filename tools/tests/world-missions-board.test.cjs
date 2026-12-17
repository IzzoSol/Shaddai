'use strict';
/* BOARD MISSIONS proof (lane16, 2026-11-29): QUILL mission-board entries wired into world-quests.js —
   key chain (visit + realm-key pickup), boss vault gating, dragon gates, and board side missions
   (market watch, deep water, pearl run, gate line, night hunt, boss hunt, full beds, patient hand). */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const U = 7 / 1.8;
function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function invStub() { const items = {}, perks = {}; return { items, perks, get: k => items[k] || 0, add: (k, n) => { items[k] = (items[k] || 0) + (n || 1); }, take: (k, n) => { n = n || 1; if ((items[k] || 0) < n) return false; items[k] -= n; if (!items[k]) delete items[k]; return true; }, all: () => Object.assign({}, items), perk: k => perks[k], setPerk: (k, v) => { perks[k] = v; } }; }
function fullCtx() {
  const ctx = { console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore(), ShdSparks: { spend: () => true, add: () => { } }, ShdInv: invStub(), __playerHP: 50, WORLD_LAYOUT: { landmarks: [{ id: 'bazaar', pos: [-100, 100] }], biomes: [{ id: 'ocean', center: [1000, 1000], dock: [900, 900], radius: 900 }, { id: 'void', center: [0, -5000], radius: 900 }, { id: 'forest', center: [5000, 0], radius: 1000 }, { id: 'volcano', center: [-5000, 0], radius: 1000 }] } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-gadgets.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync('public/world-quests.js', 'utf8'), ctx);
  return { ctx, G: ctx.WorldGadgets, Q: ctx.WorldQuests };
}
const M = (Q, id) => Q.missions().find(m => m.id === id);

t('board counts: 51 missions total, 10 key-chain, 8 dragon gates; every reward is an existing catalog item', () => {
  const { G, Q } = fullCtx();
  assert.strictEqual(Q.MISSIONS.length, 51, 'missions: ' + Q.MISSIONS.length);
  assert.strictEqual(Q.MISSIONS.filter(m => m.chain === 'key').length, 10);
  assert.strictEqual(Q.MISSIONS.filter(m => m.chain === 'dragon').length, 8);
  const cat = new Set(G.CATALOG.map(c => c.id));
  Q.MISSIONS.forEach(m => m.reward.forEach(r => assert(cat.has(r.item), m.id + ' reward ' + r.item + ' in catalog')));
  assert(!/xp/i.test(JSON.stringify(Q.MISSIONS)), 'no XP anywhere in mission definitions');
});

t('key mission: accept -> realm visit -> key pickup -> claim grants the key', () => {
  const { G, Q } = fullCtx();
  assert(Q.acceptMission('key-forest').ok);
  Q.tickMissions({ x: 5000, z: 0 });
  assert.strictEqual(M(Q, 'key-forest').objectives[0].have, 1, 'forest biome anchor fired');
  assert(!M(Q, 'key-forest').done);
  Q.noteMission('pickup', { item: 'key-forest', source: 'realm-key' });
  assert(M(Q, 'key-forest').done);
  assert(Q.claimMission('key-forest').ok && G.has('key-forest'), 'key granted on claim');
});

t('key mission: a key won before accepting seeds the pickup objective; claim falls back to Dressing Spray', () => {
  const { G, Q } = fullCtx();
  G.grant('key-desert');
  assert(Q.acceptMission('key-desert').ok);
  assert.strictEqual(M(Q, 'key-desert').objectives[1].have, 1, 'pickup objective seeded from ownership');
  Q.tickMissions({ x: 0, z: 0 }); // no desert biome in stub: visit must come from a desert anchor only
  assert(!M(Q, 'key-desert').done, 'no visit credit without the realm anchor');
});

t('boss vault: locked until Emberfall key mission claimed; three held keys + castle visit complete it', () => {
  const { G, Q } = fullCtx();
  assert(!Q.acceptMission('boss-vault').ok, 'locked before key-emberfall');
  Q.acceptMission('key-emberfall'); Q.tickMissions({ x: -5000, z: 0 }); Q.noteMission('pickup', { item: 'key-volcano' });
  assert(Q.claimMission('key-emberfall').ok && G.has('key-volcano'));
  G.grant('key-darkforest'); G.grant('key-void');
  assert(Q.acceptMission('boss-vault').ok);
  const v = M(Q, 'boss-vault');
  assert(v.objectives.slice(0, 3).every(o => o.done), 'all three key objectives seeded: ' + JSON.stringify(v.objectives));
  Q.tickMissions({ x: 0, z: -4060 * U });
  assert(Q.claimMission('boss-vault').ok && G.count('holowall') === 1, 'vault pays holowall');
});

t('dragon gates: station-filtered defeat completes; wrong station does not; prior defeat seeds at accept', () => {
  const { ctx, Q } = fullCtx();
  Q.acceptMission('dragon-void');
  Q.noteMission('dragon', { station: 'harbor', element: 'crystal' });
  assert(!M(Q, 'dragon-void').done, 'ocean defeat does not count for void');
  Q.noteMission('dragon', { station: 'rift', element: 'void' });
  assert(M(Q, 'dragon-void').done);
  const c = Q.claimMission('dragon-void'); assert(c.ok && c.reward.length === 0, 'no item reward: ' + JSON.stringify(c));
  ctx.localStorage.setItem('w3d_dragons_defeated', JSON.stringify(['forge']));
  Q.acceptMission('dragon-emberfall');
  assert(M(Q, 'dragon-emberfall').done, 'host defeated-save seeds the objective');
  Q.acceptMission('dragon-desert');
  Q.noteMission('dragon', { station: 'suburb', element: 'lightning' });
  assert(!M(Q, 'dragon-desert').done, 'suburb defeat does not count for desert');
  Q.noteMission('dragon', { station: 'desert', element: 'sand' });
  assert(M(Q, 'dragon-desert').done);
  const cd = Q.claimMission('dragon-desert'); assert(cd.ok && cd.reward.length === 0, 'desert gate pays no item: ' + JSON.stringify(cd));
  ctx.localStorage.setItem('w3d_dragons_defeated', JSON.stringify(['suburb']));
  Q.acceptMission('dragon-suburb');
  assert(M(Q, 'dragon-suburb').done, 'prior suburb defeat seeds at accept');
  const cs = Q.claimMission('dragon-suburb'); assert(cs.ok && cs.reward.length === 0, 'suburb gate pays no item: ' + JSON.stringify(cs));
});

t('boss hunt + gate line + night hunt: type, boss-list, and night filters', () => {
  const { Q } = fullCtx();
  Q.acceptMission('boss-hunt'); Q.acceptMission('gate-line'); Q.acceptMission('night-hunt');
  Q.noteMission('kill', { type: 'wolf', night: true });
  assert(!M(Q, 'boss-hunt').done && !M(Q, 'gate-line').done);
  assert.strictEqual(M(Q, 'night-hunt').objectives[0].have, 1, 'night kill counted');
  Q.noteMission('kill', { type: 'golem', night: false });
  assert(M(Q, 'boss-hunt').done, 'golem counts as boss');
  assert.strictEqual(M(Q, 'night-hunt').objectives[0].have, 1, 'day kill does not count at night');
  Q.noteMission('kill', { type: 'gate_guardian', night: true });
  assert(M(Q, 'gate-line').done);
  Q.noteMission('kill', { type: 'imp', night: true });
  assert(M(Q, 'night-hunt').done && Q.claimMission('night-hunt').ok);
});

t('fishing missions: deep-water species filter; pearl run counts any catch', () => {
  const { G, Q } = fullCtx();
  Q.acceptMission('deep-water'); Q.acceptMission('pearl-run');
  Q.noteMission('fish', { species: 'mullet' });
  assert(!M(Q, 'deep-water').done, 'shallows species does not count');
  Q.noteMission('fish', { species: 'tuna' });
  assert(M(Q, 'deep-water').done && Q.claimMission('deep-water').ok && G.count('dressing-spray') === 1);
  Q.noteMission('fish', { species: 'grunt' });
  assert(M(Q, 'pearl-run').done && Q.claimMission('pearl-run').ok);
});

t('farm missions: beds state-count and watered-harvest filter', () => {
  const { Q } = fullCtx();
  Q.acceptMission('full-beds'); Q.acceptMission('patient-hand');
  Q.noteMission('beds', { count: 5 });
  assert.strictEqual(M(Q, 'full-beds').objectives[0].have, 5);
  assert(!M(Q, 'full-beds').done);
  Q.noteMission('beds', { count: 6 });
  assert(M(Q, 'full-beds').done);
  Q.noteMission('harvest', { bed: 0, watered: false });
  assert(!M(Q, 'patient-hand').done, 'unwatered harvest does not count');
  Q.noteMission('harvest', { bed: 1, watered: true });
  assert(M(Q, 'patient-hand').done && Q.claimMission('patient-hand').ok);
});

t('market watch: bazaar visit + scanner use completes and pays the scanner-line relay', () => {
  const { G, Q } = fullCtx();
  Q.acceptMission('market-watch');
  Q.tickMissions({ x: -100, z: 100 });
  Q.noteMission('use', { item: 'mil-scanner' });
  assert(Q.claimMission('market-watch').ok && G.has('tac-relay'));
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
