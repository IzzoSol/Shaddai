'use strict';
const assert = require('node:assert');
const D = require('../../public/world-subterra-detail.js');

// Four-colour discipline: exactly 4 unique colours per area.
for (const [area, pal] of Object.entries(D.PALETTES)) {
  assert.strictEqual(pal.length, 4, area + ' must have exactly 4 colours');
  assert.strictEqual(new Set(pal).size, 4, area + ' colours must be unique');
}
assert.deepStrictEqual(Object.keys(D.PALETTES).sort(), ['lavaTunnel', 'terrainEdge', 'waterCanal']);

// Default off; opt-in parsing clamps.
assert.strictEqual(D.parseOptIn(''), 0);
assert.strictEqual(D.parseOptIn('?foo=1'), 0);
assert.strictEqual(D.parseOptIn('?subterra=1'), 1);
assert.strictEqual(D.parseOptIn('?subterra=0.5'), 0.5);
assert.strictEqual(D.parseOptIn('?subterra=9'), 1);
assert.strictEqual(D.parseOptIn('?subterra=abc'), 0);

// Deterministic placements, capped, colour index always in 0..3.
const a = D.ringPlacements({ count: 48, radius: 6 });
assert.deepStrictEqual(a, D.ringPlacements({ count: 48, radius: 6 }));
assert.strictEqual(D.ringPlacements({ count: 9999 }).length, 512);
assert.ok(a.every(p => p.colorIndex >= 0 && p.colorIndex <= 3 && isFinite(p.x + p.y + p.z)));
const e = D.edgePlacements({ count: 40, x0: 0, z0: 0, x1: 30, z1: 0 });
assert.strictEqual(e.length, 40);
assert.ok(e[0].x < e[e.length - 1].x, 'edge run progresses along its line');

// Pulse stays in 0..1.
for (let t = 0; t < 20; t += 0.37) { const v = D.pulse(t, t); assert.ok(v >= 0 && v <= 1); }

// Disabled / no-THREE build is a no-op (zero behaviour change by default).
assert.strictEqual(D.buildDetail(null, { strength: 1 }), null);
assert.strictEqual(D.buildDetail({}, { strength: 0 }), null);
assert.strictEqual(D.buildDetail({}, {}), null);

// Enabled build: 3 instanced meshes, counts scale with strength (fake THREE).
class V3 { set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }
const fakeTHREE = {
  Group: class { constructor() { this.children = []; } add(m) { this.children.push(m); } },
  BoxGeometry: class {}, MeshStandardMaterial: class {},
  Matrix4: class { compose() {} }, Quaternion: class { setFromEuler() {} },
  Euler: class { set() {} }, Vector3: V3,
  Color: class { setHex(h) { this.hex = h; return this; } },
  InstancedMesh: class {
    constructor(geo, mat, count) { this.count = count; this.instanceMatrix = {}; this.colors = []; }
    setMatrixAt() {} setColorAt(i, c) { this.colors[i] = c.hex; }
  }
};
const full = D.buildDetail(fakeTHREE, { strength: 1 });
assert.strictEqual(full.children.length, 3);
assert.deepStrictEqual(full.children.map(m => m.count), [48, 40, 40]);
const half = D.buildDetail(fakeTHREE, { strength: 0.5 });
assert.deepStrictEqual(half.children.map(m => m.count), [24, 20, 20]);
for (const mesh of full.children) {
  assert.ok(mesh.colors.every(h => Object.values(D.PALETTES).flat().includes(h)));
}
console.log('world-subterra-detail: all assertions passed');
