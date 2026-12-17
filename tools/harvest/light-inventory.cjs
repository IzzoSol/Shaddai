'use strict';
/** tools/harvest/light-inventory.cjs — CLI over public/world-material-lighting.js
 * (motivated-light inventory + portrait rig; the lighting uniques from the
 * parallel harvest lane, wired in lane 07R3).
 * Usage: node tools/harvest/light-inventory.cjs [lights.json]
 * Default: labelled sample — the portrait rig's 4 lights as inventory entries
 * plus 2 scene lights (lantern, lit window), every light naming its visible
 * emitter. Validates the portrait rig shape too. Exit 1 on any fault.
 * Texture-size/promote/material recipes in the same module duplicate family
 * 07 (harvest-materials) and are deliberately not re-surfaced here. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'world-material-lighting.js'), 'utf8'), sandbox, { filename: 'world-material-lighting.js' });
const ML = sandbox.window.WorldMaterialLighting;
if (!ML || typeof ML.lightInventory !== 'function' || typeof ML.portraitRig !== 'function') {
  console.log(JSON.stringify({ tool: 'light-inventory', ok: false, failed: 1, error: 'WorldMaterialLighting API missing' }, null, 2));
  process.exit(1);
}
const rig = ML.portraitRig();
function rigEntry(id, part) {
  return { id, emitterId: 'portrait-' + id, range: 12, intensity: part.intensity, color: part.color, pos: part.pos };
}
let lights, source;
if (process.argv[2]) {
  try { lights = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); }
  catch (e) { console.log(JSON.stringify({ tool: 'light-inventory', ok: false, failed: 1, error: String(e && e.message) }, null, 2)); process.exit(1); }
  if (!Array.isArray(lights)) { console.log(JSON.stringify({ tool: 'light-inventory', ok: false, failed: 1, error: 'lights JSON must be an array' }, null, 2)); process.exit(1); }
  source = 'file:' + process.argv[2];
} else {
  lights = [
    rigEntry('key', rig.key), rigEntry('fill', rig.fill), rigEntry('rimL', rig.rimL), rigEntry('rimR', rig.rimR),
    { id: 'plaza-lantern-01', emitterId: 'lantern-post-01', range: 9 },
    { id: 'hall-window-glow', emitterId: 'window-lit-07', range: 6 }
  ];
  source = 'labelled-sample (portrait rig + 2 scene lights)';
}
const inv = ML.lightInventory(lights);
const rigFaults = [];
for (const k of ['key', 'fill', 'rimL', 'rimR']) {
  const p = rig[k];
  if (!p || !(p.intensity > 0) || !Array.isArray(p.pos) || p.pos.length !== 3) rigFaults.push('rig-' + k + '-invalid');
}
if (rig.toneMapping !== 'ACESFilmic') rigFaults.push('rig-tonemapping-not-aces');
if (!(rig.exposure > 0 && rig.exposure <= 2)) rigFaults.push('rig-exposure-out-of-band');
if (rig.shadows !== 'soft') rigFaults.push('rig-shadows-not-soft');
const failed = inv.faults.length + rigFaults.length;
console.log(JSON.stringify({
  tool: 'light-inventory', source, count: inv.count, ok: failed === 0, failed,
  faults: inv.faults,
  portrait: { lights: 4, toneMapping: rig.toneMapping, exposure: rig.exposure, shadows: rig.shadows, faults: rigFaults, ok: rigFaults.length === 0 }
}, null, 2));
process.exit(failed ? 1 : 0);
