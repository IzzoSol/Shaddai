// node tools/tests/world-bots.test.cjs — bot roster rules from the owner's design (2026-09-29)
const assert = require('assert'), store = {};
global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
require('../../public/world-swim-combat.js');
require('../../public/world-bots.js'); const B = global.WorldBots;
let pass = 0; const t = (n, f) => { try { B._reset(); f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
t('roster = 10 bots: 5 humanoid + 5 wheeled; exactly 2 starters', () => {
  assert.strictEqual(B.ROSTER.length, 10); assert.strictEqual(B.ROSTER.filter(b => b.kind === 'humanoid').length, 5); assert.strictEqual(B.ROSTER.filter(b => b.kind === 'wheeled').length, 5);
  assert.deepStrictEqual(B.STARTERS.slice().sort(), ['scrap', 'unicycle']); assert.strictEqual(B.ROSTER.filter(b => b.earn === 'starter').length, 2);
});
t('you pick ONE starter; the other 8 must be earned', () => {
  assert.strictEqual(B.pickStarter('lanky').ok, false, 'a non-starter cannot be picked'); assert.strictEqual(B.pickStarter('scrap').ok, true);
  assert.strictEqual(B.pickStarter('unicycle').ok, false, 'only one pick'); assert.strictEqual(B.unlock('unicycle').ok, false, 'starters are not "earned"');
  assert.strictEqual(B.unlock('lanky', 'academy:class-3').ok, true); assert.strictEqual(B.state().owned.length, 2);
});
t('wheeled bots: cities only (call), never wilderness or fights', () => {
  B.grant('unicycle'); assert.strictEqual(B.call('unicycle', 'city').ok, true); assert.strictEqual(B.call('unicycle', 'wilderness').ok, false); assert.strictEqual(B.call('unicycle', 'fight').ok, false);
});
t('humanoids can go anywhere except fight instances', () => { B.grant('scrap'); assert.strictEqual(B.call('scrap', 'wilderness').ok, true); assert.strictEqual(B.call('scrap', 'void').ok, true); assert.strictEqual(B.call('scrap', 'fight').ok, false); });
t('PvP on bots: only with an accepted challenge, or in the void', () => {
  assert.strictEqual(B.canAttackBot('a', 'b', 'wilderness', []), false); assert.strictEqual(B.canAttackBot('a', 'b', 'void', []), true);
  const ch = [{ from: 'a', to: 'b', accepted: false }]; assert.strictEqual(B.canAttackBot('a', 'b', 'city', ch), false); ch[0].accepted = true; assert.strictEqual(B.canAttackBot('a', 'b', 'city', ch), true);
  assert.strictEqual(B.canAttackBot('a', 'a', 'void', []), false, 'never your own bot');
});
t('destroyed alone: body lost, skill files + storage stay; rebuild costs Sparks', () => {
  B.grant('scrap'); B.addSkill('scrap', 'guard'); B.addSkill('scrap', 'pack-carry'); B.stow('scrap', 'fieldwrap');
  B.damage('scrap', 9999, true); const r = B.rec('scrap'); assert.strictEqual(r.bodyState, 'destroyed'); assert.deepStrictEqual(r.skills, ['guard', 'pack-carry']); assert.strictEqual(r.storage.length, 1);
  assert.strictEqual(B.call('scrap', 'city').ok, false); assert.strictEqual(B.rebuild('scrap', () => false).ok, false); assert.strictEqual(B.rebuild('scrap', () => true).ok, true);
  assert.strictEqual(B.rec('scrap').bodyState, 'stowed'); assert.deepStrictEqual(B.rec('scrap').skills, ['guard', 'pack-carry'], 'skills survive the rebuild');
});
t('storage grows with carry skills; only humanoids carry', () => {
  B.grant('scrap'); B.grant('unicycle'); assert.strictEqual(B.storageCap('scrap'), B.TUNE.baseStorage); B.addSkill('scrap', 'pack-carry'); assert.strictEqual(B.storageCap('scrap'), B.TUNE.baseStorage + B.TUNE.storagePerSkill);
  assert.strictEqual(B.stow('unicycle', 'x').ok, false); for (let i = 0; i < 20; i++) B.stow('scrap', 'i' + i); assert.strictEqual(B.rec('scrap').storage.length, B.storageCap('scrap'));
});
t('follower lags: a humanoid trails the player and never outruns ~90% of their speed', () => {
  const THREE = { Group: class { constructor() { this.position = { set() { }, x: 0, y: 0, z: 0 }; this.rotation = { y: 0 }; this.scale = { setScalar() { } }; this.userData = {}; } add() { } }, MeshLambertMaterial: class { }, Mesh: class { constructor() { this.position = { set() { } }; this.rotation = { set() { } }; } }, BoxGeometry: class { }, CylinderGeometry: class { }, SphereGeometry: class { } };
  const scene = { add() { }, remove() { } }; B.grant('scrap'); B.call('scrap', 'wilderness'); B.spawnBodies(THREE, scene, () => 0);
  const p = { x: 0, z: 0 }; for (let i = 0; i < 600; i++) { p.x += 11 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }   // player runs 11 m/s for 10 s
  const sm = B._sim().scrap, gapM = Math.hypot(p.x - sm.x, p.z - sm.z) / 3.889;
  assert(sm.x < p.x, 'bot is behind the player'); assert(gapM > 3 && gapM < 40, 'lags but keeps following: ' + gapM.toFixed(1) + ' m');
  const wheel = 'unicycle'; B.grant(wheel); B.call(wheel, 'city'); B.update(1 / 60, p, 'city'); assert.strictEqual(B.rec(wheel).bodyState, 'active'); B.update(1 / 60, p, 'wilderness'); assert.strictEqual(B.rec(wheel).bodyState, 'stowed', 'wheeled bot is recalled when you leave the city');
});
t('humanoid swims in deep water (pitched, at the surface) and walks on land', () => {
  const THREE = { Group: class { constructor() { this.position = { set() { }, x: 0, y: 0, z: 0 }; this.rotation = { y: 0 }; this.scale = { setScalar() { } }; this.userData = {}; } add() { } }, MeshLambertMaterial: class { }, Mesh: class { constructor() { this.position = { set() { } }; this.rotation = { set() { } }; } }, BoxGeometry: class { }, CylinderGeometry: class { }, SphereGeometry: class { } };
  const scene = { add() { }, remove() { } }; B.grant('scrap'); B.call('scrap', 'wilderness'); let wy = 5 * 3.889;
  B.spawnBodies(THREE, scene, () => 0, { water: () => wy });
  const p = { x: 0, z: 0 }; for (let i = 0; i < 120; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  const m = Object.values(B._sim())[0]; assert.ok(m.swimK > 0.9, 'swimK ' + m.swimK);
  wy = null; for (let i = 0; i < 120; i++) B.update(1 / 60, p, 'wilderness'); assert.ok(B._sim()['scrap'].swimK < 0.1, 'back on land');
});
t('companion bot water strike wiring: guarded, presentation only, kick invariant', () => {
  const THREE = { Group: class { constructor() { this.position = { set() { }, x: 0, y: 0, z: 0 }; this.rotation = { y: 0 }; this.scale = { setScalar() { } }; this.userData = {}; } add() { } }, MeshLambertMaterial: class { }, Mesh: class { constructor() { this.position = { set() { } }; this.rotation = { set() { } }; } }, BoxGeometry: class { }, CylinderGeometry: class { }, SphereGeometry: class { } };
  const scene = { add() { }, remove() { } }; B.grant('scrap'); B.call('scrap', 'wilderness');
  B.spawnBodies(THREE, scene, () => 0, { water: () => 5 * 3.889 });
  const p = { x: 0, z: 0 };
  for (let i = 0; i < 30; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  assert.strictEqual(B.botStrike('unicycle', { hitDelay: 0.05 }).ok, false, 'wheeled bots never water-strike');
  const st = B.botStrike('scrap', { hitDelay: 0.05, state: 'surface', side: 'R' });
  assert.strictEqual(st.ok, true); assert.strictEqual(st.move, 'surface-strike');
  let pose = null;
  for (let i = 0; i < 12; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); pose = B.botStrikePose('scrap'); assert.strictEqual(pose.kickK, 1, 'kick never stops'); }
  assert.ok(B._sim().scrap.waterStrikeDeltas.arm.some(v => Math.abs(v) > 0.1), 'strike deltas reach the bot');
  assert.strictEqual(pose.damage, undefined, 'presentation only: no damage field');
  // player-strike mirroring: a new player swim strike starts the companion presentation strike
  global.__swimCombat = { state: () => ({ strikes: 1, windup: 0.05, side: 'R' }) };
  B.update(1 / 60, p, 'wilderness');
  global.__swimCombat = { state: () => ({ strikes: 2, windup: 0.05, side: 'R' }) };
  for (let i = 0; i < 8; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  assert.ok(B._sim().scrap.waterStrikeDeltas.arm.some(v => v !== 0), 'mirrored strike deltas present');
  delete global.__swimCombat;
});
t('counter/head host wiring: bone path plays the full pose, mirrored by side', () => {
  const mkBone = () => ({ quaternion: { seen: [], multiply(q) { this.seen.push(q.euler.slice()); } } });
  const bones = { larm: mkBone(), rarm: mkBone(), lforearm: mkBone(), rforearm: mkBone(), spine: mkBone(), head: mkBone() };
  global.WorldSwimRig = { bonesFor: () => bones };
  const THREE = { Group: class { constructor() { this.position = { set() { }, x: 0, y: 0, z: 0 }; this.rotation = { y: 0 }; this.scale = { setScalar() { } }; this.userData = {}; } add() { } }, MeshLambertMaterial: class { }, Mesh: class { constructor() { this.position = { set() { } }; this.rotation = { set() { } }; } }, BoxGeometry: class { }, CylinderGeometry: class { }, SphereGeometry: class { },
    Quaternion: class { setFromEuler(e) { this.euler = [e.x, e.y, e.z]; } }, Euler: class { set(x, y, z) { this.x = x; this.y = y; this.z = z; } } };
  const scene = { add() { }, remove() { } }; B.grant('scrap'); B.call('scrap', 'wilderness');
  B.spawnBodies(THREE, scene, () => 0, { water: () => 5 * 3.889 });
  const p = { x: 0, z: 0 };
  for (let i = 0; i < 30; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  const last = b => b.quaternion.seen[b.quaternion.seen.length - 1];
  const eq3 = (a, b, msg) => assert.ok(a && a.every((v, i) => Math.abs(v - b[i]) < 1e-9), msg + ' got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b));
  assert.strictEqual(B.botStrike('scrap', { hitDelay: 0.05, state: 'surface', side: 'R' }).ok, true);
  for (let i = 0; i < 12; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  const dR = B._sim().scrap.waterStrikeDeltas;
  assert.ok(dR.counter[0] > 0.3 && dR.head[1] < 0, 'strike pose carries counter + head drives');
  eq3(last(bones.rarm), dR.arm, 'weapon arm receives arm'); eq3(last(bones.rforearm), dR.fore, 'weapon forearm receives fore');
  eq3(last(bones.larm), dR.counter, 'off arm receives counter'); eq3(last(bones.lforearm), dR.counterFore, 'off forearm receives counterFore');
  eq3(last(bones.spine), dR.spine, 'spine receives spine'); eq3(last(bones.head), dR.head, 'head receives head');
  assert.ok(Math.abs(last(bones.head)[1]) <= 0.3 && last(bones.larm).every(v => Math.abs(v) <= 1.2), 'host passes swim caps through untouched');
  for (let i = 0; i < 40; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }   // let the R strike settle out
  Object.values(bones).forEach(b => { b.quaternion.seen.length = 0; });
  assert.strictEqual(B.botStrike('scrap', { hitDelay: 0.05, state: 'surface', side: 'L' }).ok, true);
  for (let i = 0; i < 12; i++) { p.x += 3 * 3.889 / 60; B.update(1 / 60, p, 'wilderness'); }
  const dL = B._sim().scrap.waterStrikeDeltas;
  eq3(last(bones.larm), dL.arm, 'left strike: left arm is the weapon'); eq3(last(bones.rarm), dL.counter, 'left strike: right arm counters');
  assert.ok(dL.head[1] > 0, 'head counter-rotation mirrors with the twist');
  delete global.WorldSwimRig;
});
t('counter/head host wiring: parts fallback sculls the off arm and holds the head, then resets', () => {
  delete global.WorldSwimRig;
  const THREE = { Group: class { constructor() { this.position = { set() { }, x: 0, y: 0, z: 0 }; this.rotation = { y: 0 }; this.scale = { setScalar() { } }; this.userData = {}; } add() { } }, MeshLambertMaterial: class { }, Mesh: class { constructor() { this.position = { set() { } }; this.rotation = { set() { } }; } }, BoxGeometry: class { }, CylinderGeometry: class { }, SphereGeometry: class { } };
  let body = null; const scene = { add(m) { body = m; }, remove() { } }; B.grant('scrap');
  B.spawnBodies(THREE, scene, () => 0, { water: () => 5 * 3.889 });   // stowed grant clears any stale body from the prior test
  B.call('scrap', 'wilderness'); B.update(1 / 60, { x: 0, z: 0 }, 'wilderness');   // sync creates the fresh body through scene.add
  const p = { x: 0, z: 0 };   // stationary player: bot treads in place, swim parts pose is frame-stable
  for (let i = 0; i < 30; i++) B.update(1 / 60, p, 'wilderness');
  const P = body.userData.parts, baseL = P.armL.rotation.x, baseR = P.armR.rotation.x;
  assert.strictEqual(B.botStrike('scrap', { hitDelay: 0.05, state: 'tread', side: 'R' }).ok, true);
  for (let i = 0; i < 12; i++) B.update(1 / 60, p, 'wilderness');
  const d = B._sim().scrap.waterStrikeDeltas;
  assert.ok(Math.abs((P.armL.rotation.x - baseL) - d.counter[0]) < 1e-9, 'off arm scull = counter pitch over the swim pose');
  assert.ok(Math.abs((P.armR.rotation.x - baseR) - d.arm[0]) < 1e-9, 'weapon arm pitch unchanged from prior wiring');
  assert.strictEqual(P.head.rotation.y, d.head[1], 'head holds target (absolute, no accumulation)');
  assert.strictEqual(P.head.rotation.x, d.head[0]);
  for (let i = 0; i < 60; i++) B.update(1 / 60, p, 'wilderness');   // strike fully settles
  assert.strictEqual(P.head.rotation.y, 0, 'head handed back at rest when the strike ends');
  assert.ok(Math.abs(P.armL.rotation.x - baseL) < 1e-9, 'off arm back to the plain swim pose');
});
console.log(pass + ' passed');
