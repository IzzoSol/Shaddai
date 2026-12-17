'use strict';
/* world-sub-biomes: sub-areas inside existing realms + NPC mini-villages + labels + spawn safety.
 * Run: node tools/tests/world-sub-biomes.test.cjs */
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function test(n, fn) { try { fn(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e)); } }
const sandbox = { console, Math, localStorage: { getItem: () => null, setItem: () => {} }, location: { search: '' } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-layout.js'), 'utf8'), sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-sub-biomes.js'), 'utf8'), sandbox);
const L = sandbox.WORLD_LAYOUT, SB = sandbox.WorldSubBiomes;

test('nine sub-biomes, every parent is a real layout realm', () => {
  assert.strictEqual(SB.SUB_BIOMES.length, 9);
  const ids = new Set(L.biomes.map(b => b.id));
  SB.SUB_BIOMES.forEach(sb => assert.ok(ids.has(sb.parent), sb.id + ' parent ' + sb.parent + ' exists'));
});

test('every sub-biome sits fully inside its parent realm', () => {
  SB.SUB_BIOMES.forEach(sb => {
    const p = L.biomes.find(b => b.id === sb.parent), c = SB.centerOf(L, sb);
    const d = Math.hypot(c.x - p.center[0], c.z - p.center[1]);
    assert.ok(d + sb.radius <= p.radius, sb.id + ' contained (' + Math.round(d + sb.radius) + ' <= ' + p.radius + ')');
  });
});

test('sub-biomes read instantly different: distinct ground, fog and accent per sub-biome', () => {
  const grounds = new Set(SB.SUB_BIOMES.map(s => s.ground)), fogs = new Set(SB.SUB_BIOMES.map(s => s.fog)), accents = new Set(SB.SUB_BIOMES.map(s => s.accent));
  assert.strictEqual(grounds.size, 9); assert.strictEqual(fogs.size, 9); assert.strictEqual(accents.size, 9);
  SB.SUB_BIOMES.forEach(sb => {
    const p = L.biomes.find(b => b.id === sb.parent);
    assert.notStrictEqual(sb.fog, p.fog, sb.id + ' fog differs from parent');
  });
});

test('scatter is deterministic, complete, and spacing-proven; village pads stay clear', () => {
  SB.SUB_BIOMES.forEach(sb => {
    const a = SB.scatter(sb), b = SB.scatter(sb);
    assert.strictEqual(a.length, sb.propCount, sb.id + ' placed ' + a.length + '/' + sb.propCount);
    assert.deepStrictEqual(a, b, sb.id + ' deterministic');
    let minD = Infinity;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) minD = Math.min(minD, Math.hypot(a[i].x - a[j].x, a[i].z - a[j].z));
    assert.ok(minD >= 15, sb.id + ' min spacing ' + minD.toFixed(1) + ' >= 15');
    if (sb.village) a.forEach(p => assert.ok(Math.hypot(p.x, p.z) >= 30, sb.id + ' pad clear'));
  });
});

test('four NPC mini-villages with named roles on real bot kinds', () => {
  const vills = SB.SUB_BIOMES.filter(s => s.village);
  assert.strictEqual(vills.length, 4);
  const roles = [];
  vills.forEach(sb => {
    assert.ok(sb.village.huts >= 3, sb.id + ' huts');
    sb.village.npcs.forEach(n => { roles.push(n.role); assert.ok(['scrap', 'lanky', 'unicycle', 'analyst', 'casino'].includes(n.kind), n.role + ' real bot kind'); });
  });
  ['elder', 'trader', 'fisher', 'smith'].forEach(r => assert.ok(roles.includes(r), 'role ' + r + ' present'));
});

test('labels cover every sub-biome and village for Map/Navi', () => {
  const ls = SB.labels(L);
  assert.strictEqual(ls.length, 18);
  assert.strictEqual(ls.filter(l => l.kind === 'sub-biome').length, 9);
  assert.strictEqual(ls.filter(l => l.kind === 'village').length, 4);
  ls.forEach(l => { assert.ok(l.name && Number.isFinite(l.x) && Number.isFinite(l.z), l.id + ' placed'); });
});

test('subBiomeAt + fogTintFor resolve inside, and stay null outside', () => {
  SB.SUB_BIOMES.forEach(sb => {
    const c = SB.centerOf(L, sb);
    assert.strictEqual(SB.subBiomeAt(L, c.x, c.z).id, sb.id);
    assert.strictEqual(SB.fogTintFor(L, c.x, c.z), sb.fog);
  });
  assert.strictEqual(SB.subBiomeAt(L, 0, 0), null, 'city centre is not a sub-biome');
  assert.strictEqual(SB.fogTintFor(L, 0, 0), null);
});

test('spawn safety: pads clear of hazards; resolver seam honoured when provided', () => {
  SB.SUB_BIOMES.forEach(sb => {
    const s = SB.safeSpawn(L, sb.id);
    assert.ok(s && s.clear, sb.id + ' pad clear');
    SB.hazardsOf(L, sb).forEach(h => assert.ok(Math.hypot(s.x - h.x, s.z - h.z) >= h.r + 10, sb.id + ' spawn outside hazard'));
  });
  const fake = { resolve: c => ({ x: c.x + 5, z: c.z, ok: true, clear: true }) };
  const r = SB.safeSpawn(L, 'mistfen', fake);
  assert.ok(r.resolved && r.clear, 'resolver applied');
  assert.strictEqual(SB.safeSpawn(L, 'nope'), null);
});

test('atlas mapping: every label carries its atlas realm name; accents assigned', () => {
  const atlasNames = new Set(L.biomes.map(b => b.name));
  SB.labels(L).forEach(l => assert.ok(atlasNames.has(l.atlas), l.id + ' atlas ' + l.atlas));
  const byId = {}; SB.SUB_BIOMES.forEach(sb => { byId[sb.id] = sb; });
  assert.strictEqual(byId.dunehaven.parent, 'desert'); assert.strictEqual(byId.ringgate.parent, 'void');
  assert.ok(byId.lanterncap.accents.includes('bridges')); assert.ok(byId.worldroot.accents.includes('ringgarden'));
  assert.ok(byId.sulfurflats.accents.includes('lavacracks')); assert.ok(byId.ringgate.accents.includes('stonering'));
  assert.ok(byId.crystalhollow.accents.includes('glyphrings'), 'sacred-geometry glyph rings');
  assert.strictEqual(byId.dunehaven.village.style, 'dome'); assert.strictEqual(byId.lanterncap.village.style, 'hobbit');
  assert.strictEqual(byId.sulfurflats.village.style, 'terraced');
});

test('station anchors: five named stations anchor their realms with NPC roles', () => {
  assert.strictEqual(SB.STATION_ANCHORS.length, 5);
  const roles = SB.STATION_ANCHORS.map(a => a.npc.role);
  ['smith', 'dockmaster', 'guardian', 'stationmaster', 'trainer'].forEach(r => assert.ok(roles.includes(r), r));
  SB.STATION_ANCHORS.forEach(a => assert.ok(L.stations.some(s => s.id === a.station), a.station + ' is a real layout station'));
  const anchors = SB.labels(L).filter(l => l.kind === 'station-anchor');
  assert.strictEqual(anchors.length, 5);
  anchors.forEach(l => { const st = L.stations.find(s => s.id === l.id.replace('station-', '')); assert.strictEqual(l.x, Math.round(st.pos[0])); assert.strictEqual(l.z, Math.round(st.pos[1])); });
});

test('build smoke: villages, huts, NPCs and props all materialise', () => {
  const added = [];
  function Geo() { return { rotateX() { return this; }, rotateZ() { return this; }, translate() { return this; } }; }
  function BufferGeometry() { return { attributes: {}, setAttribute(n, a) { this.attributes[n] = a; return this; }, setIndex() { return this; }, computeVertexNormals() { return this; }, computeBoundingSphere() { return this; }, rotateX() { return this; }, rotateZ() { return this; }, translate() { return this; } }; }
  function Shape() { return { moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {} }; }
  const THREE = {
    Group: function () { return { position: { set() {} }, rotation: {}, scale: { setScalar() {}, set() {} }, add() {}, name: '' }; },
    Mesh: function () { return { position: { set() {} }, rotation: { set() {} }, scale: { set() {} }, material: {} }; },
    BufferGeometry, Float32BufferAttribute: function (array, itemSize) { return { array, itemSize, count: array.length / itemSize }; }, DoubleSide: 2,
    CircleGeometry: Geo, RingGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo, BoxGeometry: Geo, ConeGeometry: Geo, OctahedronGeometry: Geo, PlaneGeometry: Geo, TorusGeometry: Geo,
    Shape, ExtrudeGeometry: Geo, LatheGeometry: Geo, Vector2: function (x, y) { return { x, y }; },
    MeshLambertMaterial: function () {}, MeshStandardMaterial: function () { return { emissiveIntensity: 1 }; }, MeshBasicMaterial: function () {},
    PointLight: function () { return { position: { set() {} } }; }, Color: function () { return { lerp() {} }; }
  };
  const scene = { add(o) { added.push(o); }, fog: null };
  const botBodies = { build: () => ({ root: { position: { set() {}, y: 0 }, scale: { setScalar() {} }, rotation: {}, name: '' }, setExpression() {}, updateGlow() {} }) };
  const built = SB.build(THREE, scene, { layout: L, heightAt: () => 0, botBodies });
  const st = built.stats();
  assert.strictEqual(st.subBiomes, 9); assert.strictEqual(st.villages, 4);
  assert.strictEqual(st.huts, 14); assert.strictEqual(st.npcs, 13); assert.strictEqual(st.stationAnchors, 5);
  assert.strictEqual(st.props, SB.SUB_BIOMES.reduce((a, s) => a + s.propCount, 0));
  assert.strictEqual(st.labels, 18);
  assert.ok(st.accents >= 9 && st.bridges >= 4 && st.rings >= 2, 'accents/bridges/rings built');
  assert.ok(st.detailParts > 1800, 'round-2 detail parts built (' + st.detailParts + ' > 1800)');
  built.update(0.016, { x: 0, z: 0 });
});

test('E15 exterior r2: theme glass/accent palettes differentiated inside existing slots', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/world-sub-biomes.js'), 'utf8');
  const block = src.match(/var THEMES = \{([\s\S]*?)\};/)[1];
  const themes = {};
  for (const m of block.matchAll(/(\w+):\s*\{[^}]*accent: (0x[0-9a-f]+), glass: (0x[0-9a-f]+)/g)) themes[m[1]] = { accent: parseInt(m[2]), glass: parseInt(m[3]) };
  assert.strictEqual(Object.keys(themes).length, 9, 'nine themes parsed');
  assert.strictEqual(new Set(Object.values(themes).map(t => t.glass)).size, 9, 'every theme glass distinct');
  assert.strictEqual(new Set(Object.values(themes).map(t => t.accent)).size, 9, 'every theme accent distinct');
  const ch = (hex, s) => (hex >> s) & 255;
  for (const k of ['darkvault', 'suburb', 'harbor']) assert.ok(ch(themes[k].glass, 0) > ch(themes[k].glass, 16), k + ' glass reads cool (blue > red)');
  for (const k of ['forge', 'terraced']) assert.ok(ch(themes[k].glass, 16) > 200 && ch(themes[k].glass, 0) < 90, k + ' glass reads ember');
  assert.ok(ch(themes.hobbit.glass, 16) > ch(themes.hobbit.glass, 0), 'hobbit glass stays warm lantern');
});
console.log('\nworld-sub-biomes: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
