/* world-void-dungeon.test.cjs — Void Castle dungeon finish (Israel 2026-11-30:
 * "finish the castle build and dungeon for that too").
 * Run: node tools/tests/world-void-dungeon.test.cjs
 */
'use strict';
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '../..');
const THREE = require('./_three.cjs');
let pass = 0; const queue = [];
const t = (n, f) => { queue.push([n, f]); };

function mkCtx() {
  const ctx = { console, THREE, performance, setTimeout, clearTimeout, Date, addEventListener() { }, removeEventListener() { },
    location: { search: '' }, document: { createElement: () => ({ style: {}, appendChild() { }, setAttribute() { }, addEventListener() { } }), body: { appendChild() { } }, addEventListener() { } } };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-void-dungeon.js'), 'utf8'), ctx);
  return ctx;
}

t('layout: 7 rooms, every door connects two real rooms, keys are real realm keys', () => {
  const D = mkCtx().WorldVoidDungeon;
  const ids = new Set(D.ROOMS.map(r => r.id));
  assert.strictEqual(D.ROOMS.length, 7);
  const KEYS = ['key-void', 'key-desert', 'key-volcano', 'key-forest', 'key-suburb', 'key-meadow', 'key-ocean', 'key-darkforest', 'key-arctic'];
  D.DOORS.forEach(d => {
    assert(ids.has(d.from) && ids.has(d.to), d.id + ' connects real rooms');
    d.keys.forEach(k => assert(KEYS.includes(k), d.id + ' gates on a real key: ' + k));
    assert(d.gates && d.gates.length > 8, d.id + ' names what it gates');
  });
});

t('routes: unkeyed run reaches the Deep Gate the long way; keyed run is shorter on guards', () => {
  const D = mkCtx().WorldVoidDungeon;
  assert(D.reachable([]).includes('deep-gate'), 'unkeyed route reaches the Deep Gate');
  assert(!D.reachable([]).includes('vault'), 'vault stays key-locked without keys');
  assert(D.reachable(['key-void']).includes('vault'), 'Deep Void Key opens the vault');
  const keyed = D.routeGuardCount(D.ROUTES.keyed), unkeyed = D.routeGuardCount(D.ROUTES.unkeyed);
  assert(unkeyed > keyed, 'unkeyed guard count ' + unkeyed + ' > keyed ' + keyed);
  D.ROUTES.keyed.rooms.forEach(r => assert(D.reachable(['key-void', 'key-darkforest']).includes(r), 'keyed room reachable: ' + r));
});

t('camps: existing mob types only, every camp sits in a real room', () => {
  const D = mkCtx().WorldVoidDungeon;
  const ids = new Set(D.ROOMS.map(r => r.id));
  D.CAMPS.forEach(c => {
    assert(['skeleton', 'gate_guardian', 'cultist', 'shadow_wraith', 'stalker'].includes(c.kind), 'existing mob type: ' + c.kind);
    assert(ids.has(c.room), c.id + ' in a real room');
    assert(c.n >= 1 && c.n <= 3, c.id + ' camp size sane');
  });
});

t('deep gate target: lands on the Darkrealm deep landing', () => {
  const D = mkCtx().WorldVoidDungeon;
  const t = D.deepGateTarget({ x: 1000, z: -2000 });
  assert.strictEqual(t.x, 1006); assert.strictEqual(t.z, -2052); assert.strictEqual(t.y, -32);
});

t('build: dungeon builds under the castle anchor with doors, camps, gate; keyed doors open with keys', () => {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
  let gateFired = 0;
  const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: k => k === 'key-void',
    getPlayer: () => ({ pos: { x: 0, y: 100 - 14 * (7 / 1.8), z: -29.4 * (7 / 1.8) } }), onDeepGate: () => { gateFired++; } });
  const st = vd.state();
  assert.strictEqual(st.rooms, 7); assert.strictEqual(st.camps, 8);
  assert(vd.colliders.length > 20, 'walls collide: ' + vd.colliders.length);
  assert(vd.walkableTops.length >= 7, 'room floors walkable');
  assert(scene.getObjectByName('void-deep-gate'), 'Deep Gate ring built');
  assert(scene.getObjectByName('void-dungeon-throne'), 'keep hall throne built');
  vd.update(0.1);
  const vaultDoor = scene.getObjectByName('void-dungeon-door-vault-door');
  const gateDoor = scene.getObjectByName('void-dungeon-door-vault-gate');
  assert.strictEqual(vaultDoor.visible, false, 'vault door opens with the Deep Void Key');
  assert.strictEqual(gateDoor.visible, true, 'vault-gate stays shut without the Darkforest Key');
  assert.strictEqual(gateFired, 1, 'standing at the Deep Gate fires the host seam once');
  vd.update(0.1);
  assert.strictEqual(gateFired, 1, 'cooldown stops repeat firing');
});

t('finish pass: stair connects plinth top to entry floor; dressing, door gems, gate geometry, light emitters built', () => {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
  const U = 7 / 1.8;
  const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: () => false, getPlayer: () => null, onDeepGate: () => {} });
  const stairTops = vd.walkableTops.filter(x => x.kind === 'void-dungeon:stair').map(x => x.top);
  assert.strictEqual(stairTops.length, 14, 'fourteen stair tops');
  assert(Math.abs(Math.max(...stairTops) - 100) < 0.01, 'stair top reaches the plinth top: ' + Math.max(...stairTops));
  assert(Math.abs(Math.min(...stairTops) - (100 - 13 * U)) < 0.01, 'stair foot lands one step above the entry floor: ' + Math.min(...stairTops));
  const st = vd.state();
  assert.strictEqual(st.dressing.doorFrames, 9, 'every doorway framed');
  assert(st.dressing.bays >= 24, 'wall bay rhythm across rooms: ' + st.dressing.bays);
  assert.strictEqual(st.dressing.braziers, 14, 'two braziers per room');
  assert.strictEqual(st.dressing.vaultOrbs, 4, 'vault orb plinths');
  assert.strictEqual(st.dressing.sarcophagi, 3, 'crypt sarcophagi');
  assert.strictEqual(st.dressing.gatePetals, 6, 'seed petals on the Deep Gate');
  assert.strictEqual(st.dressing.lightEmitters, 3, 'every dungeon light has a visible emitter');
  assert.strictEqual(st.dressing.entryGate, true, 'entry gate frame on the plinth face');
  assert.strictEqual(st.dressing.drainWater, true, 'drain water sheet');
  assert(scene.getObjectByName('void-dungeon-entry-gate'), 'entry gate gem built');
  assert(scene.getObjectByName('void-dungeon-entry-gate-r'), 'paired right gate gem built (K7 orb match)');
  assert(scene.getObjectByName('void-dungeon-throne'), 'throne mesh built for framing proof');
  assert(scene.getObjectByName('void-deep-gate-outer') && scene.getObjectByName('void-deep-gate-inner'), 'gate rings built');
  assert(scene.getObjectByName('void-deep-gate-petals'), 'gate petals built');
  assert(scene.getObjectByName('void-dungeon-drain-water'), 'drain water built');
  const drain = scene.getObjectByName('void-dungeon-drain-water');
  assert(drain.geometry.attributes.position.count > 100, 'drain water is segmented for waves');
  assert(scene.getObjectByName('void-dungeon-drain-caustics'), 'drain caustic sheet built');
  assert(scene.getObjectByName('void-dungeon-drain-foam-0') && scene.getObjectByName('void-dungeon-drain-foam-1'), 'drain foam edges built');
  const drainY = drain.position.y, drainZ = drain.geometry.attributes.position.array[2];
  vd.update(0.4);
  assert.strictEqual(drain.position.y, drainY, 'drain mean height fixed while waves move');
  assert(drain.geometry.attributes.position.array[2] !== drainZ, 'drain vertices wave with the clock');
  ['vault-door', 'west-sluice', 'east-sluice', 'vault-gate'].forEach(id => assert(st.dressing['doorgem-' + id], 'keyed door gem: ' + id));
  let dressingMeshes = 0, meshCount = 0;
  scene.traverse(o => {
    if (o.isMesh) meshCount++;
    if (o.name && o.name.startsWith('void-dungeon-dressing-')) dressingMeshes++;
  });
  assert(dressingMeshes >= 4 && dressingMeshes <= 16, 'dressing merged per material, not per piece: ' + dressingMeshes);
  assert(meshCount <= 150, 'dungeon mesh count inside the mobile draw-call cap: ' + meshCount);
  const gateDoor = scene.getObjectByName('void-dungeon-door-vault-gate');
  assert.strictEqual(gateDoor.visible, true, 'keyed slab group starts shut');
  vd.setDoorOpen('vault-gate', true);
  assert.strictEqual(gateDoor.visible, false, 'slab group hides when opened');
  vd.update(0.1); vd.update(0.1);
  assert.strictEqual(st.rooms, 7, 'layout untouched by the finish pass');
  assert.strictEqual(vd.camps.length, 8, 'camps untouched by the finish pass');
});

t('loop 2 perf pass: walls/floors merged per material, headroom bought, colliders + tops unchanged', () => {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
  const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: () => false, getPlayer: () => null, onDeepGate: () => {} });
  let meshCount = 0, tris = 0;
  scene.traverse(o => {
    if (o.isMesh) { meshCount++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; }
  });
  assert(meshCount <= 90, 'dungeon meshes well inside the 150 mobile cap (was 146): ' + meshCount);
  assert.strictEqual(vd.colliders.length, 56, 'colliders after the Loop 3 route fixes (stair mouth + sluice/drain-gate walls, measured): ' + vd.colliders.length);
  assert.strictEqual(vd.walkableTops.length, 77, 'walkable tops after the Loop 3 route fixes (measured): ' + vd.walkableTops.length);
  assert(scene.getObjectByName('void-dungeon-throne'), 'throne stays a named mesh');
  const petals = scene.getObjectByName('void-deep-gate-petals');
  assert(petals && petals.children.length === 1, 'six gate petals merged into one mesh');
  assert.strictEqual(vd.state().dressing.gatePetals, 6, 'petal count still six');
  const stairTops = vd.walkableTops.filter(x => x.kind === 'void-dungeon:stair');
  assert.strictEqual(stairTops.length, 14, 'stair tops survive the merge');
  assert(Math.abs(Math.max(...stairTops.map(x => x.top)) - 100) < 0.01, 'stair still connects to the plinth top');
  assert(scene.getObjectByName('void-dungeon-dressing-stone') && scene.getObjectByName('void-dungeon-dressing-trim'), 'walls/floors ride the per-material batches');
  assert(tris > 25000, 'merged geometry still carries the detail: ' + Math.round(tris) + ' tris');
});

t('loop 3 route journey: stair -> rooms -> keyed doors -> Deep Gate -> flooded deep -> serpent, walked on real colliders', () => {
  const ctx = mkCtx();
  vm.runInContext(fs.readFileSync(path.join(root, 'public/world-castle-deep.js'), 'utf8'), ctx);
  const D = ctx.WorldVoidDungeon, CD = ctx.WorldCastleDeep, U = 7 / 1.8;
  /* every door sits on the shared boundary of both rooms it connects */
  const byId = {}; D.ROOMS.forEach(r => { byId[r.id] = r; });
  const onBoundary = (d, r) => {
    const onU = (Math.abs(d.u - r.u0) < 0.01 || Math.abs(d.u - r.u1) < 0.01) && d.v >= r.v0 - 0.01 && d.v <= r.v1 + 0.01;
    const onV = (Math.abs(d.v - r.v0) < 0.01 || Math.abs(d.v - r.v1) < 0.01) && d.u >= r.u0 - 0.01 && d.u <= r.u1 + 0.01;
    return onU || onV;
  };
  D.DOORS.forEach(d => assert(onBoundary(d, byId[d.from]) && onBoundary(d, byId[d.to]), d.id + ' sits on both rooms\' shared wall'));
  /* walk the real colliders + floors (castle anchor 0,100,0; u east, v north) */
  function build(keys) {
    const scene = new THREE.Scene();
    const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
    const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: k => keys.includes(k), getPlayer: () => null, onDeepGate: () => { } });
    vd.update(0.1);
    return vd;
  }
  const PR = 0.35 * U;
  const blockedAt = (vd, u, v) => {
    const x = u * U, z = -v * U;
    for (const c of vd.colliders) { if ((c.hx || c.hz) && Math.abs(x - c.x) < c.hx + PR && Math.abs(z - c.z) < c.hz + PR) return c.label; }
    return null;
  };
  const flooredAt = (vd, u, v) => { const x = u * U, z = -v * U; return vd.walkableTops.some(t => Math.abs(x - t.x) <= t.hx && Math.abs(z - t.z) <= t.hz); };
  function walk(vd, pts) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [u0, v0] = pts[i], [u1, v1] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 0.25));
      for (let s = 0; s <= n; s++) {
        const u = u0 + (u1 - u0) * s / n, v = v0 + (v1 - v0) * s / n;
        const b = blockedAt(vd, u, v);
        if (b) return 'blocked at u=' + u.toFixed(2) + ' v=' + v.toFixed(2) + ' by ' + b;
        if (!flooredAt(vd, u, v)) return 'no floor at u=' + u.toFixed(2) + ' v=' + v.toFixed(2);
      }
    }
    return null;
  }
  const vd0 = build([]);
  assert.strictEqual(walk(vd0, [[0, -39], [0, -29]]), null, 'stair mouth opens into the entry landing');
  assert.strictEqual(walk(vd0, [[0, -29], [0, -15], [-25, -15], [-25, 4], [-25, 22], [0, 22], [0, 29]]), null, 'unkeyed journey: entry -> hall -> west -> drain -> Deep Gate');
  assert(walk(vd0, [[0, -15], [0, 4]]), 'vault-door blocks without the Deep Void Key');
  assert(walk(vd0, [[-25, 4], [0, 4]]), 'arctic sluice blocks without its key');
  assert(walk(vd0, [[14, -15], [14, 4]]), 'ocean sluice blocks without its key');
  const vdK = build(['key-void', 'key-darkforest', 'key-arctic', 'key-ocean']);
  assert.strictEqual(walk(vdK, [[0, -15], [0, 4], [0, 22], [0, 29]]), null, 'keyed journey: hall -> vault -> Deep Gate');
  assert.strictEqual(walk(vdK, [[-25, 4], [0, 4]]), null, 'arctic sluice: drain -> vault with the Arctic Vault Key');
  assert.strictEqual(walk(vdK, [[14, -15], [14, 4]]), null, 'ocean sluice: hall -> vault with the Crystal Sea Key');
  /* Deep Gate lands on the flooded-deep landing camp, then the serpent engages */
  const landing = CD.INTERIOR_CAMPS.find(c => c.id === 'castle-deep-landing');
  const tgt = D.deepGateTarget({ x: 500, z: -900 });
  assert.strictEqual(tgt.x, 500 + landing.lx, 'gate target x = deep landing camp');
  assert.strictEqual(tgt.z, -900 + landing.lz, 'gate target z = deep landing camp');
  assert.strictEqual(tgt.y, CD.LAYOUT.deepLandingY, 'gate target y = deep landing level');
  const events = [];
  const core = CD.createSerpentCore({ onEvent: e => events.push(e), onHitPlayer: () => { } });
  const P = { pos: { x: 0, y: CD.LAYOUT.waterY, z: CD.LAYOUT.serpentHome.z }, alive: true, swimming: true };
  let now = 0, sawCircle = false;
  for (let i = 0; i < 300 && !sawCircle; i++) { now += 0.1; core.step(0.1, P, now); if (core.state().mode === 'circle') sawCircle = true; }
  assert(sawCircle, 'serpent reaches the circle read in the arena');
  assert(events.indexOf('telegraph') >= 0 && events.indexOf('telegraph') < events.indexOf('lunge') || !events.includes('lunge'), 'telegraph precedes any lunge');
  assert(CD.LAYOUT.waterY - 0.9 * U + 1.2 + CD.surfaceLift('circle', 1, -1) > CD.LAYOUT.waterY, 'serpent head breaks the surface in the encounter read');
  assert.strictEqual(core.targets()[0].boss, true, 'serpent is a boss lock-on target at the journey end');
  assert.strictEqual(CD.SERPENT_TUNE.hp, 600, 'HP 600 stays PROPOSAL');
  assert.strictEqual(CD.SERPENT_TUNE.dmg, 12, 'damage untouched by the route pass');
});

t('loop 3 night reads: dungeon trim + cloth carry emissive so hall detail survives aurora-main light', () => {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
  const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: () => false, getPlayer: () => null, onDeepGate: () => { } });
  let lights = 0; scene.traverse(o => { if (o.isPointLight) lights++; });
  assert.strictEqual(lights, 3, 'three motivated dungeon lights carry the night read');
  const trim = scene.getObjectByName('void-dungeon-dressing-trim');
  assert(trim && trim.material.emissiveIntensity >= 0.3, 'trim reads at night (emissive ' + (trim && trim.material.emissiveIntensity) + ')');
  const cloth = scene.getObjectByName('void-dungeon-dressing-cloth');
  assert(cloth && cloth.material.emissiveIntensity >= 0.3, 'banners/cloth read at night (emissive ' + (cloth && cloth.material.emissiveIntensity) + ')');
  assert.strictEqual(vd.state().dressing.lightEmitters, 3, 'every night light has a visible emitter');
});

t('purple-encounters: every camp carries room bounds inside its room and noSparks rewards', () => {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const castle = { anchors: { castle: { x: 0, y: 100, z: 0 } } };
  const U = 7 / 1.8;
  const vd = ctx.buildWorldVoidDungeon({ THREE, scene, castle, hasKey: () => false, getPlayer: () => null, onDeepGate: () => { } });
  const byId = {}; ctx.WorldVoidDungeon.ROOMS.forEach(r => { byId[r.id] = r; });
  assert.strictEqual(vd.camps.length, 8, 'eight encounter camps');
  vd.camps.forEach(c => {
    const src = ctx.WorldVoidDungeon.CAMPS.find(s => s.id === c.id), rm = byId[src.room];
    assert.strictEqual(c.noSparks, true, c.id + ' rewards items/XP only');
    assert(c.bounds, c.id + ' carries room bounds');
    assert(c.bounds.x0 >= rm.u0 * U - 0.01 && c.bounds.x1 <= rm.u1 * U + 0.01, c.id + ' bounds inside room u-range');
    assert(c.bounds.z0 >= -rm.v1 * U - 0.01 && c.bounds.z1 <= -rm.v0 * U + 0.01, c.id + ' bounds inside room v-range');
    assert(c.x >= c.bounds.x0 && c.x <= c.bounds.x1 && c.z >= c.bounds.z0 && c.z <= c.bounds.z1, c.id + ' camp centre inside its bounds');
    assert(Math.abs(c.y - (100 - 14 * U)) < 0.01, c.id + ' stands on the dungeon floor');
  });
});

(async () => {
  for (const [n, f] of queue) { await f(); pass++; console.log('ok - ' + n); }
  console.log('world-void-dungeon: ' + pass + ' passed, 0 failed');
})().catch(e => { console.error(e); process.exit(1); });
