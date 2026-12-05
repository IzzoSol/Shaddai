'use strict';
/** tools/harvest/level-reachability.cjs — CLI over public/world-level-authoring.js
 * (gate-reachability validation + landmark guidance; the level uniques from
 * the parallel harvest lane, wired in lane 07R3).
 * Usage: node tools/harvest/level-reachability.cjs [level.json]
 * Default: labelled realm-shaped sample — 6 zones (plaza spawn, bazaar,
 * observatory, reef, castle, race) joined by 5 gates, spawn clear of hazards,
 * exits/objectives landmark-guided. Reports the reachable set explicitly.
 * Exit 1 on any validation fault or unguided target.
 * diagnosePerf in the same module duplicates family 09 (perf-budget) and is
 * deliberately not re-surfaced here. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'world-level-authoring.js'), 'utf8'), sandbox, { filename: 'world-level-authoring.js' });
const LA = sandbox.window.WorldLevelAuthoring;
if (!LA || typeof LA.validateLevel !== 'function' || typeof LA.guidance !== 'function') {
  console.log(JSON.stringify({ tool: 'level-reachability', ok: false, failed: 1, error: 'WorldLevelAuthoring API missing' }, null, 2));
  process.exit(1);
}
let doc, source;
if (process.argv[2]) {
  try { doc = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); }
  catch (e) { console.log(JSON.stringify({ tool: 'level-reachability', ok: false, failed: 1, error: String(e && e.message) }, null, 2)); process.exit(1); }
  source = 'file:' + process.argv[2];
} else {
  doc = {
    zones: [
      { id: 'plaza', x: 0, z: 0, w: 60, d: 60 },
      { id: 'bazaar', x: 80, z: 0, w: 50, d: 50 },
      { id: 'observatory', x: 0, z: -90, w: 50, d: 50 },
      { id: 'reef', x: -90, z: 40, w: 50, d: 50 },
      { id: 'castle', x: 90, z: -80, w: 50, d: 50 },
      { id: 'race', x: -80, z: -70, w: 50, d: 50 }
    ],
    anchors: [
      { id: 'spawn-plaza', kind: 'spawn', zone: 'plaza', x: 0, z: 0 },
      { id: 'exit-bazaar', kind: 'exit', zone: 'bazaar', x: 80, z: 0 },
      { id: 'obj-observatory', kind: 'objective', zone: 'observatory', x: 0, z: -90 },
      { id: 'exit-reef', kind: 'exit', zone: 'reef', x: -90, z: 40 },
      { id: 'obj-castle', kind: 'objective', zone: 'castle', x: 90, z: -80 },
      { id: 'exit-race', kind: 'exit', zone: 'race', x: -80, z: -70 }
    ],
    gates: [
      { id: 'g-plaza-bazaar', from: 'plaza', to: 'bazaar' },
      { id: 'g-plaza-observatory', from: 'plaza', to: 'observatory' },
      { id: 'g-plaza-reef', from: 'plaza', to: 'reef' },
      { id: 'g-bazaar-castle', from: 'bazaar', to: 'castle' },
      { id: 'g-observatory-race', from: 'observatory', to: 'race' }
    ],
    hazards: [{ id: 'lava-vent', x: 30, z: 30, r: 4 }],
    landmarks: [
      { id: 'lm-bazaar-arch', x: 76, z: 4 },
      { id: 'lm-observatory-dome', x: 4, z: -86 },
      { id: 'lm-reef-lighthouse', x: -86, z: 44 },
      { id: 'lm-castle-spire', x: 86, z: -76 },
      { id: 'lm-race-tower', x: -76, z: -66 }
    ]
  };
  source = 'labelled-sample (6-zone realm-shaped doc)';
}
const v = LA.validateLevel(doc);
const g = LA.guidance(doc);
const zoneIds = (doc.zones || []).map((z) => z.id);
const spawn = (doc.anchors || []).filter((a) => a.kind === 'spawn')[0];
const seen = new Set();
if (spawn && zoneIds.includes(spawn.zone)) {
  const queue = [spawn.zone]; seen.add(spawn.zone);
  while (queue.length) {
    const cur = queue.shift();
    for (const gate of doc.gates || []) {
      const nxt = gate.from === cur ? gate.to : (gate.to === cur ? gate.from : null);
      if (nxt && !seen.has(nxt)) { seen.add(nxt); queue.push(nxt); }
    }
  }
}
const reachable = zoneIds.filter((z) => seen.has(z));
const unreachable = zoneIds.filter((z) => !seen.has(z));
const failed = v.faults.length + (g.ok ? 0 : 1);
console.log(JSON.stringify({
  tool: 'level-reachability', source,
  zones: zoneIds.length, gates: (doc.gates || []).length, anchors: (doc.anchors || []).length,
  reachable, unreachable, faults: v.faults,
  guidance: { targets: g.targets, guided: g.guided, ok: g.ok },
  ok: failed === 0, failed
}, null, 2));
process.exit(failed ? 1 : 0);
