// node tools/tests/world-agent-wings.test.cjs — agent wings + civic court layout math
const assert = require('assert');
const W = require('../../public/world-agent-wings.js');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

function layout(R) {
  const vtx = (deg) => { const a = deg * Math.PI / 180; return [Math.round(Math.sin(a) * R), Math.round(Math.cos(a) * R)]; };
  return { sacred: { radius: R }, sectors: [
    { code: 'SHADDAI', pos: [0, 0], color: 0xffcf4a }, { code: 'NEXUS', pos: vtx(-30), color: 1 },
    { code: 'QUILL', pos: vtx(30), color: 2 }, { code: 'ORACLE', pos: vtx(90), color: 3 },
    { code: 'TURTLE', pos: vtx(150), color: 4 }, { code: 'PIKADON', pos: vtx(-156), color: 5 },
    { code: 'ZEROX', pos: vtx(-90), color: 6 } ] };
}

t('six wings, one per non-centre agent, TurtleTunez on TURTLE', () => {
  const p = W.wingPlan(layout(260));
  assert.strictEqual(p.wings.length, 6);
  assert.strictEqual(p.wings.find(w => w.code === 'TURTLE').kind, 'turtletunez-studio');
  assert.strictEqual(p.wings.find(w => w.code === 'QUILL').kind, 'quill-campus');
});

t('wing anchors sit outside the agent hexagon on the court ring', () => {
  const p = W.wingPlan(layout(260));
  p.wings.forEach(w => assert.ok(Math.abs(Math.hypot(w.anchor[0], w.anchor[1]) - p.ringR) < 2, w.code));
  assert.ok(p.ringR > 260 && p.outR > p.ringR);
});

t('spokes run from near centre outward past the ring', () => {
  const p = W.wingPlan(layout(260));
  p.wings.forEach(w => {
    assert.ok(Math.hypot(w.spoke[0][0], w.spoke[0][1]) < 260);
    assert.ok(Math.hypot(w.spoke[1][0], w.spoke[1][1]) > p.ringR);
  });
});

t('pond clears every building and wing anchor at R=260', () => {
  const L = layout(260), p = W.wingPlan(L), c = W.clearanceOk(p, L);
  assert.ok(c.pondClearance > 40, 'pond clearance ' + c.pondClearance);
  assert.ok(c.wingClearance > 60, 'wing clearance ' + c.wingClearance);
});

t('plan rescales if Israel expands R to 330', () => {
  const p = W.wingPlan(layout(330));
  assert.strictEqual(p.R, 330);
  assert.ok(p.ringR > 330);
  const c = W.clearanceOk(p, layout(330));
  assert.ok(c.pondClearance > 40 && c.wingClearance > 60);
});
t('inner-city entrance: south gateway + boulevard tie civic ring to the core apron (2026-12-04)', () => {
  const p = W.wingPlan(layout(340));
  assert.ok(p.entrance, 'entrance plan missing');
  assert.strictEqual(p.entrance.x, 0);
  assert.strictEqual(p.entrance.gatewayZ, Math.round(170 * 7 / 1.8), 'gateway must sit on the 170 m core apron');
  assert.ok(p.entrance.boulevard[0][1] <= p.ringR && p.entrance.boulevard[1][1] >= p.entrance.gatewayZ,
    'boulevard must overlap both the civic ring and the gateway');
  const L = layout(340);
  L.sectors.filter(s => s.code !== 'SHADDAI').forEach(s => {
    assert.ok(Math.hypot(p.entrance.x - s.pos[0], p.entrance.gatewayZ - s.pos[1]) > 300, 'gateway too close to ' + s.code);
  });
});

t('grand gateway finish: arch, light strips, finials, pylon banners (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['inner-city-gateway-arch', 'inner-city-gateway-light-strip', 'inner-city-gateway-finial', 'inner-city-gateway-wing', 'entranceGrand']) {
    assert.ok(src.includes(token), token + ' missing — gateway still reads basic');
  }
  assert.ok(!/box\(s \* 8, gy \+ 28/.test(src), 'gateway banners must mount on the pylons, not over the boulevard');
});

t('continuous band ground: wedge planes, hedges, lamps, boulevard stalls (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['wedgeGround', 'band-wedge-ground', 'band-hedge', 'band-lamp', 'boulevard-market-stall', 'wing-ground-wedge']) {
    assert.ok(src.includes(token), token + ' missing — continuous band incomplete');
  }
  const entrance = src.slice(src.indexOf('buildEntrance'), src.indexOf('pondMesh'));
  assert.ok(entrance.includes('boulevard-market-stall'), 'market stalls must line the entrance boulevard');
});

t('no pad/disc/dot nodes outside the centre (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  assert.ok(!src.includes('function pad('), 'square pad helper must stay removed');
  assert.ok(!/\bpad\(/.test(src), 'no pad calls may remain outside the centre');
  assert.ok(!src.includes('groundDisc'), 'olive ground discs must stay removed');
  assert.ok(!src.includes('inner-band-fill'), 'rejected terrace-node fill must stay removed');
  assert.ok(!src.includes('stats.midNodes'), 'mid-band node language must stay removed');
  const plazaCalls = (src.match(/\bplaza\(/g) || []).length;
  assert.strictEqual(plazaCalls, 0, 'no plaza disc helper may remain (the duplicate centre disc read as a stray white centre), got ' + plazaCalls);
  const canopyCalls = (src.match(/sliceCanopy\(/g) || []).length;
  assert.strictEqual(canopyCalls, 3, 'slice canopies only at the pond + connector tree rows (definition + 2 calls); wedge trees are instanced, got ' + canopyCalls);
  const bedCalls = (src.match(/gardenBed\(/g) || []).length;
  assert.strictEqual(bedCalls, 2, 'garden beds only at the pond (definition + call), got ' + bedCalls);
  const stallCount = (src.match(/boulevard-market-stall'/g) || []).length;
  assert.strictEqual(stallCount, 1, 'stalls exist only as the boulevard stall builder, got ' + stallCount);
});

t('clean intersections: hedges break at road crossings, nothing sits on crossings (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['hedgeGap', 'hedgeRadial', 'roadCuts']) {
    assert.ok(src.includes(token), token + ' missing — hedges would cross intersections');
  }
  assert.ok(src.includes('hedgeGap(segA0, r)') && src.includes('hedgeGap(segA1, r)'), 'hedge rings must skip any segment touching a crossing');
});

t('city look: canal ring, ring stalls, wedge trees, spoke arches (2026-12-04)', () => {
  const p = W.wingPlan(layout(340));
  // Widest building reach is the library portico at R+145: the canal inner
  // bank must clear it, and the court ring road must run outside the water.
  assert.ok(p.canal && p.canal.rIn >= 340 + 145, 'canal inner bank must clear the widest building footprint, rIn=' + (p.canal && p.canal.rIn));
  assert.ok(p.canal.rOut > p.canal.rIn && p.ringR > p.canal.rOut, 'court ring road must run outside the canal');
  assert.ok(p.ringR >= 340 + 145, 'court ring must clear the buildings, ringR=' + p.ringR);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['centre-canal-water', 'centre-canal-bridge', 'centre-court-apron', 'ring-market-stall', 'spoke-gateway-arch', 'spoke-gateway-lantern', 'stats.wedgeTrees', 'wedge-tree-canopy-']) {
    assert.ok(src.includes(token), token + ' missing — city look incomplete');
  }
});

t('city correction round 2: wedge planting + court-apron dressing (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['stats.wedgePlanting', 'wedge-planting-shrub-', 'wedge-planting-flower-', 'stats.apronProps', 'court-apron-planter', 'court-apron-bench', 'court-apron-crate']) {
    assert.ok(src.includes(token), token + ' missing — round 2 dressing incomplete');
  }
  // Apron dressing stays inside the canal at the wedge mid-angle, never on
  // a spoke path or crossing.
  assert.ok(src.includes('var midA = (a0 + a1) / 2, apronR = C.rIn - 34;'), 'apron dressing must sit inside the canal at the wedge mid-angle');
});

t('city correction round 3: apron market cluster + taller denser planting (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['stats.apronStalls', 'stats.apronLanterns', 'apron-market-stall', 'apron-market-stall-roof', 'apron-market-stall-lantern', 'apron-lantern-pole', 'apron-lantern']) {
    assert.ok(src.includes(token), token + ' missing — round 3 apron cluster incomplete');
  }
  // Stalls stay at the wedge mid-angle inside the canal, clear of spokes.
  assert.ok(src.includes('[-0.06, 0.06].forEach(function (so, si2)'), 'apron stalls must sit at the wedge mid-angle');
  assert.ok(src.includes('var sa2 = midA + so, sr2 = apronR - 18;'), 'apron stalls must stay inside the canal');
  // Planting density + height raised so day wedges read planted.
  assert.ok(src.includes('for (var pk = 0; pk < 9; pk++)'), 'planting density must stay raised');
  assert.ok(src.includes('1.4 + rnd() * 1.2'), 'planting scale must stay raised');
  assert.ok(src.includes('new THREE.SphereGeometry(4.4, 10, 7)'), 'shrub size must stay raised');
});

t('city correction round 4: wedge planting drifts finish the lawn base (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  for (const token of ['stats.wedgeDrifts', 'wedge-planting-drift-', 'driftSpots']) {
    assert.ok(src.includes(token), token + ' missing — round 4 lawn base still plain');
  }
  // Drifts are elongated tangential masses inside the wedges, never discs.
  assert.ok(src.includes('dd.rotation.set(0, Math.PI / 2 - da4, 0)'), 'drifts must lie tangentially inside the wedge');
  assert.ok(src.includes('[730, 960, 1210, 1460, 1760, 1960, 2090]'), 'drift radii must cover the outer wedges');
});

t('city correction round 5: wedge ground carries detail at widest zoom (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-agent-wings.js'), 'utf8');
  // Finer wedge grid with per-vertex tint so the lawn base is not flat green.
  assert.ok(src.includes('var rSteps = 6, aSteps = 20'), 'wedge grid must stay fine');
  assert.ok(src.includes("geo.setAttribute('color'"), 'wedge ground must carry vertex tints');
  assert.ok(src.includes('lawnMat.vertexColors = true'), 'lawn material must use the tints');
  assert.ok(src.includes('for (var dk = 0; dk < 7; dk++)'), 'drift density must stay raised');
});

t('facade decor stays on the wall: wallTop span, frontDir orientation (2026-12-04)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'public', 'world-buildings.js'), 'utf8');
  // Decoration must span the wall (wallTop), never the dome/spire topY — the
  // full-height span built the floating pink cage around the library rotunda.
  assert.ok(src.includes('const decorTop = (wallTop != null && wallTop > landingY) ? wallTop : topY;'), 'decorTop must clamp to wallTop');
  assert.ok(src.includes('addWindowsRecessed(x, z, palette, landingY, decorTop'), 'windows must span the wall only');
  assert.ok(src.includes('_pilasters    (x, z, landingY, decorTop'), 'pilasters must span the wall only');
  assert.ok(src.includes('_corniceCap   (x, z, decorTop'), 'cornice must terminate the wall, not float at the dome');
  for (const token of ['wallTop: mainTop', 'wallTop: cellaTop', 'wallTop: wallTop']) {
    assert.ok(src.includes(token), token + ' missing — a builder does not report its wall top');
  }
  // Facade pieces orient to the building facing, not world axes.
  assert.ok(src.includes('const baseAng = frontDir ? Math.atan2(frontDir.z, frontDir.x)'), 'facade orientation must follow frontDir');
  assert.ok(!src.includes('d.rotation.set(0, fa, 0)'), 'no facade piece may keep the old skewed rotation');
});

console.log(pass + ' passed');
