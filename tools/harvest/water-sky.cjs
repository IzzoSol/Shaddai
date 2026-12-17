'use strict';
/** tools/harvest/water-sky.cjs — CLI over public/harvest/harvest-water-sky.js.
 * Usage: node tools/harvest/water-sky.cjs [hour] [x] [z] [t]
 * Emits the sky palette + sun state for the hour and a buoyancy sample for a
 * hull at (x,z,t), after proving the wave-height bound over 200 samples.
 * Exit 1 if any invariant breaks. */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const ws = require(path.join(ROOT, 'public/harvest/harvest-water-sky.js'));
const hour = Number(process.argv[2] || 12), x = Number(process.argv[3] || 1), z = Number(process.argv[4] || 2), t = Number(process.argv[5] || 0.5);
const bound = ws.DEFAULT_WAVES.reduce((s, w) => s + w.amplitudeM, 0);
let boundOk = true, maxAbs = 0;
for (let i = 0; i < 200; i++) {
  const h = Math.abs(ws.waveHeight(i * 0.7, i * 1.3, i * 0.11));
  maxAbs = Math.max(maxAbs, h); if (h > bound + 1e-9) boundOk = false;
}
const n = ws.waveNormal(x, z, t);
const normalOk = Math.abs(Math.hypot(...n) - 1) < 1e-9 && n[1] > 0;
const palette = ws.skyPalette(hour), sun = ws.sunPosition(hour), buoy = ws.buoyancy(x, z, t);
const ok = boundOk && normalOk && Number.isFinite(buoy.height);
console.log(JSON.stringify({ tool: 'water-sky', hour, palette, sun, buoyancy: buoy,
  waveBound: bound, maxAbsHeight: maxAbs, boundOk, normalOk, ok }, null, 2));
process.exit(ok ? 0 : 1);
