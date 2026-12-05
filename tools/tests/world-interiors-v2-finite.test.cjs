'use strict';
/**
 * tools/tests/world-interiors-v2-finite.test.cjs — finite seams for the v2
 * in-room prop clock in public/world-interiors.js (2026-12-04 buildings
 * slice): a bad frame clock must not poison rotating props, glow pulse,
 * bobbing props, particle motes, or custom prop updates. Bad dt reads as
 * the frozen frame; bad t reuses the last finite time. Valid positive dt
 * and finite t keep the old behaviour.
 * Run: node tools/tests/world-interiors-v2-finite.test.cjs
 */
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gradStub() { return { addColorStop() {} }; }
function ctx2dStub() {
  const base = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '',
    fillRect() {}, strokeRect() {}, fillText() {}, beginPath() {}, moveTo() {},
    lineTo() {}, closePath() {}, stroke() {}, fill() {}, save() {}, restore() {},
    translate() {}, rotate() {}, createLinearGradient: gradStub,
    createRadialGradient: gradStub,
  };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
}

function mkCtx() {
  const ctx = {
    console, THREE, performance, setTimeout, clearTimeout, Date,
    addEventListener() {}, removeEventListener() {},
    localStorage: { getItem: () => null, setItem() {} },
    location: { search: '' },
    fetch: async () => ({ json: async () => ({ tools: [] }) }),
    document: {
      createElement: () => ({
        width: 0, height: 0, style: {}, id: '', textContent: '', parentNode: null,
        appendChild(child) { if (child) child.parentNode = this; },
        removeChild(child) { if (child) child.parentNode = null; },
        setAttribute() {}, addEventListener() {},
        querySelector: () => null, querySelectorAll: () => [], getContext: ctx2dStub,
      }),
      body: { appendChild(child) { if (child) child.parentNode = this; }, removeChild(child) { if (child) child.parentNode = null; } },
      addEventListener() {}, querySelectorAll: () => [],
    },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-layout.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-interiors.js'), 'utf8'), ctx);
  return ctx;
}

async function enterRoom(code) {
  const ctx = mkCtx();
  const scene = new THREE.Scene();
  const playerPos = new THREE.Vector3(0, 0, 0);
  const I = ctx.buildWorldInteriors({
    THREE, scene, camera: new THREE.PerspectiveCamera(), controls: {}, playerPos,
    layout: ctx.WORLD_LAYOUT,
  });
  I.enter(code);
  await sleep(300);
  assert.ok(I.isInside(), code + ' room entered');
  const group = scene.getObjectByName('interior_' + code);
  assert.ok(group, code + ' room group present');
  return { ctx, I, scene, group, playerPos };
}

function snapTransforms(group) {
  const snap = new Map();
  group.traverse((o) => {
    if (o.rotation && o.position) {
      snap.set(o, {
        rx: o.rotation.x, ry: o.rotation.y, rz: o.rotation.z,
        px: o.position.x, py: o.position.y, pz: o.position.z,
      });
    }
  });
  return snap;
}

function transformChanges(group, snap) {
  let changed = 0;
  group.traverse((o) => {
    const s = snap.get(o);
    if (!s) return;
    if (o.rotation.x !== s.rx || o.rotation.y !== s.ry || o.rotation.z !== s.rz ||
        o.position.x !== s.px || o.position.y !== s.py || o.position.z !== s.pz) changed++;
  });
  return changed;
}

function assertTransformsSame(group, snap, label) {
  group.traverse((o) => {
    const s = snap.get(o);
    if (!s) return;
    assert.strictEqual(o.rotation.x, s.rx, label + ': rotation.x changed for ' + (o.name || o.type));
    assert.strictEqual(o.rotation.y, s.ry, label + ': rotation.y changed for ' + (o.name || o.type));
    assert.strictEqual(o.rotation.z, s.rz, label + ': rotation.z changed for ' + (o.name || o.type));
    assert.strictEqual(o.position.x, s.px, label + ': position.x changed for ' + (o.name || o.type));
    assert.strictEqual(o.position.y, s.py, label + ': position.y changed for ' + (o.name || o.type));
    assert.strictEqual(o.position.z, s.pz, label + ': position.z changed for ' + (o.name || o.type));
  });
}

function snapMaterials(group) {
  const snap = new Map();
  group.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    mats.forEach((m) => {
      if (!m || snap.has(m)) return;
      if ('emissiveIntensity' in m || 'opacity' in m) {
        snap.set(m, { emissiveIntensity: m.emissiveIntensity, opacity: m.opacity });
      }
    });
  });
  return snap;
}

function materialChanges(group, snap) {
  let changed = 0;
  snap.forEach((s, m) => {
    if (m.emissiveIntensity !== s.emissiveIntensity || m.opacity !== s.opacity) changed++;
  });
  return changed;
}

function assertMaterialsSame(snap, label) {
  snap.forEach((s, m) => {
    assert.strictEqual(m.emissiveIntensity, s.emissiveIntensity, label + ': emissiveIntensity changed');
    assert.strictEqual(m.opacity, s.opacity, label + ': opacity changed');
  });
}

function assertMaterialsFinite(snap, label) {
  snap.forEach((s, m) => {
    if ('emissiveIntensity' in m) assert.ok(Number.isFinite(m.emissiveIntensity), label + ': emissiveIntensity not finite: ' + m.emissiveIntensity);
    if ('opacity' in m) assert.ok(Number.isFinite(m.opacity), label + ': opacity not finite: ' + m.opacity);
  });
}

function snapMotes(group) {
  const pts = group.userData && group.userData.motes && group.userData.motes.pts;
  assert.ok(pts, 'room motes present');
  return { pts, arr: Float32Array.from(pts.geometry.attributes.position.array) };
}

function assertMotesSame(snap, label) {
  const arr = snap.pts.geometry.attributes.position.array;
  assert.strictEqual(arr.length, snap.arr.length, label + ': mote count changed');
  for (let i = 0; i < arr.length; i++) {
    assert.strictEqual(arr[i], snap.arr[i], label + ': mote coordinate ' + i + ' changed');
  }
}

function assertMotesChanged(snap, label) {
  const arr = snap.pts.geometry.attributes.position.array;
  let changed = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] !== snap.arr[i]) changed++;
  assert.ok(changed > 0, label + ': motes did not advance');
}

function badClocks(I, check) {
  I.update(NaN, NaN); check('NaN clock');
  I.update(Infinity, Infinity); check('Infinity clock');
  I.update(-1, 1); check('negative dt');
}

test('ORACLE valid frame animates rotations, glow, and motes', async () => {
  const r = await enterRoom('ORACLE');
  const t0 = snapTransforms(r.group);
  const m0 = snapMaterials(r.group);
  const p0 = snapMotes(r.group);
  r.I.update(0.016, 1);
  assert.ok(transformChanges(r.group, t0) > 0, 'valid frame must rotate props');
  assert.ok(materialChanges(r.group, m0) > 0, 'valid frame must pulse glow materials');
  assertMotesChanged(p0, 'valid frame');
});

test('ORACLE bad clocks freeze rotations, glow, and motes; valid frame resumes', async () => {
  const r = await enterRoom('ORACLE');
  r.I.update(0.016, 1);
  const t1 = snapTransforms(r.group);
  const m1 = snapMaterials(r.group);
  const p1 = snapMotes(r.group);
  badClocks(r.I, (label) => {
    assertTransformsSame(r.group, t1, 'ORACLE ' + label);
    assertMaterialsSame(m1, 'ORACLE ' + label);
    assertMaterialsFinite(m1, 'ORACLE ' + label);
    assertMotesSame(p1, 'ORACLE ' + label);
  });
  r.I.update(0.016, 1.016);
  assert.ok(transformChanges(r.group, t1) > 0, 'valid frame after bad clocks must rotate props again');
  assertMotesChanged(p1, 'valid frame after bad clocks');
});

test('ORACLE dt=0 frozen frame does not advance rotations or motes', async () => {
  const r = await enterRoom('ORACLE');
  r.I.update(0.016, 1);
  const t1 = snapTransforms(r.group);
  const m1 = snapMaterials(r.group);
  const p1 = snapMotes(r.group);
  r.I.update(0, 2);
  assertTransformsSame(r.group, t1, 'ORACLE dt=0');
  assertMotesSame(p1, 'ORACLE dt=0');
  assertMaterialsFinite(m1, 'ORACLE dt=0');
});

test('TURTLE bobbing prop stays finite and frozen on bad t', async () => {
  const r = await enterRoom('TURTLE');
  r.I.update(0.016, 1);
  const t1 = snapTransforms(r.group);
  const m1 = snapMaterials(r.group);
  badClocks(r.I, (label) => {
    assertTransformsSame(r.group, t1, 'TURTLE ' + label);
    assertMaterialsSame(m1, 'TURTLE ' + label);
    assertMaterialsFinite(m1, 'TURTLE ' + label);
  });
});

test('CASTLE deep-water custom update stays finite and frozen on bad t', async () => {
  const r = await enterRoom('CASTLE');
  r.I.update(0.016, 1);
  const water = r.scene.getObjectByName('castle-deep-water');
  assert.ok(water, 'castle deep water present');
  const pos = Float32Array.from(water.geometry.attributes.position.array);
  const m1 = snapMaterials(r.group);
  badClocks(r.I, (label) => {
    const arr = water.geometry.attributes.position.array;
    for (let i = 0; i < arr.length; i++) {
      assert.strictEqual(arr[i], pos[i], 'CASTLE ' + label + ': deep-water vertex ' + i + ' changed');
    }
    assertMaterialsSame(m1, 'CASTLE ' + label);
    assertMaterialsFinite(m1, 'CASTLE ' + label);
  });
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); pass++; console.log('  ok   ' + name); }
    catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); }
  }
  console.log('\nworld-interiors-v2-finite: ' + pass + ' pass, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})();
