/* harvest-live.test.cjs — lane 08R live-wiring pure-helper tests (2026-11-29).
 * Run: node tools/tests/harvest-live.test.cjs
 * Verifies: roster files exist on disk + validateRoster passes; slot map
 * binds clean; site plan is deterministic, min-distance holds, zones do not
 * overlap; LOD ladders + budget audit behave; building specs compose.
 */
'use strict';
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
const HL = require(path.join(PUB, 'harvest-live.js'));
const CM = require(path.join(PUB, 'harvest', 'harvest-character-model.js'));
const WA = require(path.join(PUB, 'harvest', 'harvest-world-authoring.js'));
const MT = require(path.join(PUB, 'harvest', 'harvest-materials.js'));
const OPT = require(path.join(PUB, 'harvest', 'harvest-optimization.js'));
const MB = require(path.join(PUB, 'harvest', 'harvest-modular-buildings.js'));

let pass = 0, fail = 0;
function t(name, cond, extra) {
  if (cond) { pass++; console.log('ok -', name); }
  else { fail++; console.log('FAIL -', name, extra ? JSON.stringify(extra) : ''); }
}

// roster: 15 entries, files exist, validates clean
t('roster has 15 entries', HL.ROSTER.length === 15, HL.ROSTER.length);
t('roster is 7 agents + 8 archetypes',
  HL.ROSTER.filter(r => r.role === 'agent').length === 7 &&
  HL.ROSTER.filter(r => r.role === 'archetype').length === 8);
const missingFiles = HL.ROSTER.filter(r => !fs.existsSync(path.join(PUB, r.glb))).map(r => r.glb);
t('every roster GLB exists on disk', missingFiles.length === 0, missingFiles);
const vr = CM.validateRoster(HL.ROSTER);
t('validateRoster passes on shipped roster', vr.ok && vr.errors.length === 0, vr);

// slot map binds clean against the materials family
const bound = MT.bindSlots(HL.SLOT_MAP);
t('slot map binds with no missing recipes', bound.ok && bound.missing.length === 0, bound.missing);
t('slot map covers all 5 building slots',
  ['wall', 'trim-metal', 'glass', 'roof', 'banner-cloth'].every(s => bound.bindings[s]));
const weathered = MT.weather(bound.bindings.wall, 0.55);
t('weathered wall recipe still validates', MT.validateRecipe(weathered).ok);

// site plan: deterministic, complete, min-distance, zones clean
const plan1 = HL.planSite(WA), plan2 = HL.planSite(WA);
t('site plan deterministic (same seed, same points)',
  JSON.stringify(plan1.lanterns.points) === JSON.stringify(plan2.lanterns.points));
t('lantern scatter complete (48 placed)', plan1.lanterns.complete && plan1.lanterns.placed === 48, plan1.lanterns.placed);
t('bloom scatter complete (64 placed)', plan1.blooms.complete && plan1.blooms.placed === 64, plan1.blooms.placed);
function minPairwise(pts) {
  let m = Infinity;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
    m = Math.min(m, Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z));
  return m;
}
t('lantern min-distance >= 5.5m holds', minPairwise(plan1.lanterns.points) >= 5.5 - 1e-9, minPairwise(plan1.lanterns.points));
t('bloom min-distance >= 3.2m holds', minPairwise(plan1.blooms.points) >= 3.2 - 1e-9, minPairwise(plan1.blooms.points));
t('yard zones do not overlap', plan1.zoneAudit.ok && plan1.zoneAudit.overlaps.length === 0, plan1.zoneAudit.overlaps);
t('path has stations and positive length', plan1.path.stations.length > 5 && plan1.path.lengthM > 20, plan1.path.lengthM);

// buildings compose + LOD ladders
for (const b of HL.BUILDINGS) {
  const c = MB.composeBuilding(b.spec);
  t('building ' + b.key + ' composes with parts+windows', c.stats.parts > 20 && c.stats.windows > 0, c.stats);
  const ladder = HL.lodLadderFor(OPT, c.stats.parts);
  t('building ' + b.key + ' LOD ladder: 3 levels, tris halve',
    ladder.length === 3 && ladder[1].tris <= ladder[0].tris && ladder[2].maxDistM === Infinity, ladder);
  t('building ' + b.key + ' pickLod near=0 far=2',
    OPT.pickLod(ladder, 10, null, 0.12) === 0 && OPT.pickLod(ladder, 500, null, 0.12) === 2);
}

// budget audit: fail-closed on missing textureBytes, ok on sane counts
const rep = HL.budgetReport(OPT, { drawCalls: 40, triangles: 60000, materials: 12 });
t('budget audit fail-closed (textureBytes unknown -> not ok)',
  rep.ok === false && rep.metrics.textureBytes.status === 'unknown', rep.metrics.textureBytes);
t('budget audit draws/tris ok under mobile caps',
  rep.metrics.drawCalls.status === 'ok' && rep.metrics.triangles.status === 'ok');
const repOver = HL.budgetReport(OPT, { drawCalls: 9999, triangles: 10, materials: 1, textureBytes: 10 });
t('budget audit flags over-cap draws', repOver.metrics.drawCalls.status === 'over' && repOver.ok === false);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
