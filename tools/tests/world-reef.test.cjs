/* world-reef.test.cjs — the reef station module: draw budget, pod layout, placement on the water, dispose. Run: node tools/tests/world-reef.test.cjs */
const assert = require('assert'), path = require('path');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));
const WorldReef = require(path.join(__dirname, '../../public/world-reef.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const U = 7 / 1.8;                       // the host's units per metre (V4_U)
const flatWater = (x, z) => 0.5 * U;     // a calm sheet of water at 0.5 m

t('builds the station group with the expected parts', () => {
  const scene = new THREE.Scene();
  const r = WorldReef.create({ THREE, scene, U, x: 0, z: 0, waterY: flatWater });
  assert.strictEqual(r.group.name, 'reef-station');
  assert.ok(scene.children.includes(r.group), 'added to the scene');
  assert.strictEqual(WorldReef.PODS.length, 5, 'five pods');
});

t('draw budget stays at 32 with finish dressing instanced', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater });
  assert.ok(r.draws <= 32, 'draws=' + r.draws);
  assert.strictEqual(r.draws, 5 + 5 + 1 + 1 + 1 + 1 + 3 + 1 + 1 + 1 + 1 + 11, 'exact count (5 pods, 5 glass, deck, walkways, rail, piles, pod dressing x3, band rims, deck trim, planks, foam, doors/portholes/seams/panel-seams/lights x11)');
});

t('foamPulse stays inside its bounds over 400 samples', () => {
  for (let i = 0; i < 400; i++) {
    const p = WorldReef.foamPulse(i * 0.37, i * 1.37);
    assert.ok(p.scale >= 0.86 && p.scale <= 1.14, 'scale ' + p.scale);
    assert.ok(Math.abs(p.lift) <= 0.04, 'lift ' + p.lift);
    assert.ok(p.opacity >= 0.33 && p.opacity <= 0.57, 'opacity ' + p.opacity);
  }
});

t('finish dressing is present and foam only sits on water', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater });
  const names = r.group.children.map(c => c.name);
  for (const n of ['reef-pod-rings', 'reef-glass-mullions', 'reef-pod-finials', 'reef-band-rims', 'reef-deck-trim', 'reef-deck-planks', 'reef-pile-foam', 'reef-pod-doors', 'reef-pod-door-glass', 'reef-pod-door-handles', 'reef-pod-door-mullions', 'reef-pod-portholes', 'reef-pod-seams', 'reef-pod-panel-seams', 'reef-pod-landings']) assert.ok(names.includes(n), n);
  const planks = r.group.children.find(c => c.name === 'reef-deck-planks');
  assert.strictEqual(planks.count, 15, '15 deck boards');
  const doors = r.group.children.find(c => c.name === 'reef-pod-doors');
  assert.strictEqual(doors.count, 25, 'five casing instances per pod (backing, posts, lintel, sill)');
  const handles = r.group.children.find(c => c.name === 'reef-pod-door-handles');
  assert.strictEqual(handles.count, 35, 'backplate + lever + post + 4 casing rivets per pod');
  const doorMullions = r.group.children.find(c => c.name === 'reef-pod-door-mullions');
  assert.strictEqual(doorMullions.count, 10, 'centre mullion + transom per pod');
  const ports = r.group.children.find(c => c.name === 'reef-pod-portholes');
  assert.strictEqual(ports.count, 45, 'three portholes per pod, each with frame + gasket + inner trim ring');
  const seams = r.group.children.find(c => c.name === 'reef-pod-seams');
  assert.strictEqual(seams.count, 35, 'base skirt + five shading-band seam rings + roof cap ring per pod');
  const panelSeams = r.group.children.find(c => c.name === 'reef-pod-panel-seams');
  assert.strictEqual(panelSeams.count, 30, 'six meridian panel seams per pod');
  const pod = r.group.children.find(c => c.geometry && c.geometry.type === 'SphereGeometry');
  assert.ok(pod.geometry.getAttribute('color'), 'fallback dome carries baked panel/shading bands');
  assert.strictEqual(pod.material.vertexColors, true, 'pod material uses the baked bands');
  const mullions = r.group.children.find(c => c.name === 'reef-glass-mullions');
  assert.strictEqual(mullions.count, 60, '12 mullions per pod x5');
  assert.strictEqual(r.foamCount, 8, 'one foam collar per pile on flat water');
  assert.strictEqual(r.foamInstances, 32, 'each collar carries three foam flecks in the same draw');
  const dry = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: () => null, groundY: () => 0 });
  assert.strictEqual(dry.foamCount, 0, 'no foam collars on dry ground');
});

t('update pulses the foam collars', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater });
  const foam = r.group.children.find(c => c.name === 'reef-pile-foam');
  const before = foam.instanceMatrix.array.slice(0, 16);
  r.update(1.7);
  const after = foam.instanceMatrix.array.slice(0, 16);
  assert.ok(before.some((v, i) => Math.abs(v - after[i]) > 1e-6), 'foam matrix changes with time');
});

t('pods sit on the water surface plus their height offset, not underground', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater });
  const pods = r.group.children.filter(c => c.geometry && c.geometry.type === 'SphereGeometry');
  assert.strictEqual(pods.length, 5);
  pods.forEach(p => assert.ok(p.position.y >= 0.5 * U, 'pod above water, y=' + p.position.y));
});

t('pods are flattened domes: scale y is 0.45 of the radius', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater });
  const pod = r.group.children.find(c => c.geometry && c.geometry.type === 'SphereGeometry');
  assert.ok(Math.abs(pod.scale.y / pod.scale.x - 0.45) < 1e-6, 'ratio ' + (pod.scale.y / pod.scale.x));
});

t('placement follows the given centre', () => {
  const r = WorldReef.create({ THREE, scene: null, U, x: 300, z: -120, waterY: flatWater });
  const pod = r.group.children.find(c => c.geometry && c.geometry.type === 'SphereGeometry');
  assert.ok(Math.abs(pod.position.x - 300) < 1e-6 && Math.abs(pod.position.z + 120) < 1e-6, 'pod at (' + pod.position.x + ',' + pod.position.z + ')');
});

t('dispose releases geometry and removes the group', () => {
  const scene = new THREE.Scene();
  const r = WorldReef.create({ THREE, scene, U, x: 0, z: 0, waterY: flatWater });
  r.dispose();
  assert.ok(!scene.children.includes(r.group), 'removed from scene');
});

t('hero pod (Blender GLB geometry) is scaled uniformly by radius, not flattened twice', () => {
  const hero = new THREE.SphereGeometry(1, 16, 8);   // stands in for the flattened Blender dome
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater, podGeometry: hero });
  const pod = r.group.children.find(c => c.geometry === hero);
  assert.ok(pod, 'hero geometry used for pods');
  assert.ok(Math.abs(pod.scale.y / pod.scale.x - 1) < 1e-6, 'hero y/x ratio ' + (pod.scale.y / pod.scale.x));
});

t('hero pod carries shader band/seam reads with GLB geometry untouched', () => {
  const hero = new THREE.SphereGeometry(1, 16, 8);
  const posBefore = hero.getAttribute('position').count;
  const r = WorldReef.create({ THREE, scene: null, U, x: 0, z: 0, waterY: flatWater, podGeometry: hero });
  const pod = r.group.children.find(c => c.geometry === hero);
  assert.strictEqual(r.heroBands, true, 'hero band path active');
  assert.strictEqual(pod.material.userData.heroBands, true, 'pod material carries hero bands');
  assert.strictEqual(typeof pod.material.onBeforeCompile, 'function', 'bands injected via shader, not geometry');
  assert.strictEqual(hero.getAttribute('color'), undefined, 'no color attribute written into hero geometry');
  assert.strictEqual(hero.getAttribute('position').count, posBefore, 'hero positions unchanged');
  assert.strictEqual(r.draws, 32, 'hero bands add no draws');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
