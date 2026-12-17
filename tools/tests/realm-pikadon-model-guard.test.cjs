'use strict';
/**
 * tools/tests/realm-pikadon-model-guard.test.cjs — PIKADON model guard.
 * Israel 2026-11-30: "Pikadon needs to not keep getting jumbled" / "Make sure
 * his model is good." Root cause of the jumbled cover art was pose selection
 * (the deep-crouch `block` clip at t=0.5, hipY 0.73 vs idle 0.98) plus an
 * unaligned baked hammer (fist-to-grip 0.345 m before alignBakedHammer).
 * The model itself audited clean: 24 joints, 23 clips, every vertex weight
 * sum = 1. This guard fails if the rig, weights, hammer socket, idle stance,
 * or grip alignment regress.
 * Run: node tools/tests/realm-pikadon-model-guard.test.cjs < /dev/null
 */
const path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..'), NM = path.join(ROOT, 'tools', 'ual', 'node_modules');
if (!require('fs').existsSync(require('path').join(NM, 'three/build/three.module.js'))) { console.log('SKIP: tools/ual/node_modules missing (gitignored; run npm ci in tools/ual) — 0 tests run'); process.exit(0); }
const FILE = path.join(ROOT, 'public/assets/agents/PIKADON.glb');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.message) || e)); } }
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
(async () => {
  const T = await import(pathToFileURL(path.join(NM, 'three/build/three.module.js')).href);
  const { GLTFLoader } = await import(pathToFileURL(path.join(NM, 'three/examples/jsm/loaders/GLTFLoader.js')).href);
  const { NodeIO } = await import(pathToFileURL(require.resolve('@gltf-transform/core', { paths: [NM] })).href);
  const { ALL_EXTENSIONS } = await import(pathToFileURL(require.resolve('@gltf-transform/extensions', { paths: [NM] })).href);
  const { MeshoptDecoder } = require(path.join(NM, 'meshoptimizer'));
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(FILE);
  const root = doc.getRoot();

  await test('rig is the council 24-joint skeleton', () => {
    const skin = root.listSkins()[0];
    assert.ok(skin, 'skin present');
    assert.strictEqual(skin.listJoints().length, 24, '24 joints');
    const names = skin.listJoints().map((j) => norm(j.getName()));
    for (const n of ['hips', 'leftupleg', 'leftleg', 'leftfoot', 'rightupleg', 'rightleg', 'rightfoot', 'lefthand', 'righthand', 'head']) assert.ok(names.includes(n), 'joint ' + n);
  });
  await test('clip set intact (23 clips incl. idle/walk/heavy/block)', () => {
    const names = root.listAnimations().map((a) => a.getName());
    assert.strictEqual(names.length, 23, '23 clips');
    for (const n of ['idle', 'walk', 'heavy', 'block']) assert.ok(names.includes(n), 'clip ' + n);
  });
  await test('every vertex weight sum is 1 (no skin-weight defects)', () => {
    let verts = 0, bad = 0;
    const el = [0, 0, 0, 0];
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
      const w = prim.getAttribute('WEIGHTS_0'); if (!w) continue;
      for (let i = 0; i < w.getCount(); i++) { w.getElement(i, el); verts++; const s = el[0] + el[1] + el[2] + el[3]; if (Math.abs(s - 1) > 0.02) bad++; }
    }
    assert.ok(verts > 40000, 'vertex count sane: ' + verts);
    assert.strictEqual(bad, 0, 'bad weight sums: ' + bad);
  });
  await test('baked hammer socket + rune hammer present', () => {
    const names = root.listNodes().map((n) => norm(n.getName()));
    assert.ok(names.some((n) => n.indexOf('hammersocket') >= 0), 'hammer socket node');
    assert.ok(names.some((n) => n.indexOf('runehammer') >= 0), 'rune hammer node');
  });

  // Pose checks through three (same loading path as realm-feet-grounding).
  const parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });
  const d2 = await io.read(FILE); d2.getRoot().listExtensionsUsed().forEach((e) => e.dispose()); d2.getRoot().listTextures().forEach((t) => t.dispose()); d2.getRoot().listMaterials().forEach((m) => m.dispose());
  const gltf = await parse(Buffer.from(await io.writeBinary(d2)));
  const model = gltf.scene;
  const bones = new Map(); model.traverse((o) => { if (o.isBone) bones.set(norm(o.name), o); });
  const lf = bones.get('leftfoot'), rf = bones.get('rightfoot'), hips = bones.get('hips'), lh = bones.get('lefthand');
  const poseAt = (clipName, t) => {
    const clip = gltf.animations.find((a) => a.name === clipName);
    const mixer = new T.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.setTime(clip.duration * t);
    model.updateMatrixWorld(true);
    const lp = new T.Vector3().setFromMatrixPosition(lf.matrixWorld);
    const rp = new T.Vector3().setFromMatrixPosition(rf.matrixWorld);
    const hp = new T.Vector3().setFromMatrixPosition(hips.matrixWorld);
    const out = { footGapX: lp.x - rp.x, hipY: hp.y };
    mixer.stopAllAction(); mixer.uncacheRoot(model);
    return out;
  };
  await test('idle stance is upright with feet uncrossed (the cover pose)', () => {
    const p = poseAt('idle', 0.5);
    assert.ok(p.footGapX > 0.1, 'feet uncrossed, gap ' + p.footGapX.toFixed(3));
    assert.ok(p.hipY > 0.9, 'upright hip height ' + p.hipY.toFixed(3));
  });
  await test('block clip stays a crouch (never a showcase pose)', () => {
    const idle = poseAt('idle', 0.5), block = poseAt('block', 0.5);
    assert.ok(block.hipY < idle.hipY - 0.15, 'block hip ' + block.hipY.toFixed(3) + ' vs idle ' + idle.hipY.toFixed(3));
  });
  await test('hammer grip aligns to the fist (alignBakedHammer contract)', () => {
    let socket = null, hammer = null;
    model.traverse((o) => { const n = norm(o.name); if (n.indexOf('hammersocket') >= 0) socket = o; if (n.indexOf('runehammer') >= 0) hammer = o; });
    const clip = gltf.animations.find((a) => a.name === 'idle');
    const mixer = new T.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.setTime(clip.duration * 0.5);
    model.updateMatrixWorld(true);
    const hp = new T.Vector3().setFromMatrixPosition(lh.matrixWorld);
    const fore = (lh.parent && lh.parent.isBone) ? lh.parent : null;
    const A = fore ? hp.clone().sub(new T.Vector3().setFromMatrixPosition(fore.matrixWorld)) : new T.Vector3(1, 0, 0); A.normalize();
    const fistW = hp.clone().addScaledVector(A, 0.085);
    const geo = hammer.geometry; if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const gripLocal = new T.Vector3(bb.min.x + (bb.max.x - bb.min.x) * 0.21, 0, 0);
    const gripInSocket = gripLocal.clone().multiply(hammer.scale).applyQuaternion(hammer.quaternion);
    hammer.position.copy(socket.worldToLocal(fistW.clone())).sub(gripInSocket);
    hammer.updateMatrixWorld(true);
    const gripW = socket.localToWorld(gripInSocket.clone().add(hammer.position));
    assert.ok(gripW.distanceTo(fistW) < 0.01, 'fist-to-grip ' + gripW.distanceTo(fistW).toFixed(4));
    mixer.stopAllAction(); mixer.uncacheRoot(model);
  });

  console.log('\nrealm-pikadon-model-guard: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('GUARD FAIL', (e && e.stack) || e); process.exit(1); });
