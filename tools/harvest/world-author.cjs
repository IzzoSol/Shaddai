'use strict';
/** tools/harvest/world-author.cjs — CLI over public/harvest/harvest-world-authoring.js.
 * Usage: node tools/harvest/world-author.cjs [seed] [count] [minDist]
 * Scatters props with an avoid zone, builds a spline path, audits district
 * zones, and proves the min-distance pairwise before reporting. Exit 1 if the
 * scatter is incomplete or zones overlap. */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const wa = require(path.join(ROOT, 'public/harvest/harvest-world-authoring.js'));
const seed = Number(process.argv[2] || 42), count = Number(process.argv[3] || 40), minDist = Number(process.argv[4] || 4);
const avoid = [{ x: 0, z: 0, r: 12 }];
const sc = wa.scatterPoints({ count, minDist, seed, avoid });
let minPair = Infinity;
for (let i = 0; i < sc.points.length; i++) for (let j = i + 1; j < sc.points.length; j++)
  minPair = Math.min(minPair, Math.hypot(sc.points[i].x - sc.points[j].x, sc.points[i].z - sc.points[j].z));
const avoidOk = sc.points.every((p) => Math.hypot(p.x, p.z) >= avoid[0].r);
const pathRun = wa.buildPath([[0, 0], [50, 8], [100, 0], [150, -8]], 10);
/* Optional 4th arg: zones JSON file ([{id,x,z,r}]) audited instead of the
 * labelled sample, so real district zones can be checked (lane 07R6). */
const fs = require('fs');
let zoneInput = [{ id: 'plaza', x: 0, z: 0, r: 12 }, { id: 'market', x: 40, z: 0, r: 10 }, { id: 'docks', x: -45, z: 20, r: 10 }];
let zonesSource = 'labelled-sample';
if (process.argv[5]) { zoneInput = JSON.parse(fs.readFileSync(process.argv[5], 'utf8')); zonesSource = 'file:' + process.argv[5]; }
const zones = wa.auditZones(zoneInput);
const ok = sc.complete && minPair >= minDist - 1e-9 && avoidOk && zones.ok && pathRun.stations.length >= 10;
console.log(JSON.stringify({ tool: 'world-author', seed, requested: count, placed: sc.placed, complete: sc.complete,
  minPairDist: minPair === Infinity ? null : minPair, avoidOk,
  path: { lengthM: pathRun.lengthM, stations: pathRun.stations.length },
  zones: { ok: zones.ok, overlaps: zones.overlaps.length, count: zoneInput.length, source: zonesSource }, ok }, null, 2));
process.exit(ok ? 0 : 1);
