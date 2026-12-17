'use strict';
/** tools/harvest/building-compose.cjs — CLI over public/harvest/harvest-modular-buildings.js.
 * Usage: node tools/harvest/building-compose.cjs [spec.json]   (default: civic hall sample)
 * Emits part/window counts, construction phases, city tiers and placed boxes as JSON. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const M = require(path.join(ROOT, 'public/harvest/harvest-modular-buildings.js'));
const spec = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  : { w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 7, banner: true };
const b = M.composeBuilding(spec);
const tiers = M.toTiers(b);
const boxes = M.toBoxes(b, { x: 0, z: 0, rotY: 0 });
const windows = b.parts.filter((p) => p.kind === 'window').length;
const groups = new Set(b.parts.map((p) => p.kind + '|' + p.mat)).size;
/* Real-data honesty (lane 07R6): the composer clamps w/d/floors and falls back
 * to style 'civic' silently. Surface every adjustment and fail closed on it,
 * so a spec the composer cannot honour never reads as a clean compose. */
const clamped = [];
for (const k of ['w', 'd', 'floors']) if (spec[k] != null && b.spec[k] !== spec[k]) clamped.push(k + ':' + spec[k] + '->' + b.spec[k]);
const styleFallback = spec.style != null && b.spec.style !== spec.style;
const ok = b.parts.length > 0 && windows > 0 && tiers.every((t) => t.every(Number.isFinite)) && clamped.length === 0 && !styleFallback;
console.log(JSON.stringify({ tool: 'building-compose', spec, composed: b.spec, clamped, styleFallback, parts: b.parts.length, windows,
  drawGroups: groups, phases: M.PHASES.length, tiers: tiers.length, boxes: boxes.length, ok }, null, 2));
process.exit(ok ? 0 : 1);
