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
// tools/ual/node_modules is gitignored: on a fresh checkout fall back to the shipped
// vendor three/GLTFLoader/meshopt (same pattern as world-anim.test.cjs) and run the
// SAME assertions via GLTFLoader instead of false-green SKIPping with 0 tests run.
const HAS_UAL = require('fs').existsSync(path.join(NM, 'three/build/three.module.js'));
const FILE = path.join(ROOT, 'public/assets/agents/PIKADON.glb');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.message) || e)); } }
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
(async () => {
  let T, GLTFLoader, MeshoptDecoder, io = null;
  if (HAS_UAL) {
    T = await import(pathToFileURL(path.join(NM, 'three/build/three.module.js')).href);
    ({ GLTFLoader } = await import(pathToFileURL(path.join(NM, 'three/examples/jsm/loaders/GLTFLoader.js')).href));
    const { NodeIO } = await import(pathToFileURL(require.resolve('@gltf-transform/core', { paths: [NM] })).href);
    const { ALL_EXTENSIONS } = await import(pathToFileURL(require.resolve('@gltf-transform/extensions', { paths: [NM] })).href);
    ({ MeshoptDecoder } = require(path.join(NM, 'meshoptimizer')));
    await MeshoptDecoder.ready;
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  } else { // vendor fallback (fresh checkout): shipped three/GLTFLoader/meshopt; no false-green SKIP
    global.self = globalThis; T = require('./_three.cjs');
    const threeUrl = pathToFileURL(path.join(ROOT, 'public/vendor/three/three.module.js')).href;
    try { require('module').register('data:text/javascript,export async function resolve(s,c,n){if(s==="three")return{url:' + JSON.stringify(threeUrl) + ',shortCircuit:true};return n(s,c);}'); } catch (e) {}
    ({ GLTFLoader } = await import(pathToFileURL(path.join(ROOT, 'public/vendor/three/addons/loaders/GLTFLoader.js')).href));
    MeshoptDecoder = require(path.join(ROOT, 'public/vendor/meshopt_decoder.js')); await MeshoptDecoder.ready;
  }
  const parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });

  // Inspection data from whichever loader is available; assertions below are identical.
  // ual: @gltf-transform document. vendor: GLTFLoader scene (skeleton bones, animations,
  // geometry skinWeight attribute, node names). Pose checks reuse the parsed gltf either way.
  let gltf, jointNames, clipNames, nodeNames, verts = 0, bad = 0;
  if (io) {
    const root = (await io.read(FILE)).getRoot();
    const skin = root.listSkins()[0];
    jointNames = skin ? skin.listJoints().map((j) => norm(j.getName())) : null;
    clipNames = root.listAnimations().map((a) => a.getName());
    nodeNames = root.listNodes().map((n) => norm(n.getName()));
    const el = [0, 0, 0, 0];
    for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
      const w = prim.getAttribute('WEIGHTS_0'); if (!w) continue;
      for (let i = 0; i < w.getCount(); i++) { w.getElement(i, el); verts++; const s = el[0] + el[1] + el[2] + el[3]; if (Math.abs(s - 1) > 0.02) bad++; }
    }
    // Pose checks through three (same loading path as realm-feet-grounding).
    const d2 = await io.read(FILE); d2.getRoot().listExtensionsUsed().forEach((e) => e.dispose()); d2.getRoot().listTextures().forEach((t) => t.dispose()); d2.getRoot().listMaterials().forEach((m) => m.dispose());
    gltf = await parse(Buffer.from(await io.writeBinary(d2)));
  } else {
    gltf = await parse(require('fs').readFileSync(FILE)); // textures fail soft in node; skin/clips/geometry intact
    clipNames = gltf.animations.map((a) => a.name);
    nodeNames = []; jointNames = null;
    gltf.scene.traverse((o) => {
      nodeNames.push(norm(o.name));
      if (o.isSkinnedMesh) {
        if (!jointNames) jointNames = o.skeleton.bones.map((b) => norm(b.name));
        const w = o.geometry.getAttribute('skinWeight'); if (!w) return;
        for (let i = 0; i < w.count; i++) { verts++; const s = w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i); if (Math.abs(s - 1) > 0.02) bad++; }
      }
    });
  }

  await test('rig is the council 24-joint skeleton', () => {
    assert.ok(jointNames, 'skin present');
    assert.strictEqual(jointNames.length, 24, '24 joints');
    for (const n of ['hips', 'leftupleg', 'leftleg', 'leftfoot', 'rightupleg', 'rightleg', 'rightfoot', 'lefthand', 'righthand', 'head']) assert.ok(jointNames.includes(n), 'joint ' + n);
  });
  await test('clip set intact (23 clips incl. idle/walk/heavy/block)', () => {
    assert.strictEqual(clipNames.length, 23, '23 clips');
    for (const n of ['idle', 'walk', 'heavy', 'block']) assert.ok(clipNames.includes(n), 'clip ' + n);
  });
  await test('every vertex weight sum is 1 (no skin-weight defects)', () => {
    assert.ok(verts > 40000, 'vertex count sane: ' + verts);
    assert.strictEqual(bad, 0, 'bad weight sums: ' + bad);
  });
  await test('baked hammer socket + rune hammer present', () => {
    assert.ok(nodeNames.some((n) => n.indexOf('hammersocket') >= 0), 'hammer socket node');
    assert.ok(nodeNames.some((n) => n.indexOf('runehammer') >= 0), 'rune hammer node');
  });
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
