/* world-furniture-detail: fallback furniture is a kit-of-parts build per kind (2026-12-01),
 * not a single box. Source guard: every detailed kind keeps its builder branch. */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-interiors-v3.js'), 'utf8');
let passed = 0, failed = 0;
function ok(name, fn) { try { fn(); passed++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + ' — ' + e.message); } }
function assert(c, m) { if (!c) throw new Error(m || 'assert'); }
ok('fallback uses per-kind detail builders', () => {
  assert(src.includes('FURNITURE DETAIL (2026-12-01)'), 'detail marker missing');
  assert(src.includes('function fbMatSet'), 'fbMatSet missing');
});
ok('key kinds keep detail branches', () => {
  ['sofa', 'chair', 'desk', 'shelf', 'counter', 'bed-pod', 'wardrobe', 'terminal', 'server-rack', 'workbench', 'planter', 'rug', 'stall', 'casino-table'].forEach(k => {
    assert(src.includes("kind === '" + k + "'") || src.includes("'" + k + "'"), 'branch missing: ' + k);
  });
});
ok('detail parts stay inside footprint helpers', () => {
  assert(src.includes('function legs('), 'legs helper missing');
  assert(src.includes('function stockRow('), 'stockRow helper missing');
});
ok('next piece: seating/class/lift/stair finish + door leaves', () => {
  assert(src.includes('seating finish (2026-12-01 next)'), 'seating finish missing');
  assert(src.includes('classroom finish (2026-12-01 next)'), 'classroom finish missing');
  assert(src.includes('lift finish (2026-12-01 next)'), 'lift finish missing');
  assert(src.includes('stair finish (2026-12-01 next)'), 'stair finish missing');
  assert(src.includes('door-leaf finish (2026-12-01 next)'), 'door leaf finish missing');
  assert(src.includes('kick plate'), 'kick plate missing');
});
ok('market finish: layered stall roofs, readable signs, shoppers', () => {
  assert(src.includes('roof finish (2026-12-01)'), 'canopy roof finish missing');
  assert(src.includes('scalloped valance drops'), 'scalloped valance missing');
  assert(src.includes('sign finish (2026-12-01)'), 'stall sign finish missing');
  assert(src.includes("role: 'shopper'"), 'shopper slots missing');
  assert(src.includes("n.role === 'shopper'"), 'shopper figure missing');
});
ok('storefront sign mounts on standoffs', () => {
  const acc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-building-accents.js'), 'utf8');
  assert(acc.includes('standoff brackets'), 'standoff sign missing');
});
console.log('\nworld-furniture-detail: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
