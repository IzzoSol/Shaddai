'use strict';
/**
 * tools/tests/world-race-booth-bot.test.cjs — race ticket booth staffing
 * (2026-11-28 R2 wiring bundle): dressing a circuit publishes its
 * race-ticket-clerk post to the existing townsfolk post system, and the
 * townsfolk builder spawns a bot at that post — whether townsfolk builds
 * after the dress (published registry) or before it (live push).
 * Run: node tools/tests/world-race-booth-bot.test.cjs (exits non-zero on failure)
 */
const vm = require('vm'), fs = require('fs'), assert = require('assert');
const THREE = require('../ual/node_modules/three/build/three.cjs');
const g2d = new Proxy({}, { get: (o, k) => k === 'measureText' ? (t) => ({ width: String(t).length * 10 }) : function () {} });
let rafCb = null;
const ctx = {
  console, THREE, Math, Promise, setTimeout, clearTimeout,
  location: { search: '' },
  requestAnimationFrame: (cb) => { rafCb = cb; return 1; },
  cancelAnimationFrame: () => {},
  document: { createElement: () => ({ getContext: () => g2d, width: 256, height: 96, style: {} }), addEventListener() {} },
};
ctx.window = ctx; vm.createContext(ctx);
for (const f of ['world-race.js', 'world-race-track.js', 'world-race-kit.js', 'world-bot-bodies.js', 'world-townsfolk.js']) {
  vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx);
}
const U = 7 / 1.8;
const groundAt = (x, z) => { const xm = x / U, zm = -z / U; return (Math.hypot(xm - 2100, zm + 300) < 60 ? -25 : 0) * U; };
const scene = new THREE.Scene();
const tr = ctx.buildRaceTrack({ THREE, scene, groundAt, WorldRace: ctx.WorldRace, circuit: 'dragon-gate', U, gateTowers: 2 });
const node = (n) => { const g = new THREE.Group(); g.name = n; g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())); return g; };
class Loader {
  load(url, ok) {
    const s = new THREE.Group();
    if (/race_kit/.test(url)) ['race_pylon_foot', 'race_pylon_shaft', 'race_pylon_head', 'race_gantry', 'race_checkpoint', 'race_boost_ring', 'race_start_gate'].forEach((n) => s.add(node(n)));
    else ['race_grandstand', 'race_pit_garage', 'race_gate_tower', 'race_holo_billboard', 'race_boost_pad'].forEach((n) => s.add(node(n)));
    ok({ scene: s });
  }
}
const player = { x: 0, y: 0, z: 0 };
let pass = 0;
const t = async (n, fn) => { await fn(); pass++; console.log('  ok ', n); };
const dress = (cid) => ctx.WorldRaceKit.dress({ THREE, GLTFLoader: Loader, track: tr, cid, U, groundAt, getPlayer: () => player });
const tick = (ts) => { const cb = rafCb; rafCb = null; cb(ts); };

(async () => {
  const r = await dress('dragon-gate');
  const bp = r.ticketBooth.botPost;
  await t('dress publishes the clerk post with role race-ticket-clerk', () => {
    assert.strictEqual(bp.role, 'race-ticket-clerk');
    assert.strictEqual(r.stats.ticketClerk, 1);
    assert.strictEqual(ctx.__raceBotPosts.length, 1);
    assert.strictEqual(ctx.__raceBotPosts[0].label, 'race-ticket-dragon-gate');
    assert.strictEqual(ctx.__raceBotPosts[0].file, 'analyst');
  });
  await t('clerk post stands behind the counter, outside the booth body, facing out', () => {
    const booth = r.group.getObjectByName('race-ticket-booth');
    const counter = booth.children[2]; // body, roof, counter, window, sign
    const pos = r.ticketBooth.pos;
    const dir = new THREE.Vector3(counter.position.x - pos.x, 0, counter.position.z - pos.z).normalize();
    const off = (bp.x - pos.x) * dir.x + (bp.z - pos.z) * dir.z;
    assert.ok(off > 1.1 * U, 'post inside booth body front face (off=' + off.toFixed(2) + ')');
    assert.ok(off < 1.45 * U, 'post beyond counter centre (off=' + off.toFixed(2) + ')');
    const facing = Math.sin(bp.yaw) * dir.x + Math.cos(bp.yaw) * dir.z;
    assert.ok(facing > 0.99, 'clerk must face the counter/player side (dot=' + facing.toFixed(3) + ')');
  });

  // Townsfolk builds AFTER the dress: the published registry must be consumed.
  player.x = bp.x; player.z = bp.z; player.y = groundAt(bp.x, bp.z);
  const tf = ctx.buildWorldTownsfolk({ THREE, GLTFLoader: Loader, cloneSkinned: (s) => s, scene, transit: null, getPlayer: () => player, heightAt: groundAt });
  ctx.__townsfolk = tf; // world-main stores the builder return here
  await t('townsfolk build consumes the published clerk post', () => {
    assert.ok(tf.posts.some((p) => p.label === 'race-ticket-dragon-gate'), 'clerk post missing from townsfolk posts');
  });
  tick(1000);
  await t('townsfolk spawns the clerk bot at the booth post', () => {
    const holder = tf.group.children.find((c) => c.name === 'npc-analyst-race-ticket-dragon-gate');
    assert.ok(holder, 'clerk holder not spawned');
    assert.ok(Math.abs(holder.position.x - bp.x) < 1e-6 && Math.abs(holder.position.z - bp.z) < 1e-6, 'clerk not at botPost');
    assert.ok(tf.stats().spawned >= 1);
  });

  // Townsfolk already built: a later dress must push its post live, deduped.
  await dress('dragon-gate-live');
  await dress('dragon-gate-live');
  await t('live dress pushes its clerk post into built townsfolk, deduped by label', () => {
    assert.strictEqual(tf.posts.filter((p) => p.label === 'race-ticket-dragon-gate-live').length, 1);
  });
  tick(2000);
  await t('live-pushed clerk spawns too', () => {
    assert.ok(tf.group.children.some((c) => c.name === 'npc-analyst-race-ticket-dragon-gate-live'), 'live clerk holder not spawned');
  });
  console.log(pass + ' passed, 0 failed');
})().catch((e) => { console.error('FAIL', e.message); process.exitCode = 1; });
