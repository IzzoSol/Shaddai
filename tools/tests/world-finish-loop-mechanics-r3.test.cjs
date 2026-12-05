'use strict';
/* Finish Loop 3 mechanics/missions proof (2026-11-30): reachability registries
   are derived from their home modules at audit time (world-mobs TYPES,
   world-fishing SPECIES, camp pickups), with named fallback when a home
   module is absent and dead-naming when a home entry is removed/renamed.
   Daily-quest Sparks payout audited and left untouched (Israel ruling item). */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const eq = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg || (JSON.stringify(a) + ' !== ' + JSON.stringify(b)));   // vm-realm arrays fail deepStrictEqual on prototypes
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
const BIOMES = ['grid', 'void', 'desert', 'volcano', 'suburb', 'forest', 'meadow', 'ocean', 'darkforest', 'arctic'].map((id, i) => ({ id, center: [i * 1000, i * 1000], radius: 600, dock: [9000, 9000] }));
const LAYOUT = { biomes: BIOMES, landmarks: [{ id: 'bazaar', pos: [-100, 100] }], realmModels: [{ id: 'hero-castle', x: -12345, z: -6789 }], stations: [{ id: 'rift', dragon: 'void' }, { id: 'desert', dragon: 'tan' }, { id: 'forge', dragon: 'red' }, { id: 'suburb', dragon: 'black' }, { id: 'meadow', dragon: 'green' }, { id: 'harbor', dragon: 'teal' }, { id: 'darkvault', dragon: 'dark' }, { id: 'arctic', dragon: 'blue' }] };
/* Home-registry stubs mirroring the real home modules at audit time:
   world-mobs TYPES keys (23) and CAMP_PICKUPS (8); world-fishing is loaded
   for real below so SPECIES derivation reads the actual home module. */
const MOB_KEYS = ['mummy', 'imp', 'wraith', 'stalker', 'wolf', 'golem', 'spitter', 'scorpion', 'skeleton', 'direwolf', 'lavahound', 'coyote', 'boar', 'bonehound', 'shade', 'shadow_wraith', 'magmagolem', 'gate_guardian', 'mugger', 'cultist', 'crab', 'gull', 'drone'];
const CAMP_KEYS = ['dressing-spray', 'bug', 'alarm-sensor', 'cryostasis', 'emp', 'rope', 'cell-regen', 'holowall'];
function mobsStub() { const TYPES = {}; MOB_KEYS.forEach(k => { TYPES[k] = { name: k }; }); return { TYPES, CAMP_PICKUPS: CAMP_KEYS.slice() }; }
function questsCtx(extra) {
  const fctx = load('public/world-fishing.js', {});
  return load('public/world-quests.js', Object.assign({ WorldGadgets: G, WORLD_LAYOUT: LAYOUT, WorldFishing: fctx.WorldFishing }, extra || {}));
}

t('live derivation: registries read from home modules, reachability ok', () => {
  const Q = questsCtx({ __mobs: mobsStub() }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, true, JSON.stringify(r.dead));
  assert.strictEqual(r.missions, 51); assert.strictEqual(r.objectives, 85);
  assert.strictEqual(r.registries.mobs.live, true); assert.strictEqual(r.registries.mobs.source, 'world-mobs TYPES'); assert.strictEqual(r.registries.mobs.count, 23);
  assert.strictEqual(r.registries.fish.live, true); assert.strictEqual(r.registries.fish.source, 'world-fishing SPECIES'); assert.strictEqual(r.registries.fish.count, 17);
  assert.strictEqual(r.registries.campPickups.live, true); assert.strictEqual(r.registries.campPickups.count, 8);
});

t('registry drift (enemy): removing skeleton names its missions dead', () => {
  const m = mobsStub(); delete m.TYPES.skeleton;
  const Q = questsCtx({ __mobs: m }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, false);
  const named = r.dead.map(d => d.mission).sort();
  eq(named, ['castle-watch', 'dungeon-descent'], JSON.stringify(r.dead));
  assert(r.dead.every(d => /no enemy type skeleton/.test(d.why)), JSON.stringify(r.dead));
});

t('registry drift (enemy): renaming gate_guardian names gate-line, boss-hunt, dungeon-serpent dead', () => {
  const m = mobsStub(); m.TYPES.gateGuardian = m.TYPES.gate_guardian; delete m.TYPES.gate_guardian;
  const Q = questsCtx({ __mobs: m }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, false);
  const named = r.dead.map(d => d.mission).sort();
  eq(named, ['boss-hunt', 'dungeon-serpent', 'gate-line'], JSON.stringify(r.dead));
});

t('registry drift (fish): removing tuna from real SPECIES names deep-water dead', () => {
  const fctx = load('public/world-fishing.js', {});
  const saved = fctx.WorldFishing.SPECIES.tuna; delete fctx.WorldFishing.SPECIES.tuna;
  const Q = load('public/world-quests.js', { WorldGadgets: G, WORLD_LAYOUT: LAYOUT, WorldFishing: fctx.WorldFishing, __mobs: mobsStub() }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, false);
  eq(r.dead.map(d => d.mission), ['deep-water'], JSON.stringify(r.dead));
  assert(/no fish species in tuna,grouper/.test(r.dead[0].why), r.dead[0].why);
  fctx.WorldFishing.SPECIES.tuna = saved;
});

t('registry drift (camp): empty CAMP_PICKUPS names generic pickup objectives dead', () => {
  const m = mobsStub(); m.CAMP_PICKUPS = [];
  const Q = questsCtx({ __mobs: m }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, false);
  const generic = r.dead.filter(d => /no camp pickup source/.test(d.why));
  assert(generic.length >= 4, JSON.stringify(r.dead));
  assert(generic.some(d => d.mission === 'first-signal'), JSON.stringify(generic));
  assert(generic.some(d => d.mission === 'crystal-survey'), JSON.stringify(generic));
});

t('camp derivation: live camp-source pickups only (mob drops excluded), source reads follow', () => {
  const m = mobsStub(); delete m.CAMP_PICKUPS;
  m.pickups = () => [{ item: 'bug', source: 'camp' }, { item: 'holowall', source: 'mob' }, { item: 'bug', source: 'camp' }];
  const Q = questsCtx({ __mobs: m }).WorldQuests;
  const rep = Q.registries();
  assert.strictEqual(rep.campPickups.source, 'world-mobs live camp pickups');
  eq(rep.campPickups.list, ['bug']);
  const alarm = Q.missions().find(x => x.id === 'alarm-test');
  assert(/earn Alarm Sensor on Village Watch/.test(alarm.objectives[0].source), alarm.objectives[0].source);
  assert.strictEqual(Q.reachability().ok, true, 'mission sources still resolve every objective');
});

t('fallback naming: home modules absent -> fallback sources named, audit still passes known missions', () => {
  const Q = load('public/world-quests.js', { WorldGadgets: G, WORLD_LAYOUT: LAYOUT }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.ok, true, JSON.stringify(r.dead));
  assert.strictEqual(r.registries.mobs.live, false); assert(/fallback \(world-mobs not built\)/.test(r.registries.mobs.source));
  assert.strictEqual(r.registries.fish.live, false); assert(/fallback \(world-fishing not loaded\)/.test(r.registries.fish.source));
  assert.strictEqual(r.registries.campPickups.live, false); assert(/fallback/.test(r.registries.campPickups.source));
});

t('present-but-empty TYPES is authoritative, never rescued by fallback', () => {
  const Q = questsCtx({ __mobs: { TYPES: {}, CAMP_PICKUPS: CAMP_KEYS.slice() } }).WorldQuests;
  const r = Q.reachability();
  assert.strictEqual(r.registries.mobs.live, true); assert.strictEqual(r.registries.mobs.count, 0);
  assert.strictEqual(r.ok, false);
  assert(r.dead.some(d => d.mission === 'castle-watch'), JSON.stringify(r.dead));
});

t('no behavior change: mission count, rewards, and daily POOL amounts untouched', () => {
  const Q = questsCtx({ __mobs: mobsStub() }).WorldQuests;
  assert.strictEqual(Q.counts().total, 51);
  eq(Q.POOL.map(q => q.reward), [30, 70, 50, 45, 80, 30, 60, 25]);
  const fsig = Q.missions().find(m => m.id === 'first-signal');
  eq(fsig.reward, [{ item: 'bug', n: 1 }]);
});

t('daily-quest Sparks audit: claim still pays the POOL amount via ShdSparks.add (untouched, ruling item)', () => {
  const calls = [];
  const Q = load('public/world-quests.js', { WorldGadgets: G, WORLD_LAYOUT: LAYOUT, ShdSparks: { add: (n, kind, id) => { calls.push([n, kind, id]); } } }).WorldQuests;
  const today = Q.today(); assert.strictEqual(today.length, 3);
  Q.note(today[0].kind, today[0].need);
  const c = Q.claim(0);
  assert.strictEqual(c.ok, true, c.msg);
  eq(calls, [[today[0].reward, 'quest', today[0].id]]);
  assert.strictEqual(c.msg, '+' + today[0].reward + ' Sparks');
});

console.log('\nworld-finish-loop-mechanics-r3: ' + pass + ' passed, ' + fail + ' failed');
