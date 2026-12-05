const assert = require('assert'), vm = require('vm'), fs = require('fs');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const canvasStub = { getContext: () => ({ fillStyle: '', fillRect() { }, save() { }, restore() { }, translate() { }, rotate() { } }), width: 0, height: 0 };
const ctx = { console, THREE, performance, document: { createElement: () => Object.assign({}, canvasStub) } }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-mobs.js', 'utf8'), ctx);
const U = 7 / 1.8; let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function mk() {
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0 });
  ['hit', 'kill', 'shot', 'aggro'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs'); const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, list };
}
const near = (r, kind) => { const m = r.list().find(g => g.userData.kind === kind); return m; };
const tick = (r, sec, dt) => { for (let i = 0; i < sec / (dt || 0.05); i++) r.mobs.update(dt || 0.05); };

t('roster: 23 enemy types (9 + 11 Tier A + 3 Tier B roster kinds), 16 camps, every camp has a companion type; golems only in the outer ring', () => {
  const r = mk(); assert.strictEqual(Object.keys(r.mobs.TYPES).length, 23); assert(r.mobs.TYPES.skeleton, 'citadel skeleton type'); assert.strictEqual(r.mobs.camps().length, 16);
  const kinds = {}; r.list().forEach(g => { kinds[g.userData.kind] = (kinds[g.userData.kind] || 0) + 1; }); ['mummy', 'imp', 'wraith', 'stalker', 'wolf', 'spitter', 'scorpion', 'golem'].forEach(k => assert(kinds[k] > 0, 'missing ' + k));
  assert(kinds.wolf >= 2 && kinds.spitter >= 2 && kinds.golem >= 2, JSON.stringify(kinds));
  ['coyote', 'boar', 'bonehound', 'direwolf'].forEach(k => assert(kinds[k] > 0, 'Tier A ring kind missing ' + k + ' ' + JSON.stringify(kinds)));
  assert.strictEqual(kinds.direwolf, 2, 'two direwolf pack leaders in the outer ring');
});
t('wolves hunt as a pack: one aggro pulls the whole pack; Scent-Away makes them ignore you until you are nearly on top of them', () => {
  const r = mk(); const w = near(r, 'wolf'); r.P.x = w.position.x + 30 * U; r.P.z = w.position.z; r.mobs.update(0.05);
  assert(r.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'wolf aggro at 30 m');
  const r2 = mk(); const w2 = near(r2, 'wolf'); r2.mobs.setScentless(60); assert(r2.mobs.isScentless()); r2.P.x = w2.position.x + 30 * U; r2.P.z = w2.position.z; tick(r2, 2); assert(!r2.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'scent-away: no aggro at 30 m');
  r2.P.x = w2.position.x + 3 * U; tick(r2, 0.2); assert(r2.events.some(e => e.e === 'aggro' && e.type === 'wolf'), 'but stepping on them still wakes them');
});
t('spitter keeps its distance and spits after a 0.8 s tell (ranged hit, never melee)', () => {
  const r = mk(); const s = near(r, 'spitter'); r.P.x = s.position.x + 18 * U; r.P.z = s.position.z; tick(r, 0.3); assert.strictEqual(r.hits.length, 0, 'no instant hit');
  tick(r, 1.6); assert(r.hits.some(h => h.k === 'mob-ranged' && h.i.mob === 'spitter'), JSON.stringify(r.hits.map(h => h.k))); assert(r.events.some(e => e.e === 'shot' && e.kind === 'spitter'));
  const d = Math.hypot(s.position.x - r.P.x, s.position.z - r.P.z) / U; assert(d > 8, 'stayed back: ' + d.toFixed(1));
});
t('golem: 1.1 s telegraph, heavy hit and big knockback', () => {
  const r = mk(); const g = near(r, 'golem'); r.P.x = g.position.x + 1.5 * U; r.P.z = g.position.z; r.mobs.update(0.05); r.mobs.update(0.05); tick(r, 0.9); const early = r.hits.length; tick(r, 0.6);
  assert.strictEqual(early, 0, 'still winding up at ~1 s'); const h = r.hits.find(x => x.i.mob === 'golem'); assert(h, 'golem struck'); assert(h.d >= 14, 'dmg ' + h.d); assert(Math.hypot(h.i.knockback.x, h.i.knockback.z) > 5, 'knockback');
});
t('hit event for hit markers: every landed hit reports type, damage, position and whether it killed', () => {
  const r = mk(); const m = near(r, 'imp'); r.P.x = m.position.x - 2 * U; r.P.z = m.position.z; r.mobs.update(0.05);
  const n = r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 10); assert(n >= 1); let ev = r.events.filter(e => e.e === 'hit'); assert(ev.length >= 1 && ev[0].dmg === 10 && ev[0].killed === false && ev[0].max > 0 && isFinite(ev[0].y));
  r.events.length = 0; r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 999); ev = r.events.filter(e => e.e === 'hit'); assert(ev.some(e => e.killed), 'lethal hit is flagged'); assert(r.events.some(e => e.e === 'kill'));
});
t('lane05r: beamHit is a 3D hitscan — hits at 20 m on-axis (beyond melee reach), single target, dmg reported', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x - 20 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  const mob = r.mobs._mobs().find(m => m.kind === 'imp'); const sc = r.mobs.TYPES.imp.scale;
  const org = { x: mob.x - 20 * U, y: mob.g.position.y + 1.1 * sc * U, z: mob.z };
  assert.strictEqual(r.mobs.meleeHit({ x: org.x, z: org.z }, { x: 1, z: 0 }, 5 * U, 14), 0, 'melee cone cannot reach 20 m');
  const n = r.mobs.beamHit(org, { x: 1, y: 0, z: 0 }, 32 * U, 14);
  assert.strictEqual(n, 1, 'beam hits exactly one target');
  const ev = r.events.filter(e => e.e === 'hit'); assert(ev.length >= 1 && ev[ev.length - 1].dmg === 14, 'beam dmg 14 lands through the hit path');
});
t('lane05r6: beamHit out.entry is the sphere surface entry (visual endpoint), unset on a miss', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x - 20 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  const mob = r.mobs._mobs().find(m => m.kind === 'imp'); const sc = r.mobs.TYPES.imp.scale, rr = 1.6 * sc * U;
  const cy = mob.g.position.y + 1.1 * sc * U;
  // mirror beamHit's winner pick (nearest along among near-camp spheres the ray clips) — camp mates can win the ray
  const expectEntry = (org) => { let best = null, bd = 1e9, be = null;
    r.mobs._mobs().forEach(m => { if (m.dead || !m.camp.near) return; const s2 = r.mobs.TYPES[m.kind].scale, r2 = 1.6 * s2 * U;
      const dx = m.x - org.x, dy = (m.g.position.y + 1.1 * s2 * U) - org.y, dz = m.z - org.z, along = dx; if (along < 0 || along > 32 * U) return;
      const p2 = dy * dy + dz * dz; if (p2 < r2 * r2 && along < bd) { bd = along; best = m; be = along - Math.sqrt(r2 * r2 - p2); } });
    return best ? Math.max(0, be) : null; };
  const org1 = { x: mob.x - 20 * U, y: cy, z: mob.z }, e1 = expectEntry(org1);
  const o1 = {}; assert.strictEqual(r.mobs.beamHit(org1, { x: 1, y: 0, z: 0 }, 32 * U, 14, o1), 1);
  assert(e1 != null && Math.abs(o1.entry - e1) < 1e-6, 'entry = winner along - sqrt(r^2-perp^2): ' + o1.entry / U + ' vs ' + (e1 && e1 / U));
  const org2 = { x: mob.x - 20 * U, y: cy, z: mob.z + rr / 2 }, e2 = expectEntry(org2);
  const o2 = {}; const n2 = r.mobs.beamHit(org2, { x: 1, y: 0, z: 0 }, 32 * U, 14, o2);
  assert.strictEqual(n2, e2 != null ? 1 : 0, 'offset ray hit/miss matches mirrored geometry');
  if (e2 != null) assert(Math.abs(o2.entry - e2) < 1e-6, 'offset entry matches: ' + o2.entry / U + ' vs ' + e2 / U);
  const o3 = {}; assert.strictEqual(r.mobs.beamHit({ x: mob.x - 20 * U, y: cy + 40 * U, z: mob.z }, { x: 1, y: 0, z: 0 }, 32 * U, 14, o3), 0, 'ray 40 m over every camp sphere misses');
  assert.strictEqual(o3.entry, undefined, 'miss leaves entry unset (host runs the beam to full range)');
});
t('lane05r: beamHit misses off-axis, pitched-over, behind, and beyond range; flat 2D fwd still connects', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x - 20 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  const mob = r.mobs._mobs().find(m => m.kind === 'imp'); const sc = r.mobs.TYPES.imp.scale;
  const cy = mob.g.position.y + 1.1 * sc * U;
  const org = { x: mob.x - 20 * U, y: cy, z: mob.z };
  assert.strictEqual(r.mobs.beamHit(org, { x: 1, y: 0, z: 1.5 }, 32 * U, 14), 0, 'off-axis ray misses');
  assert.strictEqual(r.mobs.beamHit(org, { x: 1, y: 1, z: 0 }, 32 * U, 14), 0, 'ray pitched over the body misses (3D test)');
  assert.strictEqual(r.mobs.beamHit(org, { x: -1, y: 0, z: 0 }, 32 * U, 14), 0, 'target behind the ray misses');
  assert.strictEqual(r.mobs.beamHit({ x: mob.x - 60 * U, y: cy, z: mob.z }, { x: 1, y: 0, z: 0 }, 32 * U, 14), 0, 'beyond beam range misses');
  assert.strictEqual(r.mobs.beamHit({ x: org.x, z: org.z }, { x: 1, z: 0 }, 32 * U, 14), 1, 'flat 2D fwd (no y) still connects');
});
t('weapons: every type has a weapon identity; skeleton carries sword+shield parts; golem is boss-tier', () => {
  const r = mk(); assert.strictEqual(Object.keys(r.mobs.WEAPONS).length, 23);
  Object.keys(r.mobs.TYPES).forEach(k => assert(r.mobs.weaponFor(k), 'weapon for ' + k));
  const scene2 = new THREE.Scene();
  ctx.buildWorldMobs({ THREE, scene: scene2, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: [{ id: 'citadel-guard', kind: 'skeleton', x: 0, z: -100 * U, n: 2, spread_m: 9 }] });
  const sk = scene2.children.find(c => c.name === 'world-mobs').children.find(g => g.userData && g.userData.kind === 'skeleton');
  assert(sk && sk.userData.parts.sword, 'skeleton sword part'); assert(sk.userData.parts.tele, 'telegraph ring part');
  const golem = near(r, 'golem'); assert(r.mobs.isBoss('golem')); assert(!r.mobs.isBoss('imp'));
  assert(golem.userData.parts.plate.boss === true, 'golem boss plate');
  assert(golem.userData.parts.bar, 'nameplate sprite exists');
});
t('loot: pickup grant lands in ownership end-to-end; carry-max grant leaves the loot in the world', () => {
  const r = mk(); const granted = [];
  ctx.WorldGadgets = { CATALOG: [{ id: 'dressing-spray', name: 'Dressing Spray' }], grant: (id) => { if (id === 'dressing-spray') { granted.push(id); return { ok: true, msg: 'Dressing Spray ready' }; } return { ok: false, msg: 'You carry the maximum (3)' }; } };
  const before = r.mobs.stats().activePickups;
  r.mobs.spawnPickup('dressing-spray', r.P.x, r.P.z, { source: 'mob', kind: 'imp' }); tick(r, 0.6);
  assert.deepStrictEqual(granted, ['dressing-spray']); assert.strictEqual(r.mobs.stats().pickups, 1); assert.strictEqual(r.mobs.stats().activePickups, before, 'consumed on success');
  r.mobs.spawnPickup('emp', r.P.x, r.P.z, { source: 'mob', kind: 'imp' }); tick(r, 0.6);
  assert.strictEqual(r.mobs.stats().pickups, 1, 'failed grant not counted'); assert.strictEqual(r.mobs.stats().activePickups, before + 1, 'loot stays in world on carry-max');
  delete ctx.WorldGadgets;
});
t('kill drops physical loot and quest kill credit info carries the drop', () => {
  const r = mk(); const m = near(r, 'imp'); r.P.x = m.position.x - 2 * U; r.P.z = m.position.z; r.mobs.update(0.05);
  const before = r.mobs.stats().activePickups;
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 999);
  const kill = r.events.find(e => e.e === 'kill'); assert(kill && kill.drop === 'emp', 'kill carries drop id');
  assert.strictEqual(r.mobs.stats().activePickups, before + 1, 'drop spawned in world');
});
t('lane03 defeat outcome: fallen body stays visible in place until respawn; Sparks floater shows at the defeat site', () => {
  const r = mk(); const m = near(r, 'imp'); r.P.x = m.position.x - 2 * U; r.P.z = m.position.z; r.mobs.update(0.05);
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 999);
  assert.strictEqual(r.mobs.stats().floaters, 1, 'sparks floater spawned on kill');
  tick(r, 1.5);   // past the old 0.7 s hide point
  assert.strictEqual(m.visible, true, 'fallen body still visible after the fall');
  assert(m.userData.parts.inner.rotation.x > 1, 'body lies fallen: ' + m.userData.parts.inner.rotation.x);
  assert.strictEqual(m.userData.parts.bar.visible, false, 'nameplate hidden on the corpse');
  tick(r, 1.0); assert.strictEqual(r.mobs.stats().floaters, 0, 'floater expires');
});
t('lane03R5 hover corpse settles: a defeated hover kind falls to the ground instead of freezing at hover height', () => {
  const r = mk(); const m = near(r, 'wraith'); r.P.x = m.position.x - 2 * U; r.P.z = m.position.z; r.mobs.update(0.05); tick(r, 0.3);
  assert(m.position.y > 0.5 * U, 'wraith alive at hover height: ' + (m.position.y / U).toFixed(2) + ' m');
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 99999);
  tick(r, 1.6);   // past the 0.7 s fall window; old settle stopped there and left hover corpses mid-air
  assert.strictEqual(m.visible, true, 'hover corpse still visible');
  assert(m.position.y <= 0.01, 'hover corpse settled on the ground, y=' + m.position.y.toFixed(2));
  assert(m.userData.parts.inner.rotation.x > 1, 'body lies fallen');
  assert(Math.abs(m.userData.parts.shadow.position.y - 0.03) < 0.001, 'contact shadow back under the body: ' + m.userData.parts.shadow.position.y.toFixed(3));
});
t('lane03 drop visibility: idle pickup is visible in range and its core pulses', () => {
  const r = mk(); const p = r.mobs.spawnPickup('emp', r.P.x + 10 * U, r.P.z, { source: 'mob', kind: 'imp' }); p.t = 0;   // pin pulse phase: spawn phase is random, and at some phases the 0.4 s scale delta is ~0 (pre-existing flake, seen 2026-12-04)
  r.mobs.update(0.05); assert.strictEqual(p.g.visible, true, 'pickup visible within show range');
  const s0 = p.core.scale.x; tick(r, 0.4); const s1 = p.core.scale.x;
  assert(Math.abs(s1 - s0) > 0.01, 'core pulses: ' + s0.toFixed(2) + ' -> ' + s1.toFixed(2));
  assert(s1 > U * 0.75 && s1 < U * 1.25, 'pulse stays near base size');
});
t('lane03R custom-grant pickup: onGrant owns the grant; success consumes, failure leaves the drop in the world', () => {
  const r = mk(); const granted = [];
  const before = r.mobs.stats().activePickups;
  r.mobs.spawnPickup('dragon-shard:arctic', r.P.x, r.P.z, { source: 'dragon-shard', kind: 'arctic', label: 'Frost Shard', onGrant: () => { granted.push('arctic'); return { ok: true, msg: 'Frost Shard' }; } });
  tick(r, 0.6);
  assert.deepStrictEqual(granted, ['arctic'], 'walk-over grants through onGrant, not WorldGadgets');
  assert.strictEqual(r.mobs.stats().activePickups, before, 'consumed on success');
  r.mobs.spawnPickup('dragon-shard:void', r.P.x, r.P.z, { source: 'dragon-shard', kind: 'void', label: 'Void Shard', onGrant: () => ({ ok: false, msg: 'Not yet' }) });
  tick(r, 0.6);
  assert.strictEqual(r.mobs.stats().activePickups, before + 1, 'failed custom grant leaves the drop in the world');
  assert(r.mobs.pickups().some(p => p.item === 'dragon-shard:void' && p.source === 'dragon-shard'), 'drop still listed');
});
t('wraith void bolt: ranged projectile travels and lands', () => {
  const r = mk(); const w = near(r, 'wraith'); r.P.x = w.position.x + 15 * U; r.P.z = w.position.z; tick(r, 2.2);
  assert(r.events.some(e => e.e === 'shot' && e.kind === 'wraith' && e.weapon === 'void-bolt'), 'void bolt launched');
  assert(r.hits.some(h => h.k === 'mob-ranged' && h.i.mob === 'wraith'), 'bolt landed: ' + JSON.stringify(r.hits.map(h => h.k)));
});
t('lock-on feed: targets carry stable ids, boss flags and head aim points; setLocked sticks', () => {
  const r = mk(); const ts = r.mobs.targets(); assert(ts.length >= 72, 'targets ' + ts.length);
  const g = ts.find(x => x.kind === 'golem'); assert(g && g.boss === true && g.weapon === 'rock-fists' && isFinite(g.y));
  r.mobs.setLocked(g.id); assert.strictEqual(r.mobs.lockedId(), g.id); r.mobs.setLocked(null); assert.strictEqual(r.mobs.lockedId(), null);
});
t('health bars: damage ghost flashes then settles; distant non-target plates compact then declutter', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x - 2 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  const mob = r.mobs._mobs().find(m => m.g === g); const plate = g.userData.parts.plate;
  assert.strictEqual(plate.W, 320, 'higher-resolution plate canvas');
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 10);
  assert(plate.ghostK > mob.hp / mob.max, 'recent-damage ghost trails the lost HP');
  assert(plate.hitUntil > 0, 'damage flash window armed');
  tick(r, 1.2); assert(Math.abs(plate.ghostK - mob.hp / mob.max) < 0.001, 'ghost settles onto current HP');
  mob.hp = Math.round(mob.max * 0.8); mob.state = 'chase'; r.P.x = mob.x - 45 * U; r.P.z = mob.z; r.mobs.update(0.05);
  assert.strictEqual(g.userData.parts.bar.visible, true, 'mid-distance damaged plate stays readable');
  assert.strictEqual(plate.compact, true, 'mid-distance non-target plate compacts');
  r.P.x = mob.x - 65 * U; r.P.z = mob.z; r.mobs.update(0.05);
  assert.strictEqual(g.userData.parts.bar.visible, false, 'far healthy-ish non-target plate declutters');
});
const TIER_A = ['direwolf', 'lavahound', 'coyote', 'boar', 'bonehound', 'shade', 'shadow_wraith', 'magmagolem', 'gate_guardian', 'mugger', 'cultist'];
function mkTierA() {
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0,
    extraCamps: TIER_A.map((k, i) => ({ id: 'tier-a-' + k, kind: k, x: i * 30 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  ['hit', 'kill', 'shot', 'aggro'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs'); const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, list };
}
t('tier A: every new kind builds with telegraph, nameplate and weapon identity; boss flags on the four boss kinds', () => {
  const r = mkTierA();
  TIER_A.forEach(k => {
    const g = r.list().find(x => x.userData.kind === k); assert(g, 'builds ' + k);
    assert(g.userData.parts.tele, 'telegraph ' + k); assert(g.userData.parts.bar && g.userData.parts.plate, 'nameplate ' + k);
    assert(r.mobs.weaponFor(k), 'weapon ' + k); assert(r.mobs.dropFor(k), 'drop ' + k);
  });
  ['direwolf', 'shadow_wraith', 'magmagolem', 'gate_guardian'].forEach(k => { assert(r.mobs.isBoss(k), 'boss ' + k); assert(r.list().find(x => x.userData.kind === k).userData.parts.plate.boss === true, 'boss plate ' + k); });
  ['lavahound', 'coyote', 'boar', 'bonehound', 'shade', 'mugger', 'cultist'].forEach(k => assert(!r.mobs.isBoss(k), 'not boss ' + k));
  const mug = r.list().find(x => x.userData.kind === 'mugger'); assert(mug.userData.parts.sword, 'mugger shiv part');
  const cul = r.list().find(x => x.userData.kind === 'cultist'); assert(cul.userData.parts.orb, 'cultist ritual orb part');
});
t('tier A lock-on feed: all 11 kinds are lockable targets with weapon + boss data', () => {
  const r = mkTierA(); const ts = r.mobs.targets();
  TIER_A.forEach(k => { const tg = ts.find(x => x.kind === k); assert(tg && tg.alive && tg.weapon === r.mobs.weaponFor(k) && isFinite(tg.y), 'target ' + k); });
  assert(ts.find(x => x.kind === 'gate_guardian').boss === true);
  const gg = ts.find(x => x.kind === 'gate_guardian'); r.mobs.setLocked(gg.id); assert.strictEqual(r.mobs.lockedId(), gg.id);
});
t('tier A kill -> drop -> loot grant lands (direwolf drops scent, ownership lands)', () => {
  const r = mkTierA(); const granted = [];
  ctx.WorldGadgets = { CATALOG: [{ id: 'scent', name: 'Scent-Away' }], grant: (id) => { granted.push(id); return { ok: true, msg: 'Scent-Away ready' }; } };
  const dw = r.mobs._mobs().find(m => m.kind === 'direwolf'); r.P.x = dw.x; r.P.z = dw.z; r.mobs.update(0.05);
  const before = r.mobs.stats().activePickups;
  r.mobs._hit(dw, 999);
  const kill = r.events.find(e => e.e === 'kill' && e.type === 'direwolf'); assert(kill && kill.drop === 'scent', 'kill carries drop');
  assert.strictEqual(r.mobs.stats().activePickups, before + 1, 'drop spawned');
  tick(r, 0.8);
  assert.deepStrictEqual(granted, ['scent']); assert.strictEqual(r.mobs.stats().pickups, 1, 'grant landed');
  delete ctx.WorldGadgets;
});
t('tier A ranged identities land: cultist ritual bolt and shadow wraith void bolt travel and hit', () => {
  const r = mkTierA(); const cul = r.mobs._mobs().find(m => m.kind === 'cultist'); r.P.x = cul.x + 14 * U; r.P.z = cul.z; tick(r, 2.4);
  assert(r.events.some(e => e.e === 'shot' && e.kind === 'cultist' && e.weapon === 'ritual-bolt'), 'ritual bolt launched');
  assert(r.hits.some(h => h.k === 'mob-ranged' && h.i.mob === 'cultist'), 'ritual bolt landed');
  const r2 = mkTierA(); const sw = r2.mobs._mobs().find(m => m.kind === 'shadow_wraith'); r2.P.x = sw.x + 16 * U; r2.P.z = sw.z; tick(r2, 2.6);
  assert(r2.hits.some(h => h.k === 'mob-ranged' && h.i.mob === 'shadow_wraith'), 'shadow void bolt landed');
});
t('tier A melee identities strike through the melee path with roster-parity damage (boar tusk-charge, gate guardian gate-fists)', () => {
  const r = mkTierA(); const boar = r.mobs._mobs().find(m => m.kind === 'boar'); r.P.x = boar.x + 1.5 * U; r.P.z = boar.z; tick(r, 2.2);
  const bh = r.hits.find(h => h.i.mob === 'boar'); assert(bh && bh.d === 8 && bh.i.weapon === 'tusk-charge', JSON.stringify(r.hits));
  const r2 = mkTierA(); const gg = r2.mobs._mobs().find(m => m.kind === 'gate_guardian'); r2.P.x = gg.x + 1.5 * U; r2.P.z = gg.z; tick(r2, 2.4);
  const gh = r2.hits.find(h => h.i.mob === 'gate_guardian'); assert(gh && gh.d === 28 && gh.i.weapon === 'gate-fists', JSON.stringify(r2.hits));
});
const TIER_B = ['crab', 'gull', 'drone'];
function mkTierB() {
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0,
    extraCamps: TIER_B.map((k, i) => ({ id: 'tier-b-' + k, kind: k, x: i * 40 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  ['hit', 'kill', 'shot', 'aggro'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs'); const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, list };
}
t('tier B: every new kind builds with telegraph, nameplate, weapon identity and its body-plan parts; none are boss tier', () => {
  const r = mkTierB();
  TIER_B.forEach(k => {
    const g = r.list().find(x => x.userData.kind === k); assert(g, 'builds ' + k);
    assert(g.userData.parts.tele, 'telegraph ' + k); assert(g.userData.parts.bar && g.userData.parts.plate, 'nameplate ' + k);
    assert(r.mobs.weaponFor(k), 'weapon ' + k); assert(r.mobs.dropFor(k), 'drop ' + k); assert(!r.mobs.isBoss(k), 'not boss ' + k);
  });
  const crab = r.list().find(x => x.userData.kind === 'crab');
  assert(crab.userData.parts.claw0 && crab.userData.parts.claw1, 'crab claw parts'); assert.strictEqual(crab.userData.parts.clegs.length, 6, 'crab scuttle legs');
  assert(crab.userData.parts.shellGrooves.length >= 3 && crab.userData.parts.shellSpikes.length >= 5, 'crab shell detail');
  const gull = r.list().find(x => x.userData.kind === 'gull');
  assert(gull.userData.parts.wing0 && gull.userData.parts.wing1, 'gull wing parts');
  assert(gull.userData.parts.beak, 'gull beak part'); assert.strictEqual(gull.userData.parts.featherBars.length, 6, 'gull feather bars');
  const drone = r.list().find(x => x.userData.kind === 'drone');
  assert.strictEqual(drone.userData.parts.rotors.length, 4, 'drone rotors'); assert(drone.userData.parts.orb, 'drone eye orb');
  assert.strictEqual(drone.userData.parts.rotorGuards.length, 4, 'drone rotor guards'); assert.strictEqual(drone.userData.parts.vents.length, 3, 'drone vents'); assert(drone.userData.parts.eyeRing, 'drone eye ring');
  assert.strictEqual(r.mobs.weaponFor('crab'), 'claw-snap'); assert.strictEqual(r.mobs.weaponFor('gull'), 'swoop-peck'); assert.strictEqual(r.mobs.weaponFor('drone'), 'zap-bolt');
});
t('tier B lock-on feed: all 3 kinds are lockable targets with weapon data', () => {
  const r = mkTierB(); const ts = r.mobs.targets();
  TIER_B.forEach(k => { const tg = ts.find(x => x.kind === k); assert(tg && tg.alive && tg.weapon === r.mobs.weaponFor(k) && isFinite(tg.y), 'target ' + k); });
  const dr = ts.find(x => x.kind === 'drone'); r.mobs.setLocked(dr.id); assert.strictEqual(r.mobs.lockedId(), dr.id);
});
t('tier B motion: crab scuttles sideways (body perpendicular to travel), gull and drone hover above the ground with spinning rotors/flapping wings', () => {
  const r = mkTierB(); const crab = r.mobs._mobs().find(m => m.kind === 'crab'); r.P.x = crab.x + 20 * U; r.P.z = crab.z; tick(r, 0.4);
  assert.strictEqual(crab.state, 'chase', 'crab chasing');
  const cg = r.list().find(x => x.userData.kind === 'crab');
  const face = Math.atan2(r.P.x - crab.x, r.P.z - crab.z); let dd = Math.abs(((cg.rotation.y - face) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
  assert(Math.abs(dd - Math.PI / 2) < 0.05, 'crab body sideways to travel, offset ' + dd.toFixed(2));
  const r2 = mkTierB(); r2.P.x = 0; r2.P.z = -100 * U; tick(r2, 0.5);
  ['gull', 'drone'].forEach(k => { const g = r2.list().find(x => x.userData.kind === k); assert(g.position.y > 0.5 * U, k + ' hovering at ' + (g.position.y / U).toFixed(2) + ' m'); });
  const dr = r2.list().find(x => x.userData.kind === 'drone'); const rot0 = dr.userData.parts.rotors[0].rotation.y; tick(r2, 0.3);
  assert(dr.userData.parts.rotors[0].rotation.y > rot0 + 1, 'drone rotors spin');
  const gu = r2.list().find(x => x.userData.kind === 'gull'); assert(Math.abs(gu.userData.parts.wing0.rotation.z) > 0.01, 'gull wings flap');
});
t('tier B melee identities strike with roster-parity damage (crab claw-snap 5, gull swoop-peck 3)', () => {
  const r = mkTierB(); const crab = r.mobs._mobs().find(m => m.kind === 'crab'); r.P.x = crab.x + 1.5 * U; r.P.z = crab.z; tick(r, 2.2);
  const ch = r.hits.find(h => h.i.mob === 'crab'); assert(ch && ch.d === 5 && ch.i.weapon === 'claw-snap', JSON.stringify(r.hits));
  const r2 = mkTierB(); const gull = r2.mobs._mobs().find(m => m.kind === 'gull'); r2.P.x = gull.x + 1.5 * U; r2.P.z = gull.z; tick(r2, 2.2);
  const gh = r2.hits.find(h => h.i.mob === 'gull'); assert(gh && gh.d === 3 && gh.i.weapon === 'swoop-peck', JSON.stringify(r2.hits));
});
t('tier B drone zap bolt: ranged projectile travels and lands for roster-parity damage 4', () => {
  const r = mkTierB(); const dr = r.mobs._mobs().find(m => m.kind === 'drone'); r.P.x = dr.x + 14 * U; r.P.z = dr.z; tick(r, 2.4);
  assert(r.events.some(e => e.e === 'shot' && e.kind === 'drone' && e.weapon === 'zap-bolt'), 'zap bolt launched');
  const h = r.hits.find(x => x.k === 'mob-ranged' && x.i.mob === 'drone'); assert(h && h.d === 4, 'zap bolt landed: ' + JSON.stringify(r.hits.map(x => x.k)));
});
t('tier B kill -> drop -> loot grant lands (drone drops emp, ownership lands)', () => {
  const r = mkTierB(); const granted = [];
  ctx.WorldGadgets = { CATALOG: [{ id: 'emp', name: 'EMP' }], grant: (id) => { granted.push(id); return { ok: true, msg: 'EMP ready' }; } };
  const dr = r.mobs._mobs().find(m => m.kind === 'drone'); r.P.x = dr.x; r.P.z = dr.z; r.mobs.update(0.05);
  const before = r.mobs.stats().activePickups;
  r.mobs._hit(dr, 999);
  const kill = r.events.find(e => e.e === 'kill' && e.type === 'drone'); assert(kill && kill.drop === 'emp', 'kill carries drop');
  assert.strictEqual(r.mobs.stats().activePickups, before + 1, 'drop spawned');
  tick(r, 0.8);
  assert.deepStrictEqual(granted, ['emp']); assert.strictEqual(r.mobs.stats().pickups, 1, 'grant landed');
  delete ctx.WorldGadgets;
});
t('tier B attack cycle: windup -> strike -> recover phases are measurable and the damage moment lands on the contact frame inside the strike', () => {
  const expect = { crab: { windup: 0.5, strike: 0.16, recover: 0.3 }, gull: { windup: 0.55, strike: 0.18, recover: 0.32 }, drone: { windup: 0.7, strike: 0.14, recover: 0.3 } };
  TIER_B.forEach(k => {
    const r = mkTierB(); const m = r.mobs._mobs().find(x => x.kind === k);
    const tm = r.mobs.attackTimingFor(k); assert(tm && tm.windup === expect[k].windup && tm.strike === expect[k].strike && tm.recover === expect[k].recover, 'timing table ' + k);
    r.P.x = m.x + (k === 'drone' ? 14 : 1.5) * U; r.P.z = m.z;
    const seen = []; let hitAt = -1, strikeAt = -1, windupAt = -1;
    for (let i = 0; i < 160; i++) {
      r.mobs.update(0.05);
      if (m.phase && seen[seen.length - 1] !== m.phase) seen.push(m.phase);
      if (m.phase === 'windup' && windupAt < 0) { windupAt = i; assert.strictEqual(m.windupMax, expect[k].windup, k + ' windupMax'); }
      if (m.phase === 'strike' && strikeAt < 0) { strikeAt = i; assert.strictEqual(m.lungeMax, expect[k].strike, k + ' strike duration'); assert.strictEqual(m.recoverMax, expect[k].recover, k + ' recover duration'); }
      const struck = k === 'drone' ? r.events.some(e => e.e === 'shot' && e.kind === 'drone') : r.hits.some(h => h.i.mob === k);
      if (struck && hitAt < 0) hitAt = i;
      if (hitAt >= 0 && m.phase !== 'strike' && m.phase !== 'recover') break;
    }
    assert(windupAt >= 0 && strikeAt > windupAt, k + ' windup precedes strike: ' + seen.join('>'));
    const expHit = strikeAt + Math.max(0, Math.ceil(tm.contactAt * expect[k].strike / 0.05 - 1e-9) - 1);   // lane02 hit frames: damage/launch land contactAt into the strike, not at strike start
    assert(hitAt >= strikeAt && Math.abs(hitAt - expHit) <= 1, k + ' damage lands on the contact frame (hit step ' + hitAt + ', expected ~' + expHit + ', strike step ' + strikeAt + ')');
    const wi = seen.indexOf('windup'), si = seen.indexOf('strike'), ri = seen.indexOf('recover');
    assert(wi >= 0 && si > wi && ri > si, k + ' phase order windup>strike>recover: ' + seen.join('>'));
    assert(Math.abs((strikeAt - windupAt) * 0.05 - expect[k].windup) <= 0.1, k + ' windup duration measured ' + ((strikeAt - windupAt) * 0.05).toFixed(2) + 's');
  });
});
const ALL_KINDS = ['mummy', 'imp', 'wraith', 'stalker', 'wolf', 'golem', 'spitter', 'scorpion', 'skeleton', 'direwolf', 'lavahound', 'coyote', 'boar', 'bonehound', 'shade', 'shadow_wraith', 'magmagolem', 'gate_guardian', 'mugger', 'cultist', 'crab', 'gull', 'drone'];
function mkAll() {
  const scene = new THREE.Scene(), P = { x: 0, z: 0 }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0,
    extraCamps: ALL_KINDS.map((k, i) => ({ id: 'all-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  ['hit', 'kill', 'shot', 'shotland', 'aggro'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const grp = scene.children.find(c => c.name === 'world-mobs'); const list = () => grp.children.filter(c => c.userData && c.userData.kind);
  return { mobs, P, hits, events, list };
}
t('pass11 all types: explicit windup/strike/recover data, phase order windup>strike>recover, melee damage on the contact frame, ranged damage on arrival', () => {
  const r = mkAll();
  ALL_KINDS.forEach(k => {
    const tp = r.mobs.TYPES[k];
    assert(tp.windup > 0 && tp.strike > 0 && tp.recover > 0, k + ' explicit timing data (not defaults)');
    const tm = r.mobs.attackTimingFor(k);
    assert(tm.windup === tp.windup && tm.strike === tp.strike && tm.recover === tp.recover, k + ' timing table');
    const m = r.mobs._mobs().find(x => x.kind === k && x.camp.id === 'all-' + k);
    assert(m.phase === 'idle' && m.windupMax === tp.windup && m.lungeMax === tp.strike && m.recoverMax === tp.recover, k + ' spawn phase data');
    r.hits.length = 0; r.events.length = 0;
    r.P.x = m.x + (tp.ranged ? 14 : 1.5) * U; r.P.z = m.z;
    const seen = []; let strikeAt = -1, dmgAt = -1, shotAt = -1;
    for (let i = 0; i < 300; i++) {
      r.mobs.update(0.05);
      if (seen[seen.length - 1] !== m.phase) seen.push(m.phase);
      if (m.phase === 'strike' && strikeAt < 0) strikeAt = i;
      if (shotAt < 0 && r.events.some(e => e.e === 'shot' && e.kind === k)) shotAt = i;
      if (dmgAt < 0 && r.hits.some(h => h.i.mob === k)) dmgAt = i;
      if (dmgAt >= 0 && seen.includes('recover')) break;
    }
    const wi = seen.indexOf('windup'), si = seen.indexOf('strike'), ri = seen.indexOf('recover');
    assert(wi >= 0 && si > wi && ri > si, k + ' phase order: ' + seen.join('>'));
    assert(strikeAt >= 0 && dmgAt >= 0, k + ' struck and damaged (strike ' + strikeAt + ', dmg ' + dmgAt + ')');
    const h = r.hits.find(x => x.i.mob === k); assert(h.d === tp.dmg && h.i.weapon === r.mobs.weaponFor(k), k + ' damage parity ' + JSON.stringify(h));
    const expContact = strikeAt + Math.max(0, Math.ceil(tp.contactAt * tp.strike / 0.05 - 1e-9) - 1);   // lane02 hit frames: contact lands contactAt into the strike
    if (tp.ranged) { assert(shotAt >= strikeAt && Math.abs(shotAt - expContact) <= 1, k + ' projectile launches on the contact frame (shot ' + shotAt + ', expected ~' + expContact + ', strike ' + strikeAt + ')'); assert(dmgAt > shotAt, k + ' damage lands on arrival, after launch'); }
    else assert(dmgAt >= strikeAt && Math.abs(dmgAt - expContact) <= 1, k + ' melee damage on the contact frame (dmg ' + dmgAt + ', expected ~' + expContact + ', strike ' + strikeAt + ')');
    r.P.x = -500 * U; r.P.z = 500 * U; tick(r, 0.3);   // walk away so the next kind starts clean
  });
});
t('pass11 dodge: stepping out during the windup avoids melee; moving after launch avoids the projectile', () => {
  const r = mkAll(); const sk = r.mobs._mobs().find(x => x.kind === 'skeleton' && x.camp.id === 'all-skeleton');
  r.P.x = sk.x + 1.5 * U; r.P.z = sk.z;
  for (let i = 0; i < 60 && sk.phase !== 'windup'; i++) r.mobs.update(0.05);
  assert.strictEqual(sk.phase, 'windup', 'skeleton winding up');
  r.P.x = sk.x + 12 * U; tick(r, 1.2);
  assert(!r.hits.some(h => h.i.mob === 'skeleton'), 'melee dodged by leaving reach during windup');
  const r2 = mkAll(); const sp = r2.mobs._mobs().find(x => x.kind === 'spitter' && x.camp.id === 'all-spitter');
  r2.P.x = sp.x + 14 * U; r2.P.z = sp.z;
  for (let i = 0; i < 120 && !r2.events.some(e => e.e === 'shot' && e.kind === 'spitter'); i++) r2.mobs.update(0.05);
  assert(r2.events.some(e => e.e === 'shot' && e.kind === 'spitter'), 'spitter launched');
  r2.P.z = sp.z + 12 * U; tick(r2, 0.7);   // sidestep off the aim point before arrival
  assert(!r2.hits.some(h => h.i.mob === 'spitter'), 'projectile dodged by moving off the aim point');
  assert(r2.events.some(e => e.e === 'shotland' && e.kind === 'spitter' && e.hit === false), 'shot landed empty');
});
t('pass11 phase animation is measurable: sword arm, golem fists, wolf head, scorpion tail and wraith orb read differently per phase', () => {
  const r = mkAll();
  function sample(kind, ranged) {
    const m = r.mobs._mobs().find(x => x.kind === kind && x.camp.id === 'all-' + kind);
    m.bob = 0; m.speedK = 1;   // deterministic gait phase: recovery blends back into the gait swing, so a random bob phase made the return-pose sample flaky
    const parts = m.g.userData.parts;
    r.P.x = m.x + (ranged ? 14 : 1.5) * U; r.P.z = m.z;
    const s = {};
    for (let i = 0; i < 1500; i++) {
      r.mobs.update(0.01);   // fine sampling: short strikes (0.12-0.16 s) need sub-50 ms steps to catch mid-strike poses
      const wp = m.state === 'windup' ? 1 - Math.max(0, m.windup) / m.windupMax : 0;
      const sp = m.lunge > 0 ? 1 - Math.max(0, m.lunge) / m.lungeMax : 0;
      const rp = (m.lunge <= 0 && m.recover > 0) ? 1 - Math.max(0, m.recover) / m.recoverMax : 0;
      if (m.phase === 'windup' && wp > 0.75 && s.windup === undefined) s.windup = { arm0: parts.arm0 && parts.arm0.rotation.x, arm1: parts.arm1 && parts.arm1.rotation.x, head: parts.head && parts.head.rotation.x, tail: parts.tailSeg && parts.tailSeg.rotation.x, orb: parts.orb && parts.orb.scale.x / parts.orbBase.x, tele: parts.tele.visible };
      if (m.phase === 'strike' && s.strikeStart === undefined) s.strikeStart = { orb: parts.orb && parts.orb.scale.x / parts.orbBase.x };
      if (m.phase === 'strike' && sp > 0.85 && (s.strike === undefined || sp > s._sp)) { s._sp = sp; s.strike = { arm0: parts.arm0 && parts.arm0.rotation.x, arm1: parts.arm1 && parts.arm1.rotation.x, head: parts.head && parts.head.rotation.x, tail: parts.tailSeg && parts.tailSeg.rotation.x, orb: parts.orb && parts.orb.scale.x / parts.orbBase.x, tele: parts.tele.visible }; }   // deepest strike pose (lane02 cubic ease-in: first sp>0.85 sample is mid-swing, not the swung-down pose)
      if (m.phase === 'recover' && rp > 0.9 && s.recover === undefined) { s.recover = { arm0: parts.arm0 && parts.arm0.rotation.x, head: parts.head && parts.head.rotation.x, tail: parts.tailSeg && parts.tailSeg.rotation.x, orb: parts.orb && parts.orb.scale.x / parts.orbBase.x }; break; }   // late recovery: arm has returned to guard (lane02 ease-in-out settle)
    }
    r.P.x = -500 * U; r.P.z = 500 * U; tick(r, 0.3);
    return s;
  }
  const sk = sample('skeleton'); assert(sk.windup && sk.strike && sk.recover, 'skeleton samples ' + JSON.stringify(sk));
  assert(sk.windup.arm0 < -1.7, 'sword arm raised in windup: ' + sk.windup.arm0.toFixed(2));
  assert(sk.strike.arm0 > sk.windup.arm0 + 0.6, 'sword arm swung down in strike: ' + sk.strike.arm0.toFixed(2));
  assert(sk.recover.arm0 < sk.strike.arm0 - 0.3, 'sword arm returning in recovery: ' + sk.recover.arm0.toFixed(2));
  assert(sk.windup.tele && sk.strike.tele, 'telegraph ring reads through windup and strike');
  const go = sample('golem'); assert(go.windup.arm1 < -1.9 && Math.abs(go.strike.arm1 - go.strike.arm0) < 0.01, 'golem two-fist slam: windup arm1 ' + go.windup.arm1.toFixed(2) + ', strike arms together');
  const wo = sample('wolf'); assert(wo.windup.head < -0.2 && wo.strike.head > 0.2, 'wolf head pulls back then bites: ' + wo.windup.head.toFixed(2) + ' -> ' + wo.strike.head.toFixed(2));
  const sc = sample('scorpion'); assert(sc.windup.tail < -0.3 && sc.strike.tail > 0.2, 'scorpion tail curls then thrusts: ' + sc.windup.tail.toFixed(2) + ' -> ' + sc.strike.tail.toFixed(2));
  const wr = sample('wraith', true); assert(wr.strikeStart.orb > 1.4 && wr.recover.orb < wr.strikeStart.orb, 'wraith orb flashes at launch then dims: strike-start ' + wr.strikeStart.orb.toFixed(2) + ', recover ' + wr.recover.orb.toFixed(2));
});
t('pass15 detail: every type carries detail15 dressing; plainest five gained 10+ parts; shared geos/mats only', () => {
  const ALL = Object.keys(ctx.buildWorldMobs({ THREE, scene: new THREE.Scene(), heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }) }).TYPES);
  const scene = new THREE.Scene();
  ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: ALL.map((k, i) => ({ id: 'p15-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const geos = new Set(), mats = new Set();
  ALL.forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.detail15 || [];
    assert(det.length >= 2, k + ' detail15 parts: ' + det.length);
    det.forEach(mm => { assert(mm.isMesh, k + ' detail part is a mesh'); });
    g.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } });
  });
  ['mugger', 'cultist', 'mummy', 'skeleton', 'imp'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    assert(g.userData.parts.detail15.length >= 10, k + ' plainest-five detail: ' + g.userData.parts.detail15.length);
  });
  assert(geos.size <= 15, 'distinct shared geos stay at the pre-pass census (15): ' + geos.size);
  assert(mats.size <= 83, 'distinct mats stay at the pre-pass census (83): ' + mats.size);
});
t('detail r2: every type carries layered detailR2 slices; census unchanged; weapons/telegraphs intact', () => {
  const ALL = Object.keys(ctx.buildWorldMobs({ THREE, scene: new THREE.Scene(), heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }) }).TYPES);
  const scene = new THREE.Scene();
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: ALL.map((k, i) => ({ id: 'r2-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const geos = new Set(), mats = new Set();
  ALL.forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.detailR2 || [];
    assert(det.length >= 4, k + ' detailR2 parts: ' + det.length);
    det.forEach(mm => { assert(mm.isMesh, k + ' detailR2 part is a mesh'); });
    assert(g.userData.parts.tele, k + ' telegraph ring intact');
    assert(api.weaponFor(k), k + ' weapon identity intact');
    g.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } });
  });
  assert(geos.size <= 15, 'distinct shared geos stay at census (15): ' + geos.size);
  assert(mats.size <= 83, 'distinct mats stay at census (83): ' + mats.size);
});
t('detail r3: every type carries silhouette-first detailR3 forms; census unchanged; weapons/telegraphs intact', () => {
  const ALL = Object.keys(ctx.buildWorldMobs({ THREE, scene: new THREE.Scene(), heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }) }).TYPES);
  const scene = new THREE.Scene();
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: ALL.map((k, i) => ({ id: 'r3-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const geos = new Set(), mats = new Set();
  ALL.forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.detailR3 || [];
    assert(det.length >= 24, k + ' detailR3 parts: ' + det.length);
    det.forEach(mm => { assert(mm.isMesh, k + ' detailR3 part is a mesh'); });
    assert(g.userData.parts.tele, k + ' telegraph ring intact');
    assert(api.weaponFor(k), k + ' weapon identity intact');
    g.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } });
  });
  ['skeleton', 'gate_guardian', 'golem', 'boar', 'wolf'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    assert(g.userData.parts.detailR3.length >= 50, k + ' rated-frame detailR3 parts: ' + g.userData.parts.detailR3.length);
  });
  assert(geos.size <= 15, 'distinct shared geos stay at census (15): ' + geos.size);
  assert(mats.size <= 83, 'distinct mats stay at census (83): ' + mats.size);
});
t('rigging r2: hit recoil eases out (no binary snap) and gait cadence scales with mob speed', () => {
  const r = mk(); const imp = near(r, 'imp'); r.P.x = imp.position.x - 2 * U; r.P.z = imp.position.z; r.mobs.update(0.05);
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 5);
  const rots = [];
  for (let i = 0; i < 5; i++) { r.mobs.update(0.02); rots.push(imp.userData.parts.inner.rotation.x); }
  assert(rots[0] < -0.05, 'recoil engages: ' + rots[0]);
  assert(Math.abs(rots[4]) < Math.abs(rots[0]) * 0.6, 'recoil eases toward 0: ' + rots.join(','));
  assert(rots.every(v => v <= 0), 'recoil never overshoots positive');
  // gait cadence: leg zero-crossings in chase — wolf (8.4 m/s) cycles faster than golem (2.4 m/s)
  const crossings = (kind) => {
    const r2 = mk(); const g = near(r2, kind); r2.P.x = g.position.x + 20 * U; r2.P.z = g.position.z;
    let prev = 0, n = 0;
    for (let i = 0; i < 40; i++) { r2.mobs.update(0.05); const v = g.userData.parts.leg0 ? g.userData.parts.leg0.rotation.x : 0; if (prev !== 0 && Math.sign(v) !== Math.sign(prev)) n++; if (v !== 0) prev = v; }
    return n;
  };
  const cw = crossings('wolf'), cg = crossings('golem');
  assert(cw > cg, 'wolf gait faster than golem: wolf=' + cw + ' golem=' + cg);
});
t('r3 strike variety: atkN increments per strike and lunge depth alternates 0.30 / 0.42', () => {
  const r = mk(); const g = near(r, 'wolf'); const m = r.mobs._mobs().find(x => x.kind === 'wolf');
  r.P.x = m.x + 1.5 * U; r.P.z = m.z;
  const peaks = []; let cur = 0, inStrike = false;
  for (let i = 0; i < 400 && peaks.length < 2; i++) {
    r.mobs.update(0.02);
    if (m.phase === 'strike') { inStrike = true; cur = Math.max(cur, Math.abs(g.userData.parts.inner.position.z)); }
    else if (inStrike) { peaks.push(cur); cur = 0; inStrike = false; }
  }
  assert.strictEqual(peaks.length, 2, 'two strikes observed: ' + peaks.join(','));
  assert(m.atkN >= 2, 'atkN counted strikes: ' + m.atkN);
  assert(Math.abs(peaks[0] - 0.30) < 0.05 && Math.abs(peaks[1] - 0.42) < 0.05, 'lunge depth alternates: ' + peaks.join(','));
});
t('detail r4: every type carries play-distance detailR4 readability forms; census unchanged; weapons/telegraphs intact', () => {
  const ALL = Object.keys(ctx.buildWorldMobs({ THREE, scene: new THREE.Scene(), heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }) }).TYPES);
  const scene = new THREE.Scene();
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: ALL.map((k, i) => ({ id: 'r4-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const geos = new Set(), mats = new Set();
  ALL.forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.detailR4 || [];
    assert(det.length >= 10, k + ' detailR4 parts: ' + det.length);
    det.forEach(mm => { assert(mm.isMesh, k + ' detailR4 part is a mesh'); });
    assert(g.userData.parts.tele, k + ' telegraph ring intact');
    assert(api.weaponFor(k), k + ' weapon identity intact');
    g.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } });
  });
  ['wolf', 'direwolf', 'boar', 'bonehound', 'lavahound', 'coyote', 'stalker'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    assert(g.userData.parts.detailR4.length >= 18, k + ' quad detailR4 parts: ' + g.userData.parts.detailR4.length);
  });
  assert(geos.size <= 15, 'distinct shared geos stay at census (15): ' + geos.size);
  assert(mats.size <= 83, 'distinct mats stay at census (83): ' + mats.size);
});
t('detail r5: every type carries sculptural detailR5 body masses; census unchanged; attack timing untouched', () => {
  const ALL = Object.keys(ctx.buildWorldMobs({ THREE, scene: new THREE.Scene(), heightAt: () => 0, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }) }).TYPES);
  const scene = new THREE.Scene();
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: ALL.map((k, i) => ({ id: 'r5-' + k, kind: k, x: i * 90 * U, z: -100 * U, n: 1, spread_m: 8 })) });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  const geos = new Set(), mats = new Set();
  ALL.forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.detailR5 || [];
    assert(det.length >= 8, k + ' detailR5 parts: ' + det.length);
    det.forEach(mm => { assert(mm.isMesh, k + ' detailR5 part is a mesh'); });
    assert(g.userData.parts.tele, k + ' telegraph ring intact');
    const tm = api.attackTimingFor(k); assert(tm && tm.windup > 0 && tm.strike > 0 && tm.contactAt > 0, k + ' attack timing intact');
    g.traverse(o => { if (o.isMesh) { geos.add(o.geometry); mats.add(o.material); } });
  });
  ['wolf', 'direwolf', 'boar', 'bonehound', 'lavahound', 'coyote', 'stalker'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    assert(g.userData.parts.detailR5.length >= 20, k + ' quad detailR5 parts: ' + g.userData.parts.detailR5.length);
  });
  assert(geos.size <= 15, 'distinct shared geos stay at census (15): ' + geos.size);
  assert(mats.size <= 83, 'distinct mats stay at census (83): ' + mats.size);
});
t('detail r4 glb: wolf/direwolf GLB swap keeps holder-parented adornment visible after procedural inner hides', () => {
  const scene = new THREE.Scene();
  const fakeScene = new THREE.Group();
  const bone = new THREE.Bone(); bone.position.y = 1; fakeScene.add(bone);
  const loader = { load: (url, cb) => cb({ scene: fakeScene, animations: [] }) };
  const cloneSkinned = (src) => { const g = new THREE.Group(); const b = new THREE.Bone(); b.position.y = 1; g.add(b); return g; };
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), wolfModel: { loader, cloneSkinned, url: '/assets/creatures/wolf.glb' } });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  ['wolf', 'direwolf'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const det = g.userData.parts.glbDetail || [];
    assert(det.length >= 12, k + ' glbDetail parts: ' + det.length);
    let holderDet = null; g.traverse(o => { if (o.name === 'glb-detail-r4') holderDet = o; });
    assert(holderDet && holderDet.visible, k + ' glb-detail-r4 group present and visible');
    assert(det.every(mm => mm.isMesh), k + ' glbDetail parts are meshes');
  });
  const dw = grp.children.find(x => x.userData && x.userData.kind === 'direwolf');
  const wf = grp.children.find(x => x.userData && x.userData.kind === 'wolf');
  assert(dw.userData.parts.glbDetail.length > wf.userData.parts.glbDetail.length, 'direwolf boss adornment richer than wolf');
  // unnamed-bone rig: clean root fallback, nothing tracked, nothing lost
  assert(wf.userData.parts.glbTrack && wf.userData.parts.glbTrack.tracked === 0 && wf.userData.parts.glbTrack.fallback === wf.userData.parts.glbDetail.length, 'unnamed rig falls back to holder parenting');
});
t('glb bone tracking (01R3): adornment attaches to named rig bones and follows articulation; missing bones fall back', () => {
  const scene = new THREE.Scene();
  const BONE_NAMES = ['Kopf.002', 'Kopf', 'Hals', 'Brust', 'Bauch.001', 'Bauch', 'Becken', 'Schwanz', 'Schwanz.001', 'Schwanz.002', 'Unterarm_L', 'Unterarm_R', 'Unterschenkel_L', 'Unterschenkel_R'];
  const loader = { load: (url, cb) => cb({ scene: new THREE.Group(), animations: [] }) };
  const cloneSkinned = () => {
    const g = new THREE.Group();
    const root = new THREE.Bone(); root.name = 'root'; root.position.y = 0.5; g.add(root);
    BONE_NAMES.forEach((n, i) => { const b = new THREE.Bone(); b.name = n; b.position.set(0, 0.4 + i * 0.02, 0.3 - i * 0.05); root.add(b); });
    return g;
  };
  ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), wolfModel: { loader, cloneSkinned, url: '/assets/creatures/wolf.glb' } });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  ['wolf', 'direwolf'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const tr = g.userData.parts.glbTrack;
    assert(tr && tr.tracked === tr.total && tr.fallback === 0, k + ' fully bone-tracked on named rig: ' + JSON.stringify(tr));
    g.userData.parts.glbDetail.forEach(mm => assert(mm.parent && mm.parent.isBone, k + ' part parented to a bone (' + mm.userData.glbSlot + ')'));
    const slots = new Set(g.userData.parts.glbDetail.map(mm => mm.userData.glbSlot));
    ['head', 'neck', 'chest', 'chestFront', 'spineMid', 'spineBack', 'pelvis', 'tail', 'tailMid', 'tailTip', 'legFL', 'legFR', 'legHL', 'legHR'].forEach(s => { if (k === 'wolf' && s === 'head') return; assert(slots.has(s), k + ' tracks slot ' + s); });
    // slot -> rig bone mapping matches the real wolf.glb skeleton (01R4; head/chestFront corrected 01R5: Kopf carries the bite thrust, Bauch.003 the chest front — this stub rig has no Bauch.003, so chestFront falls back to Brust)
    const wantBone = { neck: 'Hals', chest: 'Brust', chestFront: 'Brust', spineMid: 'Bauch.001', spineBack: 'Bauch', pelvis: 'Becken', tail: 'Schwanz', tailMid: 'Schwanz.001', tailTip: 'Schwanz.002', legFL: 'Unterarm_L', legFR: 'Unterarm_R', legHL: 'Unterschenkel_L', legHR: 'Unterschenkel_R' };
    if (k === 'direwolf') wantBone.head = 'Kopf';
    Object.entries(wantBone).forEach(([s, bn]) => assert(tr.bones[s] === bn, k + ' slot ' + s + ' -> ' + bn + ' (got ' + tr.bones[s] + ')'));
    // leg articulation: rotating a forearm bone must move its shin band
    const band = g.userData.parts.glbDetail.find(mm => mm.userData.glbSlot === 'legFL');
    const bb = new THREE.Vector3(); band.getWorldPosition(bb);
    band.parent.rotation.x += 0.5; g.updateWorldMatrix(true, true);
    const ba = new THREE.Vector3(); band.getWorldPosition(ba);
    assert(bb.distanceTo(ba) > 0.005, k + ' shin band follows forearm bone articulation');
    // articulation: rotating the neck bone must move the collar's world position
    const collar = g.userData.parts.glbDetail.find(mm => mm.userData.glbSlot === 'neck');
    const before = new THREE.Vector3(); collar.getWorldPosition(before);
    collar.parent.rotation.x += 0.6; g.updateWorldMatrix(true, true);
    const after = new THREE.Vector3(); collar.getWorldPosition(after);
    assert(before.distanceTo(after) > 0.01, k + ' collar follows neck bone articulation');
  });
});
t('glb bone tracking (01R4): GLTFLoader-sanitized bone names (dots stripped) still fully track', () => {
  const scene = new THREE.Scene();
  const FLAT_NAMES = ['Kopf002', 'Kopf', 'Hals', 'Brust', 'Bauch001', 'Bauch', 'Becken', 'Schwanz', 'Schwanz001', 'Schwanz002', 'Unterarm_L', 'Unterarm_R', 'Unterschenkel_L', 'Unterschenkel_R'];
  const loader = { load: (url, cb) => cb({ scene: new THREE.Group(), animations: [] }) };
  const cloneSkinned = () => {
    const g = new THREE.Group();
    const root = new THREE.Bone(); root.name = 'root'; root.position.y = 0.5; g.add(root);
    FLAT_NAMES.forEach((n, i) => { const b = new THREE.Bone(); b.name = n; b.position.set(0, 0.4 + i * 0.02, 0.3 - i * 0.05); root.add(b); });
    return g;
  };
  ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), wolfModel: { loader, cloneSkinned, url: '/assets/creatures/wolf.glb' } });
  const grp = scene.children.find(c => c.name === 'world-mobs');
  ['wolf', 'direwolf'].forEach(k => {
    const g = grp.children.find(x => x.userData && x.userData.kind === k);
    const tr = g.userData.parts.glbTrack;
    assert(tr && tr.tracked === tr.total && tr.fallback === 0, k + ' fully tracked on sanitized rig: ' + JSON.stringify(tr));
    assert(tr.bones.spineMid === 'Bauch001' && tr.bones.tailTip === 'Schwanz002', k + ' dotted slots resolve via sanitized aliases');
  });
});
t('glb strike clip (01R6): strike scrubs the run-clip lunge stride, extension peak on the contact frame, contact timing unchanged', () => {
  const scene = new THREE.Scene(); const P = { x: 0, z: 0 }; const hits = [], hf = [];
  // stub rig: Kopf002 rides Hals so the run clip's Hals.z track moves the head (FK landmarks readable)
  const cloneSkinned = () => {
    const g = new THREE.Group(); const root = new THREE.Bone(); root.name = 'root'; root.position.y = 0.5; g.add(root);
    const mkB = (n, parent, y, z) => { const b = new THREE.Bone(); b.name = n; b.position.set(0, y, z); parent.add(b); return b; };
    const becken = mkB('Becken', root, 0.1, -0.4); const hals = mkB('Hals', root, 0.3, 0.2);
    mkB('Kopf002', hals, 0.05, 0.15); mkB('Kopf', hals, 0, 0.1); mkB('Unterkiefer', hals, -0.05, 0.15);
    mkB('Brust', root, 0.25, 0.05); mkB('Bauch001', root, 0.2, -0.1); mkB('Bauch', root, 0.15, -0.25);
    mkB('Schwanz', becken, 0, -0.1); mkB('Schwanz001', becken, 0, -0.2); mkB('Schwanz002', becken, 0, -0.3);
    mkB('Unterarm_L', root, -0.2, 0.2); mkB('Unterarm_R', root, -0.2, 0.2); mkB('Unterschenkel_L', root, -0.2, -0.3); mkB('Unterschenkel_R', root, -0.2, -0.3);
    return g;
  };
  const idleClip = new THREE.AnimationClip('idle', 1, []);
  const runTrack = new THREE.VectorKeyframeTrack('Hals.position', [0, 0.3, 0.6, 0.708], [0, 0.3, 0.2, 0, 0.3, 0.35, 0, 0.3, 0.05, 0, 0.3, 0.2]);
  const runClip = new THREE.AnimationClip('run', 0.708, [runTrack]);
  const loader = { load: (url, cb) => cb({ scene: new THREE.Group(), animations: [idleClip, runClip] }) };
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d) => hits.push(d), nightFactor: () => 0, wolfModel: { loader, cloneSkinned, url: '/assets/creatures/wolf.glb' }, extraCamps: [{ id: 'stage-wolf', kind: 'wolf', x: 0, z: 0, n: 1, spread_m: 1 }] });
  api.on('hitframe', (a) => hf.push(a));
  const m = api._mobs().find(x => x.camp && x.camp.id === 'stage-wolf');
  assert(m.glbBody && m.strikeFrac, 'strike landmarks derived from the run clip: ' + JSON.stringify(m.strikeFrac));
  assert(Math.abs(m.strikeFrac.fp - 0.3 / 0.708) < 0.05, 'extension peak fraction read from clip: ' + m.strikeFrac.fp);
  const headZ = () => { const hv = new THREE.Vector3(), pv = new THREE.Vector3(); let h = null, p = null; m.g.traverse(o => { if (o.isBone && o.name === 'Kopf002') h = o; if (o.isBone && o.name === 'Becken') p = o; }); h.getWorldPosition(hv); p.getWorldPosition(pv); return hv.x - pv.x; };   // head-forward reach (wolf faces +x toward the player; inner lunge translation cancels)
  P.x = m.x + 1.5 * U; P.z = m.z;
  let tContact = -1, timeAtContact = -1, wAtContact = -1, zStart = null, zContact = null, sawStrikeClip = false, sawIdleWindup = false, tSim = 0, strikeStartT = -1;
  for (let i = 0; i < 3000 && tContact < 0; i++) {
    api.update(0.002); tSim += 0.002;
    if (m.phase === 'windup' && m.actCur === m.actIdle && !m.strikeClip) sawIdleWindup = true;
    if (m.phase === 'strike') { if (strikeStartT < 0) { strikeStartT = tSim; zStart = headZ(); } if (m.strikeClip) sawStrikeClip = true; }
    if (m.contactDone && tContact < 0) { tContact = tSim; timeAtContact = m.actRun.time; wAtContact = m.actRun.getEffectiveWeight(); zContact = headZ(); }
  }
  assert(sawIdleWindup, 'windup still plants on the idle clip');
  assert(sawStrikeClip, 'strike engages the lunge-stride clip');
  assert(tContact > 0, 'contact frame reached');
  const tm = api.attackTimingFor('wolf');
  assert(Math.abs((tContact - strikeStartT) - tm.strike * tm.contactAt) < 0.01, 'lane02 contact timing unchanged: contact at ' + (tContact - strikeStartT).toFixed(3) + 's into strike, expected ' + (tm.strike * tm.contactAt).toFixed(3));
  assert(Math.abs(timeAtContact - m.strikeFrac.fp * m.strikeFrac.dur) < 0.03, 'stride extension peak on the contact frame: clip time ' + timeAtContact.toFixed(3) + ' vs peak ' + (m.strikeFrac.fp * m.strikeFrac.dur).toFixed(3));
  assert(wAtContact > 0.95, 'strike clip at full weight on contact: ' + wAtContact);
  assert(zContact > zStart + 0.03, 'head articulates forward through the strike: ' + zStart.toFixed(3) + ' -> ' + zContact.toFixed(3));
  assert(hf.length >= 1 && hf[0].applied === true, 'hitframe applied on contact');
  assert(hits.length >= 1 && hits[0] === api.TYPES.wolf.dmg, 'damage value unchanged: ' + hits[0]);
  for (let i = 0; i < 600 && m.strikeClip; i++) api.update(0.002);
  assert(!m.strikeClip && m.actRun.paused === false, 'strike clip releases after recovery, run action unpaused');
});
t('glb strike clip (01R6): no run clip -> strike keeps the idle base (clean fallback)', () => {
  const scene = new THREE.Scene(); const P = { x: 0, z: 0 };
  const cloneSkinned = () => { const g = new THREE.Group(); const b = new THREE.Bone(); b.name = 'Hals'; b.position.y = 1; g.add(b); return g; };
  const loader = { load: (url, cb) => cb({ scene: new THREE.Group(), animations: [new THREE.AnimationClip('idle', 1, [])] }) };
  const api = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: () => {}, nightFactor: () => 0, wolfModel: { loader, cloneSkinned, url: '/assets/creatures/wolf.glb' }, extraCamps: [{ id: 'stage-wolf', kind: 'wolf', x: 0, z: 0, n: 1, spread_m: 1 }] });
  const m = api._mobs().find(x => x.camp && x.camp.id === 'stage-wolf');
  assert(!m.strikeFrac, 'no landmarks without a run clip');
  P.x = m.x + 1.5 * U; P.z = m.z;
  let sawStrike = false, strikeOnIdle = false;
  for (let i = 0; i < 1500 && !sawStrike; i++) { api.update(0.01); if (m.phase === 'strike') { sawStrike = true; strikeOnIdle = !m.strikeClip && m.actCur === m.actIdle; } }
  assert(sawStrike && strikeOnIdle, 'strike observed on the idle base');
});
t('combat feel: sacred telegraph builds through windup and peaks at strike without changing attack timing', () => {
  const r = mk(); const m = r.mobs._mobs().find(x => x.kind === 'skeleton') || r.mobs._mobs()[0];
  const early = r.mobs.telegraphStyleFor(Object.assign({}, m, { phase: 'windup', state: 'windup', windup: m.windupMax * 0.75, windupMax: m.windupMax }));
  const late = r.mobs.telegraphStyleFor(Object.assign({}, m, { phase: 'windup', state: 'windup', windup: 0, windupMax: m.windupMax }));
  const contact = r.mobs.telegraphStyleFor(Object.assign({}, m, { phase: 'strike', lunge: m.lungeMax * (1 - (m.contactAt || 0.6)), lungeMax: m.lungeMax, contactAt: m.contactAt || 0.6 }));
  assert.strictEqual(early.pattern, 'sacred-geometry'); assert(late.scale > early.scale && late.opacity > early.opacity, 'telegraph builds through windup');
  assert(contact.visible && contact.color === 0xffd24a && contact.contactPulse > 0.9, 'strike telegraph peaks at contact');
  const tm = r.mobs.attackTimingFor(m.kind); assert(tm.contactTime === tm.windup + tm.strike * tm.contactAt, 'timing data unchanged');
});
t('combat r2: telegraph shapes and family movement profiles differ without timing changes', () => {
  const r = mk(); const m = r.mobs._mobs().find(x => x.kind === 'skeleton') || r.mobs._mobs()[0];
  const mkStyle = (kind) => r.mobs.telegraphStyleFor(Object.assign({}, m, { kind, phase: 'windup', state: 'windup', windup: 0, windupMax: m.windupMax }));
  const sk = mkStyle('skeleton'), cult = mkStyle('cultist'), gate = mkStyle('gate_guardian');
  assert.strictEqual(sk.shape, 'arc'); assert.strictEqual(cult.shape, 'line'); assert.strictEqual(gate.shape, 'circle');
  assert(sk.scaleX > 2 && sk.scaleZ > sk.scaleX && cult.scaleZ > cult.scaleX * 2 && gate.scaleX === gate.scaleZ, 'shaped telegraph scales are camp-readable');
  assert.strictEqual(r.mobs.combatProfileFor('wolf').move, 'circle');
  assert.strictEqual(r.mobs.combatProfileFor('golem').move, 'advance');
  assert.strictEqual(r.mobs.combatProfileFor('boar').move, 'backstep');
  assert.strictEqual(r.mobs.combatProfileFor('spitter').move, 'strafe');
  for (const kind of ['skeleton', 'cultist', 'gate_guardian', 'wolf', 'golem']) { const tm = r.mobs.attackTimingFor(kind); assert(tm.contactTime === tm.windup + tm.strike * tm.contactAt, kind + ' timing unchanged'); }
});
t('combat r3: every enemy family has attack/hit/death coverage; shield families guard', () => {
  const r = mk();
  Object.keys(r.mobs.TYPES).forEach(kind => {
    const cov = r.mobs.animCoverageFor(kind);
    assert.strictEqual(cov.attack, 'windup-strike-recover', kind);
    assert.strictEqual(cov.hit, 'eased-recoil', kind);
    assert.strictEqual(cov.death, 'fall-settle', kind);
    assert(cov.weapon, kind + ' weapon identity');
    const tm = r.mobs.attackTimingFor(kind);
    assert(tm.contactTime === tm.windup + tm.strike * tm.contactAt, kind + ' timing unchanged');
  });
  assert.strictEqual(r.mobs.animCoverageFor('skeleton').block, 'shield-guard');
  assert.strictEqual(r.mobs.animCoverageFor('gate_guardian').block, 'gate-guard');
  const sk = r.mobs._mobs().find(x => x.kind === 'skeleton');
  if (sk) { r.mobs._hit(sk, 1); assert(sk.guardT > 0, 'skeleton guard brace on hit'); }
});
t('enemies-improve: telegraph contact cue ramps past 70% windup and peaks at strike; timing unchanged', () => {
  const r = mk(); const m = r.mobs._mobs().find(x => x.kind === 'golem');
  const early = r.mobs.telegraphStyleFor({ kind: 'golem', phase: 'windup', state: 'windup', windup: 0.9, windupMax: 1.1, contactAt: 0.7 });
  const late = r.mobs.telegraphStyleFor({ kind: 'golem', phase: 'windup', state: 'windup', windup: 0.02, windupMax: 1.1, contactAt: 0.7 });
  assert.strictEqual(early.cue, 0, 'no cue early in windup');
  assert(late.cue > 0.8, 'cue near full late in windup: ' + late.cue);
  const strike = r.mobs.telegraphStyleFor({ kind: 'golem', phase: 'strike', state: 'chase', lunge: 0.05, lungeMax: 0.22, contactAt: 0.7 });
  assert.strictEqual(strike.cue, 1, 'cue full at strike');
  const tm = r.mobs.attackTimingFor('golem'); assert(tm.contactTime === tm.windup + tm.strike * tm.contactAt, 'timing unchanged');
});
t('attacks/movesets 2026-12-03: contact pulse survives coarse strike steps without timing changes', () => {
  const r = mk();
  const crossed = [
    ['coyote', 0.14, 0.5, 0.04],   // 30 fps first contact sample: sp 0.714, old symmetric pulse 0.143
    ['mugger', 0.12, 0.5, 0.02],   // 20 fps first contact sample: sp 0.833, old symmetric pulse 0
    ['crab', 0.16, 0.35, 0.06]     // 20 fps first contact sample: sp 0.625, old symmetric pulse 0
  ];
  for (const [kind, strike, contactAt, lunge] of crossed) {
    const st = r.mobs.telegraphStyleFor({ kind, phase: 'strike', state: 'chase', lunge, lungeMax: strike, contactAt, contactDone: true });
    assert(st.visible && st.color === 0xffd24a, kind + ' strike telegraph visible');
    assert(st.contactPulse > 0.5, kind + ' contact pulse survives coarse step: ' + st.contactPulse);
    const tm = r.mobs.attackTimingFor(kind);
    assert(tm.strike === strike && tm.contactAt === contactAt && tm.contactTime === tm.windup + tm.strike * tm.contactAt, kind + ' timing unchanged');
  }
  const approach = r.mobs.telegraphStyleFor({ kind: 'coyote', phase: 'strike', state: 'chase', lunge: 0.084, lungeMax: 0.14, contactAt: 0.5, contactDone: false });
  assert(approach.contactPulse > 0.55 && approach.contactPulse < 0.65, 'pre-contact pulse still rises into contact: ' + approach.contactPulse);
  const held = r.mobs.telegraphStyleFor({ kind: 'coyote', phase: 'strike', state: 'chase', lunge: 0.014, lungeMax: 0.14, contactAt: 0.5, contactDone: true, contactHold: 0.03 });
  assert.strictEqual(held.contactPulse, 1, 'contact hold pins the pulse on the connecting frame');
});
t('enemies-improve: lock ring shows only on the locked target; boss kinds carry a boss ring', () => {
  const r = mk(); const g = near(r, 'golem'); const mob = r.mobs._mobs().find(m => m.g === g);
  r.P.x = g.position.x + 6 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  assert.strictEqual(g.userData.parts.lockRing.visible, false, 'lock ring hidden before lock');
  assert(g.userData.parts.bossRing, 'golem boss ring exists');
  const w = near(r, 'wolf'); assert(!w.userData.parts.bossRing, 'non-boss has no boss ring');
  const tgt = r.mobs.targets().find(x => x.kind === 'golem' && x.x === mob.x && x.z === mob.z);
  r.mobs.setLocked(tgt.id); r.mobs.update(0.05);
  assert.strictEqual(g.userData.parts.lockRing.visible, true, 'lock ring visible on locked target');
  r.mobs.setLocked(null); r.mobs.update(0.05);
  assert.strictEqual(g.userData.parts.lockRing.visible, false, 'lock ring hides on release');
});
t('enemies-improve: drops carry a light beam; plate phase read tracks windup', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x + 4 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  const p = r.mobs.spawnPickup('dressing-spray', g.position.x, g.position.z, { source: 'mob', kind: 'imp' });
  assert(p.g.children.some(c => c.name === 'drop-beam'), 'drop beam mesh present');
  const mob = r.mobs._mobs().find(m => m.g === g);
  mob.state = 'windup'; mob.phase = 'windup'; mob.windup = mob.windupMax = 0.6;
  r.mobs.update(0.01);
  assert.strictEqual(g.userData.parts.plate.phaseShown, 1, 'plate phase read = windup');
});
t('lane8: clustered camp plates stagger vertically; skeleton stance widened; telegraph uses normal blending', () => {
  const r = mk(); const camp = r.mobs._mobs()[0].camp;
  r.P.x = camp.x + 8 * U; r.P.z = camp.z; tick(r, 0.6);
  const ys = camp.mobs.filter(m => !m.dead).map(m => m.g.userData.parts.bar.position.y);
  assert(new Set(ys.map(y => y.toFixed(2))).size >= 2, 'plate heights stagger across camp mates: ' + ys.join(','));
  const scene2 = new THREE.Scene();
  ctx.buildWorldMobs({ THREE, scene: scene2, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: { x: 0, z: 0 }, alive: true }), extraCamps: [{ id: 'citadel-guard', kind: 'skeleton', x: 0, z: -100 * U, n: 1, spread_m: 9 }] });
  const sk = scene2.children.find(c => c.name === 'world-mobs').children.find(g => g.userData && g.userData.kind === 'skeleton');
  assert(Math.abs(sk.userData.parts.leg0.position.x + 0.27) < 1e-9 && Math.abs(sk.userData.parts.leg1.position.x - 0.27) < 1e-9, 'skeleton legs widened to ±0.27');
  assert.notStrictEqual(sk.userData.parts.tele.material.blending, THREE.AdditiveBlending, 'telegraph reads on bright ground (normal blending)');
  const tm = r.mobs.attackTimingFor('skeleton'); assert(tm.windup === 0.5 && tm.strike === 0.16, 'timing unchanged by lane8 polish');
});
t('lane8-refill: same-tier camp plates separate horizontally; wraith frost read; wolf/wraith timing unchanged', () => {
  const r = mk(); const camp = r.mobs._mobs()[0].camp;
  r.P.x = camp.x + 8 * U; r.P.z = camp.z; tick(r, 0.6);
  const bars = camp.mobs.filter(m => !m.dead).map(m => m.g.userData.parts.bar);
  assert(bars.length >= 4, 'camp has >=4 mates for same-tier check');
  const stagY = i => bars[i].position.y - (bars[i].userData.deovY || 0) - bars[i].userData.baseY;   // slot 3 is the companion kind (different baseY), so compare stagger offsets, not raw heights; de-overlap offset excluded (refill3's mechanism)
  assert(Math.abs(stagY(0) - stagY(3)) < 1e-9, 'slots 0/3 share a vertical stagger tier');
  assert(Math.abs(bars[0].position.x - bars[3].position.x) > 0.5, 'same-tier neighbours separate horizontally: ' + bars[0].position.x + ' vs ' + bars[3].position.x);
  assert(new Set(bars.map(b => b.position.x.toFixed(2))).size >= 3, 'plate lateral positions spread across camp mates');
  assert.strictEqual(r.mobs.TYPES.wraith.opacity, 0.6, 'wraith frost-ghost translucency');
  assert.strictEqual(r.mobs.TYPES.wraith.tint, 0xa9dcff, 'wraith frost tint');
  const tw = r.mobs.attackTimingFor('wolf'); assert(tw.windup === 0.6 && tw.strike === 0.16 && tw.recover === 0.3, 'wolf timing unchanged by refill polish');
  const tr = r.mobs.attackTimingFor('wraith'); assert(tr.windup === 0.7 && tr.strike === 0.16 && tr.recover === 0.35, 'wraith timing unchanged by refill polish');
});
t('lane8-refill2: telegraph tilts onto terrain slope; flat ground stays flat; timing unchanged', () => {
  const scene2 = new THREE.Scene(); const P2 = { x: 0, z: 0 };
  const mobs2 = ctx.buildWorldMobs({ THREE, scene: scene2, heightAt: (x) => x * 0.5, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P2, alive: true }), nightFactor: () => 0, extraCamps: [{ id: 'slope-skeletons', kind: 'skeleton', x: 0, z: -100 * U, n: 1, spread_m: 9 }] });
  const mob = mobs2._mobs().find(m => m.kind === 'skeleton');
  P2.x = mob.x + 8 * U; P2.z = mob.z;
  for (let i = 0; i < 40; i++) mobs2.update(0.05);
  mob.state = 'windup'; mob.phase = 'windup'; mob.windup = mob.windupMax = 0.6;
  mobs2.update(0.01);
  const tele = mob.g.userData.parts.tele;
  assert(tele.visible, 'telegraph visible in windup');
  const world = new THREE.Vector3(0, 0, 1).applyQuaternion(tele.quaternion).applyAxisAngle(new THREE.Vector3(0, 1, 0), mob.g.rotation.y);
  assert(world.angleTo(new THREE.Vector3(-0.5, 1, 0).normalize()) < 0.08, 'telegraph normal aligns to slope: ' + world.toArray().map(v => v.toFixed(3)).join(','));
  const r = mk(); const camp = r.mobs._mobs()[0].camp;
  r.P.x = camp.x + 8 * U; r.P.z = camp.z; tick(r, 0.6);
  const fm = camp.mobs.find(m => !m.dead); fm.state = 'windup'; fm.phase = 'windup'; fm.windup = fm.windupMax = 0.6; r.mobs.update(0.01);
  const fworld = new THREE.Vector3(0, 0, 1).applyQuaternion(fm.g.userData.parts.tele.quaternion).applyAxisAngle(new THREE.Vector3(0, 1, 0), fm.g.rotation.y);
  assert(fworld.angleTo(new THREE.Vector3(0, 1, 0)) < 0.02, 'flat ground telegraph stays flat');
  const tm = mobs2.attackTimingFor('skeleton'); assert(tm.windup === 0.5 && tm.strike === 0.16, 'timing unchanged by refill2 polish');
});
t('lane8-refill3: screen-space plate de-overlap separates a converged cluster; boss plate immovable; timing unchanged', () => {
  const rectsOf = (scene, cam) => {
    scene.updateMatrixWorld(true);
    const grp = scene.children.find(c => c.name === 'world-mobs');
    const out = [];
    grp.children.filter(g => g.userData && g.userData.kind).forEach(g => {
      const bar = g.userData.parts.bar; if (!g.visible || !bar || !bar.visible) return;
      const wp = new THREE.Vector3(); bar.getWorldPosition(wp);
      const s = g.scale.x, c = new THREE.Vector3().copy(wp).project(cam);
      const e = cam.matrixWorld.elements, R = new THREE.Vector3(e[0], e[1], e[2]), Uv = new THREE.Vector3(e[4], e[5], e[6]);
      const px = new THREE.Vector3(wp.x + R.x * bar.scale.x * s * 0.5, wp.y + R.y * bar.scale.x * s * 0.5, wp.z + R.z * bar.scale.x * s * 0.5).project(cam);
      const py = new THREE.Vector3(wp.x + Uv.x * bar.scale.y * s * 0.5, wp.y + Uv.y * bar.scale.y * s * 0.5, wp.z + Uv.z * bar.scale.y * s * 0.5).project(cam);
      out.push({ kind: g.userData.kind, cx: c.x, cy: c.y, hw: Math.abs(px.x - c.x), hh: Math.abs(py.y - c.y), bar });
    });
    return out;
  };
  const overlapPairs = rs => { let n = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i], b = rs[j]; if (Math.abs(b.cx - a.cx) < a.hw + b.hw - 0.002 && Math.abs(b.cy - a.cy) < a.hh + b.hh - 0.002) n++; } return n; };
  const build = withCam => {
    const scene = new THREE.Scene(), P = { x: 0, z: -100 * U + 9 * U };
    const cam = new THREE.PerspectiveCamera(55, 800 / 500, 0.1, 10000);
    cam.position.set(0, 3.4 * U, -100 * U + 10 * U); cam.lookAt(0, 1.4 * U, -100 * U); cam.updateMatrixWorld();
    const mobs = ctx.buildWorldMobs(Object.assign({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), nightFactor: () => 0, extraCamps: [{ id: 'converge', kind: 'skeleton', x: 0, z: -100 * U, n: 4, spread_m: 1 }, { id: 'bossline', kind: 'gate_guardian', x: 0.6 * U, z: -100 * U - 1.2 * U, n: 1, spread_m: 1 }] }, withCam ? { camera: cam } : {}));
    const sk = mobs._mobs().filter(m => m.kind === 'skeleton');
    sk.forEach((m, i) => { m.x = (i - 1.5) * 0.12 * U; m.z = -100 * U - i * 0.15 * U; m.hp = m.max - 5; m.state = 'chase'; m.frozenUntil = 1e12; m.yaw = 0; m.scaleK = 1; m.g.scale.setScalar(1.05 * U); });   // cluster tightened for the smaller plate sprite (owner 2026-12-03): plates must still collide so de-overlap has work to do; yaw/scale pinned so the random skeleton variation rolls cannot make the two builds differ
    const boss = mobs._mobs().find(m => m.kind === 'gate_guardian'); boss.x = 0.6 * U; boss.z = -100 * U - 1.2 * U; boss.hp = boss.max - 5; boss.state = 'chase'; boss.frozenUntil = 1e12; boss.yaw = 0;
    for (let i = 0; i < 40; i++) mobs.update(0.05);
    return { scene, cam, mobs, boss };
  };
  const noCam = build(false);
  const rs0 = rectsOf(noCam.scene, noCam.cam);
  assert(rs0.length >= 5, 'converged cluster plates visible: ' + rs0.length);
  assert(overlapPairs(rs0) >= 2, 'stagger-only cluster overlaps on screen (the frame-23 defect): ' + overlapPairs(rs0) + ' pairs');
  const withCam = build(true);
  const rs1 = rectsOf(withCam.scene, withCam.cam);
  assert.strictEqual(overlapPairs(rs1), 0, 'de-overlap separates every plate pair: ' + JSON.stringify(rs1.map(r => [r.kind, +r.cx.toFixed(3), +r.cy.toFixed(3)])));
  const moved = rs1.filter(r => Math.abs(r.bar.userData.deovY) + Math.abs(r.bar.userData.deovX) > 0.1);   // threshold scaled to the smaller plate sprite (owner 2026-12-03): a 0.25 local-unit shift now clears the overlap
  assert(moved.length >= 1, 'de-overlap offset actually engaged on at least one plate');
  const bb = withCam.boss.g.userData.parts.bar;
  assert(Math.abs(bb.userData.deovX) < 1e-9 && Math.abs(bb.userData.deovY) < 1e-9, 'boss plate immovable');
  const tm = withCam.mobs.attackTimingFor('skeleton'); assert(tm.windup === 0.5 && tm.strike === 0.16 && tm.recover === 0.32, 'skeleton timing unchanged by refill3 polish');
  const tg = withCam.mobs.attackTimingFor('gate_guardian'); assert(tg.windup === 1.3 && tg.strike === 0.26, 'gate guardian timing unchanged by refill3 polish');
});
t('skeleton variation: levels, hp, size, speed and throw cooldown differ per skeleton; bones and skulls both throw', () => {
  const scene = new THREE.Scene(), P = { x: 0, z: -100 * U + 10 * U }, hits = [], events = [];
  const mobs = ctx.buildWorldMobs({ THREE, scene, heightAt: () => 0, terrainMeta: { grid_r_m: 1600, water_level_m: -50 }, getPlayer: () => ({ pos: P, alive: true }), onHitPlayer: (d, k, i) => hits.push({ d, k, i }), nightFactor: () => 0, extraCamps: [{ id: 'var-skeletons', kind: 'skeleton', x: 0, z: -100 * U, n: 12, spread_m: 3 }] });
  ['shot'].forEach(e => mobs.on(e, a => events.push(Object.assign({ e }, a))));
  const sk = mobs._mobs().filter(m => m.kind === 'skeleton' && m.camp.id === 'var-skeletons');
  assert.strictEqual(sk.length, 12, '12 skeletons spawned');
  sk.forEach(m => { assert(m.level >= 1 && m.level <= 5, 'level in 1..5: ' + m.level); assert(m.speedK >= 0.9 && m.speedK <= 1.28, 'speedK band ' + m.speedK); assert(m.cdK >= 0.85 && m.cdK <= 1.35, 'cdK band ' + m.cdK); assert(m.scaleK >= 0.88 && m.scaleK <= 1.2, 'scaleK band ' + m.scaleK); assert(m.max >= 51 && m.max <= 107, 'hp band ' + m.max); });
  assert(new Set(sk.map(m => m.max)).size > 3, 'hp varies across skeletons');
  assert(new Set(sk.map(m => m.level)).size > 1, 'levels vary across skeletons');
  const tg = mobs.targets().filter(x => x.kind === 'skeleton'); assert(tg.every(x => x.level >= 1), 'targets carry level for the plate');
  let maxCd = 0;
  for (let i = 0; i < 1200 && events.filter(e => e.weapon === 'bone-throw').length < 1; i++) { const s0 = sk.find(m => !m.dead); if (s0) { P.x = s0.x; P.z = s0.z + 11 * U; } mobs.update(0.05); sk.forEach(m => { if (m.skullCd > maxCd) maxCd = m.skullCd; }); }   // hold throw range so one skeleton throws twice (skull, then bone)
  assert(events.some(e => e.weapon === 'skull-throw'), 'skull thrown: ' + JSON.stringify(events.map(e => e.weapon)));
  assert(events.some(e => e.weapon === 'bone-throw'), 'bone thrown: ' + JSON.stringify(events.map(e => e.weapon)));
  assert(maxCd > 2, 'throw cooldown engaged after a throw (max observed ' + maxCd.toFixed(2) + ' s)');
});
t('attacks/movesets 2026-12-03: hit resolution fails closed on non-finite pos/fwd/reach/dmg; valid hits unchanged', () => {
  const setup = () => { const r = mk(); const m = near(r, 'imp'); r.P.x = m.position.x - 2 * U; r.P.z = m.position.z; r.mobs.update(0.05); return { r, mob: r.mobs._mobs().find(x => x.kind === 'imp') }; };
  let s = setup(); const hp0 = s.mob.hp;
  assert.strictEqual(s.r.mobs.meleeHit({ x: s.r.P.x, z: s.r.P.z }, { x: 1, z: 0 }, 6 * U, 10), 1, 'valid melee still lands'); assert.strictEqual(s.mob.hp, hp0 - 10, 'valid dmg unchanged');
  s = setup(); assert.strictEqual(s.r.mobs.meleeHit({ x: NaN, z: NaN }, { x: 1, z: 0 }, 6 * U, 10), 0, 'NaN pos hits nothing'); assert.strictEqual(s.mob.hp, hp0, 'NaN pos: hp untouched');
  s = setup(); assert.strictEqual(s.r.mobs.meleeHit({ x: s.r.P.x, z: s.r.P.z }, { x: NaN, z: NaN }, 6 * U, 10), 0, 'NaN fwd hits nothing'); assert.strictEqual(s.mob.hp, hp0);
  s = setup(); assert.strictEqual(s.r.mobs.meleeHit({ x: s.mob.x - 500 * U, z: s.mob.z }, { x: 1, z: 0 }, Infinity, 10), 0, 'Infinity reach falls back to default reach, no 500 m hit'); assert.strictEqual(s.mob.hp, hp0);
  s = setup(); assert.strictEqual(s.r.mobs.meleeHit({ x: s.r.P.x, z: s.r.P.z }, { x: 1, z: 0 }, 6 * U, Infinity), 0, 'Infinity dmg refused'); assert.strictEqual(s.mob.hp, hp0); assert(!s.mob.dead, 'Infinity dmg does not kill');
  s = setup(); assert.strictEqual(s.r.mobs.boltHit({ x: s.mob.x - 500 * U, z: s.mob.z }, { x: 1, z: 0 }, Infinity, 10), 0, 'Infinity bolt range falls back to default'); assert.strictEqual(s.mob.hp, hp0);
  s = setup(); const sc = s.r.mobs.TYPES.imp.scale, cy = s.mob.g.position.y + 1.1 * sc * U;
  assert.strictEqual(s.r.mobs.beamHit({ x: s.mob.x - 500 * U, y: cy, z: s.mob.z }, { x: 1, y: 0, z: 0 }, Infinity, 10), 0, 'Infinity beam range falls back to default'); assert.strictEqual(s.mob.hp, hp0);
  s.r.events.length = 0;
  assert.strictEqual(s.r.mobs.beamHit({ x: s.mob.x - 20 * U, y: cy, z: s.mob.z }, { x: 1, y: 0, z: 0 }, 32 * U, 10), 1, 'valid beam still lands'); assert(s.r.events.some(e => e.e === 'hit' && e.dmg === 10), 'valid beam dmg unchanged (camp mate may win the ray)');
});
t('attacks/movesets 2026-12-04: update(dt) fails closed on non-finite/negative dt; windup timers freeze, valid dt still advances', () => {
  const r = mk(); const g = near(r, 'imp'); const mob = r.mobs._mobs().find(x => x.kind === 'imp');
  r.P.x = mob.x + 1.5 * U; r.P.z = mob.z; r.mobs.update(0.05);
  mob.state = 'windup'; mob.phase = 'windup'; mob.windup = mob.windupMax = 0.6; mob.cd = 1; mob.bob = 1.23; mob.lunge = 0; mob.recover = 0; mob.flash = 0;
  const x0 = mob.x, z0 = mob.z;
  [NaN, Infinity, -0.5].forEach(bad => {
    r.mobs.update(bad);
    assert.strictEqual(mob.windup, 0.6, 'bad dt ' + bad + ' freezes windup');
    assert.strictEqual(mob.cd, 1, 'bad dt ' + bad + ' freezes cooldown');
    assert.strictEqual(mob.bob, 1.23, 'bad dt ' + bad + ' freezes gait clock');
    assert.strictEqual(mob.x, x0); assert.strictEqual(mob.z, z0);
    assert.strictEqual(mob.state, 'windup', 'bad dt ' + bad + ' does not force a strike');
    assert(isFinite(g.position.x) && isFinite(g.position.y) && isFinite(g.position.z), 'bad dt ' + bad + ' keeps position finite');
  });
  r.mobs.update(0.05);
  assert(Math.abs(mob.windup - 0.55) < 1e-9, 'valid dt advances windup: ' + mob.windup);
  assert(Math.abs(mob.cd - 0.95) < 1e-9, 'valid dt advances cooldown: ' + mob.cd);
  assert(mob.bob > 1.23, 'valid dt advances gait clock');
});
t('attacks/movesets 2026-12-04: bad dt does not poison corpses, floaters or pickups; valid dt still settles, expires and pulses', () => {
  const r = mk(); const g = near(r, 'imp'); r.P.x = g.position.x - 2 * U; r.P.z = g.position.z; r.mobs.update(0.05);
  r.mobs.meleeHit({ x: r.P.x, z: r.P.z }, { x: 1, z: 0 }, 6 * U, 999);
  assert.strictEqual(r.mobs.stats().floaters, 1, 'sparks floater spawned on kill');
  const mob = r.mobs._mobs().find(x => x.kind === 'imp'); assert(mob.dead, 'imp defeated');
  const p = r.mobs.spawnPickup('emp', r.P.x + 10 * U, r.P.z, { source: 'mob', kind: 'imp' }); p.t = 0;   // pin pulse phase (spawn phase is random)
  r.mobs.update(0.05);
  const deadT0 = mob.deadT, s0 = p.core.scale.x;
  assert(deadT0 > 0 && isFinite(s0), 'corpse settling and pickup pulsing before bad frames');
  [NaN, Infinity, -1].forEach(bad => {
    r.mobs.update(bad);
    assert.strictEqual(mob.deadT, deadT0, 'bad dt ' + bad + ' freezes corpse fall');
    assert(isFinite(g.userData.parts.inner.rotation.x), 'bad dt ' + bad + ' keeps corpse pose finite');
    assert.strictEqual(r.mobs.stats().floaters, 1, 'bad dt ' + bad + ' neither expires nor poisons the floater');
    assert(isFinite(p.core.scale.x), 'bad dt ' + bad + ' keeps pickup pulse finite');
    assert.strictEqual(p.state, 'idle', 'bad dt ' + bad + ' does not collect the pickup');
  });
  tick(r, 0.4); assert(Math.abs(p.core.scale.x - s0) > 0.01, 'valid dt still pulses the pickup');
  tick(r, 1.4); assert.strictEqual(r.mobs.stats().floaters, 0, 'valid dt still expires the floater');
  assert(mob.deadT > deadT0, 'valid dt still settles the corpse');
});
console.log(pass + ' passed');
