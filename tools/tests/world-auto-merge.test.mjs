// node tools/tests/world-auto-merge.test.mjs — auto-merge venue coverage (lane 16, 2026-11-29):
// venue tops merge their static architecture; dynamic subtrees/movers/non-venue race tops stay out;
// shadow flags are bucketed (no non-caster starts casting); big buckets chunk at the vertex cap.
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert';
import * as THREE from '../ual/node_modules/three/build/three.module.js';
import { mergeGeometries } from '../ual/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';

const ctx = { console, THREE, Math, Promise, setTimeout, clearTimeout };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-auto-merge.js', 'utf8'), ctx);
const AM = ctx.WorldAutoMerge;
let pass = 0;
const t = async (n, fn) => { await fn(); pass++; console.log('  ok  ' + n); };
const matA = new THREE.MeshStandardMaterial({ color: 0xff0000 });
const box = (m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), m); o.position.set(x, y, z); return o; };
const draws = (scene) => { let n = 0; scene.traverse((o) => { if (o.isMesh) n++; }); return n; };
const shadowTris = (scene) => { let n = 0; scene.traverse((o) => { if (o.isMesh && o.castShadow) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return n; };

await t('venue top merges static boxes; screen subtree, noMerge gates, movers and non-venue race tops stay out', async () => {
  const scene = new THREE.Scene();
  const track = new THREE.Group(); track.name = 'race-track:dragon-gate'; scene.add(track);
  for (let i = 0; i < 6; i++) track.add(box(matA, i, 0, 0));
  const screen = box(matA, 0, 5, 0); screen.name = 'race-jumbotron-screen'; track.add(screen);
  const gates = new THREE.Group(); gates.userData.noMerge = true; track.add(gates);
  const gateParts = []; for (let i = 0; i < 3; i++) { const b = box(matA, i, 9, 0); gates.add(b); gateParts.push(b); }
  const mover = box(matA, 0, 20, 0); track.add(mover);
  const challenge = new THREE.Group(); challenge.name = 'race-challenge'; scene.add(challenge);
  for (let i = 0; i < 4; i++) challenge.add(box(matA, i, 0, 0));
  const iv = setInterval(() => { mover.position.y += 0.1; }, 20);
  const rep = await AM.run({ THREE, scene, mergeGeometries, watchMs: 150, log: () => {} });
  clearInterval(iv);
  assert.strictEqual(rep.byOwner['race-track:dragon-gate'].removed, 6, 'six static boxes merged');
  assert.strictEqual(rep.byOwner['race-track:dragon-gate'].saved, 5);
  assert(!rep.byOwner['race-challenge'], 'dynamic race top never processed');
  assert(screen.parent === track && gateParts.every((m) => m.parent === gates) && mover.parent === track, 'protected meshes untouched');
  assert.strictEqual(draws(challenge), 4);
});

await t('shadow flags bucket separately: merged casters cast exactly the source shadow tris, non-casters stay non-casting', async () => {
  const scene = new THREE.Scene();
  const hq = new THREE.Group(); hq.name = 'race-hq'; scene.add(hq);
  for (let i = 0; i < 3; i++) { const b = box(matA, i, 0, 0); b.castShadow = true; hq.add(b); }
  for (let i = 0; i < 3; i++) hq.add(box(matA, i, 4, 0));
  const before = shadowTris(scene);
  const rep = await AM.run({ THREE, scene, mergeGeometries, watchMs: 60, log: () => {} });
  assert.strictEqual(rep.merged, 2, 'one caster bucket + one non-caster bucket');
  assert.strictEqual(shadowTris(scene), before, 'shadow tris preserved exactly');
  const mergedMeshes = hq.children.filter((c) => c.name === 'auto-merge');
  assert.strictEqual(mergedMeshes.filter((m) => m.castShadow).length, 1);
});

await t('vertex cap chunks a big bucket (bounded merge memory on the 6 GB cell)', async () => {
  const scene = new THREE.Scene();
  const park = new THREE.Group(); park.name = 'hoverpark'; scene.add(park);
  for (let i = 0; i < 6; i++) park.add(box(matA, i, 0, 0));   // BoxGeometry index = 36 per box
  const rep = await AM.run({ THREE, scene, mergeGeometries, watchMs: 60, maxVerts: 100, log: () => {} });
  assert.strictEqual(rep.removed, 6);
  assert.strictEqual(rep.merged, 3, '100-vert cap -> three 2-box chunks');
});

await t('additive transparents merge (order-independent); normal-blended transparents stay out (lane 18)', async () => {
  const scene = new THREE.Scene();
  const crown = new THREE.Group(); crown.name = 'rooftop-crown-TEST'; scene.add(crown);
  const glow = new THREE.MeshBasicMaterial({ color: 0xffcf4a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.4 });
  for (let i = 0; i < 4; i++) { const b = box(glow, i, 0, 0); b.renderOrder = 3; crown.add(b); }
  const panes = [];
  for (let i = 0; i < 4; i++) { const p = box(glass, i, 5, 0); crown.add(p); panes.push(p); }
  const rep = await AM.run({ THREE, scene, mergeGeometries, watchMs: 60, log: () => {} });
  assert.strictEqual(rep.byOwner['rooftop-crown-TEST'].removed, 4, 'four additive glow boxes merged');
  assert.strictEqual(rep.byOwner['rooftop-crown-TEST'].saved, 3);
  assert(panes.every((p) => p.parent === crown), 'normal-blended glass untouched (alpha sort order)');
  const merged = crown.children.find((c) => c.name === 'auto-merge');
  assert(merged && merged.material === glow && merged.renderOrder === 3, 'merged glow keeps material + renderOrder');
});

await t('live-marked subtrees are never baked, even when parked/static (lane 18 train guard)', async () => {
  const scene = new THREE.Scene();
  const transit = new THREE.Group(); transit.name = 'world-transit'; scene.add(transit);
  for (let i = 0; i < 4; i++) transit.add(box(matA, i, 0, 0));   // station statics: mergeable
  const train = new THREE.Group(); train.userData.live = true; transit.add(train);
  const carParts = [];
  for (let i = 0; i < 4; i++) { const b = box(matA, i, 9, 0); train.add(b); carParts.push(b); }
  const rep = await AM.run({ THREE, scene, mergeGeometries, watchMs: 60, log: () => {} });
  assert.strictEqual(rep.byOwner['world-transit'].removed, 4, 'only the station statics merged');
  assert(carParts.every((m) => m.parent === train), 'parked train parts untouched');
});

console.log(pass + ' passed');
process.exit(0);
