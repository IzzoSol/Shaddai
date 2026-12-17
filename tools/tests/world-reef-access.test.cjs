/* world-reef-access.test.cjs — above-ground reef support surfaces (2026-12-03):
 * harbour spans, water ramps, hub/station decks and reef home floors must support the player.
 * Run: node tools/tests/world-reef-access.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
const RA = require(path.join(__dirname, '../../public/world-reef-access.js'));
const RI = require(path.join(__dirname, '../../public/world-reef-interiors.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }
const U = 7 / 1.8;
const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6);

t('segment surface matches the reef span frame and rejects outside points', () => {
  const s = RA.segment(100, 200, Math.PI / 2, 40 * U, 4 * U, 12 * U);
  assert.ok(s, 'segment descriptor');
  assert.ok(near(RA.surfaceAt([s], 100, 200), 12 * U), 'centre supported');
  assert.ok(near(RA.surfaceAt([s], 100, 200 + 19 * U), 12 * U), 'near end supported');
  assert.strictEqual(RA.surfaceAt([s], 100, 200 + 21 * U), null, 'past end unsupported');
  assert.strictEqual(RA.surfaceAt([s], 103 * U, 200), null, 'outside width unsupported');
});

t('ramp surface interpolates water-to-deck height along its length', () => {
  const r = RA.ramp(0, 0, 0, 20 * U, 4 * U, 2 * U, 6 * U);
  assert.ok(near(RA.surfaceAt([r], -10 * U, 0), 2 * U), 'low end');
  assert.ok(near(RA.surfaceAt([r], 0, 0), 4 * U), 'midpoint');
  assert.ok(near(RA.surfaceAt([r], 10 * U, 0), 6 * U), 'deck end');
  assert.strictEqual(RA.surfaceAt([r], 0, 3 * U), null, 'outside ramp width');
});

t('disc and rotated OBB floors support only their footprints', () => {
  const d = RA.disc(0, 0, 11.5 * U, 5 * U);
  assert.ok(near(RA.surfaceAt([d], 11 * U, 0), 5 * U), 'inside disc');
  assert.strictEqual(RA.surfaceAt([d], 12 * U, 0), null, 'outside disc');
  const o = RA.obb(0, 0, 1.6 * U, 2.075 * U, Math.PI / 2, 4.15 * U);
  assert.ok(near(RA.surfaceAt([o], 0, 1.5 * U), 4.15 * U), 'rotated shop floor inside');
  assert.strictEqual(RA.surfaceAt([o], 3 * U, 0), null, 'rotated shop floor outside');
});

t('surfaceAt takes the highest matching surface and fails closed on bad input', () => {
  const list = [RA.segment(0, 0, 0, 20 * U, 4 * U, 4 * U), RA.disc(0, 0, 11.5 * U, 4.75 * U), null, { kind: 'nope' }];
  assert.ok(near(RA.surfaceAt(list, 0, 0), 4.75 * U), 'floor wins over walkway at overlap');
  assert.strictEqual(RA.surfaceAt(list, NaN, 0), null, 'NaN x unsupported');
  assert.strictEqual(RA.surfaceAt(null, 0, 0), null, 'missing list unsupported');
  assert.strictEqual(RA.segment(NaN, 0, 0, 1, 1, 1), null, 'bad segment rejected');
  assert.strictEqual(RA.ramp(0, 0, 0, -1, 4, 0, 1), null, 'bad ramp rejected');
});

t('floor constants match the reef interiors shell measurements', () => {
  assert.strictEqual(RA.FLOORS.home.R, RI.WALLS.home.R);
  assert.strictEqual(RA.FLOORS.dome.R, RI.WALLS.dome.R);
  assert.strictEqual(RA.FLOORS.home.floorTop, RI.TYPES.home.floorTop);
  assert.strictEqual(RA.FLOORS.dome.floorTop, RI.TYPES.dome.floorTop);
  assert.strictEqual(RA.FLOORS.shop.hx, RI.WALLS.shop.hx);
  assert.strictEqual(RA.FLOORS.shop.front, RI.WALLS.shop.front);
  assert.strictEqual(RA.FLOORS.shop.back, RI.WALLS.shop.back);
  assert.strictEqual(RA.FLOORS.shop.floorTop, RI.TYPES.shop.floorTop);
});

t('door corridors bridge walkway to raised floors within walkable slope/step limits', () => {
  ['home', 'dome'].forEach((type) => {
    const c = RA.doorCorridor(type, U, 4 * U);
    assert.ok(c, type + ' corridor');
    assert.ok(c.slopeDeg < 42, type + ' slope ' + c.slopeDeg);
    assert.ok(c.rise / (c.len / U) * 0.25 < 0.45, type + ' rise per 0.25 m substep within stepUp');
    assert.ok(near(c.y1 - c.y0, RA.FLOORS[type].floorTop * U), type + ' corridor ends at floor top');
    assert.strictEqual(c.outerR, 13, type + ' corridor starts at front-walkway centreline');
    assert.ok(c.innerR < RA.FLOORS[type].R, type + ' corridor overlaps the floor disc');
  });
});

t('layout counts cover both reef cities above-ground access surfaces', () => {
  assert.deepStrictEqual(RA.layoutCounts(), { spans: 44, ramps: 12, hubs: 2, stations: 8, floors: 24, corridors: 16, harbours: 4, total: 110 });
});

t('harbour constants match the measured house footprint and pier deck', () => {
  assert.strictEqual(RA.HARBOUR.houseSpan, 24);
  assert.strictEqual(RA.HARBOUR.pier.hx, 52.8);
  assert.strictEqual(RA.HARBOUR.pier.hz, 8);
  assert.strictEqual(RA.HARBOUR.pier.centreZ, -230.5);
  assert.strictEqual(RA.HARBOUR.pier.deckTop, 1.6);
  const pier = RA.obb(0, RA.HARBOUR.pier.centreZ * U, RA.HARBOUR.pier.hx * U, RA.HARBOUR.pier.hz * U, 0, RA.HARBOUR.pier.deckTop * U);
  assert.ok(near(RA.surfaceAt([pier], 40 * U, RA.HARBOUR.pier.centreZ * U), RA.HARBOUR.pier.deckTop * U), 'pier deck supported');
  assert.strictEqual(RA.surfaceAt([pier], 60 * U, RA.HARBOUR.pier.centreZ * U), null, 'past pier end unsupported');
});

t('host wires harbour spans, ramps, decks and floors into the terrain ride extra', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../public/SHADDAI-WORLD-3D.html'), 'utf8');
  const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  assert.ok(html.includes('/world-reef-access.js'), 'boot scripts load reef access module');
  assert.ok(main.includes('g.userData.ramp = true') && main.includes('g.userData.y0 = y0') && main.includes('g.userData.y1 = y1'), 'ramps carry endpoint heights');
  assert.ok(main.includes('harbour-span') && main.includes('ramp-'), 'reefWalk captures harbour spans and ramps');
  assert.ok(main.includes('WorldReefAccess') && main.includes('RA.surfaceAt'), 'reefWalk uses the access surface sampler');
  assert.ok(main.includes('RA.disc') && main.includes('RA.obb') && main.includes('RA.doorCorridor'), 'reefWalk registers decks, shop floors and door corridors');
  assert.ok(main.includes("'span-shop-'") && main.includes("'twin-span-shop-'"), 'shop spans connect both cities front walkways to the shop doors');
  assert.ok(main.includes('l.x * 36 * V4_U') && main.includes('- u.x * 13 * V4_U'), 'set ramps land on the front-walkway end, not over open water');
  assert.ok(main.includes("'ramp-harbour'") && main.includes("'twin-ramp-harbour'"), 'harbour gangways descend to the pier decks');
  assert.ok(main.includes('si === 0) return; // harbour station') && main.includes('si !== 0) toB(reefRamp'), 'harbour stations get no station ramp through the harbour house (gangway is their water access)');
  assert.ok(main.includes('RA.HARBOUR.houseSpan') && main.includes('RA.HARBOUR.pier'), 'reefWalk registers the harbour house crossing and pier deck');
  assert.ok(main.includes('window.__reefDeckSegs = surfaces.length'), 'deck segment count reports all support surfaces');
  const cap = main.match(/reefWalk\(\)\{ let n = 0; const iv = setInterval\(function\(\)\{ if\(\+\+n > (\d+)\)/);
  assert.ok(cap && Number(cap[1]) >= 3600, 'reefWalk keeps retrying through slow loads (30 s window lost the race on a 339 s boot, 2026-12-03)');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
