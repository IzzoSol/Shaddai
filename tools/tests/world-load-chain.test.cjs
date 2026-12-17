'use strict';
/* world-load-chain.test.cjs — LOAD TIME lane (2026-12-06): the map-v4 startup chain must not let the
 * non-critical canon build block the ENTER-critical grid-fabric/city-v3 steps, terrain+water scripts
 * download in parallel, and the local static server mirrors production cache headers.
 * Measured before (2026-12-06T07:18Z, boot-smoke-local): critical 4/6 at 240 s timeout, canon in
 * progress, city-v3 not started. Run: node tools/tests/world-load-chain.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const ROOT = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(ROOT, 'public', 'world-main.js'), 'utf8');
const serve = fs.readFileSync(path.join(ROOT, 'tools', 'serve.cjs'), 'utf8');

t('terrain and water scripts load in parallel', () => {
  assert.ok(/Promise\.all\(\[_loadScript\('\/world-terrain-v4\.js[^']*', 'high'\), _loadScript\('\/world-water\.js[^']*', 'high'\)\]\)/.test(main), 'terrain+water Promise.all present');
});

t('canon no longer blocks the chain (not an awaited _ldStep)', () => {
  assert.ok(!main.includes("_ldStep('canon'"), 'canon is not wrapped in the sequential _ldStep chain');
  assert.ok(main.includes("_ldBegin('canon')"), 'canon step still begins for progress/gate accounting');
  assert.ok(main.includes("_ldEnd('canon')"), 'canon step still ends on settle (?canoncrit=1 keeps gating)');
});

t('canon settles on the terrain-failed path too', () => {
  assert.ok(/if\(!api\)\{ _ldBegin\('canon'\); _ldEnd\('canon'\); return api; \}/.test(main), 'null-api canon settles immediately');
});

t('grid-fabric and city-v3 remain chained critical steps after canon starts', () => {
  const ci = main.indexOf("_ldBegin('canon')"), gi = main.indexOf("_ldStep('grid-fabric'"), vi = main.indexOf("_ldStep('city-v3'");
  assert.ok(ci > 0 && gi > ci && vi > gi, 'canon starts before grid-fabric and city-v3 steps');
  assert.ok(/critical: MAP_V4 \? \( \/\[\?&\]canoncrit=1\//.test(main), 'canon stays out of the default ENTER critical set');
});

t('local server mirrors production cache headers', () => {
  assert.ok(serve.includes("max-age=31536000, immutable"), 'hashed boot bundles immutable');
  assert.ok(serve.includes('max-age=604800'), 'assets cached 7d');
  assert.ok(serve.includes('max-age=3600'), 'code/data cached 1h');
  assert.ok(serve.includes("'Cache-Control': 'no-cache'"), 'world HTML still no-cache');
});

console.log('world-load-chain: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
