'use strict';
/**
 * tools/tests/world-elevators-agent.test.cjs — static invariants for the agent-city
 * elevators in public/world-elevators.js (owner ref 2026-11-28: glass capsule pods
 * on chrome shafts, warm interior, riders visible, clear boarding points).
 * Run: node tools/tests/world-elevators-agent.test.cjs   (exits non-zero on failure)
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-elevators.js'), 'utf8');
const bazaarSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-underground-bazaar.js'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

test('chrome rail material exists and rails use it', () => {
  assert.ok(/chromeRail:\s*new THREE\.MeshStandardMaterial/.test(src), 'chromeRail material missing');
  assert.ok(/CylinderGeometry\(0\.15, 0\.17, height, 12, 1\),\s*\n\s*MAT\.chromeRail/.test(src), 'rail tube not chrome');
});

test('rail shafts stand outside the glass capsule (radius 4.75, never 3.6)', () => {
  const radii = [...src.matchAll(/Math\.cos\(ang\) \* ([\d.]+)/g)].map(m => parseFloat(m[1]));
  assert.ok(radii.length >= 2, 'rail placements not found');
  for (const r of radii) assert.ok(r >= 4.6, 'rail radius ' + r + ' would pierce the R4.05 capsule');
});

test('capsule has chrome mullions and warm interior, glass stays see-through', () => {
  assert.ok(/mullion:\s*new THREE\.BoxGeometry/.test(src), 'mullion geometry missing');
  assert.ok(/for \(var mi = 0; mi < 6; mi\+\+\)/.test(src), 'six mullions not placed');
  assert.ok(/floorDisc:/.test(src) && /innerBand:/.test(src), 'warm floor/band missing');
  assert.ok(/opacity: 0\.16/.test(src), 'glass opacity changed — riders must stay visible');
});

test('multi-stop stagger: pods do not all start docked in sync', () => {
  assert.ok(/_podStagger/.test(src), 'stagger table missing');
  assert.ok(/startStop: _stag\.stop/.test(src), 'stagger not passed to building lifts');
  assert.ok(/curStop:\s*startStop/.test(src) && /segNorm:\s*startSeg/.test(src), 'stagger start state not applied');
});

test('boarding posts with floor signs at both floors, no beacon inside the cab', () => {
  assert.ok(/makeSign\(code \+ ' · GROUND'/.test(src), 'ground boarding sign missing');
  assert.ok(/makeSign\(code \+ ' · FLOOR 2'/.test(src), 'floor-2 boarding sign missing');
  assert.ok(/makeSign\('GRAND LIFT · GROUND'/.test(src), 'grand station sign missing');
  assert.ok(!/_lbea\.position\.set\(lx, gY \+ 3\.0, lz\)/.test(src), 'old centre beacon still inside the cab');
  assert.ok(/_postX = lx \+ Math\.cos\(toC\) \* 7\.4/.test(src), 'boarding post offset missing');
});

test('capsule cabin detail: rails, floor plate, ceiling light, doors, indicator', () => {
  for (const token of ['handrail:', 'floorPlate:', 'ceilingLight:', 'doorL:', 'doorR:', 'indicatorTick:', 'arrivalHalo:']) {
    assert.ok(src.includes(token), token + ' missing');
  }
  assert.ok(/_capsuleShell\(stopCount \|\| 2\)/.test(src), 'stop count not passed to capsule');
  assert.ok(/stops \? stops\.length : 2/.test(src), 'custom lift stop count missing');
});

test('doors, floor indicator, arrival light and landing call glow animate', () => {
  assert.ok(/p\.arrivalT = 1/.test(src), 'arrival pulse trigger missing');
  assert.ok(/p\.cabin\.doors\[0\]\.rotation\.y = -p\.doorOpen \* 0\.55/.test(src), 'left door animation missing');
  assert.ok(/p\.cabin\.ticks\[ti\]\.scale\.set\(1\.5, 1\.8, 1\)/.test(src), 'active floor tick missing');
  assert.ok(/p\.cabin\.arrivalMat\.emissiveIntensity/.test(src), 'arrival light animation missing');
  assert.ok(/callGlow:\s*new THREE\.TorusGeometry/.test(src) && /lift-call-glow/.test(src), 'landing call glow missing');
  assert.ok(/ACCENTS_ON/.test(src) && /accents=0/.test(src), 'accents switch missing');
});

test('bazaar car has cabin detail, moving doors, indicator and arrival pulse', () => {
  for (const token of ['carRail', 'carPlate', 'carCeil', 'carThreshold', 'carDoors', 'carTicks']) {
    assert.ok(bazaarSrc.includes(token), token + ' missing');
  }
  assert.ok(/door\.position\.z = \(di \? 1 : -1\)/.test(bazaarSrc), 'bazaar door motion missing');
  assert.ok(/beacon\.scale\.setScalar\(1\.35\)/.test(bazaarSrc), 'bazaar arrival pulse missing');
});

test('building lifts keep the 3-stop route lounge -> interior -> observatory', () => {
  assert.ok(/stops:\s*\[gY \+ 0\.08, interiorY, obsY\]/.test(src), '3-stop route changed');
  assert.ok(/_buildingLifts\[code\] = _ul/.test(src), 'building lift registry broken');
});

test('centre-top platform finish: fascia + hull + hub under the Nexus deck (2026-12-03)', () => {
  for (const token of ['nexus-deck-fascia', 'nexus-deck-hull', 'nexus-deck-hub', 'nexus-deck-hub-ring']) {
    assert.ok(src.includes(token), token + ' missing — deck still reads as a paper-thin disc');
  }
});

test('centre-top parapet: segmented glass/rails with bridge gaps, cap rail, instanced posts', () => {
  assert.ok(!/CylinderGeometry\(PLAZA_FLOOR_R - 1\.4, PLAZA_FLOOR_R - 1\.4, 3\.2, 96, 1, true\)/.test(src),
    'continuous glass cylinder still crosses every bridge');
  for (const token of ['nexus-parapet-glass', 'nexus-parapet-midrail', 'nexus-parapet-caprail', 'nexus-parapet-posts']) {
    assert.ok(src.includes(token), token + ' missing');
  }
  assert.ok(/_bridgeAz\.push\(az\)/.test(src), 'landing azimuths not collected for parapet gaps');
  assert.ok(/_bridgeAz = \[-Math\.PI \/ 2\]/.test(src), 'temple bridge azimuth missing from gap list');
  assert.ok(/thetaStart/.test(src) || /Math\.PI \/ 2 - segB/.test(src), 'glass segment theta math missing');
  assert.ok(/new THREE\.InstancedMesh/.test(src), 'parapet posts not instanced');
});

test('centre-top connections: landing rails seated, arch feet, threshold collars', () => {
  // Rail box is 1.8 tall centred at 0.9 → bottom at 0.0 = bridge floor top (floor centre -1.1 + 2.2/2). Seated.
  assert.ok(/rail\.position\.set\(cA \* midR - sA \* off, 0\.9,/.test(src), 'bridge rail bottom no longer seated on the bridge floor top (0.0)');
  assert.ok(src.includes('nexus-landing-arch-foot'), 'landing arch still floats with no feet');
  assert.ok(src.includes('nexus-landing-collar'), 'landing-to-deck threshold collar missing');
  assert.ok(src.includes('nexus-temple-collar'), 'temple bridge threshold collar missing');
});

test('temple bridge walkability: continuous ramp corridor, corridors checked before deck patches (2026-12-03)', () => {
  // The golden temple bridge climbs TEMPLE_LIFT over its span; stepped deckList
  // patches (first-match, Δy≈2.67) sank feet up to ~3.0 below the visual ramp.
  assert.ok(/addWorldBridge\(0, -_brStart, PLAZA_Y, 0, -_brEnd, PLAZA_Y \+ TEMPLE_LIFT/.test(src),
    'temple bridge not registered as a continuous ramp corridor');
  const deckFn = src.slice(src.indexOf('function _checkDeck()'), src.indexOf('function _checkDeck()') + 1600);
  assert.ok(deckFn.indexOf('WORLD_BRIDGE_GROUNDY') !== -1 && deckFn.indexOf('WORLD_BRIDGE_GROUNDY') < deckFn.indexOf('deckList.length'),
    'bridge corridors must be checked before deckList patches or the deck patch flattens the ramp start');
  assert.ok(/if \(!_templeCorridor\) deckList\.push/.test(src),
    'stepped ramp patches must remain only as the no-collision fallback');
});

test('platform correction: struts removed, bridges to rooftop entrances, sleek edge (2026-12-04)', () => {
  for (const gone of ['nexus-support-strut', 'nexus-support-brace', 'nexus-support-foot', 'nexus-support-collar', '_supportBeam']) {
    assert.ok(!src.includes(gone), gone + ' still present — platform must never be strut-connected to the buildings');
  }
  for (const token of ['nexus-deck-rib', 'nexus-deck-under-ring', 'nexus-deck-edge-light',
    'nexus-roof-bridge-deck', 'nexus-roof-bridge-underglow', 'nexus-roof-bridge-light', 'nexus-roof-bridge-threshold',
    'nexus-rooftop-entrance-post', 'nexus-rooftop-entrance-lintel', 'nexus-rooftop-entrance-door']) {
    assert.ok(src.includes(token), token + ' missing — bridge/rooftop-entrance finish incomplete');
  }
  assert.ok(/addWorldBridge\(cA \* inR, sA \* inR, PLAZA_Y, cA \* brOut, sA \* brOut, PLAZA_Y, 6\)/.test(src),
    'roof bridge corridor must stay registered at the widened deck width');
});

test('observatory + temple walkway correction: connected walkways, banner out of the path (2026-12-04)', () => {
  for (const token of ['sky-observatory-walkway', 'sky-observatory-walkway-edge', 'sky-observatory-walkway-seam', 'sky-observatory-walkway-threshold',
    'sky-observatory-portico', 'sky-observatory-dome-band', 'temple-dome-rib', 'temple-dome-window',
    'temple-walkway', 'temple-walkway-edge', 'temple-walkway-threshold', 'obs-island-glass-dome', 'obs-island-telescope', 'obs-island-entrance-door', 'obs-island-entrance-steps']) {
    assert.ok(src.includes(token), token + ' missing — observatory/walkway correction incomplete');
  }
  assert.ok(!/_tBanner\.position\.set\(0, 10\.5, _colR \+ 1\.2\)/.test(src),
    'temple banner still hangs in the middle of the walkway');
  assert.ok(!src.includes('temple-banner-side') && !src.includes('_tShield'), 'banner + shield-lock must be removed from the observatory (2026-12-04)');
});

test('observatory walk-up redo: bridge-width walkway + seated stair flights to the door floor (2026-12-04)', () => {
  for (const token of ['obs-island-walkway-star-ring', 'obs-island-entrance-step-nosing', 'obs-island-entrance-cheek']) {
    assert.ok(src.includes(token), token + ' missing — walk-up still reads ugly');
  }
  assert.ok(/BoxGeometry\(16, 0\.25, 17\)/.test(src), 'island walkway must match the 16-wide bridge');
  assert.ok(/addWorldBridge\(0, -TEMPLE_DIST \+ 64, PLAZA_Y \+ TEMPLE_LIFT,\s*0, -TEMPLE_DIST \+ 42, PLAZA_Y \+ TEMPLE_LIFT \+ 5\.7, 7\)/.test(src),
    'walk-up climb corridor must carry feet from the apron to the door floor');
  assert.ok(!src.includes("BoxGeometry(9, 0.5, 3)"), 'the single floating entrance tread must not return');
});

test('sky platform built paving: stone rings, seams, edge cap, observatory terrace (2026-12-04 round 4)', () => {
  for (const token of ['nexus-deck-paving', 'nexus-deck-paving-seam', 'nexus-deck-edge-cap', 'sky-observatory-terrace', 'sky-observatory-terrace-light']) {
    assert.ok(src.includes(token), token + ' missing — sky platform still reads as a dark inlaid deck');
  }
  assert.ok(!src.includes('nexus-support-strut'), 'paving must not reintroduce struts to the buildings');
});

test('sky observatory finish: annular pavilion around the chute oculus, ribbed dome, real telescope mount (2026-12-04)', () => {
  for (const token of ['sky-observatory-step', 'sky-observatory-mullion', 'sky-observatory-dome-rib', 'sky-observatory-shutter',
    'sky-observatory-fork', 'sky-observatory-finder', 'sky-observatory-counterweight', 'sky-observatory-rail', 'sky-observatory-oculus']) {
    assert.ok(src.includes(token), token + ' missing — observatory still reads basic/janky');
  }
});

console.log(`world-elevators-agent: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
