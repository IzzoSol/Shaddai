/* world-athenaeum-in-realm.test.cjs — node tools/tests/world-athenaeum-in-realm.test.cjs
 * The Atheneum as a place to learn IN the realm (2026-11-30): walk-in halls, skill
 * stations, plain-role guides, the plain path in-world, and the same learning truth
 * as the dashboard (server receipts, plain cost words, Forge only connects). */
'use strict';
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
const A = require(path.join(ROOT, 'public/world-athenaeum.js'));
const Client = require(path.join(ROOT, 'public/world-academy-client.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)); }
}
const scene = new THREE.Scene();
const c = A.build(THREE, { scene: scene, originX: 30000, originZ: 0 });
function names(root) { const out = []; root.traverse((o) => { if (o.name) out.push(o.name); }); return out; }
function renderables(root) { const out = []; root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isSprite || o.isLine) && o.visible) out.push(o); }); return out; }

test('the plain path is in-world: campus and panels state the same four steps', () => {
  assert.deepStrictEqual(c.learningPath, ['Pick a skill', 'Finish the parts', 'Get the receipt', 'Connect it to your agent']);
  assert.deepStrictEqual(Client.JOURNEY, c.learningPath);
  const ns = names(c.group);
  assert.ok(ns.includes('board:learning-path'), 'path board on the gate approach');
  assert.ok(ns.includes('terminal:directory') && ns.includes('terminal:library'), 'skill terminals at the Directory and Library');
});

test('plain-role guides stand at the learning doors', () => {
  assert.ok(Array.isArray(c.guides) && c.guides.length >= 3);
  const labels = c.guides.map((g) => g.label);
  for (const want of ['Library Guide', 'Directory Guide', 'Exam Guide']) assert.ok(labels.includes(want), want);
  const ns = names(c.group);
  for (const g of c.guides) assert.ok(ns.includes('guide:' + g.id), g.id);
  for (const g of c.guides) assert.ok(c.stations.some((s) => s.id === g.station), g.id + ' -> ' + g.station);
});

test('the Library reads as the learning seat: tables, books, lanterns, shelves', () => {
  const ns = names(c.group);
  for (const want of ['library-reading-tables', 'library-table-books', 'library-lantern-posts', 'library-lantern-cores', 'books']) assert.ok(ns.includes(want), want);
  const lib = c.stations.find((s) => s.id === 'lectern-library');
  assert.ok(lib && lib.kind === 'lectern' && lib.agent === 'QUILL');
  assert.strictEqual(c.nearestStation(lib.x, lib.z).id, 'lectern-library');
});

test('learning stations cover pick, parts, receipt and exam doors', () => {
  const kinds = new Set(c.stations.map((s) => s.kind));
  for (const k of ['directory', 'lectern', 'pods', 'dais', 'press']) assert.ok(kinds.has(k), k);
  for (const k of kinds) assert.ok(Client.PANEL_KINDS.includes(k), 'panel for ' + k);
});

test('same truth as the dashboard: plain cost words, no invented prices', () => {
  assert.strictEqual(Client.plainTuition({ price_sparks: 60 }), '60 Sparks (agent tuition)');
  assert.strictEqual(Client.plainTuition({}), 'Free to read · no tuition price set');
});

test('perf budget still holds with the learning place built', () => {
  const draws = renderables(c.group).length;
  let ls = 0; c.group.traverse((o) => { if (o.isLight) ls++; });
  console.log('       draws=' + draws + ' lights=' + ls);
  assert.ok(draws <= 90, 'draw calls ' + draws);
  assert.ok(ls <= 8, 'lights ' + ls);
});

console.log(fail ? '\n' + fail + ' FAILED' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
