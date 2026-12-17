'use strict';
/* world-water-close.test.cjs — Loop 2 close-range water read guards.
 * The water stays two blended passes per body with the same three baked textures;
 * close detail comes from re-sampling the existing slope fields at a smaller tile. */
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8');
let pass = 0;
function t(name, fn) { fn(); pass++; console.log('  ok  ' + name); }

t('near-field wave-normal detail reuses the existing slope texture', () => {
  assert.ok(src.includes('near-field wave-normal detail'), 'near-field term present');
  assert.ok(src.includes('w_detail(uDetailB, w_rot(lag, -0.41) / 2.3'), 'smaller-tile slope sample present');
  assert.ok(src.includes('float nearK = 1.0 - smoothstep(0.06, 0.5, footprint)'), 'detail fades with footprint');
});

t('waterline foam bead and shallow depth tint are strengthened', () => {
  assert.ok(src.includes('smoothstep(3.0, 0.0, depthM)'), 'surf band widened');
  assert.ok(src.includes('0.8 * smoothstep(0.12, 0.0, depthM)'), 'waterline bead strengthened');
  assert.ok(src.includes('float shallowK = smoothstep(4.2, 0.15, depthM)'), 'depth-tint gradient widened');
  assert.ok(src.includes('vec3(0.14, 0.22, 0.18)'), 'shallow scatter lifted');
});

t('foam balance: surf band falls off faster with depth, bead stays at the waterline', () => {
  assert.ok(src.includes('float shoreK = pow(smoothstep(3.0, 0.0, depthM), 1.7)'), 'depth-powered shore falloff present');
  assert.ok(src.includes('shoreK * (0.2 + 0.8 * surf * surf)'), 'surf band rides the falloff');
  assert.ok(src.includes('smoothstep(0.75, 0.05, depthM) * smoothstep(0.75, 0.05, depthM)'), 'lace foam squared depth falloff');
});

t('caustics: warped Voronoi web, exponential attenuation, sun-azimuth dispersion, underwater web', () => {
  assert.ok(src.includes('w_voroEdge'), 'Voronoi-edge web present');
  assert.ok(src.includes('exp(-max(depthM, 0.0) * 0.34)'), 'exponential depth attenuation present');
  assert.ok(src.includes('0.014 * min(depthM, 4.0)'), 'sun-azimuth dispersion present');
  assert.ok(src.includes('foamLace'), 'foam-lace bleed present');
  assert.ok(src.includes('skyT += vec3(1.0, 0.99, 0.92) * causticRGB'), 'underwater Snell-window web present');
  assert.ok(!src.includes('smoothstep(3.4, 0.12, depthM)'), 'hard depth cutoff gone');
  assert.ok(!src.includes('vec2(0.035, 0.02)'), 'fixed-axis dispersion gone');
});

t('sun coupling: caustics follow the live sun light and dim at night', () => {
  assert.ok(src.includes('opts.sun.isDirectionalLight'), 'water follows the world DirectionalLight');
  assert.ok(src.includes('setSunDir(_sunP.sub(_sunQ))'), 'sun direction tracks the light each frame (finite-guarded since 2026-12-04)');
  assert.ok(src.includes('causticAtten * smoothstep(0.0, 0.25, L.y)'), 'caustic web gated by sun elevation');
  assert.ok(src.includes('setTimeOfDay: function'), 'time-of-day colour feed present for the sky sync');
  assert.ok(src.includes('sun: [0.10, 0.13, 0.20]'), 'night sun colour stays moonlit-dim, caustics cannot stay day-bright');
});

t('draw and texture budget unchanged (two passes, three baked textures)', () => {
  assert.ok(src.includes('return [0, 1].map(function (pass)'), 'two-pass material pair unchanged');
  const dataTextures = (src.match(/new THREE\.DataTexture/g) || []).length;
  assert.strictEqual(dataTextures, 3, 'DataTexture sites: repTex + depth bake + dummy depth');
  const repTexCalls = (src.match(/repTex\(new Uint8Array/g) || []).length;
  assert.strictEqual(repTexCalls, 3, 'detail A + detail B + foam textures only');
});

console.log(pass + ' passed, 0 failed');
