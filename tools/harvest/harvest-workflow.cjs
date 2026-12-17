'use strict';
/** tools/harvest/harvest-workflow.cjs — runs every wired harvest tool in order
 * (rig gate -> combat audit -> vehicle forge -> building compose -> skill
 * packaging check) and prints one combined JSON report. This is the runnable
 * workflow surface for the harvest families: each step is a real tool run,
 * and the workflow fails closed if any step fails.
 * Usage: node tools/harvest/harvest-workflow.cjs [skills-root] */
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const skillsRoot = process.argv[2] || path.join(ROOT, '..', 'custom-skills');
const skillDirs = ['realm-rig-audit', 'realm-combat-timing', 'realm-vehicle-forge', 'realm-modular-buildings', 'realm-skill-packaging', 'realm-asset-harvest',
  'realm-character-roster', 'realm-world-authoring', 'realm-material-binding', 'realm-water-sky', 'realm-perf-budget',
  'realm-light-inventory', 'realm-level-reachability']
  .map((n) => path.join(skillsRoot, n)).filter((d) => fs.existsSync(path.join(d, 'SKILL.md')));
const steps = [
  ['character-roster', ['tools/harvest/character-roster.cjs']],
  ['rig-audit', ['tools/harvest/rig-audit.cjs']],
  ['combat-audit', ['tools/harvest/combat-audit.cjs']],
  ['vehicle-forge', ['tools/harvest/vehicle-forge.cjs', '42', '7']],
  ['building-compose', ['tools/harvest/building-compose.cjs']],
  ['material-bind', ['tools/harvest/material-bind.cjs']],
  ['world-author', ['tools/harvest/world-author.cjs']],
  ['water-sky', ['tools/harvest/water-sky.cjs']],
  ['perf-budget', ['tools/harvest/perf-budget.cjs']],
  ['light-inventory', ['tools/harvest/light-inventory.cjs']],
  ['level-reachability', ['tools/harvest/level-reachability.cjs']],
  ['skill-package-check', ['tools/harvest/skill-package-check.cjs', ...skillDirs]],
];
const results = steps.map(([name, args]) => {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  let report = null; try { report = JSON.parse(r.stdout); } catch { /* keep null */ }
  return { step: name, exit: r.status, ok: r.status === 0, report };
});
const failed = results.filter((r) => !r.ok).length;
console.log(JSON.stringify({ workflow: 'harvest-workflow', steps: results.length, failed, results }, null, 2));
process.exit(failed ? 1 : 0);
