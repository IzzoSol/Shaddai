// world-glowbots.test.cjs — glow-ball layer assertions (2026-11-30).
// Builds every bot kind against a minimal THREE stub and checks the glow layer:
// head shell, chest core, mouth + expressions, blink/pulse in updateGlow, office pool.
const path = require('path');
const root = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }

function V3() { return { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; } }; }
class Obj { constructor() { this.position = V3(); this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; } }; this.scale = { x: 1, y: 1, z: 1, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }; this.children = []; this.name = ''; this.userData = {}; }
  add(c) { this.children.push(c); return this; } traverse(fn) { fn(this); this.children.forEach(c => c.traverse && c.traverse(fn)); } }
class Mesh extends Obj { constructor(geo, mat) { super(); this.isMesh = true; this.geometry = geo; this.material = mat; } }
class Geo { constructor() { this.attributes = {}; } setAttribute(k, v) { this.attributes[k] = v; } computeBoundingSphere() {} }
class Mat { constructor(o) { Object.assign(this, o || {}); } }
class Color { constructor(c) { this.r = ((c >> 16) & 255) / 255; this.g = ((c >> 8) & 255) / 255; this.b = (c & 255) / 255; } clone() { const c = new Color(0); c.r = this.r; c.g = this.g; c.b = this.b; return c; } lerp(o, t) { this.r += (o.r - this.r) * t; this.g += (o.g - this.g) * t; this.b += (o.b - this.b) * t; return this; } }
const THREE = {
  Group: Obj, Mesh, MeshStandardMaterial: Mat, MeshBasicMaterial: Mat, MeshLambertMaterial: Mat,
  BoxGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo, TorusGeometry: Geo, CircleGeometry: Geo, PlaneGeometry: Geo, ConeGeometry: Geo,
  BufferGeometry: Geo, BufferAttribute: class { constructor(a) { this.array = a; } },
  Points: class extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; } }, PointsMaterial: Mat,
  Color, Euler: class { set() {} }, Quaternion: class { setFromEuler() {} },
  Vector3: class { constructor(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; } },
  AnimationClip: class { constructor(n, d, t) { this.name = n; this.duration = d; this.tracks = t; } },
  VectorKeyframeTrack: class {}, QuaternionKeyframeTrack: class {},
  PointLight: class extends Obj { constructor(c, i, d) { super(); this.intensity = i; } },
  CanvasTexture: class {}, AdditiveBlending: 2, DoubleSide: 2, SRGBColorSpace: 'srgb',
};
global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, fillText() {} }) }) };
require(path.join(root, 'public/world-bot-bodies.js'));
const B = global.WorldBotBodies;

for (const kind of ['scrap', 'lanky', 'unicycle', 'analyst', 'casino']) {
  const b = B.build(THREE, kind);
  ok(!!b.glowShell && b.glowShell.material.transparent === true, `${kind}: additive glow shell on head`);
  ok(!!b.glowCore, `${kind}: emissive chest core`);
  ok(!!b.officePool, `${kind}: office glow pool under bot`);
  if (kind === 'casino') ok(b.eyeMeshes.length === 0, 'casino: face glow uses bulbs, not eye discs');
  else ok(b.eyeMeshes.length >= 1, `${kind}: eye meshes collected (${b.eyeMeshes.length})`);
  ok(typeof b.updateGlow === 'function' && typeof b.setExpression === 'function', `${kind}: updateGlow + setExpression exposed`);
  if (kind === 'casino') ok(b.mouth === null, 'casino: no mouth (slot-machine face kept)');
  else ok(!!b.mouth, `${kind}: mouth arc present`);
  // expressions change mouth + eye scale; unknown expression refused
  if (b.mouth) {
    ok(b.setExpression('happy') === true && b.expression() === 'happy', `${kind}: happy expression sets`);
    const happyScale = b.mouth.scale.x;
    ok(b.setExpression('curious') === true && b.mouth.rotation.z === 0, `${kind}: curious flips mouth`);
    ok(happyScale > b.mouth.scale.x, `${kind}: happy mouth wider than curious`);
    ok(b.setExpression('bogus') === false && b.expression() === 'curious', `${kind}: unknown expression refused, state kept`);
  }
  // blink: eye scale dips inside the blink window, full outside it
  if (b.eyeMeshes.length) {
    b.setExpression('neutral'); b.updateGlow(0.07);
    const blinkScale = b.eyeMeshes[0].scale.z;
    b.updateGlow(1.5);
    ok(blinkScale < 0.5 && b.eyeMeshes[0].scale.z === 1, `${kind}: blink dips eye scale then restores (${blinkScale.toFixed(2)} -> 1)`);
  }
  // glow pulse moves shell opacity + core intensity over time
  b.updateGlow(0.2); const o1 = b.glowShell.material.opacity, c1 = b.glowCore.material.emissiveIntensity;
  b.updateGlow(1.4); const o2 = b.glowShell.material.opacity, c2 = b.glowCore.material.emissiveIntensity;
  ok(o1 !== o2 && c1 !== c2, `${kind}: glow pulse animates shell + core`);
  // clips untouched
  ok(!!b.clips.idle && !!b.clips.talk, `${kind}: idle/talk clips still built`);
}

// setBody keeps the glow layer and accessory meshes together
const forged = B.setBody(THREE, 'glow-test', { archetype: 'auditor', buildHash: 'g1', slots: { body: 'android', headwear: 'neural-crown', outfit: 'plate-armor', aura: 'neon', handheld: 'coffee-cup', hair: 'silver', eyes: 'glowing', background: 'void', accent: 'gold' } });
ok(!!forged.glowShell && !!forged.headwearMesh && !!forged.handheldMesh && !!forged.auraShell, 'setBody: glow layer coexists with accessories + aura');
ok(forged.updateGlow && forged.setExpression('focused') === true, 'setBody: expression control survives forging');

console.log(`\nworld-glowbots: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
