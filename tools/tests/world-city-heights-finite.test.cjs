'use strict';
/* world-city-heights-finite.test.cjs — WorldCityHeights fails closed on
 * non-finite / absurd inputs (2026-12-06 realm loop, terrain rotation).
 * Audit lead carried from the Navi news-date receipt: topAt(NaN) returned
 * undefined (NaN index into the Float32Array grid — every bounds check is
 * false for NaN), and a tampered plan with huge dims threw RangeError from
 * `new Float32Array(nx * nz)` inside prepare(), which the race-track
 * buildAsync path in world-main.js does not guard — a bad plan kills the
 * race start. Guards: topAt reads -Infinity for non-finite coords, prepare
 * sanitises U/cell (finite-positive else default), skips boxes with
 * non-finite / negative / overflowed dims, and caps the raster at 2^24 cells (64 MiB,
 * ~6.8x the real city at 2,472,646 cells / 9.4 MB) — over-cap builds return
 * an empty heights object instead of throwing. Valid paths bit-identical
 * (real-plan stats and b0 centre top pinned to the pre-fix values).
 * Run: node tools/tests/world-city-heights-finite.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
const H = require(path.join(__dirname, '..', '..', 'public', 'world-city-heights.js'));

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const U = 7 / 1.8;
const plan4 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'assets', 'world', 'grid-city-v4.json'), 'utf8'));
const real = H.build({ plan: plan4, U, cell: 2 });
const tower = { buildings: [{ x_m: 100, y_m: 200, rot_deg: 0, w_m: 20, d_m: 10, h_m: 50, tiers: [[20, 10, 0, 50, 0, 0, 0]] }] };

async function main() {
  await t('topAt(NaN, 0) reads open air, not undefined', () => {
    assert.strictEqual(real.topAt(NaN, 0), -Infinity);
  });
  await t('topAt(0, NaN) reads open air, not undefined', () => {
    assert.strictEqual(real.topAt(0, NaN), -Infinity);
  });
  await t('topAt with a non-numeric string coord reads open air', () => {
    assert.strictEqual(real.topAt('x', 0), -Infinity);
    assert.strictEqual(real.topAt(0, 'x'), -Infinity);
  });
  await t('topAt(Infinity) and outside the grid read open air', () => {
    assert.strictEqual(real.topAt(Infinity, 0), -Infinity);
    assert.strictEqual(real.topAt(0, -Infinity), -Infinity);
    assert.strictEqual(real.topAt(1e6, 1e6), -Infinity);
  });
  await t('valid real-plan stats bit-identical to the pre-fix build', () => {
    assert.strictEqual(real.stats.cells, 2472646);
    assert.strictEqual(real.stats.nx, 1583);
    assert.strictEqual(real.stats.nz, 1562);
    assert.strictEqual(real.stats.boxes, 1262);
    assert.strictEqual(real.stats.filledCells, 134152);
    assert.strictEqual(real.stats.capped, false);
  });
  await t('valid b0 centre top bit-identical to the pre-fix build', () => {
    assert.strictEqual(real.topAt(53.7 * U, -200.5 * U), 393.5555419921875);
  });
  await t('valid synthetic tower unchanged', () => {
    const h = H.build({ plan: tower, U, cell: 2 });
    assert.ok(Math.abs(h.topAt(100 * U, -200 * U) - 50 * U) < 1e-3);
    assert.strictEqual(h.topAt(114 * U, -200 * U), -Infinity);
    assert.strictEqual(h.stats.capped, false);
  });

  await t('buildings spread far beyond the raster cap fail closed, no throw', () => {
    const spread = { buildings: [
      { x_m: -50000, y_m: -50000, w_m: 10, d_m: 10, h_m: 10 },
      { x_m: 50000, y_m: 50000, w_m: 10, d_m: 10, h_m: 10 },
    ] };
    const bad = H.build({ plan: spread, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
    assert.strictEqual(bad.stats.capped, true);
  });
  await t('a 1e308-wide building is dropped, not rasterised as Infinity', () => {
    const bad = H.build({ plan: { buildings: [{ x_m: 0, y_m: 0, rot_deg: 0, w_m: 1e308, d_m: 10, h_m: 10 }] }, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
    assert.strictEqual(bad.stats.capped, false);
  });
  await t('NaN building coords fail closed, no throw', () => {
    const bad = H.build({ plan: { buildings: [{ x_m: NaN, y_m: 0, w_m: 10, d_m: 10, h_m: 10 }] }, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
  });
  await t('NaN tier dims fail closed, no throw', () => {
    const bad = H.build({ plan: { buildings: [{ x_m: 0, y_m: 0, rot_deg: 0, w_m: 10, d_m: 10, h_m: 10, tiers: [[NaN, 10, 0, 10, 0, 0, 0]] }] }, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
  });
  await t('Infinity building height fails closed, no throw', () => {
    const bad = H.build({ plan: { buildings: [{ x_m: 0, y_m: 0, w_m: 10, d_m: 10, h_m: Infinity }] }, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
  });
  await t('one bad building is skipped, the good one still stands', () => {
    const mixed = H.build({ plan: { buildings: [
      { x_m: NaN, y_m: 0, w_m: 10, d_m: 10, h_m: 10 },
      { x_m: 100, y_m: 200, rot_deg: 0, w_m: 20, d_m: 10, h_m: 50, tiers: [[20, 10, 0, 50, 0, 0, 0]] },
    ] }, U, cell: 2 });
    assert.ok(Math.abs(mixed.topAt(100 * U, -200 * U) - 50 * U) < 1e-3);
    assert.strictEqual(mixed.stats.boxes, 1);
    assert.strictEqual(mixed.stats.capped, false);
  });
  await t('Infinity footprint radius fails closed, no throw', () => {
    const bad = H.build({ plan: { buildings: [] }, footprints: [{ x: 0, z: 0, r: Infinity, h: 10 }], U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
  });
  await t('a skipped bad circle does not mark the previous rect footprint as a circle', () => {
    const h = H.build({ U, footprints: [
      { x: 1000, z: 0, w: 100, d: 100, rot: 0, h: 99 },
      { x: 0, z: 1000, r: Infinity, h: 55 },
    ] });
    // rect corner (1045, 45) is inside the 100x100 rect but outside the
    // r=50 circle it would be trimmed to if wrongly flagged
    assert.strictEqual(h.topAt(1045, 45), 99);
    assert.strictEqual(h.topAt(0, 1015), -Infinity);
  });
  await t('string footprint dims are refused, not coerced', () => {
    const bad = H.build({ plan: { buildings: [] }, footprints: [{ x: 0, z: 0, w: '40', d: 10, rot: 0, h: 99 }], U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.cells, 0);
  });
  await t('bad U / cell fall back to defaults and build the real city', () => {
    for (const opts of [{ U: 0 }, { U: -5 }, { U: Infinity }, { U: 'x' }, { cell: NaN }, { cell: 0 }, { cell: -1 }, { cell: 'x' }]) {
      const h = H.build({ plan: plan4, U: opts.U !== undefined ? opts.U : U, cell: opts.cell !== undefined ? opts.cell : 2 });
      assert.strictEqual(h.stats.cells, 2472646, JSON.stringify(opts));
      assert.strictEqual(h.topAt(53.7 * U, -200.5 * U), 393.5555419921875, JSON.stringify(opts));
    }
  });
  await t('buildAsync with a spread-beyond-cap plan resolves to an empty heights object', async () => {
    const spread = { buildings: [
      { x_m: -50000, y_m: -50000, w_m: 10, d_m: 10, h_m: 10 },
      { x_m: 50000, y_m: 50000, w_m: 10, d_m: 10, h_m: 10 },
    ] };
    const bad = await H.buildAsync({ plan: spread, U, cell: 2 });
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
    assert.strictEqual(bad.stats.capped, true);
  });
  await t('buildAsync with NaN coords resolves, topAt stays guarded', async () => {
    const bad = await H.buildAsync({ plan: { buildings: [{ x_m: NaN, y_m: 0, w_m: 10, d_m: 10, h_m: 10 }] }, U, cell: 2 });
    assert.strictEqual(bad.topAt(NaN, 0), -Infinity);
    assert.strictEqual(bad.topAt(0, 0), -Infinity);
  });

  console.log('\nworld-city-heights-finite: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('  FAIL harness: ' + (e && e.stack || e)); process.exit(1); });
