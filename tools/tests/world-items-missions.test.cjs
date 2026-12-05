'use strict';
/* ITEMS / ENEMIES / MISSIONS proof (owner 2026-11-28): sheet-item effects, shop<->gadget/gear ownership sync,
   mob drops + pickups, freeze/decoy, mission accept->objective->complete->reward, and the 19-enemy combat roster. */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const THREE = require('../ual/node_modules/three/build/three.cjs');
let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const U = 7 / 1.8;

function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function invStub() { const items = {}, perks = {}; return { items, perks, get: k => items[k] || 0, add: (k, n) => { items[k] = (items[k] || 0) + (n || 1); }, take: (k, n) => { n = n || 1; if ((items[k] || 0) < n) return false; items[k] -= n; if (!items[k]) delete items[k]; return true; }, all: () => Object.assign({}, items), perk: k => perks[k], setPerk: (k, v) => { perks[k] = v; } }; }

// ---------- gadgets ----------
function gadgetCtx() {
  const ctx = { console, Date, localStorage: memStore(), ShdSparks: { spend: () => true }, ShdInv: invStub(), __playerHP: 50 };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-gadgets.js', 'utf8'), ctx);
  return ctx;
}
t('sheet items: reward-only gear cannot be bought, grants mirror into inventory, revoke removes both', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  assert(!G.buy('tac-computer').ok, 'no invented price');
  assert(G.grant('tac-computer').ok && G.has('tac-computer') && ctx.ShdInv.get('tac-computer') === 1);
  assert(!G.grant('tac-computer').ok, 'no duplicate permanent');
  assert(G.revoke('tac-computer').ok && !G.has('tac-computer') && ctx.ShdInv.get('tac-computer') === 0);
});
t('ownership sync: inventory-owned gadget becomes functional; gadget-owned mirrors back to inventory', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  ctx.ShdInv.add('radar', 1); const r = G.syncFromInventory();
  assert(r.ok && G.has('radar'), 'shop purchase syncs into gadget ownership');
  G.grant('emp', 2); assert.strictEqual(ctx.ShdInv.get('emp'), 2, 'grant mirrors to inventory');
  G.useEmp({ x: 0, z: 0 }); assert.strictEqual(G.count('emp'), 1); assert.strictEqual(ctx.ShdInv.get('emp'), 1, 'use consumes both stores');
});
t('heal items: dressing spray is instant, regenerator ticks HP up', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  G.grant('dressing-spray', 1); G.grant('cell-regen', 1);
  const r = G.use('dressing-spray'); assert(r.ok && ctx.__playerHP === 62, 'hp ' + ctx.__playerHP);
  assert(G.use('cell-regen').ok); G.tick(2); assert(ctx.__playerHP > 62, 'regen ticked: ' + ctx.__playerHP);
});
t('scans + comms: military scanner reads enemy condition; comms extend radar range', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  G.grant('mil-scanner'); G.grant('long-comms'); G.grant('tac-relay');
  assert.strictEqual(G.radarRange(), 120 + 60 + 60 + 40);
  const r = G.use('mil-scanner', { pos: { x: 0, z: 0 }, blips: [{ x: 10 * U, z: 0, kind: 'enemy', type: 'wolf', hp: 20, max: 34 }] });
  assert(r.ok && r.near.type === 'wolf' && r.near.distM === 10, JSON.stringify(r.near));
  const med = G.use('med-scanner', { pos: { x: 0, z: 0 }, blips: [] }); assert(!med.ok, 'med scanner not owned yet');
  G.grant('med-scanner'); const med2 = G.use('med-scanner', { pos: { x: 0, z: 0 }, blips: [{ x: 5 * U, z: 0, kind: 'enemy', type: 'imp', hp: 9, max: 26 }] });
  assert(med2.ok && /HP 50\/100/.test(med2.msg), med2.msg);
});
t('movement + defense: fall gear caps descent, magboots cut knockback, holowall soaks', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  assert(!G.fallStep(-12, 0.1, { airborne: true }).slowed);
  G.grant('zero-g-pack'); const f = G.fallStep(-12, 0.5, { airborne: true }); assert(f.slowed && f.vy >= -3.5 - 1e-9, 'vy ' + f.vy);
  assert.strictEqual(G.knockbackScale(), 1); G.grant('magboots'); assert.strictEqual(G.knockbackScale(), 0.35);
  G.grant('holowall', 1); assert(G.use('holowall').ok); assert.strictEqual(G.absorb(25), 0); assert.strictEqual(G.absorb(25), 10, '40 hp wall: 25 soaked, then 15 soaked + 10 through');
});
t('field gear: bug/alarm plant, alarm triggers, holoprojector sets decoy, cryo freezes, rope pulls, mech zaps', () => {
  const ctx = gadgetCtx(), G = ctx.WorldGadgets;
  const calls = { decoy: 0, freeze: 0, pull: 0, zap: 0 };
  ctx.__mobs = { setDecoy: () => { calls.decoy++; }, freezeNearest: () => { calls.freeze++; return true; }, pullPickups: () => { calls.pull++; return 2; }, boltHit: () => { calls.zap++; return 1; }, blips: () => [{ x: 20 * U, z: 0, kind: 'enemy', type: 'wolf', hp: 30, max: 34 }] };
  G.grant('bug', 1); G.grant('alarm-sensor', 1); G.grant('holoprojector'); G.grant('cryostasis', 1); G.grant('rope', 1); G.grant('mechandroid');
  assert(G.use('bug', { pos: { x: 0, z: 0 } }).ok && G.state().bugs === 1);
  assert(G.use('alarm-sensor', { pos: { x: 0, z: 0 } }).ok); G.tick(0.1, { pos: { x: 0, z: 0 } });
  assert(G.use('holoprojector', { pos: { x: 0, z: 0 } }).ok && calls.decoy === 1);
  assert(G.use('cryostasis', { pos: { x: 0, z: 0 } }).ok && calls.freeze === 1 && G.count('cryostasis') === 0);
  assert(G.use('rope', { pos: { x: 0, z: 0 } }).pulled === 2);
  assert(G.use('mechandroid', { pos: { x: 0, z: 0 } }).ok); G.tick(0.1, { pos: { x: 0, z: 0 } }); assert(calls.zap >= 1, 'mech zapped');
});

// ---------- gear + shops sync ----------
t('gear sync: grant/revoke mirror inventory; shop buy grants functional ownership, sell revokes it', () => {
  const ctx = { console, Date, localStorage: memStore(), ShdInv: invStub(), ShdSparks: { spend: () => true, get: () => 0 } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-gear.js', 'utf8'), ctx);
  const Gear = ctx.WorldGear;
  assert(Gear.grant('buckler').ok && ctx.ShdInv.get('buckler') === 1);
  assert.strictEqual(Gear.absorb(100), 85, 'buckler reduces');
  assert(Gear.revoke('buckler').ok && ctx.ShdInv.get('buckler') === 0 && Gear.absorb(100) === 100);
  // shops against the real gear module
  global.WorldGear = Gear; global.WorldGadgets = undefined;
  delete require.cache[require.resolve('../../public/world-shops.js')];
  const S = require('../../public/world-shops.js');
  const w = { sparks: 9999, items: {}, perks: {} };
  const inv = { get: k => w.items[k] || 0, add: (k, n) => { w.items[k] = (w.items[k] || 0) + n; }, take: (k, n) => { n = n || 1; if ((w.items[k] || 0) < n) return false; w.items[k] -= n; if (!w.items[k]) delete w.items[k]; return true; }, all: () => Object.assign({}, w.items), perk: k => w.perks[k], setPerk: (k, v) => { w.perks[k] = v; } };
  // gear module reads its own ctx ShdInv; point it at the shop inventory for the sync assertion
  ctx.ShdInv = inv;
  let shop = null, item = null;
  for (let i = 0; i < 40 && !item; i++) { shop = S.create({ key: 'sync' + i, type: 'forge', seed: 'sync' + i, day: '2026-11-28', storage: memStore(), spend: n => { if (w.sparks < n) return false; w.sparks -= n; return true; }, add: n => { w.sparks += n; }, balance: () => w.sparks, inv }); item = shop.stock().find(x => x.id === 'buckler'); }
  assert(item, 'buckler stocked in some forge seed');
  assert(shop.buy('buckler').ok); assert(Gear.owned().some(x => x.id === 'buckler'), 'shop buy synced into gear ownership');
  assert(shop.sell('buckler').ok); assert(!Gear.owned().some(x => x.id === 'buckler'), 'shop sell revoked gear ownership');
  global.WorldGear = undefined;
});

// ---------- mobs: drops, pickups, freeze, decoy ----------
function mobCtx() {
  const canvasStub = { getContext: () => ({ fillStyle: '', fillRect() { }, save() { }, restore() { }, translate() { }, rotate() { } }), width: 0, height: 0 };
  const granted = [];
  const ctx = { console, THREE, performance, document: { createElement: () => Object.assign({}, canvasStub) }, WorldGadgets: { grant: (id) => { granted.push(id); return { ok: true, msg: id }; } } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-mobs.js', 'utf8'), ctx);
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0 });
  ['hit', 'kill', 'aggro', 'pickup', 'freeze'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, granted, list };
}
const tickM = (r, sec) => { for (let i = 0; i < sec / 0.05; i++) r.mobs.update(0.05); };
t('enemies engage and drop pickups: kill spawns a drop, walking over it grants the item', () => {
  const r = mobCtx();
  const imp = r.list().find(g => g.userData.kind === 'imp');
  r.P.x = imp.position.x - 2 * U; r.P.z = imp.position.z; r.mobs.update(0.05);
  const before = r.mobs.pickups().length;
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 999);
  const kill = r.events.find(e => e.e === 'kill'); assert(kill && kill.drop === 'emp', JSON.stringify(kill));
  assert(r.mobs.pickups().length === before + 1, 'drop spawned');
  const drop = r.mobs.pickups().find(p => p.source === 'mob'); r.P.x = drop.x; r.P.z = drop.z;
  tickM(r, 1);
  assert(r.events.some(e => e.e === 'pickup' && e.item === 'emp'), 'pickup collected');
  assert(r.granted.indexOf('emp') >= 0, 'item granted: ' + r.granted.join(','));
  assert(r.mobs.stats().pickups >= 1);
});
t('cryo freeze holds a mob still; holoprojector decoy pulls it off the player', () => {
  const r = mobCtx();
  const wolf = r.list().find(g => g.userData.kind === 'wolf');
  r.P.x = wolf.position.x + 3 * U; r.P.z = wolf.position.z; r.mobs.update(0.05);
  assert(r.mobs.freezeNearest(r.P, 30, 5));
  assert(r.events.some(e => e.e === 'freeze' && e.type === 'wolf'), 'froze the wolf: ' + JSON.stringify(r.events.filter(e => e.e === 'freeze')));
  const x0 = wolf.position.x; tickM(r, 1.5);
  assert(Math.abs(wolf.position.x - x0) < 1e-6, 'frozen mob did not move');
  assert.strictEqual(r.hits.length, 0, 'frozen mob did not hit');
  const r2 = mobCtx();
  const wolf2 = r2.list().find(g => g.userData.kind === 'wolf');
  r2.P.x = wolf2.position.x + 30 * U; r2.P.z = wolf2.position.z;
  r2.mobs.setDecoy({ x: wolf2.position.x - 10 * U, z: wolf2.position.z }, 10);
  const wx = wolf2.position.x; tickM(r2, 1);
  assert(wolf2.position.x < wx, 'mob moved toward the decoy, away from the player');
});
t('camp pickups exist for agents to grab in the world', () => {
  const r = mobCtx();
  assert(r.mobs.pickups().length >= 16, 'camp pickups: ' + r.mobs.pickups().length);
  assert(r.mobs.pickups().some(p => p.source === 'camp'));
});

// ---------- missions ----------
function questCtx() {
  const granted = [];
  const ctx = { console, Date, setInterval, clearInterval, localStorage: memStore(), ShdSparks: { add: () => { } }, WorldGadgets: { grant: (id, n) => { granted.push(id); return { ok: true, msg: id + ' ready' }; } }, WORLD_LAYOUT: { landmarks: [{ id: 'bazaar', pos: [-100, 100] }], biomes: [{ id: 'ocean', center: [1000, 1000], dock: [900, 900] }, { id: 'void', center: [0, -5000] }] } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-quests.js', 'utf8'), ctx);
  return { ctx, Q: ctx.WorldQuests, granted };
}
t('missions: main chain runs accept -> objective -> complete -> item reward, locked in order', () => {
  const { Q, granted } = questCtx();
  assert(!Q.acceptMission('bazaar-drop').ok, 'locked until first-signal');
  assert(Q.acceptMission('first-signal').ok);
  Q.noteMission('kill', { type: 'wolf' }); Q.noteMission('pickup', { item: 'emp' });
  const st = Q.missions().find(m => m.id === 'first-signal'); assert(st.done, JSON.stringify(st));
  assert(Q.claimMission('first-signal').ok && granted.indexOf('bug') >= 0, 'bug rewarded');
  assert(Q.acceptMission('bazaar-drop').ok);
  Q.noteMission('use', { item: 'bug' }); Q.tickMissions({ x: -100, z: 100 });
  assert(Q.missions().find(m => m.id === 'bazaar-drop').done);
  assert(Q.claimMission('bazaar-drop').ok && granted.indexOf('dressing-spray') >= 0);
});
t('missions: reef/castle/void legs complete through visit + combat objectives', () => {
  const { Q, granted } = questCtx();
  Q.acceptMission('first-signal'); Q.noteMission('kill', {}); Q.noteMission('pickup', {}); Q.claimMission('first-signal');
  Q.acceptMission('bazaar-drop'); Q.noteMission('use', { item: 'bug' }); Q.tickMissions({ x: -100, z: 100 }); Q.claimMission('bazaar-drop');
  Q.acceptMission('reef-survey'); Q.tickMissions({ x: 900, z: 900 }); Q.noteMission('kill', {}); Q.noteMission('kill', {});
  assert(Q.claimMission('reef-survey').ok && granted.indexOf('med-scanner') >= 0);
  Q.acceptMission('castle-watch'); Q.tickMissions({ x: 0, z: -4060 * U }); Q.noteMission('kill', { type: 'skeleton' }); Q.noteMission('kill', { type: 'wolf' });
  assert(!Q.missions().find(m => m.id === 'castle-watch').done, 'wolf does not count for skeleton objective');
  Q.noteMission('kill', { type: 'skeleton' }); assert(Q.claimMission('castle-watch').ok && granted.indexOf('holowall') >= 0);
  Q.acceptMission('void-signal'); Q.tickMissions({ x: 0, z: -5000 }); Q.noteMission('use', { item: 'holowall' }); Q.noteMission('kill', {}); Q.noteMission('kill', {}); Q.noteMission('kill', {});
  assert(Q.claimMission('void-signal').ok && granted.indexOf('translator') >= 0 && granted.indexOf('mechandroid') >= 0);
});
t('side missions: scout, alarm, fish, race objectives complete and pay item rewards', () => {
  const { Q, granted } = questCtx();
  Q.acceptMission('scout-camp'); Q.noteMission('use', { item: 'binoculars' }); Q.noteMission('kill', {});
  assert(Q.claimMission('scout-camp').ok && granted.indexOf('mil-scanner') >= 0);
  Q.acceptMission('alarm-test'); Q.noteMission('use', { item: 'alarm-sensor' }); Q.noteMission('use', { item: 'alarm-sensor', triggered: true });
  assert(Q.claimMission('alarm-test').ok && granted.indexOf('emp') >= 0);
  Q.acceptMission('reef-catch'); Q.tickMissions({ x: 900, z: 900 }); Q.noteMission('fish', { species: 'salmon' });
  assert(Q.claimMission('reef-catch').ok);
  Q.acceptMission('race-run'); Q.noteMission('race', { type: 'finish' });
  assert(Q.claimMission('race-run').ok && granted.indexOf('rope') >= 0);
  assert(/Race Run|Reef Catch|Alarm Test|Scout/.test(Q.currentObjective()) === false, 'no stale objective after claims');
});

// ---------- live producers + claim safety (2026-11-28 fixes) ----------
function fullCtx() {
  const ctx = { console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore(), ShdSparks: { spend: () => true, add: () => { } }, ShdInv: invStub(), __playerHP: 50, WORLD_LAYOUT: { landmarks: [{ id: 'bazaar', pos: [-100, 100] }], biomes: [{ id: 'ocean', center: [1000, 1000], dock: [900, 900] }, { id: 'void', center: [0, -5000] }] } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/world-gadgets.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync('public/world-quests.js', 'utf8'), ctx);
  return { ctx, G: ctx.WorldGadgets, Q: ctx.WorldQuests };
}
t('live producers: binocular zoom-up advances Scout a Camp and the scanner chain reaches Tac Com Relay', () => {
  const { G, Q } = fullCtx();
  G.grant('binoculars'); Q.acceptMission('scout-camp');
  assert(G.use('binoculars').ok);
  assert.strictEqual(Q.missions().find(m => m.id === 'scout-camp').objectives[0].have, 1, 'quickbar toggle notes the use');
  Q.noteMission('kill', {});
  assert(Q.claimMission('scout-camp').ok && G.has('mil-scanner') && G.has('tac-computer'), 'scout pays scanner + tac computer');
  Q.acceptMission('scanner-sweep');
  assert(G.use('mil-scanner', { pos: { x: 0, z: 0 }, blips: [] }).ok);
  assert(Q.claimMission('scanner-sweep').ok && G.has('tac-relay'), 'sweep pays tac relay');
  const z = fullCtx(); z.G.grant('binoculars'); z.Q.acceptMission('scout-camp');
  z.G.setZoom(true);
  assert.strictEqual(z.Q.missions().find(m => m.id === 'scout-camp').objectives[0].have, 1, 'Quote-key setZoom notes the use');
});
t('nine permanents each have a mission source; a claim at max stack keeps the mission', () => {
  const { G, Q } = fullCtx();
  ['tac-computer', 'psi-helmet', 'zero-g-pack', 'long-comms', 'holoprojector', 'geiger', 'rappel-belt', 'gravbelt', 'magboots'].forEach(id => {
    assert(Q.MISSIONS.some(m => m.reward.some(r => r.item === id)), id + ' has a mission source');
    assert(!G.buy(id).ok, id + ' stays reward-only');
  });
  G.grant('dressing-spray', 5);
  Q.acceptMission('reef-catch'); Q.tickMissions({ x: 900, z: 900 }); Q.noteMission('fish', { species: 'salmon' });
  const c1 = Q.claimMission('reef-catch');
  assert(!c1.ok && !Q.missions().find(m => m.id === 'reef-catch').claimed, 'failed grant does not consume the claim: ' + c1.msg);
  G.use('dressing-spray');
  assert(Q.claimMission('reef-catch').ok && G.count('dressing-spray') === 5, 'retry after freeing space pays out');
});

// ---------- 19-enemy combat roster ----------
t('combat roster: 19 enemy types spawn, aggro, attack, die with loot', () => {
  const ctx = { console, Image: function () { this.complete = false; this.naturalWidth = 0; } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('public/combat.js', 'utf8'), ctx);
  const C = ctx.Combat;
  assert.strictEqual(Object.keys(C.TYPES).length, 19, '19 types: ' + Object.keys(C.TYPES).join(','));
  // castle wards (2026-11-28 pass2): first-class types with MOTION profiles, spawned by
  // dark-realm.js castle events (not region pools); non-boss in every roster, so the
  // boss-hunt type list still matches the world-mobs BOSS set exactly.
  ['tower_knight', 'basement_guard'].forEach(k => {
    assert(C.TYPES[k] && C.MOTION[k] && !C.TYPES[k].boss, k + ' defined with motion, not boss-flagged');
    const w = C.makeEnemy(k, 10, 10); w.atkCd = 0;
    assert(C.update([w], { col: 10.5, row: 10 }, 0.05, () => true) > 0, k + ' attacks');
    w.hp = 1; const wr = C.playerAttack([w], { col: 10.5, row: 10 }, 5);
    assert(wr.dead.length === 1 && wr.dead[0].loot && wr.dead[0].loot.money > 0, k + ' dies with loot');
  });
  const walk = () => true;
  ['meadow', 'forest', 'beach', 'desert', 'volcano', 'city', 'agentcity'].forEach(r => { assert(C.spawnFor(r, true, walk, 52, 52).length > 0, r + ' spawns'); });
  for (let z = 1; z <= 5; z++) assert(C.spawnDarkZone(z, walk, 52, 52).length > 0, 'dark zone ' + z);
  const foes = C.spawnFor('forest', true, walk, 52, 52);
  const e = foes[0]; e.col = 10; e.row = 10; e.atkCd = 0;
  const player = { col: 10.5, row: 10 };
  const dmg = C.update(foes, player, 0.05, walk);
  assert(dmg > 0, 'enemy in range attacks for ' + dmg);
  e.hp = 1; const res = C.playerAttack(foes, player, 5);
  assert(res.dead.length >= 1 && res.dead[0].loot && res.dead[0].loot.money > 0, 'kill drops loot');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
