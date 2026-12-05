// node --test tools/tests/world-edge-realms.test.cjs — outer-realm visibility regression (2026-11-30):
// edge kits load path, far exemption, visibility lift, cloud-puff accents, graded dock walkway.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const src = fs.readFileSync(path.join(__dirname, '../../public/world-edge-realms.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../../public/SHADDAI-WORLD-3D.html'), 'utf8');

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('  ok ', name); }

t('module exposes build + 5 REALMS', () => {
  global.window = global;
  delete require.cache[require.resolve('../../public/world-edge-realms.js')];
  require('../../public/world-edge-realms.js');
  assert.strictEqual(typeof global.WorldEdgeRealms.build, 'function');
  assert.strictEqual(global.WorldEdgeRealms.REALMS.length, 5);
});

t('far exemption still present (heads + 8.6 km ring samples, 48000 cap)', () => {
  assert.ok(/function farRequired/.test(src));
  assert.ok(/8600 \* U/.test(src));
  assert.ok(/Math\.min\(req, 48000\)/.test(src));
});

t('visibility lift wired (sky + arctic profiles, noCull landmarks)', () => {
  assert.ok(/dress\(s, 'sky'\)/.test(src));
  assert.ok(/dress\(s, 'arctic'\)/.test(src));
  assert.ok(/liftVertexColors/.test(src));
  assert.ok(/userData\.noCull = true/.test(src));
});

t('cloud crest is full-circle with a lower east shelf', () => {
  assert.ok(/cloud-puff-accents/.test(src));
  const plan = global.WorldEdgeRealms.cloudPuffPlan();
  assert.strictEqual(plan.length, 72);
  const east = plan.filter(p => p.eastShelf);
  const rest = plan.filter(p => !p.eastShelf);
  assert.ok(east.length >= 6, 'east shelf present');
  const top = p => Math.max(...p.lobes.map(l => p.cyM + l.oyM + l.syM));
  assert.ok(Math.max(...east.map(top)) < 145, 'east shelf stays below the skyline');
  assert.ok(Math.min(...rest.map(top)) > 150, 'non-east crest clears the rim sightline band');
  assert.ok(plan.every(p => p.lobes.length >= 3), 'clusters overlap as a crest, not isolated ticks');
});

t('distance beacons sit on shipped skyline and dock endpoints', () => {
  assert.ok(/function skylinePoints/.test(src));
  assert.ok(/em_edge_skycity/.test(src));
  assert.ok(/em_edge_harbor/.test(src));
  assert.ok(/landmark-skyline-glow/.test(src));
  assert.ok(/landmark-beacons/.test(src));
  assert.ok(/landmark-beacon-beams/.test(src));
  assert.ok(/distanceBeacons/.test(src));
  assert.ok(/distanceMats/.test(src), 'distance accents fade out on approach');
});

t('cloud-city close details seat on real emissive bands', () => {
  assert.ok(/function materialPoints/.test(src));
  assert.ok(/function cloudCityDetails/.test(src));
  assert.ok(/cloud-city-interior-glow/.test(src));
  assert.ok(/cloudCityDetails/.test(src));
  assert.ok(/addBand\('skycity', 'em_edge_skycity'/.test(src));
  assert.ok(/addBand\('harbor', 'em_edge_harbor'/.test(src));
});

t('graded dock walkway ribbon present', () => {
  assert.ok(/arctic-graded-walkway/.test(src));
});

t('cache-bust bumped for the visibility change', () => {
  assert.ok(html.includes('world-edge-realms.js?v=20261130e'));
});

t('distance accents + cloud-city glow are night-aware on the sky clock', () => {
  assert.ok(/WorldDayClock\.night/.test(src));
  assert.ok(/detailMat/.test(src));
  // finish loop 2: lamp-like accents ride the shared lampFactor curve; aurora crest stays on night
  assert.ok(/WorldDayClock\.lamp/.test(src), 'accents read the lamp curve');
  assert.ok(/0\.7 \+ 0\.3 \* lf/.test(src), 'distance accents on lamp factor');
  assert.ok(/0\.35 \+ 0\.5 \* lf/.test(src), 'window glow on lamp factor');
  assert.ok(/bridgeLampMat/.test(src) && /0\.3 \+ 0\.7 \* lf/.test(src), 'bridge lamp caps on lamp factor');
  assert.ok(/puffMat/.test(src) && /auroraMid/.test(src), 'cloud crest catches the realm aurora tint');
});

console.log(pass + ' passed, 0 failed');
