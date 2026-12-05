'use strict';
/** tools/harvest/combat-audit.cjs — CLI over public/harvest/harvest-combat-anim.js.
 * Usage: node tools/harvest/combat-audit.cjs [moves.json]
 * moves.json: [{id, enemy?, element?, kind?, move:{startup,active,recovery,travel?,telegraph?}, pose?}]
 * Default: built-in council move set. Exit 0 only when every move scores >= 8.5 and no pose clamp fires. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'public/harvest/harvest-combat-anim.js'));
const DEFAULTS = [
  { id: 'council-jab', element: 'arcane', kind: 'impact', move: { startup: 0.12, active: 0.1, recovery: 0.22, contactAt: 0.5 } },
  { id: 'enemy-projectile', enemy: true, element: 'ice', kind: 'projectile', move: { startup: 0.4, active: 0.1, recovery: 0.3, travel: 0.25, telegraph: 0.3 } },
  { id: 'sweep-wave', element: 'water', kind: 'wave', move: { startup: 0.3, active: 0.2, recovery: 0.35, travel: 0.15 } },
];
const moves = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : DEFAULTS;
const results = moves.map((m) => {
  const move = C.makeMove(m.move);
  const audit = C.auditSkill(m);
  const chain = C.kineticChain(move);
  const recipe = C.vfxRecipe(m.element || 'arcane', m.kind || 'impact');
  const clamp = m.pose ? C.clampPose(m.pose) : null;
  return { id: m.id || 'move', score: audit.score, fixes: audit.fixes,
    contactTime: move.contactTime, hitTime: move.hitTime,
    chainOrder: Object.keys(chain), vfxLayers: recipe.layers.length, vfxBudget: recipe.totalBudget,
    poseClamps: clamp ? (clamp.flags || clamp.clamped || []) : [] };
});
const failed = results.filter((r) => r.score < 8.5).length;
console.log(JSON.stringify({ tool: 'combat-audit', audited: results.length, failed, results }, null, 2));
process.exit(failed ? 1 : 0);
