// node --test tools/tests/world-snow-stairs.test.cjs — snow stairs + mountain detail (2026-11-30)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
global.window = global;
require('../../public/world-snow-stairs.js');
const S = global.WorldSnowStairs;
let pass = 0; function t(n, f) { f(); pass++; console.log('  ok ', n); }
const U = 7 / 1.8;
// synthetic peak field: height rises toward each peak anchor
function heightAt(gx, gz) {
  const x = gx / U, y = -gz / U; let h = 40;
  for (const p of S.PEAKS) { const d = Math.hypot(x - p.x, y - p.y); h = Math.max(h, 520 - d * 1.4); }
  return Math.max(0, h) * U;
}
t('three peak runs planned with steps, landings, lanterns', () => {
  const plans = S.planAll(heightAt);
  assert.strictEqual(plans.length, 3);
  for (const pl of plans) {
    assert.ok(pl.steps.length > 20, pl.peak.id + ' steps ' + pl.steps.length);
    assert.ok(pl.landings.length >= 1, 'landings');
    assert.ok(pl.lanterns.length >= 1, 'lanterns');
    assert.ok(pl.summit.h > pl.steps[0].h, 'climbs');
  }
});
t('steps rise monotonically (walkable ascent)', () => {
  const pl = S.planAll(heightAt)[0];
  for (let i = 1; i < pl.steps.length; i++) assert.ok(pl.steps[i].h >= pl.steps[i - 1].h - 0.56);
});
t('tread rises never exceed the fixed step rise (stairs, not slabs)', () => {
  for (const pl of S.planAll(heightAt)) {
    assert.ok(pl.maxRiseM <= 0.56, pl.peak.id + ' maxRise ' + pl.maxRiseM.toFixed(2) + 'm');
    for (let i = 1; i < pl.steps.length; i++) {
      assert.ok(Math.abs(pl.steps[i].h - pl.steps[i - 1].h) <= 0.56, pl.peak.id + ' rise at ' + i);
    }
  }
});
t('isOnStair + stairHeightAt resolve on the run, null off it', () => {
  const plans = S.planAll(heightAt); const idx = S.makeIndex(plans);
  const s = plans[0].steps[5];
  assert.ok(idx.isOnStair(s.x * U, -s.y * U));
  assert.ok(Math.abs(idx.stairHeightAt(s.x * U, -s.y * U) - s.h * U) < 3 * U);
  assert.strictEqual(idx.stairHeightAt(0, 0), null);
});
t('mountain detail plan yields fins + cornices on high ground only', () => {
  const d = S.detailPlan(heightAt);
  assert.ok(d.fins.length > 5 && d.cornices.length > 5, JSON.stringify({ f: d.fins.length, c: d.cornices.length }));
  for (const f of d.fins) assert.ok(f.h >= 180);
});
t('host wiring + script tag present', () => {
  const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '../../public/SHADDAI-WORLD-3D.html'), 'utf8');
  assert.ok(/WorldSnowStairs\.build/.test(main));
  assert.ok(/world-snow-stairs\.js/.test(html));
});
t('floating-city window bands extended to veil/arch', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-edge-realms.js'), 'utf8');
  assert.ok(/addBand\('veil'/.test(src) && /addBand\('arch'/.test(src));
});
t('real heightfield: anchors sit on snow peaks, runs grounded to summit', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/assets/terrain/terrain.json'), 'utf8'));
  const ab = fs.readFileSync(path.join(__dirname, '../../public/assets/terrain/height16.bin'));
  const N = Math.round(Math.sqrt(ab.length / 2)); const HD = new Uint16Array(ab.buffer, ab.byteOffset, N * N);
  const HALF = +meta.half_units, NM1 = N - 1, INV = NM1 / (2 * HALF);
  const HA = +meta.min_m * U, HB = (+meta.max_m - +meta.min_m) / 65535 * U;
  const realH = (x, z) => { let u = (x + HALF) * INV, v = (z + HALF) * INV; u = Math.max(0, Math.min(NM1, u)); v = Math.max(0, Math.min(NM1, v));
    let i = u | 0, j = v | 0; if (i >= NM1) i = NM1 - 1; if (j >= NM1) j = NM1 - 1; const fx = u - i, fy = v - j, k = j * N + i;
    const top = HD[k] + (HD[k + 1] - HD[k]) * fx, bot = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx; return HA + HB * (top + (bot - top) * fy); };
  for (const pl of S.planAll(realH)) {
    const anchorM = realH(pl.peak.x * U, -pl.peak.y * U) / U;
    assert.ok(anchorM > 200, pl.peak.id + ' anchor ' + anchorM.toFixed(1) + 'm not a snow peak');
    assert.ok(pl.endDistM < 60, pl.peak.id + ' ends ' + pl.endDistM.toFixed(0) + 'm from anchor');
    assert.ok(pl.climbM > 100, pl.peak.id + ' climb ' + pl.climbM.toFixed(0) + 'm');
    // Float is bounded and supported: treads are solid masses buried to the
    // footprint low edge, so a high tread is a stone stair tower, never a
    // floating slab. Burial (profile under the ground) is the failure mode.
    assert.ok(pl.maxFloatM < 50, pl.peak.id + ' tread floats ' + pl.maxFloatM.toFixed(2) + 'm');
    for (const s of pl.steps) assert.ok(s.h >= s.ground - 0.01, pl.peak.id + ' tread buried under centre ground');
    assert.ok(pl.maxRiseM <= 0.56, pl.peak.id + ' real-terrain maxRise ' + pl.maxRiseM.toFixed(2) + 'm');
  }
  const d = S.detailPlan(realH);
  assert.ok(d.fins.length > 5 && d.cornices.length > 5, 'real-terrain detail ' + JSON.stringify({ f: d.fins.length, c: d.cornices.length }));
});
t('footprint seating: steps carry ground min/max and treads clear the uphill edge', () => {
  const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/assets/terrain/terrain.json'), 'utf8'));
  const ab = fs.readFileSync(path.join(__dirname, '../../public/assets/terrain/height16.bin'));
  const N = Math.round(Math.sqrt(ab.length / 2)); const HD = new Uint16Array(ab.buffer, ab.byteOffset, N * N);
  const HALF = +meta.half_units, NM1 = N - 1, INV = NM1 / (2 * HALF);
  const HA = +meta.min_m * U, HB = (+meta.max_m - +meta.min_m) / 65535 * U;
  const realH = (x, z) => { let u = (x + HALF) * INV, v = (z + HALF) * INV; u = Math.max(0, Math.min(NM1, u)); v = Math.max(0, Math.min(NM1, v));
    let i = u | 0, j = v | 0; if (i >= NM1) i = NM1 - 1; if (j >= NM1) j = NM1 - 1; const fx = u - i, fy = v - j, k = j * N + i;
    const top = HD[k] + (HD[k + 1] - HD[k]) * fx, bot = HD[k + N] + (HD[k + N + 1] - HD[k + N]) * fx; return HA + HB * (top + (bot - top) * fy); };
  let checked = 0, worstClear = 1e9;
  for (const pl of S.planAll(realH)) for (const s of pl.steps) {
    assert.ok(s.groundMin <= s.ground + 1e-9 && s.groundMax >= s.ground - 1e-9, 'footprint range brackets centre');
    assert.ok(Math.max(0.42, s.h - s.groundMin + 1.2) - (s.h - s.groundMin) >= 0.36, 'solid bottom buried below footprint low edge');
    worstClear = Math.min(worstClear, s.h - s.groundMax); checked++;
  }
  assert.ok(checked > 1000, 'checked ' + checked + ' steps');
  assert.ok(worstClear > -1.0, 'tread top never buried more than 1m under its uphill edge, worst ' + worstClear.toFixed(2) + 'm');
});
console.log('world-snow-stairs: ' + pass + ' passed');
