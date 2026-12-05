'use strict';
/** tools/harvest/vehicle-forge.cjs — CLI over public/harvest/harvest-vehicles.js.
 * Usage: node tools/harvest/vehicle-forge.cjs [seed] [count] [classId]
 * Emits validated fleet descriptors + hover/kart adapter summaries as JSON. Exit 1 if any spec invalid. */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const HV = require(path.join(ROOT, 'public/harvest/harvest-vehicles.js'));
const seed = Number(process.argv[2] || 42), count = Number(process.argv[3] || 7), classId = process.argv[4] || null;
const specs = classId ? HV.fleet(seed, count, classId)
  : HV.CLASS_IDS.map((c, i) => HV.variant(seed + i * 31, c));
const results = specs.map((s) => {
  const v = HV.validate(s);
  const hover = HV.toHoverType(s), kart = HV.toKartStats(s);
  return { id: s.id || s.type, class: s.class || s.type, valid: v.ok !== false && !(v.errors && v.errors.length),
    errors: v.errors || [], dims: s.dims, tris: HV.triEstimate(s),
    hoverType: hover && hover.id, kartTop: kart && kart.top, kartHandle: kart && kart.handle };
});
const failed = results.filter((r) => !r.valid).length;
console.log(JSON.stringify({ tool: 'vehicle-forge', seed, generated: results.length, failed, results }, null, 2));
process.exit(failed ? 1 : 0);
