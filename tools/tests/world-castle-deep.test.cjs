/* world-castle-deep.test.cjs — castle flooded deep + serpent boss + 9-key routes
 * (Israel 2026-11-30: deep water under the castle, a fightable serpent, bigger
 * castle, more dangerous, ~5 people with all keys can clear it).
 * Run: node tools/tests/world-castle-deep.test.cjs
 */
'use strict';
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '../..');
const THREE = require('./_three.cjs');
const U = 7 / 1.8;
let pass = 0;
const queue = [];
const t = (n, f) => { queue.push([n, f]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function gradStub() { return { addColorStop() { } }; }
function ctx2dStub() {
  const base = { fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', fillRect() { }, strokeRect() { }, fillText() { }, beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, stroke() { }, fill() { }, save() { }, restore() { }, translate() { }, rotate() { }, measureText: () => ({ width: 10 }), createLinearGradient: gradStub, createRadialGradient: gradStub, clearRect() { }, arc() { } };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => { }), set: () => true });
}
function mkCtx(store) {
  const ctx = { console, THREE, performance, setTimeout, clearTimeout, Date, addEventListener() { }, removeEventListener() { },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    location: { search: '' },
    document: { createElement: () => ({ width: 0, height: 0, style: {}, id: '', textContent: '', appendChild() { }, setAttribute() { }, addEventListener() { }, querySelectorAll: () => [], getContext: ctx2dStub }), body: { appendChild() { } }, addEventListener() { }, querySelectorAll: () => [] },
    Navi: { toast: m => { ctx.__toasts.push(m); } }, __toasts: [] };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-gadgets.js'), 'utf8'), ctx);
  return ctx;
}

t('9-key coverage: every realm key gates a castle door, no key ungated', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const D = ctx.WorldCastleDeep;
  const gated = new Set();
  D.DOORS.forEach(d => d.keys.forEach(k => gated.add(k)));
  assert.strictEqual(ctx.WorldGadgets.REALM_KEYS.length, 9);
  ctx.WorldGadgets.REALM_KEYS.forEach(k => assert(gated.has(k), k + ' gates a castle door'));
  assert.strictEqual(gated.size, 9, 'exactly the 9 realm keys gate castle doors');
  ['key-desert', 'key-suburb', 'key-meadow', 'key-arctic', 'key-ocean'].forEach(k => {
    const door = D.DOORS.find(d => d.keys.includes(k));
    assert(door && door.gates, k + ' door names what it gates: ' + (door && door.id));
  });
});

t('difficulty law: keyed route passes far fewer guards than the unkeyed route', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const D = ctx.WorldCastleDeep;
  const keyed = D.routeGuardCount(D.ROUTES.keyed);
  const unkeyed = D.routeGuardCount(D.ROUTES.unkeyed);
  assert(unkeyed > keyed * 3, 'unkeyed route guard count ' + unkeyed + ' vs keyed ' + keyed);
  assert.strictEqual(D.ROUTES.keyed.doors.length, 7, 'keyed route uses every door');
  assert.strictEqual(D.ROUTES.unkeyed.doors.length, 0, 'unkeyed route has no shortcuts');
  D.INTERIOR_CAMPS.forEach(c => assert(['skeleton', 'gate_guardian', 'cultist', 'shadow_wraith', 'stalker'].includes(c.kind), 'existing mob type: ' + c.kind));
});

t('serpent core: telegraphs before any damage, lunges at the locked spot, defeat is defeat-once', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const D = ctx.WorldCastleDeep;
  const hits = [], events = [];
  let saved = false;
  const core = D.createSerpentCore({ onHitPlayer: (dmg, kind, info) => hits.push({ dmg, kind, info }), onEvent: e => events.push(e), setDefeated: () => { saved = true; } });
  const P = { pos: { x: 0, y: -35, z: -88 }, alive: true, swimming: true };
  let now = 0;
  for (let i = 0; i < 200 && !hits.length; i++) { now += 0.1; core.step(0.1, P, now); }
  assert(events.includes('telegraph'), 'telegraph fired before damage');
  assert(events.indexOf('telegraph') < events.indexOf('lunge'), 'telegraph precedes lunge');
  assert.strictEqual(hits.length, 1, 'lunge landed exactly once');
  assert.strictEqual(hits[0].dmg, 12, 'dragonfish-tune damage');
  assert.strictEqual(hits[0].kind, 'castle-serpent');
  assert(hits[0].info.knockback && Math.hypot(hits[0].info.knockback.x, hits[0].info.knockback.z) > 0, 'knockback rides the mob channel');
  // fightable: damage intake + defeat-once persistence
  assert(core.damage(200), 'damage accepted');
  assert.strictEqual(core.state().hp, 400);
  assert(core.damage(999), 'killing damage accepted');
  assert.strictEqual(core.state().defeated, true);
  assert(saved, 'defeat persisted through setDefeated');
  assert(!core.damage(10), 'defeated serpent takes no more damage');
  const hitsBefore = hits.length;
  for (let i = 0; i < 100; i++) { now += 0.1; core.step(0.1, P, now); }
  assert.strictEqual(hits.length, hitsBefore, 'defeated serpent never attacks again');
  const tg = core.targets()[0];
  assert.strictEqual(tg.alive, false); assert.strictEqual(tg.boss, true);
  assert.strictEqual(D.SERPENT_TUNE.dropKind, 'gate_guardian', 'drops read an existing mob table row');
});

t('serpent core: melee/bolt hit tests respect facing and range', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const core = ctx.WorldCastleDeep.createSerpentCore({});
  const st = core.state();
  const near = { x: st.x - 4 * U, y: st.y, z: st.z };
  assert(core.hitTest(near, { x: 1, z: 0 }, 5 * U, false), 'melee cone hits in front');
  assert(!core.hitTest(near, { x: -1, z: 0 }, 5 * U, false), 'melee cone misses behind');
  const far = { x: st.x - 30 * U, y: st.y, z: st.z };
  assert(core.hitTest(far, { x: 1, z: 0 }, 32 * U, true, 32 * U), 'bolt line hits at range');
  assert(!core.hitTest(far, { x: 0, z: 1 }, 32 * U, true, 32 * U), 'bolt line misses off-axis');
});

async function mkKeep() {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-layout.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-interiors.js'), 'utf8'), ctx);
  const scene = new THREE.Scene();
  const playerPos = new THREE.Vector3(0, 0, 0);
  const interiors = ctx.buildWorldInteriors({ THREE, scene, camera: new THREE.PerspectiveCamera(), controls: {}, playerPos, layout: ctx.WORLD_LAYOUT });
  interiors.enter('CASTLE');
  await sleep(300);
  const o = interiors.origin();
  assert(o, 'castle room entered');
  const hook = ctx.__groundHooks[ctx.__groundHooks.length - 1];
  const at = (lx, lz) => hook({ x: o.x + lx, z: o.z + lz });
  return { ctx, interiors, scene, o, at };
}

t('flooded deep: maintenance stair descends to water; arena floor under water surface', async () => {
  const r = await mkKeep();
  assert.strictEqual(r.at(28, -23), -16, 'east crypt floor (vault level)');
  assert.strictEqual(r.at(0, -12), -16, 'tunnel floor');
  const mid = r.at(-21, -23);
  assert(mid < -16 && mid > -32, 'maintenance stair descends: ' + mid);
  assert.strictEqual(r.at(-21, -30), -32, 'maintenance stair foot at deep landing level');
  assert.strictEqual(r.at(-21, -40), -44, 'flooded channel floor');
  assert.strictEqual(r.at(-21, -53), null, 'ocean portcullis blocks the channel gate while locked');
  assert.strictEqual(r.at(-37, -53), -44, 'west breach swim stays open (unkeyed way in)');
  assert.strictEqual(r.at(0, -88), -44, 'serpent arena floor');
  assert.strictEqual(r.ctx.__castleDeepWaterAt(r.o.x + 0, r.o.z - 88), -34, 'arena water surface above the floor');
  assert.strictEqual(r.ctx.__castleDeepWaterAt(r.o.x - 21, r.o.z - 40), -34, 'channel water surface');
  assert.strictEqual(r.ctx.__castleDeepWaterAt(r.o.x + 0, r.o.z + 0), null, 'hall is dry');
  assert(r.ctx.__castleDeepGroup, 'deep group exposed for the serpent');
  assert(r.ctx.__castleInteriorOrigin, 'castle origin exposed');
});

t('new key doors: locked serve no ground; keys open the shortcut stairs and the portcullis', async () => {
  const r = await mkKeep();
  const D = r.ctx.__castleSecretDoors;
  assert.strictEqual(D.list().length, 7, 'seven castle secret doors');
  assert.strictEqual(JSON.stringify(D.missing('sand-sluice')), JSON.stringify(['key-desert']));
  assert.strictEqual(JSON.stringify(D.missing('ocean-portcullis')), JSON.stringify(['key-ocean']));
  const questSrc = fs.readFileSync(path.join(root, 'public/world-quests.js'), 'utf8');
  assert(!questSrc.includes('Its castle door is not built yet.'), 'quest text has no stale unbuilt-door claim');
  [['key-desert', 'sand-sluice'], ['key-suburb', 'service-corridor'], ['key-meadow', 'meadow-drain'], ['key-ocean', 'ocean-portcullis'], ['key-arctic', 'arctic-sluice']].forEach(([key, door]) => {
    assert(new RegExp("id: '" + key + "'[^\\n]*It opens the castle " + door + " door\\.").test(questSrc), key + ' quest text names ' + door);
  });
  assert.strictEqual(r.at(-36, 10), null, 'sand sluice stair blocked while locked');
  assert.strictEqual(r.at(36, 10), null, 'service corridor stair blocked while locked');
  assert.strictEqual(r.at(-36.5, -14), null, 'meadow drain blocked while locked');
  assert.strictEqual(r.at(36.5, -14), null, 'arctic sluice blocked while locked');
  ['key-desert', 'key-suburb', 'key-meadow', 'key-arctic', 'key-ocean', 'key-darkforest', 'key-void', 'key-volcano', 'key-forest'].forEach(k => r.ctx.WorldGadgets.grant(k, 1));
  assert.strictEqual(r.at(-36, 25), -16 * (26 - 25) / 34, 'sand sluice stair top serves ground with the Sand Sea Key');
  const sand = r.at(-36, 10);
  assert(sand < 0 && sand > -16, 'sand sluice stair serves ground with the Sand Sea Key: ' + sand);
  assert.strictEqual(r.at(36, 25), -16 * (26 - 25) / 34, 'service corridor stair top serves ground with the Suburbs Key');
  const svc = r.at(36, 10);
  assert(svc < 0 && svc > -16, 'service corridor stair serves ground with the Suburbs Key: ' + svc);
  assert.strictEqual(r.at(28, -42), -16, 'boss-vault annex open with its three keys');
  const bossStair = r.at(34.5, -52);
  assert(bossStair < -16 && bossStair > -32, 'boss-vault deep stair descends: ' + bossStair);
  assert.strictEqual(r.at(-21, -53), -44, 'ocean portcullis open with the Crystal Sea Key');
  for (let i = 0; i < 40; i++) D.refresh();
  assert(D.isOpen('ocean-portcullis') && D.isOpen('sand-sluice'), 'door API reports open');
});

t('interior guard camps: fixed castle floors, existing stats, lock-on targets', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-mobs.js'), 'utf8'), ctx);
  const scene = new THREE.Scene(), P = { x: 30000, z: -20 };
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 999, terrainMeta: { grid_r_m: 1600, water_level_m: -50 },
    getPlayer: () => ({ pos: P, alive: true }), nightFactor: () => 0 });
  mobs.addExtraCamp({ id: 'castle-east-crypt', kind: 'skeleton', x: 30028, z: -20, y: -16, n: 3, spread_m: 7 });
  const camp = mobs.camps().find(c => c.id === 'castle-east-crypt');
  assert(camp, 'interior camp added');
  const mob = mobs._mobs().find(m => m.camp.id === 'castle-east-crypt');
  assert.strictEqual(mob.g.position.y, -16, 'guard stands on the crypt floor, not terrain');
  assert.strictEqual(mob.max, ctx.buildWorldMobs ? mob.max : mob.max);
  assert(mob.max >= 51 && mob.max <= 107, 'skeleton HP from TYPES table (64 base, level-scaled): ' + mob.max);
  mobs.update(0.05);
  const tg = mobs.targets().find(x => x.kind === 'skeleton');
  assert(tg && tg.alive, 'interior guard is a lock-on target');
  assert(tg.y > -16 && tg.y < -16 + 1.9 * 1.05 * 1.2 * U + 0.01, 'target height rides the castle floor (level scaleK): ' + tg.y);
});

t('outer bailey: instanced wall/towers built, gate only at the stair sector', () => {
  global.window = global; global.location = { search: '' };
  global.XMLHttpRequest = class { open(m, u) { this.url = u; } send() { this.responseText = fs.readFileSync(path.join(root, 'public', this.url.replace(/^\//, '')), 'utf8'); this.status = 200; } };
  delete require.cache[require.resolve('../../public/world-layout.js')];
  require('../../public/world-layout.js');
  require('../../public/world-realmprops.js');
  const L = global.WORLD_LAYOUT;
  const castle = L.realmModels.find(m => m.id === 'hero-castle');
  const C = { x: castle.x, z: castle.z };
  const H = (x, z) => (x - C.x) * 0.02 + (z - C.z) * 0.005;
  const loader = { load(url, cb) { const g = new THREE.Group(); const mesh = new THREE.Mesh(new THREE.BoxGeometry(583, 140, 571), new THREE.MeshBasicMaterial()); mesh.position.y = 70; g.add(mesh); cb({ scene: g }); } };
  const scene = new THREE.Scene();
  window.buildWorldRealmProps({ THREE, scene, layout: L, loader, heightAt: H });
  const grounds = scene.getObjectByName('castle-grounds');
  assert(grounds && grounds.userData.bailey, 'bailey built');
  const B = grounds.userData.bailey;
  assert(B.wallBlocks > 100, 'instanced wall blocks: ' + B.wallBlocks);
  assert(B.towers === 12 && B.gateTowers === 2, 'towers + gatehouse towers');
  assert(B.radius_m > grounds.userData.access.protectedR_m, 'bailey ring sits beyond the platform rim');
  const A = window.__castleAccess;
  assert(A.baileyR > A.outerR, 'access API exposes the bailey radius');
  const wall = scene.getObjectByName('castle-bailey-wall');
  assert(wall && wall.isInstancedMesh, 'wall is one instanced mesh');
});

t('deep water + pillars: segmented waves, foam collars, carved/broken pillars animate', async () => {
  const r = await mkKeep();
  const deep = r.scene.getObjectByName('castle-deep');
  assert(deep, 'castle deep group built');
  const water = deep.getObjectByName('castle-deep-water');
  assert(water && water.geometry.attributes.position.count > 1000, 'arena water is segmented');
  assert(water.userData.waveAmp > 0, 'arena water carries a wave amplitude');
  const pillars = [], foams = [], caustics = [], reflections = [];
  deep.traverse(o => {
    if (o.name && o.name.startsWith('castle-deep-pillar-') && o.userData && o.userData.variant) pillars.push(o);
    if (o.name && o.name.startsWith('castle-deep-foam-')) foams.push(o);
    if (o.name && o.name.startsWith('castle-deep-caustics-')) caustics.push(o);
    if (o.name && o.name.startsWith('castle-deep-pillar-reflection-')) reflections.push(o);
  });
  assert.strictEqual(pillars.length, 8, 'eight drowned-hall pillars');
  assert(pillars.some(p => p.userData.variant === 'broken'), 'broken pillar variant present');
  assert(pillars.some(p => p.userData.variant === 'cracked'), 'cracked pillar variant present');
  assert(foams.length >= 16, 'foam collars + wall/channel/breach foam strips: ' + foams.length);
  assert.strictEqual(caustics.length, 3, 'caustic sheets on arena/channel/breach floors');
  assert.strictEqual(reflections.length, 8, 'one animated reflection streak per pillar');
  const sample = [2, 302, 1502, 4502].map(i => water.geometry.attributes.position.array[i]);
  r.interiors.update(0.1, 1.0);
  const mid = [2, 302, 1502, 4502].map(i => water.geometry.attributes.position.array[i]);
  r.interiors.update(0.1, 1.7);
  const after = [2, 302, 1502, 4502].map(i => water.geometry.attributes.position.array[i]);
  assert(sample.some((v, i) => v !== mid[i] || v !== after[i]), 'water vertices move with the cycle clock');
  assert.strictEqual(r.ctx.__castleDeepWaterAt(r.o.x + 0, r.o.z - 88), -34, 'gameplay water height unchanged');
});

t('serpent telegraph reflections: reflected rings track the warning rings', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 30; i++) cd.update(0.1);
  const ref = host.getObjectByName('castle-serpent-ring-reflection');
  const refIn = host.getObjectByName('castle-serpent-ring-in-reflection');
  assert(ref && refIn, 'reflected telegraph rings built');
  assert(ref.visible && refIn.visible, 'reflected rings visible during the telegraph');
  assert(ref.position.y < ctx.WorldCastleDeep.LAYOUT.waterY, 'reflection sits under the surface');
  assert(ref.scale.x > 1, 'reflection reads wider/softer than the surface ring');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.dmg, 12, 'reflection pass leaves damage untouched');
});

t('serpent body pass: one continuous tube + membrane fin undulates, tune untouched', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 90; i++) cd.update(0.1);
  const body = host.getObjectByName('castle-serpent-body');
  assert(body && body.isMesh, 'continuous body mesh built');
  assert.strictEqual(body.geometry.attributes.position.count, 44 * 14, 'one tube: 44 rings x 14 radial');
  assert(body.geometry.index && body.geometry.index.count > 0, 'tube is indexed/continuous');
  assert(body.geometry.attributes.color, 'vertex colours carry belly + markings');
  const fin = host.getObjectByName('castle-serpent-dorsal-fin');
  assert(fin && fin.isMesh, 'dorsal fin membrane built');
  assert(host.getObjectByName('castle-serpent-fin-pectoral-l') && host.getObjectByName('castle-serpent-tail-fin'), 'side fins + tail fan built');
  assert(host.getObjectByName('castle-serpent-jaw'), 'working jaw built');
  const before = body.geometry.attributes.position.array.slice(600, 612);
  for (let i = 0; i < 6; i++) cd.update(0.1);
  const after = body.geometry.attributes.position.array.slice(600, 612);
  assert(before.some((v, i) => v !== after[i]), 'body undulates between frames');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.hp, 600, 'HP stays the PROPOSAL value');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.dmg, 12, 'damage unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.knockback, 6, 'knockback unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.lungeS, 0.55, 'timing unchanged');
});

t('serpent visual pass: head breaks the surface in fight modes, tune untouched', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const D = ctx.WorldCastleDeep, W = D.LAYOUT.waterY;
  // core swim depths (telegraph/circle waterY-0.9U, lunge waterY-0.35U) + head offset 1.2 + lift must clear the waterline
  assert(W - 0.9 * U + 1.2 + D.surfaceLift('telegraph', 1, -1) > W, 'head surfaced in telegraph');
  assert(W - 0.9 * U + 1.2 + D.surfaceLift('circle', 1, -1) > W, 'head surfaced in circle');
  assert(W - 0.35 * U + 1.2 + D.surfaceLift('lunge', 0.2, -1) > W, 'head surfaced in lunge');
  assert(D.surfaceLift('circle', 1, 0) > D.surfaceLift('circle', 1, 25), 'coil lift falls off toward the tail');
  assert.strictEqual(D.telegraphProgress('telegraph', 0), 0);
  assert(D.telegraphProgress('circle', 3.6) >= 0.99, 'telegraph completes into the lunge');
  assert.strictEqual(D.SERPENT_TUNE.hp, 600, 'HP stays the PROPOSAL value');
  assert.strictEqual(D.SERPENT_TUNE.dmg, 12, 'damage unchanged');
  assert.strictEqual(D.SERPENT_TUNE.telegraphS, 2.8, 'timing unchanged');
});

t('serpent finish pass: head reads against the neck, tongue/wake built, neck blends to head, tune untouched', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 90; i++) cd.update(0.1);
  for (let i = 0; i < 300 && cd.state().mode !== 'circle'; i++) cd.update(0.1);
  const head = host.getObjectByName('castle-serpent-head');
  assert(head && head.scale.x > 1.1, 'head scaled up against the neck: ' + (head && head.scale.x));
  assert(host.getObjectByName('castle-serpent-tongue'), 'tongue built');
  assert(host.getObjectByName('castle-serpent-cheek-fin-l') && host.getObjectByName('castle-serpent-cheek-fin-r'), 'cheek fins built');
  const wake = host.getObjectByName('castle-serpent-wake');
  assert(wake, 'waterline wake built');
  const st = cd.state();
  assert(['telegraph', 'circle', 'lunge'].includes(st.mode), 'serpent in a surfaced fight mode: ' + st.mode);
  assert(wake.visible, 'wake visible while surfaced');
  assert(Math.abs(wake.position.x - st.x) < 0.01 && Math.abs(wake.position.z - st.z) < 0.01, 'wake tracks the head');
  const body = host.getObjectByName('castle-serpent-body');
  const pos = body.geometry.attributes.position.array;
  let cx = 0, cy = 0, cz = 0;
  for (let j = 0; j < 14; j++) { cx += pos[j * 3]; cy += pos[j * 3 + 1]; cz += pos[j * 3 + 2]; }
  cx /= 14; cy /= 14; cz /= 14;
  const neckDist = Math.hypot(cx - head.position.x, cy - head.position.y, cz - head.position.z);
  assert(neckDist < 5, 'first body ring meets the head (neck blend): ' + neckDist.toFixed(2));
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.hp, 600, 'HP stays the PROPOSAL value');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.dmg, 12, 'damage unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.knockback, 6, 'knockback unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.telegraphS, 2.8, 'timing unchanged');
});

t('serpent loop 2: tapered ring-stack snout + jaw, brow ridges flow to the nose, tune untouched', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 60; i++) cd.update(0.1);
  const snout = host.getObjectByName('castle-serpent-snout');
  assert(snout && snout.isMesh, 'ring-stack snout built');
  assert(snout.geometry.attributes.position.count > 24, 'snout is a sculpted ring stack, not a box: ' + snout.geometry.attributes.position.count + ' verts');
  const sp = snout.geometry.attributes.position.array;
  let backW = 0, frontW = 0, ridgeTop = -1e9, sideTop = -1e9;
  for (let i = 0; i < sp.length; i += 3) {
    const x = sp[i], y = sp[i + 1], z = sp[i + 2];
    if (z < 1.2) backW = Math.max(backW, Math.abs(x));
    if (z > 4.2) frontW = Math.max(frontW, Math.abs(x));
    if (z > 1.4 && z < 2.0 && Math.abs(x) < 0.2) ridgeTop = Math.max(ridgeTop, y);
    if (z > 1.4 && z < 2.0 && Math.abs(x) > 1.0) sideTop = Math.max(sideTop, y);
  }
  assert(frontW < backW * 0.55, 'muzzle tapers toward the nose: back ' + backW.toFixed(2) + ' front ' + frontW.toFixed(2));
  assert(ridgeTop > sideTop, 'centre nose ridge stands above the muzzle sides: ' + ridgeTop.toFixed(2) + ' vs ' + sideTop.toFixed(2));
  const jawMesh = host.getObjectByName('castle-serpent-jaw-mesh');
  assert(jawMesh && jawMesh.geometry.attributes.position.count > 24, 'jaw is a tapered ring stack, not a box');
  const jp = jawMesh.geometry.attributes.position.array;
  let jawBack = 0, jawFront = 0;
  for (let i = 0; i < jp.length; i += 3) {
    if (jp[i + 2] < 0.4) jawBack = Math.max(jawBack, Math.abs(jp[i]));
    if (jp[i + 2] > 3.4) jawFront = Math.max(jawFront, Math.abs(jp[i]));
  }
  assert(jawFront < jawBack * 0.6, 'jaw tapers to the chin: back ' + jawBack.toFixed(2) + ' front ' + jawFront.toFixed(2));
  assert(host.getObjectByName('castle-serpent-brow-l') && host.getObjectByName('castle-serpent-brow-r'), 'brow ridges built');
  assert(host.getObjectByName('castle-serpent-tongue'), 'tongue still built');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.hp, 600, 'HP stays the PROPOSAL value');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.dmg, 12, 'damage unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.knockback, 6, 'knockback unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.telegraphS, 2.8, 'telegraph timing unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.circleS, 3.6, 'circle timing unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.lungeS, 0.55, 'lunge timing unchanged');
});

t('serpent fit check: dark dragon-fish palette, magenta eyes, teal diamond, HP stays PROPOSAL', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 60; i++) cd.update(0.1);
  const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const snout = host.getObjectByName('castle-serpent-snout');
  assert(snout && lum(snout.material.color) < 0.25, 'head skin reads dark like the dragon-fish reference: ' + lum(snout.material.color).toFixed(3));
  const body = host.getObjectByName('castle-serpent-body');
  const cols = body.geometry.attributes.color.array;
  let sum = 0, diamonds = 0;
  for (let i = 0; i < cols.length; i += 3) {
    sum += 0.2126 * cols[i] + 0.7152 * cols[i + 1] + 0.0722 * cols[i + 2];
    if (cols[i + 1] > 0.8 && cols[i + 2] > 0.65) diamonds++;
  }
  assert(sum / (cols.length / 3) < 0.30, 'body vertex colours stay dark: ' + (sum / (cols.length / 3)).toFixed(3));
  assert(diamonds > 0, 'teal dorsal diamond markings present: ' + diamonds + ' verts');
  const fin = host.getObjectByName('castle-serpent-dorsal-fin');
  const fc = fin.geometry.attributes.color.array;
  let maxRed = 0;
  for (let i = 0; i < fc.length; i += 3) maxRed = Math.max(maxRed, fc[i]);
  assert(maxRed < 0.2, 'dorsal fin is dark teal, not red: maxRed ' + maxRed.toFixed(2));
  let magentaEye = false;
  host.traverse(o => { if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0xff4ad8) magentaEye = true; });
  assert(magentaEye, 'magenta eyes present');
  const diamond = host.getObjectByName('castle-serpent-teal-diamond');
  assert(diamond && diamond.material.color.getHex() === 0x2affd0, 'teal diamond marking present');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.hp, 600, 'HP 600 stays the PROPOSAL value');
});

t('serpent loop 3 night reads: unlit eyes/diamond/wake + body emissive survive aurora-main light, tune untouched', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const host = new THREE.Group();
  ctx.__castleDeepGroup = host;
  const P = { pos: { x: 0, y: -34, z: -88 }, alive: true };
  const cd = ctx.WorldCastleDeep.buildWorldCastleDeep({ THREE, getPlayer: () => P, isCastleInside: () => true, onHitPlayer: () => { } });
  for (let i = 0; i < 300 && cd.state().mode !== 'circle'; i++) cd.update(0.1);
  assert.strictEqual(cd.state().mode, 'circle', 'serpent in the surfaced circle read');
  const diamond = host.getObjectByName('castle-serpent-teal-diamond');
  assert(diamond && diamond.material.isMeshBasicMaterial, 'teal diamond is unlit (reads at night)');
  let magentaBasic = false;
  host.traverse(o => { if (o.isMesh && o.material && o.material.isMeshBasicMaterial && o.material.color && o.material.color.getHex() === 0xff4ad8) magentaBasic = true; });
  assert(magentaBasic, 'magenta eyes are unlit (read at night)');
  const wake = host.getObjectByName('castle-serpent-wake');
  assert(wake && wake.material.isMeshBasicMaterial && wake.visible, 'waterline wake is unlit and visible in the night read');
  const body = host.getObjectByName('castle-serpent-body');
  assert(body && body.material.emissiveIntensity >= 0.55, 'dark body keeps a night emissive floor: ' + (body && body.material.emissiveIntensity));
  const fin = host.getObjectByName('castle-serpent-dorsal-fin');
  assert(fin && fin.material.emissiveIntensity >= 0.6, 'dorsal fin keeps a night emissive floor: ' + (fin && fin.material.emissiveIntensity));
  const head = host.getObjectByName('castle-serpent-head');
  assert(head && head.position.y > ctx.WorldCastleDeep.LAYOUT.waterY, 'head surfaced for the night encounter read');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.hp, 600, 'HP stays the PROPOSAL value');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.dmg, 12, 'damage unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.knockback, 6, 'knockback unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.telegraphS, 2.8, 'telegraph timing unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.circleS, 3.6, 'circle timing unchanged');
  assert.strictEqual(ctx.WorldCastleDeep.SERPENT_TUNE.lungeS, 0.55, 'lunge timing unchanged');
});

t('attacks/movesets 2026-12-03: serpent hit resolution fails closed on non-finite range/damage; valid hits unchanged', () => {
  const ctx = mkCtx({});
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const core = ctx.WorldCastleDeep.createSerpentCore({});
  const st = core.state(); const hp0 = st.hp;
  assert(!core.hitTest({ x: st.x - 500 * U, z: st.z }, { x: 1, z: 0 }, Infinity, false), 'Infinity melee reach falls back to default (no 500 m hit)');
  assert(!core.hitTest({ x: st.x - 500 * U, z: st.z }, { x: 1, z: 0 }, 32 * U, true, Infinity), 'Infinity beam range falls back to default');
  assert(!core.damage(Infinity), 'Infinity damage refused'); assert.strictEqual(core.state().hp, hp0); assert(!core.state().defeated);
  assert(core.hitTest({ x: st.x - 5 * U, z: st.z }, { x: 1, z: 0 }, 5 * U, false), 'valid melee still hits');
  assert(core.damage(12), 'valid damage still lands'); assert.strictEqual(core.state().hp, hp0 - 12, 'valid dmg unchanged');
});

(async () => {
  for (const [n, f] of queue) {
    try { await f(); pass++; console.log('  ok  ' + n); }
    catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; }
  }
  console.log('world-castle-deep: ' + pass + ' passed');
})();
