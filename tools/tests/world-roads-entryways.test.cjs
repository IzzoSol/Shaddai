// Roads + entryways cobblestone polish (2026-11-29).
// Guards: district roads carry procedural cobblestone UVs/texture, every plot gets an entry
// accent, every plan building gets an entry (apron/step/trim), main-floor roads carry the
// cobblestone slab + entry threshold/posts. Layout unchanged (surfaces/entries only).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const REPO = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(REPO, 'public', f), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('ok', name); } else { fail++; console.log('FAIL', name); } }

const layout = read('world-city-layout.js');
const builder = read('world-city-builder.js');
const elev = read('world-elevators.js');

ok('layout: cobblestone texture builder present', layout.includes('function cobbleTexture(') && layout.includes('CanvasTexture'));
ok('layout: pave UVs wired (roads/rings/spokes/entries)', (layout.match(/paveUV/g) || []).length >= 6);
ok('layout: plot entry accents + gold threshold', layout.includes('ENTRY ACCENT') && layout.includes('entries++'));
ok('layout: returns entries + cobblestone flags', layout.includes('entries: entries') && layout.includes('cobblestone: !!cobble'));
ok('layout: road pave mitered joins at same 0.30 lift', layout.includes('function miterCorner(') && layout.includes('emitTri(pave, paveUV, null, tr.pts[0], tr.pts[1], tr.pts[2], 0.30, tr.sub, 0)'));

ok('builder: entry apron/step/trim meshes present',
  builder.includes("city-entry-aprons") && builder.includes("city-entry-steps") && builder.includes("city-entry-trim"));
ok('builder: entries counted in stats', builder.includes('entries: entriesBuilt'));

const plan = JSON.parse(fs.readFileSync(path.join(REPO, 'public/assets/world/grid-city-v4.json'), 'utf8'));
const { planDistrict } = require(path.join(REPO, 'public/world-city-builder.js'));
for (const radiusM of [700, 1600]) {
  const D = planDistrict(plan, { radiusM });
  const baseIds = new Set(D.boxes.filter((b) => b.y0 === 0 && b.id).map((b) => b.id));
  ok(`builder: one entry per building @${radiusM}m (${baseIds.size} == ${D.stats.buildings})`, baseIds.size === D.stats.buildings);
}

ok('elevators: cobblestone slab texture present', elev.includes('_mfCobbleTex') && elev.includes('map: _mfCobble'));
ok('elevators: entry threshold + posts + caps present',
  elev.includes('mainfloor-entry-threshold-') && elev.includes('mainfloor-entry-post-') && elev.includes('mainfloor-entry-postcap-'));
ok('elevators: road run unchanged (r0=38 to door)', elev.includes('var r0 = 38, r1 = dist - half - 2'));

console.log(`world-roads-entryways: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
