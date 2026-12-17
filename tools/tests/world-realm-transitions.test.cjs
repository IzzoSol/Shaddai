/* world-realm-transitions: boundary gates sit on each realm's inner edge (2026-11-30). */
const fs = require('fs'); const vm = require('vm'); const path = require('path');
const REPO = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; } else { fail++; console.log('FAIL', name); } }

const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(REPO, 'public/world-layout.js'), 'utf8'), sandbox);
const L = sandbox.window.WORLD_LAYOUT;
const T = require(path.join(REPO, 'public/world-realm-transitions.js'));
const pts = T.boundaryPoints(L);

ok(pts.length === 9, 'nine realm gates (grid excluded)');
ok(!pts.some(p => p.realm === 'grid'), 'grid core has no gate');
pts.forEach(p => {
  const b = L.biomes.find(x => x.id === p.realm);
  const r = Math.hypot(p.x, p.z);
  ok(Math.abs(r - b.sector.r0) < 2, p.realm + ' gate on sector r0 arc');
  const deg = ((Math.atan2(p.x, -p.z) * 180 / Math.PI) % 360 + 360) % 360;
  const span = ((b.sector.c1 - b.sector.c0) % 360 + 360) % 360 || 360;
  const inArc = ((deg - b.sector.c0) % 360 + 360) % 360 <= span;
  ok(inArc, p.realm + ' gate bearing inside sector');
  ok(L.biomeAt(p.x * 1.05, p.z * 1.05).id === p.realm, p.realm + ' just outside gate is the realm');
});
const forest = pts.find(p => p.realm === 'forest');
ok(forest && forest.stationId === null, 'forest gate is walk-in (no station)');
ok(pts.filter(p => p.stationId).length === 8, 'eight station realms carry station ids');
ok(T.boundaryPoints(null).length === 0, 'null layout safe');
ok(T.boundaryPoints({ biomes: [] }).length === 0, 'empty layout safe');

console.log('world-realm-transitions:', pass, 'passed,', fail, 'failed');
process.exit(fail ? 1 : 0);
