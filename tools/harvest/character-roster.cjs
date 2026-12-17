'use strict';
/** tools/harvest/character-roster.cjs — CLI gate over public/harvest/harvest-character-model.js.
 * Usage: node tools/harvest/character-roster.cjs
 * Builds the roster from the 15 shipped character GLBs (heights read from the
 * rigging audit's facts, never hand-entered), validates it, and plans an
 * 8-shot turnaround per body. Exit 1 if the roster fails validation. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const cm = require(path.join(ROOT, 'public/harvest/harvest-character-model.js'));
const rig = require(path.join(ROOT, 'public/harvest/harvest-rigging.js'));
const { MeshoptDecoder } = require('meshoptimizer');
async function main() {
  await MeshoptDecoder.ready;
  const council = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON'];
  const forge = fs.readdirSync(path.join(ROOT, 'public/assets/forge-models')).filter((n) => n.endsWith('-final.glb')).sort();
  const roster = council.map((c) => ({ id: c.toLowerCase(), name: c, glb: 'public/assets/agents/' + c + '.glb', role: 'agent' }))
    .concat(forge.map((n) => ({ id: 'forge-' + n.replace(/-final\.glb$/, ''), name: n.replace(/-final\.glb$/, ''), glb: 'public/assets/forge-models/' + n, role: 'archetype' })));
  for (const e of roster) {
    const r = rig.validateRig(fs.readFileSync(path.join(ROOT, e.glb)), { meshoptDecoder: MeshoptDecoder });
    e.heightM = r.facts.height && (r.facts.height.heightM != null ? r.facts.height.heightM : r.facts.height);
    e.turnaroundShots = cm.planTurnaround({ shots: 8, heightM: e.heightM || 1.8 }).length;
  }
  const v = cm.validateRoster(roster);
  const sel = cm.createSelector(roster.map((e) => e.id), { pageSize: 5 });
  console.log(JSON.stringify({ tool: 'character-roster', roster: roster.length, ok: v.ok, errors: v.errors,
    warnings: v.warnings, selectorPages: sel.pageCount(),
    results: roster.map((e) => ({ id: e.id, role: e.role, heightM: e.heightM, turnaroundShots: e.turnaroundShots })) }, null, 2));
  process.exit(v.ok ? 0 : 1);
}
main().catch((e) => { console.error(String((e && e.stack) || e)); process.exit(1); });
