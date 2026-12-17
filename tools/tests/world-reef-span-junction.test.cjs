/* world-reef-span-junction.test.cjs — reef walkway junction trim (2026-12-05):
 * reefSpan rails/glow must stop at junction pads instead of crossing intersecting
 * spans, while the walkable length stays the full span length.
 * Run: node tools/tests/world-reef-span-junction.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }
const U = 7 / 1.8;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);

function loadReefSpan() {
  const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  const start = main.indexOf('const _bdeck =');
  const end = main.indexOf('const _ry =', start);
  assert.ok(start >= 0 && end > start, 'reefSpan block found');
  const code = main.slice(start, end);
  class Vec { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
  class Mat { constructor(opts) { this.opts = opts || {}; } }
  class Box { constructor(w, h, d) { this.w = w; this.h = h; this.d = d; } }
  class Group {
    constructor() { this.children = []; this.userData = {}; this.position = new Vec(); this.rotation = { y: 0 }; this.name = ''; }
    add(o) { this.children.push(o); }
  }
  class Mesh {
    constructor(geo, mat) { this.geometry = geo; this.material = mat; this.position = new Vec(); this.name = ''; }
  }
  class InstancedMesh extends Mesh {
    constructor(geo, mat, count) { super(geo, mat); this.count = count; this.matrices = []; this.instanceMatrix = { needsUpdate: false }; }
    setMatrixAt(i, m) { this.matrices[i] = { p: { x: m.p.x, y: m.p.y, z: m.p.z }, s: { x: m.s.x, y: m.s.y, z: m.s.z } }; }
  }
  class Matrix4 { compose(p, q, s) { this.p = p; this.q = q; this.s = s; return this; } }
  class Quaternion {}
  const THREE = {
    MeshPhysicalMaterial: Mat, MeshBasicMaterial: Mat, MeshStandardMaterial: Mat,
    Group, Mesh, InstancedMesh, BoxGeometry: Box, Matrix4, Quaternion, Vector3: Vec
  };
  const sandbox = { THREE, V4_U: U, scene: { add() {} }, window: {} };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  assert.strictEqual(typeof sandbox.window.reefSpan, 'function', 'reefSpan exported');
  return sandbox.window.reefSpan;
}

function spanParts(reefSpan, lenM) {
  const L = lenM * U;
  const g = reefSpan(0, 0, L, 0, 10, 'junction-test');
  assert.ok(g, 'span group');
  const deck = g.children[0];
  const strips = g.children.filter((c, i) => i === 1 || i === 3);
  const rails = g.children.filter((c, i) => i === 2 || i === 4);
  const trim = g.children.find(c => c.name === 'reef-span-junction-trim');
  return { g, L, deck, strips, rails, trim };
}

t('junction trim caps span ends and rails stop at the pads', () => {
  const reefSpan = loadReefSpan();
  const { g, L, deck, strips, rails, trim } = spanParts(reefSpan, 68);
  const padLen = Math.min(2.7 * U, L * 0.30);
  const railLen = L - 2 * padLen;
  assert.ok(near(g.userData.len, L), 'walkable length stays full span length');
  assert.ok(near(deck.geometry.w, L), 'deck stays full length under the pads');
  assert.strictEqual(g.children.length, 6, 'deck + 2 glow strips + 2 rails + 1 instanced trim');
  assert.ok(trim, 'junction trim mesh present');
  assert.strictEqual(trim.count, 6, 'trim carries 2 pads + 4 rail end posts');
  strips.forEach((s, i) => assert.ok(near(s.geometry.w, railLen), 'glow strip ' + i + ' stops at pads'));
  rails.forEach((r, i) => assert.ok(near(r.geometry.w, railLen), 'rail ' + i + ' stops at pads'));
  const pads = trim.matrices.slice(0, 2);
  pads.forEach((m, i) => {
    assert.ok(near(Math.abs(m.p.x), L / 2 - padLen / 2), 'pad ' + i + ' centred on span end');
    assert.ok(near(m.s.x, padLen), 'pad ' + i + ' length');
    assert.ok(near(m.s.z, 4.5 * U), 'pad ' + i + ' covers deck width plus trim lip');
    assert.ok(m.p.y > 0 && m.p.y < 0.25 * U, 'pad ' + i + ' sits as a low trim plate');
  });
  const posts = trim.matrices.slice(2);
  posts.forEach((m, i) => {
    assert.ok(near(Math.abs(m.p.x), railLen / 2), 'rail post ' + i + ' caps the rail end');
    assert.ok(near(Math.abs(m.p.z), 2.0 * U), 'rail post ' + i + ' on rail line');
    assert.ok(near(m.s.y, 1.0 * U), 'rail post ' + i + ' matches rail height');
  });
});

t('short harbour span keeps positive rail run between pads', () => {
  const reefSpan = loadReefSpan();
  const { L, rails, trim } = spanParts(reefSpan, 4);
  const padLen = Math.min(2.7 * U, L * 0.30);
  const railLen = L - 2 * padLen;
  assert.ok(railLen > 0, 'short span rail run positive');
  rails.forEach((r, i) => assert.ok(near(r.geometry.w, railLen), 'short rail ' + i + ' length'));
  const padInner = L / 2 - padLen;
  assert.ok(padInner > 0, 'short span pads do not overlap');
  assert.ok(trim && trim.count === 6, 'short span still trimmed');
});

t('host keeps reefWalk support registration on full span length', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(main.includes('g.userData.len = L'), 'span userData length unchanged');
  assert.ok(main.includes('reef-span-junction-trim'), 'junction trim named in host');
  assert.ok(main.includes('RA.segment(_wp.x, _wp.z, rot, len, 4 * V4_U, o.position.y)'), 'reefWalk still registers full segment support');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
