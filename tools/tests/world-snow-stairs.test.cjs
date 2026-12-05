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
  for (let i = 1; i < pl.steps.length; i++) assert.ok(pl.steps[i].h >= pl.steps[i - 1].h - 1e-9);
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
console.log('world-snow-stairs: ' + pass + ' passed');
