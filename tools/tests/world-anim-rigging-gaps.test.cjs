'use strict';
/**
 * tools/tests/world-anim-rigging-gaps.test.cjs — the three 2026-11-29 rigging-r3 gaps, closed
 * 2026-12-01 (realm 50-loop wave 1, rigging-gaps lane). Measures RENDERED sole verts (blended
 * skinning via getVertexPosition), not the animator's scan, on real GLBs driven by the realm
 * animator exactly as realm-feet-grounding.test.cjs grounds them:
 *   1. run foot-strike skid transient (was RMS 0.8-3.6 m/s at strike vs 0.15-0.44 mid-stance)
 *   2. ORACLE walk foot penetration (was -0.69 cm rendered; the rigid sole scan read +0.41 cm)
 *   3. psionic idle sole float (was +2.41 cm; the clamp only lifted, never settled)
 * Run: node tools/tests/world-anim-rigging-gaps.test.cjs < /dev/null
 */
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..'), NM = path.join(ROOT, 'tools', 'ual', 'node_modules');
const HAS_UAL = fs.existsSync(path.join(NM, 'three/build/three.module.js')); // vendor fallback below; no false-green SKIP
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/anim/agent-clips.json'), 'utf8'));
let pass = 0, fail = 0;
async function test(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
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
    parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });
    load = async (file) => {
      const doc = await io.read(file); doc.getRoot().listExtensionsUsed().forEach((e) => e.dispose()); doc.getRoot().listTextures().forEach((t) => t.dispose()); doc.getRoot().listMaterials().forEach((m) => m.dispose());
      return parse(Buffer.from(await io.writeBinary(doc)));
    };
  } else {
    // Vendor fallback (fresh checkout, no tools/ual): shipped three + GLTFLoader + meshopt,
    // same pattern as realm-feet-grounding.test.cjs. No SKIP / no crash: rigging proof must run.
    global.self = globalThis;
    T = require('./_three.cjs');
    const threeUrl = pathToFileURL(path.join(ROOT, 'public/vendor/three/three.module.js')).href;
    try { require('module').register('data:text/javascript,export async function resolve(s,c,n){if(s==="three")return{url:' + JSON.stringify(threeUrl) + ',shortCircuit:true};return n(s,c);}'); } catch (e) {}
    const { GLTFLoader } = await import(pathToFileURL(path.join(ROOT, 'public/vendor/three/addons/loaders/GLTFLoader.js')).href);
    const MeshoptDecoder = require(path.join(ROOT, 'public/vendor/meshopt_decoder.js'));
    await MeshoptDecoder.ready;
    parse = (buf) => new Promise((res, rej) => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); l.parse(ab(buf), '', res, rej); });
    load = async (file) => parse(fs.readFileSync(file)); // textures fail soft in node; geometry/skins/clips parse
  }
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
  const comp = (attr, i, c) => c === 0 ? attr.getX(i) : c === 1 ? attr.getY(i) : c === 2 ? attr.getZ(i) : attr.getW(i);
  function soleCandidates(body) {
    body.updateMatrixWorld(true);
    const per = { Left: [], Right: [] }; const tmp = new T.Vector3();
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
        per[bn.startsWith('Left') ? 'Left' : 'Right'].push({ mesh: o, index: i, y: tmp.y });
      }
    });
    for (const side of ['Left', 'Right']) { per[side].sort((a, b) => a.y - b.y); const m = per[side][0] ? per[side][0].y : 0; per[side] = per[side].filter((v) => v.y <= m + 0.03); }
    return per;
  }
  const tmp = new T.Vector3();
  function soleFrame(body, cand) {
    body.updateMatrixWorld(true);
    const out = {};
    for (const side of ['Left', 'Right']) {
      let min = Infinity, cx = 0, cz = 0, n = 0; const pts = [];
      for (const c of cand[side]) { c.mesh.skeleton.update(); c.mesh.getVertexPosition(c.index, tmp); tmp.applyMatrix4(c.mesh.matrixWorld); pts.push([tmp.x, tmp.y, tmp.z]); if (tmp.y < min) min = tmp.y; }
      for (const p of pts) if (p[1] <= min + 0.012) { cx += p[0]; cz += p[2]; n++; }
      out[side] = { min, cx: n ? cx / n : 0, cz: n ? cz / n : 0 };
    }
    return out;
  }
  async function rig(rel) {
    const g = await load(path.join(ROOT, rel));
    const body = g.scene;
    const cand = soleCandidates(body);
    const box = safeBox(body), sz = new T.Vector3(); box.getSize(sz);
    body.scale.multiplyScalar(1.8 / (sz.y || 1));
    body.updateMatrixWorld(true);
    body.position.y = -safeBox(body).min.y;
    body.updateMatrixWorld(true);
    const bones = {}; body.traverse((n) => { if (n.isBone && n.name) bones[n.name] = n; });
    const fp = new T.Vector3(), tp = new T.Vector3();
    bones.LeftFoot.getWorldPosition(fp); bones.LeftToeBase.getWorldPosition(tp);
    let fx = tp.x - fp.x, fz = tp.z - fp.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const anim = sandbox.window.buildAgentAnimator({ THREE: T, model: body, clips: lib.animations, meta: META });
    return { body, cand, anim, fx, fz, bones };
  }
  const dt = 1 / 60;
  // Transition-pop measure (2026-12-05): largest one-frame bone displacement across the
  // pelvis/leg/foot bones — a pop teleports a bone far beyond steady-gait frame steps
  // (steady walk max ~77 mm, steady run ~138 mm on SHADDAI).
  const POP_BONES = ['Hips', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase', 'LeftLeg', 'RightLeg'];
  function maxBoneStep(body, bones, anim, frames) {
    const prev = {}; const p = new T.Vector3();
    body.updateMatrixWorld(true);
    for (const n of POP_BONES) { bones[n].getWorldPosition(p); prev[n] = p.clone(); }
    let max = 0;
    for (let i = 0; i < frames; i++) {
      anim.update(dt);
      body.updateMatrixWorld(true);
      for (const n of POP_BONES) { bones[n].getWorldPosition(p); const d = p.distanceTo(prev[n]); if (d > max) max = d; prev[n].copy(p); }
    }
    return max;
  }

  await test('psionic idle: rendered sole settles onto the terrain plane (was +2.41 cm float)', async () => {
    const { body, cand, anim } = await rig('public/assets/forge-models/psionic-final.glb');
    anim.setLocomotion(0, true);
    let lastMin = Infinity;
    for (let i = 0; i < 180; i++) { anim.update(dt); const s = soleFrame(body, cand); const m = Math.min(s.Left.min, s.Right.min); if (i >= 120 && m < lastMin) lastMin = m; }
    console.log('       psionic idle lowest rendered sole: ' + (lastMin * 100).toFixed(2) + ' cm');
    assert.ok(lastMin <= 0.01, 'idle sole floats ' + (lastMin * 100).toFixed(2) + ' cm');
    assert.ok(lastMin >= -0.01, 'idle sole sinks ' + (lastMin * 100).toFixed(2) + ' cm');
  });

  await test('ORACLE walk: rendered sole never penetrates (was -0.69 cm; rigid scan read +0.41 cm)', async () => {
    const { body, cand, anim } = await rig('public/assets/agents/ORACLE.glb');
    anim.setLocomotion(0, true);
    for (let i = 0; i < 60; i++) anim.update(dt);
    anim.setLocomotion(1.7, true);
    let min = Infinity;
    for (let i = 0; i < 300; i++) { anim.update(dt); const s = soleFrame(body, cand); const m = Math.min(s.Left.min, s.Right.min); if (m < min) min = m; }
    console.log('       ORACLE walk lowest rendered sole: ' + (min * 100).toFixed(2) + ' cm');
    assert.ok(min >= -0.003, 'walk sole penetrates ' + (min * 100).toFixed(2) + ' cm');
  });

  for (const [label, rel] of [['SHADDAI', 'public/assets/agents/SHADDAI.glb'], ['ZEROX', 'public/assets/agents/ZEROX.glb']]) {
    await test(label + ' run: foot-strike skid transient is locked (was RMS 1.7-3.6 m/s)', async () => {
      const { body, cand, anim, fx, fz } = await rig(rel);
      anim.setLocomotion(0, true);
      for (let i = 0; i < 60; i++) anim.update(dt);
      anim.setLocomotion(5, true);
      const prev = { Left: null, Right: null }, age = { Left: -1, Right: -1 };
      let sq = 0, n = 0, midSq = 0, midN = 0;
      for (let i = 0; i < 360; i++) {
        anim.update(dt);
        const s = soleFrame(body, cand);
        for (const side of ['Left', 'Right']) {
          // True strike: rendered sole in the travelling clearance band (<=1 cm); skid is
          // planted-sole sliding.
          const contact = s[side].min <= 0.01;
          if (contact && age[side] < 0) age[side] = 0; else if (contact) age[side]++; else age[side] = -1;
          if (prev[side] && contact && i >= 120) {
            const skid = ((s[side].cx - prev[side].cx) / dt) * fx + ((s[side].cz - prev[side].cz) / dt) * fz + 5;
            if (age[side] <= 3) { sq += skid * skid; n++; } else { midSq += skid * skid; midN++; }
          }
          prev[side] = s[side];
        }
      }
      const rms = Math.sqrt(sq / Math.max(1, n)), mid = Math.sqrt(midSq / Math.max(1, midN));
      console.log('       ' + label + ' run strike skid RMS ' + rms.toFixed(3) + ' m/s (n=' + n + '), mid-stance ' + mid.toFixed(3) + ' m/s');
      assert.ok(n >= 8, 'enough strikes measured: ' + n);
      assert.ok(rms < 0.9, 'strike skid RMS ' + rms.toFixed(3) + ' m/s');
      assert.ok(rms < mid + 0.65, 'strike skid not locked to mid-stance level: ' + rms.toFixed(3) + ' vs ' + mid.toFixed(3));
    });
  }
  await test('start pop: restart from a full stop stays at steady-gait bone steps (was 392 mm)', async () => {
    const { body, anim, bones } = await rig('public/assets/agents/SHADDAI.glb');
    anim.setLocomotion(0, true);
    for (let i = 0; i < 240; i++) anim.update(dt);
    anim.setLocomotion(1.7, true);
    const step = maxBoneStep(body, bones, anim, 20);
    console.log('       start 0->1.7 max bone step: ' + (step * 1000).toFixed(1) + ' mm');
    assert.ok(step < 0.12, 'start bone step ' + (step * 1000).toFixed(1) + ' mm');
  });

  await test('brief-stop restart pop: weight ramp no longer snaps half-idle to full gait (was 227 mm)', async () => {
    const { body, anim, bones } = await rig('public/assets/agents/SHADDAI.glb');
    anim.setLocomotion(1.7, true);
    for (let i = 0; i < 300; i++) anim.update(dt);
    anim.setLocomotion(0, true);
    for (let i = 0; i < 10; i++) anim.update(dt);
    anim.setLocomotion(1.7, true);
    const step = maxBoneStep(body, bones, anim, 20);
    console.log('       restart after 10-frame stop max bone step: ' + (step * 1000).toFixed(1) + ' mm');
    assert.ok(step < 0.12, 'restart bone step ' + (step * 1000).toFixed(1) + ' mm');
  });

  await test('decel lock release: run->walk holds the stance lock to toe-off (was 266 mm snap)', async () => {
    const { body, anim, bones } = await rig('public/assets/agents/SHADDAI.glb');
    anim.setLocomotion(5, true);
    for (let i = 0; i < 300; i++) anim.update(dt);
    anim.setLocomotion(1.7, true);
    const step = maxBoneStep(body, bones, anim, 30);
    console.log('       decel 5->1.7 max bone step: ' + (step * 1000).toFixed(1) + ' mm');
    assert.ok(step < 0.17, 'decel bone step ' + (step * 1000).toFixed(1) + ' mm');
  });

  await test('non-finite speed/dt: rig stays finite and recovers (was permanent NaN)', async () => {
    const { body, anim, bones } = await rig('public/assets/agents/SHADDAI.glb');
    const p = new T.Vector3();
    const finite = () => {
      body.updateMatrixWorld(true);
      for (const n of POP_BONES) { bones[n].getWorldPosition(p); if (!isFinite(p.x + p.y + p.z)) return false; }
      const d = anim.debug;
      return isFinite(d.speed) && isFinite(d.w.idle + d.w.walk + d.w.run + d.w.sprint) && isFinite(d.timeScale.walk + d.timeScale.run);
    };
    anim.setLocomotion(1.7, true);
    for (let i = 0; i < 120; i++) anim.update(dt);
    anim.setLocomotion(Infinity, true);
    for (let i = 0; i < 5; i++) anim.update(dt);
    assert.ok(finite(), 'finite after setLocomotion(Infinity), speed=' + anim.debug.speed);
    anim.update(NaN); anim.update(Infinity); anim.update(-1);
    assert.ok(finite(), 'finite after NaN/Infinity/negative dt');
    anim.setLocomotion(1.7, true);
    for (let i = 0; i < 180; i++) anim.update(dt);
    assert.ok(finite() && Math.abs(anim.debug.speed - 1.7) < 0.01, 'recovered to 1.7 m/s, speed=' + anim.debug.speed);
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
