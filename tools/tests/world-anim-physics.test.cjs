'use strict';
/**
 * tools/tests/world-anim-physics.test.cjs — fulcrum contacts, balance cue, and two-bone IK
 * grounding in public/world-anim.js (Cascadeur learning lane, 2026-11-30).
 * Run: node tools/tests/world-anim-physics.test.cjs < /dev/null
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..', '..');
const NM = path.join(ROOT, 'tools', 'ual', 'node_modules');
// tools/ual/node_modules is gitignored: on a fresh checkout fall back to the shipped
// vendor three/GLTFLoader/meshopt (same pattern as world-anim.test.cjs) instead of
// false-green SKIPping with 0 tests run.
const HAS_UAL = fs.existsSync(path.join(NM, 'three/build/three.module.js'));
const THREE = require('./_three.cjs');
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/anim/agent-clips.json'), 'utf8'));
const GLB = path.join(ROOT, 'public/assets/anim/agent-clips.glb');
const RIG = path.join(ROOT, 'public/assets/agents/ZEROX.glb');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); }
}

const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-anim.js'), 'utf8'), sandbox, { filename: 'world-anim.js' });
const W = sandbox.window;

let ESM, GLTFLoader, NodeIO, ALL_EXT, MESHOPT, MESHOPT_ENC;
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MESHOPT); l.parse(ab(buf), '', res, rej); });
const toCjsClip = (c) => THREE.AnimationClip.parse(ESM.AnimationClip.toJSON(c));
async function loadRig(file) {
  if (!NodeIO) return (await parse(fs.readFileSync(file))).scene; // vendor path: textures fail soft, skin/clips intact
  const deps = { 'meshopt.decoder': MESHOPT }; if (MESHOPT_ENC) deps['meshopt.encoder'] = MESHOPT_ENC;
  const io = new NodeIO().registerExtensions(ALL_EXT).registerDependencies(deps);
  const doc = await io.read(file);
  for (const n of ['EXT_meshopt_compression']) { const e = doc.getRoot().listExtensionsUsed().find((x) => x.extensionName === n); if (e) e.dispose(); }
  for (const t of doc.getRoot().listTextures()) t.dispose();
  for (const m of doc.getRoot().listMaterials()) m.dispose();
  const gltf = await parse(Buffer.from(await io.writeBinary(doc)));
  return gltf.scene;
}
const settle = (anim, v, t = 1) => { for (let i = 0; i < t * 60; i++) { anim.setLocomotion(v, true); anim.update(1 / 60); } };

(async () => {
  if (HAS_UAL) {
    ESM = await import(pathToFileURL(path.join(NM, 'three/build/three.module.js')).href);
    ({ GLTFLoader } = await import(pathToFileURL(path.join(NM, 'three/examples/jsm/loaders/GLTFLoader.js')).href));
    ({ NodeIO } = await import(pathToFileURL(require.resolve('@gltf-transform/core', { paths: [NM] })).href));
    ({ ALL_EXTENSIONS: ALL_EXT } = await import(pathToFileURL(require.resolve('@gltf-transform/extensions', { paths: [NM] })).href));
    const mo = await import(pathToFileURL(require.resolve('meshoptimizer', { paths: [NM] })).href);
    MESHOPT = mo.MeshoptDecoder; MESHOPT_ENC = mo.MeshoptEncoder; await MESHOPT.ready; await MESHOPT_ENC.ready;
  } else { // vendor fallback (fresh checkout): shipped three/GLTFLoader/meshopt; no false-green SKIP
    global.self = globalThis; ESM = THREE; NodeIO = null; ALL_EXT = null; MESHOPT_ENC = null;
    const threeUrl = pathToFileURL(path.join(ROOT, 'public/vendor/three/three.module.js')).href;
    try { require('module').register('data:text/javascript,export async function resolve(s,c,n){if(s==="three")return{url:' + JSON.stringify(threeUrl) + ',shortCircuit:true};return n(s,c);}'); } catch (e) {}
    ({ GLTFLoader } = await import(pathToFileURL(path.join(ROOT, 'public/vendor/three/addons/loaders/GLTFLoader.js')).href));
    MESHOPT = require(path.join(ROOT, 'public/vendor/meshopt_decoder.js')); await MESHOPT.ready;
  }
  const lib = await parse(fs.readFileSync(GLB));
  const clips = lib.animations.map(toCjsClip);

  await test('fulcrum: a planted support foot drives the full pelvis lift', () => {
    const sole = { v: new Float64Array([0, 0, 0]) };
    const scan = new Float64Array([-0.02, -0.02, 0.05, 0, 0, 0, 0, 4, 0]);
    const state = new Float64Array(5), out = new Float64Array(6);
    W.fulcrumLiftTarget(sole, scan, state, 1 / 60, 0, out);
    assert.strictEqual(out[4], 1, 'left foot is a contact');
    assert.strictEqual(out[3], 1, 'one support foot');
    assert.ok(Math.abs(out[0] - 0.02) < 1e-9, 'lift target ' + out[0]);
  });

  await test('fulcrum: a fast-leaving swing toe graze is ignored; a deep clip is only partially lifted', () => {
    const sole = { v: new Float64Array([0, 0, 0]) };
    const out = new Float64Array(6);
    // left toe 5 mm below plane but moving up fast (prev -20 mm): not a fulcrum, graze ignored
    let state = new Float64Array([-0.02, 0.05, 1, 0, 0]);
    let scan = new Float64Array([-0.005, -0.005, 0.05, 0, 0, 0, 0, 2, 0]);
    W.fulcrumLiftTarget(sole, scan, state, 1 / 60, 0, out);
    assert.strictEqual(out[4], 0, 'leaving toe is not a contact');
    assert.strictEqual(out[0], 0, 'graze drives no pelvis lift');
    // left toe 20 mm below plane, still leaving fast: deep clip -> partial lift (20 - 6 mm)
    state = new Float64Array([-0.03, 0.05, 1, 0, 0]);
    scan = new Float64Array([-0.02, -0.02, 0.05, 0, 0, 0, 0, 2, 0]);
    W.fulcrumLiftTarget(sole, scan, state, 1 / 60, 0, out);
    assert.strictEqual(out[4], 0, 'deep clip toe still not a contact');
    assert.ok(Math.abs(out[0] - 0.014) < 1e-9, 'partial lift ' + out[0]);
  });

  await test('two-bone IK reaches the target, preserves segment lengths and end orientation', () => {
    const root = new THREE.Object3D(); root.position.set(0, 1, 0);
    const mid = new THREE.Object3D(); mid.position.set(0, -0.4, 0); root.add(mid);
    const end = new THREE.Object3D(); end.position.set(0, -0.4, 0); mid.add(end);
    const scene = new THREE.Object3D(); scene.add(root); scene.updateMatrixWorld(true);
    const q0 = end.getWorldQuaternion(new THREE.Quaternion());
    const target = new THREE.Vector3(0.2, 0.25, 0);
    assert.strictEqual(W.solveTwoBoneIK(THREE, root, mid, end, target, new THREE.Vector3(0, 0, 1)), true);
    scene.updateMatrixWorld(true);
    const rp = root.getWorldPosition(new THREE.Vector3()), mp = mid.getWorldPosition(new THREE.Vector3()), ep = end.getWorldPosition(new THREE.Vector3());
    assert.ok(ep.distanceTo(target) < 1e-3, 'end at target, off by ' + ep.distanceTo(target));
    assert.ok(Math.abs(rp.distanceTo(mp) - 0.4) < 1e-6, 'upper length preserved');
    assert.ok(Math.abs(mp.distanceTo(ep) - 0.4) < 1e-6, 'lower length preserved');
    const q1 = end.getWorldQuaternion(new THREE.Quaternion());
    assert.ok(q0.angleTo(q1) < 1e-3, 'end orientation preserved, off by ' + q0.angleTo(q1));
    // unreachable target clamps instead of stretching
    assert.strictEqual(W.solveTwoBoneIK(THREE, root, mid, end, new THREE.Vector3(0, -2, 0), new THREE.Vector3(0, 0, 1)), true);
    scene.updateMatrixWorld(true);
    const rp2 = root.getWorldPosition(new THREE.Vector3()), mp2 = mid.getWorldPosition(new THREE.Vector3()), ep2 = end.getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(rp2.distanceTo(mp2) - 0.4) < 1e-6 && Math.abs(mp2.distanceTo(ep2) - 0.4) < 1e-6, 'no stretch on unreachable target');
  });

  await test('animator contact + balance diagnostics are live on a real rig (idle and walk)', async () => {
    assert.ok(fs.existsSync(RIG), 'rig exists: ' + RIG);
    const model = await loadRig(RIG);
    const anim = W.buildAgentAnimator({ THREE, model, clips, meta: META });
    settle(anim, 0, 1);
    assert.ok(anim.contact.supportCount >= 1, 'idle support feet ' + anim.contact.supportCount);
    assert.ok(isFinite(anim.contact.balanceMargin), 'idle balance margin finite');
    assert.ok(isFinite(anim.contact.comX) && isFinite(anim.contact.comZ), 'idle COM proxy finite');
    assert.ok(isFinite(anim.stanceLift()), 'idle stance lift finite');
    settle(anim, 1.6, 1);
    let sawSupport = false;
    for (let i = 0; i < 60; i++) {
      anim.setLocomotion(1.6, true); anim.update(1 / 60);
      assert.ok(isFinite(anim.contact.balanceMargin) && isFinite(anim.contact.leftLow) && isFinite(anim.contact.rightLow), 'walk frame ' + i + ' finite');
      if (anim.contact.supportCount >= 1) sawSupport = true;
    }
    assert.ok(sawSupport, 'walk keeps a support foot');
  });

  await test('standalone stance clamp reports support feet at rest', async () => {
    const model = await loadRig(RIG);
    const clamp = W.buildStanceClamp({ THREE, model });
    assert.ok(clamp, 'clamp built');
    clamp.apply(0);
    const before = clamp.supportCount();
    assert.ok(before >= 1, 'rest support feet ' + before);
    clamp.reset();
    assert.strictEqual(clamp.supportCount(), before, 'reset keeps last count readable');
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
