/* world-building-accents: accent plans for the 11 designed district types stay inside
 * perf caps, keep the door corridor clear, and carry every accent family. */
const assert = require('assert');
const A = require('../../public/world-building-accents.js');

const SIZES = {
  'sc-tower-spire': { x: 17, z: 17, y: 48 }, 'sc-tower-setback': { x: 20, z: 20, y: 40 },
  'sc-tower-slab': { x: 22, z: 16, y: 34 }, 'sc-civic-tower': { x: 16.6, z: 16.9, y: 48.4 },
  'sc-office': { x: 20.9, z: 20.6, y: 14.9 }, 'sc-office-mid': { x: 20.6, z: 16.6, y: 18 },
  'sc-storefront-s': { x: 17, z: 14.2, y: 8.9 }, 'sc-storefront-l': { x: 24.6, z: 17.1, y: 11.6 },
  'sc-market': { x: 29, z: 21, y: 7.2 }, 'sc-techlab': { x: 24.3, z: 17.2, y: 13.6 },
  'sc-garden': { x: 24, z: 20, y: 3 }
};
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  ok   ' + name); }

ok('all 11 district types produce accent plans inside the perf cap', () => {
  for (const [key, size] of Object.entries(SIZES)) {
    const p = A.plan(size, key);
    assert.ok(p.boxes.length >= 30, key + ' boxes=' + p.boxes.length);
    // cap: one merged geometry per type, instanced — the round spire needs segmented
    // rings (18/band) to hug its taper, so its box count is higher by design
    assert.ok(p.boxes.length <= 200, key + ' over box cap: ' + p.boxes.length);
    assert.strictEqual(p.stats.tris, p.boxes.length * 12);
    assert.ok(p.stats.tris <= 2400, key + ' tris=' + p.stats.tris);
  }
});
ok('every plan carries gold + emerald accent lines and a roof accent', () => {
  for (const [key, size] of Object.entries(SIZES)) {
    const p = A.plan(size, key), hexes = new Set(p.boxes.map(b => b.hex));
    assert.ok(hexes.has(A.COLORS.GOLD) || hexes.has(A.COLORS.GOLD_BRIGHT), key + ' gold missing');
    assert.ok(hexes.has(A.COLORS.EMERALD), key + ' emerald missing');
    assert.ok(p.boxes.some(b => /roof|finial|antenna|planter/.test(b.tag)), key + ' roof accent missing');
  }
});
ok('enterable types carry canopy + signage; towers carry window glow', () => {
  for (const key of ['sc-storefront-s', 'sc-storefront-l', 'sc-office', 'sc-office-mid', 'sc-techlab', 'sc-civic-tower']) {
    const tags = A.plan(SIZES[key], key).stats.tags;
    assert.ok(tags.canopy >= 1 && tags['sign-plate'] >= 1, key + ' canopy/sign missing');
  }
  for (const key of ['sc-tower-spire', 'sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower']) {
    assert.ok(A.plan(SIZES[key], key).stats.tags['window-glow'] >= 12, key + ' window glow thin');
  }
});
ok('door corridor stays clear below canopy height', () => {
  for (const [key, size] of Object.entries(SIZES)) {
    if (key === 'sc-garden' || key === 'sc-market') continue; // open types, no door leaf
    const p = A.plan(size, key), doorHalf = size.x * 0.13, doorTop = Math.min(3.0, size.y - 0.4);
    for (const b of p.boxes) {
      const inCorridor = Math.abs(b.c[0]) < doorHalf && b.c[2] > size.z / 2 - 0.05 && b.c[1] - b.s[1] / 2 < doorTop;
      assert.ok(!inCorridor, key + ' accent blocks door: ' + JSON.stringify(b));
    }
  }
});
ok('accent boxes stay within the building envelope (canopy/sign overhang excepted)', () => {
  for (const [key, size] of Object.entries(SIZES)) {
    const p = A.plan(size, key), t = Math.min(size.x, size.z) * 0.014;
    for (const b of p.boxes) {
      // rotation-aware half extents (segmented ring boxes are tangent-rotated)
      const cy = Math.abs(Math.cos(b.ry || 0)), sy2 = Math.abs(Math.sin(b.ry || 0));
      const exx = cy * b.s[0] / 2 + sy2 * b.s[2] / 2, ezz = sy2 * b.s[0] / 2 + cy * b.s[2] / 2;
      assert.ok(Math.abs(b.c[0]) + exx <= size.x / 2 + t * 3, key + ' x overflow ' + b.tag);
      assert.ok(b.c[2] - ezz >= -size.z / 2 - t * 3, key + ' back overflow ' + b.tag);
      assert.ok(b.c[2] + ezz <= size.z / 2 + size.z * 0.14, key + ' front overflow ' + b.tag);
      assert.ok(b.c[1] - b.s[1] / 2 >= -0.01 && b.c[1] + b.s[1] / 2 <= size.y * 1.1, key + ' y overflow ' + b.tag);
    }
  }
});
ok('spire profile tapers monotonically; slab stays rectangular', () => {
  let prev = 2;
  for (let f = 0; f <= 1.001; f += 0.1) { const p = A.profileAt('sc-tower-spire', f); assert.ok(p <= prev + 1e-9); prev = p; }
  assert.strictEqual(A.profileAt('sc-tower-slab', 0.5), 1);
});
ok('measured profile hugs the real cross-section instead of the analytic taper', () => {
  const size = SIZES['sc-tower-spire'];
  const narrow = [{ f: 0, hx: 8.5, hz: 8.5 }, { f: 0.5, hx: 3.4, hz: 3.4 }, { f: 1, hx: 1.2, hz: 1.2 }];
  const p = A.plan(size, 'sc-tower-spire', narrow);
  const mid = p.boxes.filter(b => b.tag === 'facade-band' && Math.abs(b.c[1] - size.y * 0.48) < 1);
  assert.ok(mid.length >= 11, 'segmented ring expected, got ' + mid.length);   // 11 segments since detail pass 2 (freed boxes fund window sills)
  for (const b of mid) {
    const r = Math.hypot(b.c[0], b.c[2]);
    assert.ok(r <= 3.4 + 0.35 && r >= 3.4 - 0.35, 'band segment off measured surface r=' + r.toFixed(2) + ': ' + JSON.stringify(b));
  }
  const prof = A.measureProfile(size, [{ geo: { attributes: { position: { count: 3, getX: i => [8, 3, 1][i], getY: i => [0, 24, 48][i], getZ: i => [8, 3, 1][i] } } } }]);
  assert.ok(prof && prof[5].hx === 3, 'measureProfile reads baked vertices');
});
ok('fire: braziers + flames on fitting types, techlab stays electric, flames carry both flicker phases', () => {
  for (const key of ['sc-tower-spire', 'sc-civic-tower', 'sc-office', 'sc-storefront-s', 'sc-market']) {
    const p = A.plan(SIZES[key], key);
    assert.ok(p.stats.tags['brazier'] >= 2, key + ' braziers=' + p.stats.tags['brazier']);
    assert.ok(p.stats.tags['flame'] >= 6, key + ' flames=' + p.stats.tags['flame']);
    assert.ok(p.stats.tags['glow-pool'] >= 2, key + ' glow pools=' + p.stats.tags['glow-pool']);
    const phases = new Set(p.boxes.filter(b => b.fire != null).map(b => b.fire));
    assert.ok(phases.has(0) && phases.has(1), key + ' fire phases=' + [...phases]);
    assert.strictEqual(p.stats.fireBoxes, p.boxes.filter(b => b.fire != null).length);
  }
  const lab = A.plan(SIZES['sc-techlab'], 'sc-techlab');
  assert.ok(!lab.stats.tags['flame'] && !lab.stats.tags['brazier'], 'techlab must stay electric (no open flame)');
  const garden = A.plan(SIZES['sc-garden'], 'sc-garden');
  assert.strictEqual(garden.stats.tags['flame'], 4, 'garden lantern flames=4');
});
ok('unknown keys produce an empty plan, never a throw', () => {
  assert.deepStrictEqual(A.plan({ x: 10, z: 10, y: 5 }, 'sc-nope').boxes, []);
  assert.strictEqual(A.buildPart(null, { x: 10, z: 10, y: 5 }, 'sc-office'), null);
});
ok('windows wrap the real faces: front + back + sides on towers/offices/storefronts/techlab', () => {
  for (const key of ['sc-tower-spire', 'sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower', 'sc-office', 'sc-office-mid', 'sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    const p = A.plan(SIZES[key], key);
    const w = p.boxes.filter(b => b.tag === 'window-glow');
    const back = w.filter(b => b.c[2] < -1).length;
    const side = w.filter(b => Math.abs(b.c[0]) > Math.abs(b.c[2])).length;
    assert.ok(w.length >= 6, key + ' windows=' + w.length);
    assert.ok(back >= 2, key + ' back windows=' + back);
    assert.ok(side >= 2, key + ' side windows=' + side);
    assert.strictEqual(p.stats.windows, w.length, key + ' stats.windows');
  }
});
ok('window glow follows the day clock: muted day < dusk < night, bounded', () => {
  const day = A.windowGlowFor({ night: 0, golden: 0 });
  const dusk = A.windowGlowFor({ night: 0.2, golden: 1 });
  const night = A.windowGlowFor({ night: 1, golden: 0 });
  assert.ok(day.scalar < dusk.scalar && dusk.scalar < night.scalar, JSON.stringify([day, dusk, night]));
  assert.ok(day.glow === 0 && night.glow <= 1 && night.scalar <= 2.0);
  assert.strictEqual(A.windowGlowFor(null).glow, 0);
  assert.strictEqual(A.windowGlowFor({ isNight: true }).glow, 0.85);
  // Loop 6: trim rides the shared lamp curve (dress parity 1 + glow*0.9); day untouched
  assert.strictEqual(day.trimScalar, 1, 'day trim unlifted');
  assert.ok(Math.abs(night.trimScalar - 1.765) < 1e-9, 'night trimScalar 1.765: ' + night.trimScalar);
  assert.ok(day.trimScalar < dusk.trimScalar && dusk.trimScalar < night.trimScalar, 'trim lift monotonic');
});
ok('detail pass 2: framed windows + finished doors on towers/offices/storefronts/techlab', () => {
  for (const key of ['sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower']) {
    const tags = A.plan(SIZES[key], key).stats.tags;
    assert.ok(tags['window-jamb'] >= 40 && tags['window-sill'] >= 16, key + ' jambs/sills thin ' + JSON.stringify(tags));
    assert.ok(tags['door-transom'] === 1 && tags['door-handle'] === 2, key + ' door finish thin');
  }
  const spire = A.plan(SIZES['sc-tower-spire'], 'sc-tower-spire').stats.tags;
  assert.ok(spire['window-sill'] >= 12 && spire['door-transom'] === 1, 'spire sills/transom ' + JSON.stringify(spire));
  for (const key of ['sc-office', 'sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    const tags = A.plan(SIZES[key], key).stats.tags;
    assert.ok(tags['window-sill'] >= 6 && tags['door-transom'] === 1, key + ' sills/transom ' + JSON.stringify(tags));
  }
  for (const key of ['sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    assert.ok(A.plan(SIZES[key], key).stats.tags['window-jamb'] >= 12, key + ' jambs thin');
  }
});
ok('detail pass 2: no facade rib crosses a window pane (rect towers, front face)', () => {
  for (const key of ['sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower']) {
    const p = A.plan(SIZES[key], key);
    const wins = p.boxes.filter(b => b.tag === 'window-glow' && b.c[2] > 0);
    const ribs = p.boxes.filter(b => b.tag === 'facade-rib');
    for (const r of ribs) for (const w of wins) {
      const xOverlap = Math.abs(r.c[0] - w.c[0]) < (r.s[0] + w.s[0]) / 2;
      const yOverlap = Math.abs(r.c[1] - w.c[1]) < (r.s[1] + w.s[1]) / 2;
      assert.ok(!(xOverlap && yOverlap), key + ' rib crosses window rib=' + JSON.stringify(r) + ' win=' + JSON.stringify(w));
    }
  }
});
ok('inside pass: window/door frames run deep through the facade plane (finished reveals from inside)', () => {
  for (const key of ['sc-tower-setback', 'sc-office', 'sc-storefront-s', 'sc-techlab']) {
    const size = SIZES[key], p = A.plan(size, key), hz = size.z / 2;
    const frontJambs = p.boxes.filter(b => b.tag === 'window-jamb' && b.c[2] > 0);
    if (frontJambs.length) assert.ok(frontJambs.every(b => b.c[2] - b.s[2] / 2 < hz), key + ' front jambs must reveal inward');
    const doorJambs = p.boxes.filter(b => b.tag === 'door-frame' && b.s[1] > 2);
    assert.ok(doorJambs.length >= 2 && doorJambs.every(b => b.c[2] - b.s[2] / 2 < hz), key + ' door jambs must reveal inward');
    const sills = p.boxes.filter(b => b.tag === 'window-sill' && b.c[2] > 0);
    assert.ok(sills.length >= 2 && sills.every(b => b.c[2] - b.s[2] / 2 < hz), key + ' sills must reveal inward');
  }
});
ok('Loop 2: divided-light mullions + sill inlays, spire back sills, office all-face mullions, caps held', () => {
  for (const key of ['sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    const tags = A.plan(SIZES[key], key).stats.tags;
    assert.ok(tags['window-mullion'] >= 6 && tags['window-sill-inlay'] >= 6, key + ' mullions/inlays thin ' + JSON.stringify(tags));
  }
  const spire = A.plan(SIZES['sc-tower-spire'], 'sc-tower-spire');
  assert.ok(spire.boxes.filter(b => b.tag === 'window-sill' && b.c[2] < -1).length >= 12, 'spire back sills');
  assert.ok(spire.boxes.length <= 200, 'spire over cap: ' + spire.boxes.length);
  const office = A.plan(SIZES['sc-office'], 'sc-office');
  assert.ok(office.stats.tags['facade-mullion'] >= 14, 'office mullions=' + office.stats.tags['facade-mullion']);
  assert.ok(office.stats.tags['window-sill-inlay'] >= 10 && office.stats.tags['window-mullion'] >= 8, 'office inlays/dividers thin');
  for (const key of ['sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower']) {
    const p = A.plan(SIZES[key], key);
    assert.ok(p.boxes.length <= 200, key + ' over cap: ' + p.boxes.length);
    assert.ok(p.boxes.filter(b => b.tag === 'window-jamb' && b.hex === A.COLORS.GOLD_BRIGHT).length >= 16, key + ' layered bright jambs missing');
    assert.ok(p.boxes.filter(b => b.tag === 'window-jamb').every(b => Math.max(b.s[0], b.s[2]) >= 0.4), key + ' jamb depth regressed');
  }
});
ok('E1/E2 exterior r2: spire back/side frames + tower ground finish survive the cap', () => {
  const spire = A.plan(SIZES['sc-tower-spire'], 'sc-tower-spire');
  assert.ok(spire.boxes.filter(b => b.tag === 'window-frame' && b.c[2] < -1).length >= 12, 'spire back frames');
  assert.ok(spire.boxes.filter(b => b.tag === 'window-frame' && Math.abs(b.c[0]) > Math.abs(b.c[2])).length >= 8, 'spire side frames');
  assert.ok(spire.boxes.filter(b => b.tag === 'window-sill' && Math.abs(b.c[0]) > Math.abs(b.c[2])).length >= 8, 'spire side sills');
  for (const key of ['sc-tower-spire', 'sc-tower-setback', 'sc-tower-slab', 'sc-civic-tower']) {
    const p = A.plan(SIZES[key], key);
    assert.ok(p.boxes.length <= 200, key + ' over cap: ' + p.boxes.length);
    assert.strictEqual(p.stats.tags['base-plinth'], 3, key + ' plinth back + sides (2026-12-05: front pair became panelled base panels)');
    assert.strictEqual(p.stats.tags['wall-panel'], 2, key + ' front base panels flank the door');
    assert.ok(p.boxes.filter(b => b.tag === 'wall-panel').every(b => b.c[2] > 0 && Math.abs(b.c[0]) > SIZES[key].x * 0.2), key + ' base panels on front flanks');
    assert.strictEqual(p.stats.tags['corner-quoin'], 4, key + ' quoins');
    assert.strictEqual(p.stats.tags['corner-quoin-cap'], 4, key + ' quoin caps');
  }
});
ok('E3 exterior r2: low-rise door pulls at hand height, corridor clear', () => {
  for (const key of ['sc-office', 'sc-office-mid', 'sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    const p = A.plan(SIZES[key], key);
    assert.strictEqual(p.stats.tags['door-handle'], 2, key + ' pulls');
    const handles = p.boxes.filter(b => b.tag === 'door-handle');
    assert.ok(handles.every(b => Math.abs(b.c[1] - 1.05) < 0.01), key + ' pulls at hand height');
  }
});
ok('E4 exterior r2: three shared material slots, metals are true conductors, one extra draw', () => {
  assert.strictEqual(A.MATERIAL_SLOTS.metal.metalness, 1, 'metal slot metalness 1');
  assert.strictEqual(A.MATERIAL_SLOTS.matte.metalness, 0, 'matte slot dielectric');
  assert.strictEqual(A.slotFor(A.COLORS.GOLD), 'metal'); assert.strictEqual(A.slotFor(A.COLORS.GOLD_BRIGHT), 'metal');
  assert.strictEqual(A.slotFor(A.COLORS.EMERALD), 'matte'); assert.strictEqual(A.slotFor(A.COLORS.DARK), 'matte');
  const T = require('./_three.cjs');
  const a = A.buildPart(T, SIZES['sc-office'], 'sc-office');
  const b = A.buildPart(T, SIZES['sc-storefront-s'], 'sc-storefront-s');
  assert.ok(a && a.trim && a.trim.geo && a.trim.mat, 'office trim part (the one extra merged draw)');
  assert.strictEqual(a.mat.metalness, 1); assert.strictEqual(a.trim.mat.metalness, 0);
  assert.strictEqual(a.mat, b.mat, 'metal material shared across types, no per-building clones');
  assert.strictEqual(a.trim.mat, b.trim.mat, 'matte material shared across types');
});
ok('E5 exterior r2: storefront/office mullions + reveals, deterministic per-pane glow', () => {
  for (const key of ['sc-storefront-s', 'sc-storefront-l', 'sc-techlab']) {
    const tags = A.plan(SIZES[key], key).stats.tags;
    assert.ok(tags['window-reveal'] >= 6, key + ' reveals ' + JSON.stringify(tags));
    assert.ok(tags['window-mullion'] >= 12, key + ' mullions (centre bar + rail per pane)');
  }
  const office = A.plan(SIZES['sc-office'], 'sc-office');
  assert.ok(office.stats.tags['window-reveal'] >= 10 && office.stats.tags['window-mullion'] >= 24, 'office ribbon mullions/reveals');
  const shades1 = A.plan(SIZES['sc-tower-spire'], 'sc-tower-spire').boxes.filter(b => b.tag === 'window-glow').map(b => b.shade);
  const shades2 = A.plan(SIZES['sc-tower-spire'], 'sc-tower-spire').boxes.filter(b => b.tag === 'window-glow').map(b => b.shade);
  assert.deepStrictEqual(shades1, shades2, 'pane shades deterministic');
  assert.ok(new Set(shades1.map(s => s.toFixed(3))).size >= 4, 'pane shades vary');
  // Loop 6: two-band patterning — dim band 0.32-0.55, lit band 0.95-1.40, both populated
  assert.ok(shades1.every(s => s >= 0.32 && s <= 1.4), 'pane shades bounded: ' + JSON.stringify(shades1));
  assert.ok(shades1.some(s => s < 0.6) && shades1.some(s => s > 1.2), 'dim + lit bands both present');
  assert.ok(!shades1.some(s => s > 0.55 && s < 0.95), 'value gap between bands (pattern separation)');
});
ok('Loop 7: pane hex matches interiors-v3 window-glow family per enterable type', () => {
  // Interiors-v3 windowGlowFor families: techlab cyan, office neutral, civic
  // gold, trade warm. Towers carry no interior recipe and keep GLASS.
  const want = { 'sc-techlab': 0x9ffcff, 'sc-office': 0xdfeaff, 'sc-office-mid': 0xdfeaff, 'sc-civic-tower': 0xffe2a8, 'sc-storefront-s': 0xffc37a, 'sc-storefront-l': 0xffc37a, 'sc-tower-spire': A.COLORS.GLASS };
  for (const [key, hex] of Object.entries(want)) {
    const panes = A.plan(SIZES[key], key).boxes.filter(b => b.tag === 'window-glow');
    assert.ok(panes.length >= 1, key + ' panes present');
    assert.ok(panes.every(b => b.hex === hex), key + ' pane family hex=' + panes[0].hex.toString(16) + ' want ' + hex.toString(16));
  }
  assert.strictEqual(A.plan(SIZES['sc-storefront-l'], 'sc-storefront-l').stats.boxes, 187, 'storefront-l boxes (2026-12-05 detail pass: kick panels + base course)');
  assert.strictEqual(A.plan(SIZES['sc-office'], 'sc-office').stats.boxes, 199, 'office boxes (2026-12-05 detail pass: lower wall panels)');
});
ok('building-detail pass: lower walls panelled and base courses segmented on every type', () => {
  for (const key of Object.keys(SIZES)) {
    const p = A.plan(SIZES[key], key);
    assert.ok(p.boxes.length <= 200, key + ' within box cap: ' + p.boxes.length);
    const panels = p.boxes.filter(b => b.tag === 'wall-panel' || b.tag === 'kick-panel');
    assert.ok(panels.length >= 2, key + ' lower wall panels present: ' + panels.length);
    assert.ok(panels.every(b => b.c[1] - b.s[1] / 2 >= -0.01), key + ' panels seated above ground');
  }
  for (const key of ['sc-storefront-s', 'sc-storefront-l', 'sc-market', 'sc-techlab', 'sc-garden']) {
    const bc = A.plan(SIZES[key], key).boxes.filter(b => b.tag === 'base-course');
    assert.strictEqual(bc.length, 12, key + ' segmented base course count');
  }
  const off = A.plan(SIZES['sc-office'], 'sc-office').boxes.filter(b => b.tag === 'wall-panel');
  assert.ok(off.every(b => Math.abs(b.c[0]) > SIZES['sc-office'].x * 0.18 || b.c[2] < 0), 'office front panels flank the door corridor');
});
console.log('\nworld-building-accents: ' + passed + ' passed, 0 failed');
