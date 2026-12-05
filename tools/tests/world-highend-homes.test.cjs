'use strict';
/* High-end homes + furniture per aesthetic (2026-11-30): registration, layouts, detailed
   builders, merged exteriors, transactional placement + storage through the existing seam. */
const assert = require('node:assert');
const path = require('node:path');
global.window = globalThis;
global.addEventListener = function () {};
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
global.THREE = T;
const P = require('../../public/world-interiors-v3.js');
const HE = require('../../public/world-highend-homes.js');
const FP = require('../../public/world-furniture-placement.js');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }
function storageStub() { const mem = {}; return { mem, getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } }; }
function invStub(items) { return { items: Object.assign({}, items), get(k) { return this.items[k] || 0; }, add(k, n) { this.items[k] = (this.items[k] || 0) + n; return this.items[k]; }, take(k, n) { if ((this.items[k] || 0) < n) return false; this.items[k] -= n; return true; }, all() { return Object.assign({}, this.items); } }; }
function homeBuilding(recipe) { return { id: 'home:he-test', recipe, w: 12, d: 9, h: 4.6, doorX: 0, solids: [], ownerId: 'u1', short: 'he', cx: 1000, cz: 2000, rot: 0 }; }

t('seven aesthetic sets registered: styles, recipes, 42 furniture kinds', () => {
  assert.strictEqual(HE.AESTHETICS.length, 7);
  assert.strictEqual(HE.KINDS.length, 42);
  HE.AESTHETICS.forEach(a => {
    assert.ok(P.STYLE_DEF[a.style], a.style);
    assert.ok(P.RECIPES[a.recipe] && P.RECIPES[a.recipe].style === a.style, a.recipe);
    HE.KINDS.filter(k => k.startsWith('he-' + a.id + '-')).forEach(k => assert.ok(P.FALLBACK[k], k));
  });
});

t('E10 light pairs exposed: interiors tint warm inside, window glass cool', () => {
  HE.AESTHETICS.forEach(a => {
    assert.deepStrictEqual(P.THEME_LIGHT_PAIRS[a.recipe], { warmLight: a.warmLight, coolExterior: a.coolExterior }, a.recipe + ' pair registered');
    assert.strictEqual(P.interiorLightTint(null, a.recipe), a.warmLight, a.recipe + ' pool tint = warmLight');
    assert.strictEqual(P.windowGlowFor(a.recipe, { night: 1, lamp: 1 }).color, a.coolExterior, a.recipe + ' window glass = coolExterior');
  });
});

t('every high-end home layout places its set: bed respawn, stash, sofa seats, shelf, lamp', () => {
  HE.AESTHETICS.forEach(a => {
    const L = P.makeLayout(homeBuilding(a.recipe), null);
    const kinds = L.items.map(i => i.kind);
    ['bed', 'stash', 'sofa', 'shelf', 'lamp', 'table'].forEach(f => assert.ok(kinds.includes(HE.kindOf(a.id, f)), a.id + ' ' + f + ' in ' + kinds.join(',')));
    const bed = L.items.find(i => i.kind === HE.kindOf(a.id, 'bed'));
    assert.ok(bed.use, a.id + ' bed use point');
    assert.ok(L.seats && L.seats.length >= 2, a.id + ' sofa seats registered');
  });
});

t('furniture builders are detailed geometry, not boxes: every kind builds with real parts', () => {
  HE.KINDS.forEach(k => {
    const g = HE.buildFurniture(T, k);
    assert.ok(g, k);
    let meshes = 0, verts = 0;
    g.traverse(o => { if (o.isMesh) { meshes++; verts += o.geometry.attributes.position.count; } });
    assert.ok(meshes >= 5, k + ' meshes=' + meshes);
    assert.ok(verts >= 300, k + ' verts=' + verts);
  });
});

t('furniture library install: kinds, meta footprints match FALLBACK, build routes to detailed builders', () => {
  const lib = { kinds: [], meta: () => null, build: () => null, load: () => Promise.resolve(0) };
  assert.ok(HE.installFurniture(lib));
  HE.KINDS.forEach(k => {
    assert.ok(lib.kinds.includes(k), k);
    const m = lib.meta(k);
    assert.deepStrictEqual(m.footprint_m, P.FALLBACK[k].fp, k);
    assert.strictEqual(m.height_m, P.FALLBACK[k].h, k);
    assert.ok(lib.build(k), k + ' builds');
  });
});

t('exteriors: merged per material, few draw calls, real triangle detail per aesthetic', () => {
  HE.AESTHETICS.forEach(a => {
    const g = HE.buildExterior(T, a.id);
    assert.ok(g, a.id);
    assert.ok(g.userData.stats.meshes <= 7, a.id + ' meshes=' + g.userData.stats.meshes);
    assert.ok(g.userData.stats.triangles >= 800, a.id + ' tris=' + g.userData.stats.triangles);
    assert.ok(g.userData.stats.parts >= 18, a.id + ' parts=' + g.userData.stats.parts);
  });
});

t('catalog: 42 high-end entries, all PROPOSAL (no invented prices)', () => {
  const he = FP.CATALOG.filter(e => /^furn-he-/.test(e.id));
  assert.strictEqual(he.length, 42);
  he.forEach(e => { assert.strictEqual(e.source, 'proposal', e.id); assert.ok(P.FALLBACK[e.kind], e.kind); });
});

t('placement seam: high-end sofa places transactionally and registers seats', () => {
  const b = homeBuilding('he-city-home');
  const inv = invStub({ 'furn-he-city-sofa': 1 });
  const fp = FP.create({ P, inventory: inv, storage: storageStub(), userId: 'u1', getBuilding: id => (id === b.id ? b : null), applyPlacements: (bb, ps) => { bb.placedFurniture = ps; return true; } });
  let v = null;
  [[-1.8, 2.4], [3.4, 2.6], [-3.6, 2.6], [0, 3.2]].forEach(s => { if (!v || !v.ok) { const r = fp.validate(b, 'furn-he-city-sofa', s[0], s[1], 0); if (r.ok) v = r; } });
  assert.ok(v && v.ok, 'a clear spot validates');
  const r = fp.place(b, 'furn-he-city-sofa', v.candidate.x, v.candidate.z, v.candidate.q, v.candidate.r8);
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(inv.get('furn-he-city-sofa'), 0, 'exactly one count consumed');
  const L = P.makeLayout(b, null);
  assert.ok(L.items.some(i => i.kind === 'he-city-sofa'), 'placed sofa in layout');
  assert.ok(L.seats.length >= 2, 'placed sofa seats live');
});

t('storage seam: high-end stash holds real counts (deposit/withdraw, capacity 24)', () => {
  const b = homeBuilding('he-volcano-home');
  const inv = invStub({ 'furn-he-volcano-stash': 1, 'test-gem': 5 });
  const fp = FP.create({ P, inventory: inv, storage: storageStub(), userId: 'u1', getBuilding: id => (id === b.id ? b : null), applyPlacements: (bb, ps) => { bb.placedFurniture = ps; return true; } });
  const v = fp.validate(b, 'furn-he-volcano-stash', 2, -2, 0);
  assert.ok(v.ok, JSON.stringify(v));
  const r = fp.place(b, 'furn-he-volcano-stash', v.candidate.x, v.candidate.z, v.candidate.q, v.candidate.r8);
  assert.ok(r.ok, JSON.stringify(r));
  const dep = fp.deposit(b, r.placement.id, 'test-gem', 3, {});
  assert.ok(dep.ok, JSON.stringify(dep));
  assert.strictEqual(dep.storage.capacity, 24);
  assert.strictEqual(dep.storage.used, 3);
  const wd = fp.withdraw(b, r.placement.id, 'test-gem', 2, {});
  assert.ok(wd.ok, JSON.stringify(wd));
  assert.strictEqual(wd.storage.used, 1);
});

t('round 2: every home has its anchor + built-ins placed, sofa faces the anchor', () => {
  HE.AESTHETICS.forEach(a => {
    assert.ok(a.anchor && a.dominant && a.accentName, a.id + ' anchor/dominant/accent named');
    assert.ok(Number.isInteger(a.warmLight) && Number.isInteger(a.coolExterior), a.id + ' warm/cool light pair');
    const L = P.makeLayout(homeBuilding(a.recipe), null);
    const kinds = L.items.map(i => i.kind);
    assert.ok(kinds.includes(HE.archKindOf(a.id, 'anchor')), a.id + ' anchor placed: ' + kinds.join(','));
    assert.ok(kinds.includes(HE.archKindOf(a.id, 'builtin')), a.id + ' builtin placed');
    const sofa = L.items.find(i => i.kind === HE.kindOf(a.id, 'sofa'));
    const anchor = L.items.find(i => i.kind === HE.archKindOf(a.id, 'anchor'));
    assert.ok(sofa && anchor && sofa.z > anchor.z, a.id + ' sofa in front of anchor');
    assert.strictEqual(sofa.q, 2, a.id + ' sofa turned to face the anchor');
  });
});

t('round 2: anchor + builtin builders are detailed architecture, meta routes through the library', () => {
  const lib = { kinds: [], meta: () => null, build: () => null, load: () => Promise.resolve(0) };
  assert.ok(HE.installFurniture(lib));
  HE.ARCH_KINDS.forEach(k => {
    const g = HE.buildFurniture(T, k);
    assert.ok(g, k);
    let meshes = 0, verts = 0;
    g.traverse(o => { if (o.isMesh) { meshes++; verts += o.geometry.attributes.position.count; } });
    assert.ok(meshes >= 8, k + ' meshes=' + meshes);
    assert.ok(verts >= 300, k + ' verts=' + verts);
    assert.ok(lib.kinds.includes(k), k + ' in library kinds');
    const m = lib.meta(k);
    assert.ok(m && m.footprint_m, k + ' meta');
    assert.ok(lib.build(k), k + ' builds via library');
  });
});

t('round 2: palette discipline — one dominant + one accent, warm interior vs cool exterior', () => {
  const accents = { desert: 'teal', snow: 'amber', reef: 'coral', void: 'gold', city: 'gold', forest: 'moss', volcano: 'ember' };
  HE.AESTHETICS.forEach(a => assert.strictEqual(a.accentName, accents[a.id], a.id + ' accent'));
  const desert = HE.AESTHETICS.find(a => a.id === 'desert');
  assert.strictEqual(desert.pal.accent, 0x2aa198, 'desert accent is teal');
  const reef = HE.AESTHETICS.find(a => a.id === 'reef');
  assert.strictEqual(reef.pal.accent, 0xff7a5c, 'reef accent is coral');
  const vd = HE.AESTHETICS.find(a => a.id === 'void');
  assert.strictEqual(vd.pal.trim, 0xe8c45c, 'void trim is gold');
});

t('homes-detail 2026-11-30: framed door/window assemblies per shell; reef exterior untouched', () => {
  const floors = { city: [38, 7236], desert: [21, 2616], snow: [18, 1576], void: [22, 4104], forest: [34, 2476], volcano: [20, 1380] };
  Object.keys(floors).forEach(id => {
    const s = HE.buildExterior(T, id).userData.stats;
    assert.ok(s.parts > floors[id][0] && s.triangles > floors[id][1], id + ' door/window detail added: ' + JSON.stringify(s));
    assert.ok(s.meshes <= 7, id + ' merged draw families preserved');
  });
  assert.deepStrictEqual(HE.buildExterior(T, 'reef').userData.stats, { meshes: 6, triangles: 3688, parts: 21 }, 'reef exterior geometry unchanged by the detail pass');
});

t('homes-detail Loop 2 2026-12-01: door lanterns landed, city door axis clear, zero priced entries, anchors clear of the door lane', () => {
  const loop1 = { city: 69, desert: 40, snow: 37, void: 55, forest: 41, volcano: 53 };
  Object.keys(loop1).forEach(id => {
    const s = HE.buildExterior(T, id).userData.stats;
    assert.ok(s.parts > loop1[id], id + ' lantern parts landed: ' + JSON.stringify(s));
    assert.ok(s.meshes <= 7, id + ' no new draw family');
  });
  assert.deepStrictEqual(HE.buildExterior(T, 'reef').userData.stats, { meshes: 6, triangles: 3688, parts: 21 }, 'reef exterior still untouched');
  const city = HE.buildExterior(T, 'city');
  ['glow', 'soft'].forEach(n => {
    const m = city.children.find(x => x.name === 'he-ext-' + n);
    const p = m.geometry.attributes.position;
    let bad = 0;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (Math.abs(x) < 0.8 && z > 4.4 && y > 0.9 && y < 1.5) bad++; }
    assert.strictEqual(bad, 0, 'city ' + n + ' garden orb on the door axis');
  });
  FP.CATALOG.filter(e => /^furn-he-/.test(e.id)).forEach(e => {
    ['price', 'cost', 'sparks'].forEach(k => assert.ok(!(k in e), e.id + ' carries no invented ' + k));
  });
  HE.AESTHETICS.forEach(a => {
    const L = P.makeLayout(homeBuilding(a.recipe), null);
    const anchor = L.items.find(i => i.kind === HE.archKindOf(a.id, 'anchor'));
    assert.ok(anchor && anchor.z < 0, a.id + ' anchor on the back wall, clear of the door lane');
  });
});

t('homes-detail Loop 5 2026-12-01: rbox parts sit on their authored centres (no floated anchor bodies or towering shelf uprights)', () => {
  function bounds(g) { g.updateMatrixWorld(true); const b = new T.Box3().setFromObject(g); return { min: b.min, max: b.max, size: b.getSize(new T.Vector3()) }; }
  HE.KINDS.concat(HE.ARCH_KINDS).forEach(k => {
    const b = bounds(HE.buildFurniture(T, k));
    assert.ok(b.min.y >= -0.03, k + ' sinks below floor: min.y=' + b.min.y.toFixed(3));
    assert.ok(b.max.y <= 3.05, k + ' towers past its authored height: max.y=' + b.max.y.toFixed(3));
    assert.ok(b.size.y <= 3.05, k + ' height span ' + b.size.y.toFixed(3));
  });
  HE.AESTHETICS.forEach(a => {
    const shelf = bounds(HE.buildFurniture(T, HE.kindOf(a.id, 'shelf')));
    assert.ok(shelf.max.y <= 2.3 && shelf.min.y >= -0.01, a.id + ' shelf uprights seated between boards: ' + shelf.min.y.toFixed(3) + '..' + shelf.max.y.toFixed(3));
    const stash = bounds(HE.buildFurniture(T, HE.kindOf(a.id, 'stash')));
    assert.ok(stash.max.y <= 0.99 && stash.min.y >= -0.01, a.id + ' stash body/lid/bands overlap in one chest: ' + stash.min.y.toFixed(3) + '..' + stash.max.y.toFixed(3));
    const anchor = bounds(HE.buildFurniture(T, HE.archKindOf(a.id, 'anchor')));
    assert.ok(anchor.max.y <= 3.02 && anchor.min.y <= 0.06, a.id + ' anchor body grounded with its detail: ' + anchor.min.y.toFixed(3) + '..' + anchor.max.y.toFixed(3));
    const builtin = bounds(HE.buildFurniture(T, HE.archKindOf(a.id, 'builtin')));
    assert.ok(builtin.max.y <= 2.42 && builtin.min.y >= -0.03, a.id + ' builtin carcass at authored height: ' + builtin.min.y.toFixed(3) + '..' + builtin.max.y.toFixed(3));
  });
  // Loop 5 frame fixes: snow window frame and reef tank carcass are borders, glass glows the light colour
  function meshCount(g) { let n = 0; g.traverse(o => { if (o.isMesh) n++; }); return n; }
  assert.ok(meshCount(HE.buildFurniture(T, 'he-snow-anchor')) >= 17, 'snow anchor frame is border bars, not an occluding slab');
  assert.ok(meshCount(HE.buildFurniture(T, 'he-reef-anchor')) >= 23, 'reef anchor carcass is back panel + frame bars, not an occluding body');
  ['snow', 'reef'].forEach(id => {
    const a = HE.AESTHETICS.find(x => x.id === id);
    let glass = null;
    HE.buildFurniture(T, HE.archKindOf(id, 'anchor')).traverse(o => { if (o.isMesh && o.material && o.material.transparent) glass = o.material; });
    assert.ok(glass && glass.emissive.getHex() === a.pal.glow, id + ' glass emissive is the set light colour');
  });
});

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
