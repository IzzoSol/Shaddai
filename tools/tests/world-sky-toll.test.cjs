// node --test tools/tests/world-sky-toll.test.cjs — Sky City guardian toll gate (Izzo 2026-12-16).
// Price UNSET: free-pass labelled until window.__SHADDAI_CONFIG.skyCityTollSparks is set;
// toll set + no/declined payment hook = fail-closed. No Sparks minted/touched by realm code.
const fs = require('fs'); const path = require('path'); const assert = require('assert');
global.window = global;
delete require.cache[require.resolve('../../public/world-edge-realms.js')];
require('../../public/world-edge-realms.js');
const E = global.WorldEdgeRealms;
const src = fs.readFileSync(path.join(__dirname, '../../public/world-edge-realms.js'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '../../public/world-main.js'), 'utf8');
let pass = 0; function t(n, f) { f(); pass++; console.log('  ok ', n); }

t('unset toll = labelled free pass, knob named', () => {
  const c = E.skyTollConfig({}); assert.strictEqual(c.mode, 'free-pass'); assert.strictEqual(c.sparks, null);
  assert.strictEqual(c.knob, 'window.__SHADDAI_CONFIG.skyCityTollSparks');
  const d = E.skyTollDecision(c, null); assert.strictEqual(d.allow, true); assert.strictEqual(d.freePass, true);
  assert.ok(/free pass/.test(d.msg) && /No toll is set/.test(d.msg));
});
t('null/empty toll = free pass (not a zero price)', () => {
  assert.strictEqual(E.skyTollConfig({ __SHADDAI_CONFIG: { skyCityTollSparks: null } }).mode, 'free-pass');
  assert.strictEqual(E.skyTollConfig({ __SHADDAI_CONFIG: { skyCityTollSparks: '' } }).mode, 'free-pass');
});
t('set toll + paid hook = allow, amount echoed from config only', () => {
  const c = E.skyTollConfig({ __SHADDAI_CONFIG: { skyCityTollSparks: 2.5 } });
  assert.deepStrictEqual([c.mode, c.sparks], ['toll', 2.5]);
  const d = E.skyTollDecision(c, true); assert.strictEqual(d.allow, true); assert.ok(/2\.5 Sparks/.test(d.msg));
});
t('set toll + missing/declined hook = fail-closed', () => {
  const c = E.skyTollConfig({ __SHADDAI_CONFIG: { skyCityTollSparks: 1 } });
  for (const r of [null, false, undefined, 'yes']) assert.strictEqual(E.skyTollDecision(c, r).allow, false);
});
t('invalid toll config = fail-closed (0, negative, NaN, string)', () => {
  for (const v of [0, -1, NaN, '5', {}]) {
    const c = E.skyTollConfig({ __SHADDAI_CONFIG: { skyCityTollSparks: v } });
    assert.strictEqual(c.mode, 'invalid', String(v)); assert.strictEqual(E.skyTollDecision(c, true).allow, false);
  }
});
t('bridge surface: arch apex, ends, off-deck null', () => {
  const seg = { x0: 0, y0: 10, z0: 0, x1: 100, y1: 30, z1: 0, halfW: 5, arch: 4 };
  assert.strictEqual(E.bridgeSurfaceY(seg, 0, 0), 10);
  assert.strictEqual(E.bridgeSurfaceY(seg, 100, 0), 30);
  assert.ok(Math.abs(E.bridgeSurfaceY(seg, 50, 0) - 24) < 1e-9);
  assert.strictEqual(E.bridgeSurfaceY(seg, 50, 6), null);
  assert.strictEqual(E.bridgeSurfaceY(seg, 101, 0), null);
  assert.strictEqual(E.bridgeSurfaceY(null, 0, 0), null);
});
t('guardian + lift + walkable bridges wired in build', () => {
  for (const n of ['sky-city-guardian', 'sky-city-lift-foot', 'sky-city-lift-top', 'skyGateBuild', 'addRideExtra', '__SHADDAI_SKY_TOLL_HOOK__', '__skyCityPass'])
    assert.ok(src.includes(n), 'missing ' + n);
  assert.ok(!/ShdSparks|\.spend\(|sparksAdd|addSparks/.test(src), 'realm code must not mint/touch Sparks balances');
});
t('rim clamp exemption is pass-gated and sector-bounded in world-main', () => {
  assert.ok(/__skyCityPass && playerPos\.x > 0 && Math\.hypot\(playerPos\.x, playerPos\.z\) < 7400 \* V4_U/.test(main));
});
console.log(pass + ' passed');
