'use strict';
/** tools/harvest/rig-audit.cjs — CLI gate over public/harvest/harvest-rigging.js.
 * Usage: node tools/harvest/rig-audit.cjs [file.glb ...]   (default: 15 shipped characters)
 * Exit 0 only when every audited rig has zero errors. Prints one JSON report. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const rig = require(path.join(ROOT, 'public/harvest/harvest-rigging.js'));
const { MeshoptDecoder } = require('meshoptimizer');
async function main() {
  await MeshoptDecoder.ready;
  let files = process.argv.slice(2);
  if (!files.length) {
    const council = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON'];
    const forge = fs.readdirSync(path.join(ROOT, 'public/assets/forge-models')).filter((n) => n.endsWith('-final.glb')).sort();
    files = council.map((c) => path.join(ROOT, 'public/assets/agents', c + '.glb'))
      .concat(forge.map((n) => path.join(ROOT, 'public/assets/forge-models', n)));
  }
  const results = files.map((file) => {
    const r = rig.validateRig(fs.readFileSync(file), { meshoptDecoder: MeshoptDecoder });
    return { file: path.relative(ROOT, file), ok: r.ok, errors: r.errors.map((e) => e.code),
      warnings: [...new Set(r.warnings.map((w) => w.code))],
      joints: r.facts.skins && r.facts.skins[0] ? r.facts.skins[0].jointCount : null,
      vertices: r.facts.weights ? r.facts.weights.vertices : null };
  });
  const failed = results.filter((r) => !r.ok).length;
  console.log(JSON.stringify({ tool: 'rig-audit', audited: results.length, failed, results }, null, 2));
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(String((e && e.stack) || e)); process.exit(1); });
