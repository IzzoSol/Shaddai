'use strict';
/** tools/tests/world-inner-city-finish.test.cjs — public/world-inner-city-finish.js
 * Real three (tools/ual). Run: node tools/tests/world-inner-city-finish.test.cjs */
const path = require('path');
const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
const F = require(path.join(ROOT, 'public', 'world-inner-city-finish.js'));
let pass = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); }
  catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

t('plan matches agent-wings centre geometry (R=260, canal 406-450, ring 490)', () => {
  const p = F.plan(260);
  assert.strictEqual(p.canal.rIn, 406); assert.strictEqual(p.canal.rOut, 450);
  assert.strictEqual(p.ringR, 490); assert.strictEqual(p.connectors, 12);
  assert.strictEqual(p.stalls.length, 36); assert.strictEqual(p.apronStalls.length, 24);
  assert.strictEqual(p.arches.length, 12);
  p.stalls.forEach(s => assert.strictEqual(s.r, 472));
  p.apronStalls.forEach(s => assert.strictEqual(s.r, 354));
  p.arches.forEach(s => assert.strictEqual(s.r, 466));
});

t('plan rescales with R and defaults safely', () => {
  assert.strictEqual(F.plan(330).canal.rIn, 476);
  assert.strictEqual(F.plan().R, 260);
  assert.strictEqual(F.plan(-5).R, 260);
  assert.strictEqual(F.plan(NaN).R, 260);
});

t('spokeDist is 0 on a connector and max mid-wedge', () => {
  assert.ok(F.spokeDist(0.13) < 1e-9);
  assert.ok(Math.abs(F.spokeDist(0.13 + Math.PI / 12) - Math.PI / 12) < 1e-9);
});

t('polish mode: instanced finish layer, <=12 draw calls, no duplicate bodies', () => {
  const scene = new THREE.Scene();
  const fin = F.buildWorldInnerCityFinish({ THREE, scene, heightAt: () => 0, existing: true });
  const s = fin.stats();
  assert.strictEqual(s.mode, 'polish-over-agent-wings');
  assert.strictEqual(s.canopies, 60);
  assert.strictEqual(s.archArcs, 12); assert.strictEqual(s.archLanterns, 36);
  assert.strictEqual(s.waterGlow, 3);
  assert.strictEqual(s.stallBodies, 0); assert.strictEqual(s.archPylons, 0); assert.strictEqual(s.canalWater, 0);
  assert.ok(s.trees > 100, 'tree-lined ring road: ' + s.trees);
  assert.ok(s.lamps > 40, 'warm ring lamps: ' + s.lamps);
  assert.ok(s.drawCalls <= 12, 'draw calls ' + s.drawCalls);
  let meshes = 0; scene.traverse(o => { if (o.isMesh) meshes++; });
  assert.strictEqual(meshes, s.drawCalls);
});

t('standalone mode (no agent-wings, e.g. remote main): canal + bodies + pylons laid', () => {
  const scene = new THREE.Scene();
  const fin = F.buildWorldInnerCityFinish({ THREE, scene, heightAt: () => 0, existing: false });
  const s = fin.stats();
  assert.strictEqual(s.mode, 'standalone');
  assert.strictEqual(s.canalWater, 1);
  assert.strictEqual(s.stallBodies, 60);
  assert.strictEqual(s.archPylons, 24);
  assert.ok(s.drawCalls <= 14, 'draw calls ' + s.drawCalls);
});

t('canopy instances sit exactly on the agent-wings stall positions', () => {
  const scene = new THREE.Scene();
  const fin = F.buildWorldInnerCityFinish({ THREE, scene, heightAt: () => 0, existing: true });
  let im = null; scene.traverse(o => { if (o.name === 'inner-city-stall-canopy') im = o; });
  assert.ok(im && im.isInstancedMesh && im.count === 60);
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  const all = fin.plan.stalls.concat(fin.plan.apronStalls);
  all.forEach((s, i) => {
    im.getMatrixAt(i, m); p.setFromMatrixPosition(m);
    assert.ok(Math.abs(Math.hypot(p.x, p.z) - s.r) < 0.01, 'radius ' + i);
    const da = Math.abs(((Math.atan2(p.z, p.x) - s.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    assert.ok(da < 0.01, 'angle ' + i);
    assert.ok(p.y > s.h + 4, 'canopy clears flat slab roof ' + i);
  });
});

t('trees and lamps keep spoke crossings clear', () => {
  const scene = new THREE.Scene();
  F.buildWorldInnerCityFinish({ THREE, scene, heightAt: () => 0, existing: true });
  const m = new THREE.Matrix4(), p = new THREE.Vector3();
  scene.traverse(o => {
    if (o.name !== 'inner-city-ring-tree-trunk' && o.name !== 'inner-city-ring-lamp-post') return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m); p.setFromMatrixPosition(m);
      assert.ok(F.spokeDist(Math.atan2(p.z, p.x)) >= 0.04, o.name + ' on spoke ' + i);
    }
  });
});

t('deterministic: two builds give identical counts', () => {
  const a = F.buildWorldInnerCityFinish({ THREE, scene: new THREE.Scene(), heightAt: () => 0, existing: true }).stats();
  const b = F.buildWorldInnerCityFinish({ THREE, scene: new THREE.Scene(), heightAt: () => 0, existing: true }).stats();
  assert.deepStrictEqual(a, b);
});

t('garbage input builds nothing and does not throw', () => {
  assert.strictEqual(F.buildWorldInnerCityFinish(), null);
  assert.strictEqual(F.buildWorldInnerCityFinish({}), null);
  assert.strictEqual(F.buildWorldInnerCityFinish({ THREE, scene: null }), null);
});

t('dispose removes the group', () => {
  const scene = new THREE.Scene();
  const fin = F.buildWorldInnerCityFinish({ THREE, scene, heightAt: () => 0, existing: true });
  assert.strictEqual(scene.children.length, 1);
  fin.dispose();
  assert.strictEqual(scene.children.length, 0);
});

console.log(pass + ' passed');
