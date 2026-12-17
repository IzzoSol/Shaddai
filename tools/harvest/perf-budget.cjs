'use strict';
/** tools/harvest/perf-budget.cjs — CLI over public/harvest/harvest-optimization.js.
 * Usage: node tools/harvest/perf-budget.cjs [scene.json] [mobile|desktop]
 * Default scene is harvest-derived (labelled sample): draw calls from the
 * composed civic hall's draw groups, triangles from the 7-variant vehicle
 * fleet estimate, texture bytes from a declared 8-texture sample set.
 * Missing numbers fail closed as unknown. Exit 1 if over budget or unknown. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const opt = require(path.join(ROOT, 'public/harvest/harvest-optimization.js'));
const profile = process.argv[3] || 'mobile';
let scene, sceneSource;
if (process.argv[2]) { scene = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); sceneSource = 'file'; }
else {
  const M = require(path.join(ROOT, 'public/harvest/harvest-modular-buildings.js'));
  const HV = require(path.join(ROOT, 'public/harvest/harvest-vehicles.js'));
  const b = M.composeBuilding({ w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 7, banner: true });
  const fleet = HV.CLASS_IDS.map((c, i) => HV.variant(42 + i * 31, c));
  scene = {
    drawCalls: new Set(b.parts.map((p) => p.kind + '|' + p.mat)).size,
    triangles: fleet.reduce((s, v) => s + HV.triEstimate(v), 0),
    textureBytes: opt.textureMemoryBytes(Array.from({ length: 8 }, () => ({ width: 1024, height: 1024 }))),
    materials: new Set(b.parts.map((p) => p.mat)).size,
  };
  sceneSource = 'harvest-sample (building draw groups + fleet tris + 8x1024 textures)';
}
const audit = opt.auditBudget(scene, opt.BUDGETS[profile]);
const ladder = opt.buildLodLadder({ levels: 4, firstDistM: 25, growth: 2, baseTris: scene.triangles || 8000 });
console.log(JSON.stringify({ tool: 'perf-budget', profile, sceneSource, scene, ok: audit.ok, metrics: audit.metrics,
  lodLadder: ladder.map((l) => ({ maxDistM: l.maxDistM === Infinity ? 'Infinity' : l.maxDistM, tris: l.tris })) }, null, 2));
process.exit(audit.ok ? 0 : 1);
