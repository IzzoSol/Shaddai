'use strict';
/* harvest-modular-buildings.test.cjs — structural proof for the modular building composer:
 * kit-of-parts structure (base/floors/cornice/roof/entry), facade rhythm arithmetic,
 * construction sequencing, determinism, and the city-builder adapters' shapes. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const assert = require('assert');
const REPO = path.resolve(__dirname, '..', '..');
const M = require(path.join(REPO, 'public/harvest/harvest-modular-buildings.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }
const hash = (b) => crypto.createHash('sha256').update(JSON.stringify(b.parts)).digest('hex');

const civic = M.composeBuilding({ w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 7 });

t('module exposes the composer API', () => {
  for (const k of ['composeBuilding', 'sequence', 'visibleAt', 'toTiers', 'toBoxes']) assert.strictEqual(typeof M[k], 'function', k);
});

t('STRUCTURED, not a block: base, floors, frieze, cornice, roof, entry all present', () => {
  const kinds = new Set(civic.parts.map(p => p.kind));
  for (const k of ['foundation', 'base', 'floor', 'pier', 'window', 'sill', 'frieze', 'cornice', 'roof', 'entry', 'door', 'step', 'column'])
    assert.ok(kinds.has(k), 'missing part kind ' + k);
  assert.ok(civic.stats.parts > 100, 'part count reads as a building, got ' + civic.stats.parts);
});

t('one structural floor band per storey, stacked without gaps', () => {
  const floors = civic.parts.filter(p => p.kind === 'floor').sort((a, b) => a.floor - b.floor);
  assert.strictEqual(floors.length, 5);
  for (let i = 1; i < floors.length; i++)
    assert.ok(Math.abs((floors[i].y - floors[i].h / 2) - (floors[i - 1].y + floors[i - 1].h / 2)) < 1e-9, 'gap between floors');
  assert.ok(floors[0].h > floors[1].h, 'ground floor taller than upper floors (rhythm rule 1)');
});

t('facade rhythm: windows = bays x floors x faces minus the reserved door bay', () => {
  // civic bayW 3.6: front/back floor(36/3.6)=10 bays, sides floor(18/3.6)=5 bays
  const expected = (10 + 10 + 5 + 5) * 5 - 1;
  assert.strictEqual(civic.stats.windows, expected, civic.stats.windows + ' vs ' + expected);
  const wins = civic.parts.filter(p => p.kind === 'window');
  assert.ok(!wins.some(p => p.face === 'front' && p.floor === 0 && p.bay === 5), 'door bay must stay window-free');
  // every window sits proud of its wall plane and inside the shaft height
  for (const p of wins) assert.ok(p.y > 0 && p.y < civic.bounds.h);
});

t('sills pair 1:1 with windows; piers bound every bay', () => {
  assert.strictEqual(civic.parts.filter(p => p.kind === 'sill').length, civic.stats.windows);
  // piers: (10+1)*2 + (5+1)*2 = 34
  assert.strictEqual(civic.parts.filter(p => p.kind === 'pier').length, 34);
});

t('bounds height = base + floors + frieze/cornice + roof', () => {
  const top = Math.max(...civic.parts.map(p => p.y + p.h / 2));
  assert.ok(Math.abs(top - civic.bounds.h) < 0.01, top + ' vs ' + civic.bounds.h);
  assert.ok(civic.bounds.h > 20, 'five civic floors + gable stands tall');
});

t('determinism: same spec + seed composes byte-identical parts', () => {
  const again = M.composeBuilding({ w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 7 });
  assert.strictEqual(hash(again), hash(civic));
  const otherSeed = M.composeBuilding({ w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 8 });
  assert.notStrictEqual(hash(otherSeed), hash(civic), 'seed changes lit-window variation');
  assert.strictEqual(otherSeed.stats.windows, civic.stats.windows, 'seed never changes structure');
});

t('construction sequence: phases non-decreasing, foundation first, trim last', () => {
  const seq = M.sequence(civic);
  assert.strictEqual(seq.length, civic.parts.length);
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i].phase >= seq[i - 1].phase, 'phase order at ' + i);
  assert.strictEqual(seq[0].kind, 'foundation');
  assert.strictEqual(seq[seq.length - 1].phase, M.PHASES.TRIM);
  // roof never precedes the floors it caps
  const firstRoof = seq.findIndex(p => p.kind === 'roof');
  const lastFloor = seq.map(p => p.kind).lastIndexOf('floor');
  assert.ok(firstRoof > lastFloor);
});

t('visibleAt: t=0 empty, t=1 complete, reveal is monotone', () => {
  assert.strictEqual(M.visibleAt(civic, 0).length, 0);
  assert.strictEqual(M.visibleAt(civic, 1).length, civic.parts.length);
  const mid = M.visibleAt(civic, 0.5);
  assert.ok(mid.length > 0 && mid.length < civic.parts.length);
  assert.ok(mid.every(v => v.progress > 0 && v.progress <= 1));
  assert.ok(mid.some(v => v.part.kind === 'floor') && !mid.some(v => v.part.kind === 'banner'));
});

t('roof systems: each cap composes with its signature parts', () => {
  const flat = M.composeBuilding({ w: 20, d: 14, floors: 3, roof: 'flat' });
  assert.ok(flat.parts.some(p => p.kind === 'parapet'));
  const crown = M.composeBuilding({ w: 20, d: 14, floors: 6, roof: 'crown', style: 'tower' });
  assert.ok(crown.parts.some(p => p.kind === 'crown'));
  assert.strictEqual(crown.parts.filter(p => p.kind === 'cornice').length, 2, 'crown adds a second cornice line');
  const spire = M.composeBuilding({ w: 16, d: 16, floors: 4, roof: 'spire', style: 'hall' });
  assert.ok(spire.parts.some(p => p.kind === 'roof' && p.shape === 'spire'));
  assert.ok(spire.bounds.h > crown.bounds.h, 'spire out-tops a crown on a shorter shaft');
});

t('styles differ by rhythm, not just size', () => {
  const ter = M.composeBuilding({ w: 24, d: 12, floors: 3, style: 'terrace' });
  const hall = M.composeBuilding({ w: 24, d: 12, floors: 3, style: 'hall' });
  assert.notStrictEqual(ter.stats.windows, hall.stats.windows, 'bay widths differ');
  assert.ok(!ter.parts.some(p => p.kind === 'column'), 'terrace has no portico');
  assert.ok(hall.parts.some(p => p.kind === 'column'), 'hall has a portico');
});

t('toTiers: plan-tuple shape [w,d,z0,h,ox,oy,type], structural parts only', () => {
  const tiers = M.toTiers(civic);
  assert.ok(tiers.length >= 10);
  for (const tr of tiers) {
    assert.strictEqual(tr.length, 7);
    assert.ok(tr.every(v => typeof v === 'number' && isFinite(v)));
    assert.ok(tr[3] > 0, 'tier height positive');
  }
  assert.ok(tiers.some(tr => tr[6] === 1), 'gable roof maps to the tapered tier type');
  assert.ok(!tiers.some(tr => tr[2] < 0), 'no tier starts below ground');
});

t('toBoxes: planDistrict box shape, world-unit scaling, rotation applied', () => {
  const boxes = M.toBoxes(civic, { x: 100, z: -50, rotY: 0, U: 2, kind: 'hall', accent: 'gold' });
  const b0 = boxes[0];
  for (const k of ['x', 'z', 'y0', 'w', 'd', 'h', 'rotY', 'type', 'kind', 'accent']) assert.ok(k in b0, k);
  assert.strictEqual(b0.kind, 'hall'); assert.strictEqual(b0.accent, 'gold');
  const found = boxes.find(b => b.partKind === 'foundation');
  assert.ok(Math.abs(found.x - 100) < 1e-9 && Math.abs(found.z + 50) < 1e-9, 'centred part stays at placement');
  assert.ok(Math.abs(found.w - (36 + 1.2) * 2) < 1e-6, 'metres scale by U');
  const rot = M.toBoxes(civic, { x: 0, z: 0, rotY: Math.PI / 2, U: 1 });
  const corn = rot.find(b => b.partKind === 'cornice');
  assert.ok(Math.abs(corn.rotY - Math.PI / 2) < 1e-9);
});

t('city-builder compatibility: planDistrict consumes our tiers unchanged', () => {
  const { planDistrict } = require(path.join(REPO, 'public/world-city-builder.js'));
  const plan = { units_per_m: 2, buildings: [{ id: 'harvest-test', kind: 'hall', accent: 'gold', x_m: 10, y_m: 20, w_m: 36, d_m: 18, h_m: 20, tiers: M.toTiers(civic) }], lamps: [], plazas: [], parks: [] };
  const D = planDistrict(plan, { radiusM: 700 });
  assert.strictEqual(D.stats.buildings, 1);
  assert.strictEqual(D.boxes.length, M.toTiers(civic).length, 'every structural tier becomes a city box');
  assert.ok(D.boxes.every(b => isFinite(b.x) && isFinite(b.z) && b.h > 0));
});

t('validation: out-of-range specs clamp instead of producing NaN geometry', () => {
  const wild = M.composeBuilding({ w: NaN, d: -5, floors: 999, style: 'nope', roof: 'nope', faces: ['bogus'] });
  assert.strictEqual(wild.spec.floors, 40);
  assert.strictEqual(wild.spec.style, 'civic');
  assert.ok(wild.parts.every(p => [p.x, p.y, p.z, p.w, p.h, p.d].every(isFinite)));
  assert.ok(wild.parts.every(p => p.w > 0 && p.h > 0 && p.d > 0));
});

t('entry face respected: door lands on the requested facade', () => {
  const side = M.composeBuilding({ w: 30, d: 12, floors: 3, entryFace: 'right' });
  const door = side.parts.find(p => p.kind === 'door');
  assert.strictEqual(door.face, 'right');
  assert.ok(door.x > 15, 'door proud of the right wall');
  assert.ok(!side.parts.some(p => p.kind === 'window' && p.face === 'right' && p.floor === 0 && p.bay === 1), 'right door bay reserved');
});

t('banner cross-feed: cloth banner is a TRIM-phase part on the entry face', () => {
  const b = M.composeBuilding({ w: 24, d: 12, floors: 3, banner: true });
  const banner = b.parts.find(p => p.kind === 'banner');
  assert.ok(banner && banner.mat === 'banner-cloth' && banner.phase === M.PHASES.TRIM);
  assert.ok(M.MATERIAL_SLOTS['trim-metal'].metalness === 1, 'metal slot carries family-07 conductor hints');
});

t('draw budget: instancing groups stay O(archetypes), far under naive', () => {
  assert.ok(civic.stats.drawGroups <= 18, 'groups=' + civic.stats.drawGroups);
  assert.strictEqual(civic.stats.naiveDrawCalls, civic.stats.parts);
  assert.ok(civic.stats.drawGroups < civic.stats.naiveDrawCalls / 10);
});

t('no copied source: module carries no upstream names or code', () => {
  const src = fs.readFileSync(path.join(REPO, 'public/harvest/harvest-modular-buildings.js'), 'utf8');
  assert.ok(!/mengto|skills/i.test(src.replace(/harvest-modular-buildings/g, '')), 'clean-room naming');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
