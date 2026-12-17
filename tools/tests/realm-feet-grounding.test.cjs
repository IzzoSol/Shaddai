'use strict';
/**
 * tools/tests/realm-feet-grounding.test.cjs — feet-on-terrain numeric proof.
 * Loads shipped rigged bodies with the real three.js in tools/ual/node_modules,
 * grounds each one exactly the way public/world-main.js does (scale by _safeBox
 * height, then position.y = -box.min.y with the toe->sole expansion), then
 * drives the REALM path (world-anim.js buildAgentAnimator + agent-clips.glb,
 * the same animator world-main uses for council bodies) at idle/walk/run and
 * measures the lowest toe/foot bone world Y against terrain y=0.
 *
 * Measured 2026-11-27 (1.8 m proof scale): idle never sinks (min +0.010..+0.063).
 * Walk/run toe-off used to dip the toe JOINT below 0 on some bodies (SHADDAI
 * run -0.037, ORACLE run -0.090). The stance clamp in world-anim.js
 * (applyStanceClamp, foot-plant pelvis solve) landed 2026-11-28: worst dip
 * across 22 bodies improved -0.0938 -> -0.0027 m with idle measurements
 * identical on every body. Bound tightened to -0.01 m accordingly; see
 * ~/workspace/realm-rigging-movement-2026-11-28/RECEIPT.md.
 * Run: node tools/tests/realm-feet-grounding.test.cjs < /dev/null
 */
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..'), NM = path.join(ROOT, 'tools', 'ual', 'node_modules');
// tools/ual/node_modules is gitignored: prefer it when installed, else fall back to the
// shipped vendor three (via _three.cjs) + vendor GLTFLoader/meshopt decoder. No SKIP:
// a fresh checkout must still run these tests (false-green guard).
const HAS_UAL = fs.existsSync(path.join(NM, 'three/build/three.module.js'));
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/anim/agent-clips.json'), 'utf8'));
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const BODIES = [
  ['SHADDAI (council)', 'public/assets/agents/SHADDAI.glb'],
  ['ZEROX (council, heaviest)', 'public/assets/agents/ZEROX.glb'],
  ['ORACLE (council, worst measured dip)', 'public/assets/agents/ORACLE.glb'],
  ['TURTLE (council, toe-curl idle fix 2026-11-30)', 'public/assets/agents/TURTLE.glb'],
  ['PIKADON (council, toe-curl idle fix 2026-11-30)', 'public/assets/agents/PIKADON.glb'],
  ['warrior (NPC)', 'public/assets/npcs/warrior.glb'],
];
(async () => {
  let T, parse, load;
  if (HAS_UAL) {
    T = await import(pathToFileURL(path.join(NM, 'three/build/three.module.js')).href);
    const { GLTFLoader } = await import(pathToFileURL(path.join(NM, 'three/examples/jsm/loaders/GLTFLoader.js')).href);
    const { NodeIO } = await import(pathToFileURL(require.resolve('@gltf-transform/core', { paths: [NM] })).href);
    const { ALL_EXTENSIONS } = await import(pathToFileURL(require.resolve('@gltf-transform/extensions', { paths: [NM] })).href);
    const { MeshoptDecoder } = require(path.join(NM, 'meshoptimizer'));
    await MeshoptDecoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
    parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });   // shipped GLBs + agent-clips.glb are EXT_meshopt_compression
    load = async (file) => {
      const doc = await io.read(file); doc.getRoot().listExtensionsUsed().forEach((e) => e.dispose()); doc.getRoot().listTextures().forEach((t) => t.dispose()); doc.getRoot().listMaterials().forEach((m) => m.dispose());
      return parse(Buffer.from(await io.writeBinary(doc)));
    };
  } else {
    // Vendor fallback (fresh checkout): _three.cjs shim + shipped GLTFLoader/meshopt.
    // GLTFLoader imports bare 'three'; map it to the same vendor build _three.cjs loads.
    global.self = globalThis; // GLTFLoader texture path expects a browser-ish global
    T = require('./_three.cjs');
    const threeUrl = pathToFileURL(path.join(ROOT, 'public/vendor/three/three.module.js')).href;
    require('module').register('data:text/javascript,export async function resolve(s,c,n){if(s==="three")return{url:' + JSON.stringify(threeUrl) + ',shortCircuit:true};return n(s,c);}');
    const { GLTFLoader } = await import(pathToFileURL(path.join(ROOT, 'public/vendor/three/addons/loaders/GLTFLoader.js')).href);
    const MeshoptDecoder = require(path.join(ROOT, 'public/vendor/meshopt_decoder.js'));
    await MeshoptDecoder.ready;
    parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });
    load = async (file) => parse(fs.readFileSync(file)); // textures fail soft in node; geometry/skins parse
  }
  // Mirror of world-main.js _safeBox() skinned branch (kept in sync by realm-rig-grounding.test.cjs source check).
  function safeBox(obj) {
    const box = new T.Box3(), bb = new T.Box3(), bp = new T.Vector3();
    obj.updateMatrixWorld(true);
    obj.traverse(function (o) {
      if (o.isSkinnedMesh && o.skeleton && o.skeleton.bones) {
        let minY = Infinity, maxY = -Infinity, toeY = Infinity;
        for (let i = 0; i < o.skeleton.bones.length; i++) { const b = o.skeleton.bones[i]; if (b && b.matrixWorld) { bb.makeEmpty(); bb.expandByPoint(bp.setFromMatrixPosition(b.matrixWorld)); box.union(bb); minY = Math.min(minY, bp.y); maxY = Math.max(maxY, bp.y); if (/toe|foot/i.test(b.name || '')) toeY = Math.min(toeY, bp.y); } }
        if (isFinite(toeY) && isFinite(minY) && isFinite(maxY) && maxY > minY) { bb.makeEmpty(); bb.expandByPoint(bp.set(box.min.x, toeY - (maxY - minY) * 0.022, box.min.z)); box.union(bb); }
        return;
      }
      if (!o.isMesh || !o.geometry) return; const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); if (!g.boundingBox) return; bb.copy(g.boundingBox).applyMatrix4(o.matrixWorld); box.union(bb);
    });
    if (box.isEmpty()) box.setFromCenterAndSize(new T.Vector3(), new T.Vector3(1, 1, 1)); return box;
  }
  const sandbox = { window: {} }; vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-anim.js'), 'utf8'), sandbox);
  const lib = await parse(fs.readFileSync(path.join(ROOT, 'public/assets/anim/agent-clips.glb')));
  const _v = new T.Vector3();
  const lowestFootY = (feet) => Math.min(...feet.map((b) => { b.updateWorldMatrix(true, false); return _v.setFromMatrixPosition(b.matrixWorld).y; }));
  // Actual rendered sole verts per foot/toe bone (dominant weight > 0.5, near the bind sole).
  // The animator's contact scan is rigid dominant-bone points; this checks the blended mesh
  // Israel actually sees, including the idle toe-curl the stance clamp now flattens.
  const comp = (attr, i, c) => c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i);
  function soleCandidates(body) {
    body.updateMatrixWorld(true);
    const per = {}; const tmp = new T.Vector3();
    body.traverse((o) => {
      if (!o.isSkinnedMesh || !o.skeleton) return;
      o.skeleton.update();
      const pos = o.geometry.attributes.position, si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
      const names = o.skeleton.bones.map((b) => b.name);
      for (let i = 0; i < pos.count; i++) {
        let best = -1, bw = -1;
        for (let c = 0; c < 4; c++) { const w = comp(sw, i, c); if (w > bw) { bw = w; best = Math.round(comp(si, i, c)); } }
        const bn = names[best];
        if (!/^(Left|Right)(Foot|ToeBase)$/.test(bn || '') || bw <= 0.5) continue;
        o.getVertexPosition(i, tmp); tmp.applyMatrix4(o.matrixWorld);
        (per[bn] = per[bn] || []).push({ mesh: o, index: i, y: tmp.y });
      }
    });
    const out = {};
    for (const [bn, arr] of Object.entries(per)) { arr.sort((a, b) => a.y - b.y); out[bn] = arr.filter((v) => v.y <= arr[0].y + 0.03); }
    return out;
  }
  function soleBoneMins(body, cand) {
    body.updateMatrixWorld(true);
    const tmp = new T.Vector3(); const out = {};
    for (const [bn, arr] of Object.entries(cand)) {
      let min = Infinity;
      for (const c of arr) { c.mesh.skeleton.update(); c.mesh.getVertexPosition(c.index, tmp); tmp.applyMatrix4(c.mesh.matrixWorld); if (tmp.y < min) min = tmp.y; }
      out[bn] = min;
    }
    return out;
  }

  for (const [label, rel] of BODIES) {
    await test(`${label}: realm animator idle/walk/run feet vs terrain y=0`, async () => {
      const g = await load(path.join(ROOT, rel));
      const body = g.scene;
      const cand = soleCandidates(body);
      const feet = []; body.traverse((n) => { if (n.isBone && /toe|foot/i.test(n.name || '')) feet.push(n); });
      assert.ok(feet.length >= 2, 'foot/toe bones found: ' + feet.length);
      const box = safeBox(body), sz = new T.Vector3(); box.getSize(sz);
      body.scale.multiplyScalar(1.8 / (sz.y || 1)); // 1.8 m proof scale (world: 7.0 units, same ratio)
      body.updateMatrixWorld(true);
      body.position.y = -safeBox(body).min.y;
      body.updateMatrixWorld(true);
      const anim = sandbox.window.buildAgentAnimator({ THREE: T, model: body, clips: lib.animations, meta: META });
      const report = {};
      for (const [mode, speed] of [['idle', 0], ['walk', 1.7], ['run', 5]]) {
        anim.setLocomotion(speed, true);
        let minBoneY = Infinity, minSoleY = Infinity;
        for (let i = 0; i < 600; i++) {
          anim.update(1 / 60); body.updateMatrixWorld(true);
          const y = lowestFootY(feet); if (y < minBoneY) minBoneY = y;
          // Sole verts are what visually touch the ground; the animator's scan is pre-lift model
          // space, so add the applied stance lift and convert (uniform scale, no rotation).
          // Toe JOINTS can sit below the boot sole on some rigs (ORACLE idle toe bone -0.057 m
          // while its sole plants at -0.001 m, measured 2026-11-30) — bone minima are reported,
          // soles are asserted.
          const low = Math.min(anim.contact.leftLow, anim.contact.rightLow);
          const soleY = body.position.y + (low + anim.stanceLift()) * body.scale.y;
          if (soleY < minSoleY) minSoleY = soleY;
        }
        report[mode] = { bone: +minBoneY.toFixed(4), sole: +minSoleY.toFixed(4) };
        if (mode === 'idle') {
          assert.ok(minSoleY >= -0.01, `idle sole sinks below terrain: ${minSoleY.toFixed(4)}m`);
          assert.ok(minSoleY <= 0.02, `idle sole floats above terrain: lowest sole=${minSoleY.toFixed(4)}m`);
          const mins = soleBoneMins(body, cand);
          report.idleSoleBones = Object.fromEntries(Object.entries(mins).map(([k, v]) => [k, +v.toFixed(4)]));
          for (const side of ['Left', 'Right']) {
            const foot = mins[side + 'Foot'], toe = mins[side + 'ToeBase'];
            if (foot === undefined || toe === undefined) continue;
            assert.ok(toe - foot <= 0.03, `idle ${side} toe curls ${(toe - foot).toFixed(4)}m above its foot sole (toe=${toe.toFixed(4)} foot=${foot.toFixed(4)})`);
          }
        }
        else {
          assert.ok(minSoleY >= -0.01, `${mode} sole dip beyond stance-clamp bound: ${minSoleY.toFixed(4)}m`);
          assert.ok(minSoleY <= 0.09, `${mode} feet float above terrain: lowest sole=${minSoleY.toFixed(4)}m`);
        }
      }
      console.log('       ' + label + ' minFootY ' + JSON.stringify(report));
    });
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
