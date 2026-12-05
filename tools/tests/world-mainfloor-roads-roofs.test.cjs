// Main-floor roads + agent rooftops + Sky observatory (2026-11-28).
// Static guards: surfaced roads replace the lit path strips, every ring tower gets a
// rooftop crown on its own roof shoulder, the deck observatory exists, pads preserved.
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'public', f), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name); } }

const elev = read('world-elevators.js');
const bld = read('world-buildings.js');

ok('roads: slab + kerbs + joints + apron builders present',
  elev.includes("mainfloor-road-slab-") && elev.includes("mainfloor-road-kerb-") &&
  elev.includes("mainfloor-road-joint-") && elev.includes("mainfloor-door-apron-"));
ok('roads: old lit path strips retired', !elev.includes('mainfloor-path-'));
ok('roads: run from centre ring r=38 to the door', elev.includes('var r0 = 38, r1 = dist - half - 2'));
ok('observatory: dome, slot, telescope, lights on the deck',
  elev.includes('sky-observatory-dome') && elev.includes('sky-observatory-slot') &&
  elev.includes('sky-observatory-telescope') && elev.includes('sky-observatory-light'));
ok('observatory: takeoff pads preserved', elev.includes('sky-takeoff-pad-'));
ok('temple rooftop: trim rings + finial', elev.includes('temple-roof-trim') && elev.includes('temple-roof-finial'));

const crownCalls = (bld.match(/_roofCrown\(x, z, (mainTop|cellaTop|keepTop|parY|atticTop)/g) || []).length;
ok('rooftops: crown helper defined', bld.includes('function _roofCrown('));
ok('rooftops: crowns on all six ring towers', crownCalls === 6, 'calls=' + crownCalls);
ok('rooftops: crowns seated on builder shoulders',
  bld.includes('_roofCrown(x, z, mainTop, R, pal, code, true)') &&
  bld.includes('_roofCrown(x, z, cellaTop, faceR, pal, code, false)') &&
  bld.includes('_roofCrown(x, z, keepTop, kW, pal, code, false)') &&
  bld.includes('_roofCrown(x, z, parY, Wh, pal, code, false)') &&
  bld.includes('_roofCrown(x, z, atticTop, Wh, pal, code, false)'));
ok('rooftops: parapet + trim + identity band + corner lights',
  bld.includes('rooftop-parapet-') && bld.includes('rooftop-trim-') &&
  bld.includes('rooftop-identity-band-') && bld.includes('rooftop-corner-light-'));

console.log(`world-mainfloor-roads-roofs: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
