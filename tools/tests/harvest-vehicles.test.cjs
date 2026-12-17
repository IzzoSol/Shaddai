'use strict';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(__dirname + '/../../public/harvest/harvest-vehicles.js', 'utf8');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const HV = ctx.HarvestVehicles;
assert(HV && HV.buildSpec && HV.variant && HV.fleet, 'module loads');

let pass = 0;
const ok = (c, m) => { assert(c, m); pass++; };
const near = (a, b, eps) => Math.abs(a - b) <= eps;

// Every class produces a valid deterministic midpoint spec.
for (const classId of HV.CLASS_IDS) {
  const a = HV.buildSpec(HV.defaultParams(classId), 42);
  const b = HV.buildSpec(HV.defaultParams(classId), 42);
  ok(JSON.stringify(a) === JSON.stringify(b), classId + ' deterministic');
  const v = HV.validate(a);
  ok(v.ok, classId + ' validates: ' + v.issues.join('; '));
  ok(a.hull.length === 10, classId + ' has ten loft stations');
  ok(a.pods.length === 4 && a.wheels.length === 4, classId + ' has four pods/wheels');
  ok(a.type.len === a.dims.len && a.type.w === a.dims.w, classId + ' type dimensions agree');
}

// Station profile invariants and cabin containment.
const sedan = HV.buildSpec(HV.defaultParams('sedan'), 7);
for (let i = 1; i < sedan.hull.length; i++) ok(sedan.hull[i][0] > sedan.hull[i - 1][0], 'station fractions increase');
for (const s of sedan.hull) {
  ok(s[1] > 0 && s[1] <= 1, 'width fraction bounded');
  ok(s[3] > s[2], 'roof above floor');
  ok(s[4] >= 2 && s[4] <= 5, 'squareness bounded');
}
ok(sedan.cab.f0 >= -0.5 && sedan.cab.f1 <= 0.5 && sedan.cab.f1 > sedan.cab.f0, 'cabin contained');
ok(sedan.cab.h >= 0.9 && sedan.cab.h <= 1.25, 'enclosed canopy height is human-scale');
ok(sedan.seat.z >= sedan.cab.f0 * sedan.dims.len && sedan.seat.z <= sedan.cab.f1 * sedan.dims.len, 'seat inside cabin span');
ok(sedan.seat.y >= 0.42 && sedan.seat.y + sedan.seat.headRise <= sedan.type.h + 0.02, 'seated head clears canopy');
ok(sedan.glow.nose === sedan.dims.len / 2 && sedan.glow.tail === -sedan.dims.len / 2, 'spec glow anchors at hull ends');
const kartSpec = HV.buildSpec(HV.defaultParams('kart'), 11);
ok(kartSpec.seat.enclosed === false && kartSpec.cab.h < 0.5, 'kart is open with a low screen');
for (const classId of HV.CLASS_IDS) {
  for (let seed = 1; seed <= 10; seed++) {
    const s = HV.variant(seed * 31, classId);
    if (s.seat.enclosed) ok(s.seat.y + s.seat.headRise <= s.type.h + 0.02, classId + ' head clearance seed ' + seed);
    ok(s.seat.y >= 0.42, classId + ' seat floor clearance seed ' + seed);
  }
}
ok(sedan.hull[0][1] < 0.8 && sedan.hull[9][1] < 0.55, 'ends taper inward');

// Pods/wheels are symmetric and share axle anchors.
const podKeys = new Set(sedan.pods.map(p => p.x.toFixed(3) + ',' + p.z.toFixed(3)));
ok(podKeys.size === 4, 'four distinct pod anchors');
for (const p of sedan.pods) {
  ok(podKeys.has((-p.x).toFixed(3) + ',' + p.z.toFixed(3)), 'pod mirror exists');
  ok(Math.abs(p.z) <= sedan.dims.len / 2, 'pod within length');
}
for (let i = 0; i < 4; i++) {
  ok(sedan.wheels[i].x === sedan.pods[i].x && sedan.wheels[i].z === sedan.pods[i].z, 'wheel shares pod anchor');
  ok(sedan.wheels[i].radius > sedan.pods[i].r, 'ground wheel radius exceeds pod radius');
  ok(sedan.wheels[i].spokes >= 3 && sedan.wheels[i].spokes <= 7, 'spokes bounded');
}
ok(sedan.wheels.filter(w => w.steer).length === 2, 'front wheels steer');

// Seeded variants remain valid across a broad sample.
let sampled = 0;
for (const classId of HV.CLASS_IDS) {
  for (let seed = 1; seed <= 25; seed++) {
    const spec = HV.variant(seed * 17, classId);
    const v = HV.validate(spec);
    ok(v.ok, classId + ' seed ' + seed + ' valid: ' + v.issues.join('; '));
    sampled++;
  }
}
ok(sampled === HV.CLASS_IDS.length * 25, 'sample count exact');

// Fleet generation is deterministic, unique, and class-constrained when asked.
const fleetA = HV.fleet(900, 20, 'racer');
const fleetB = HV.fleet(900, 20, 'racer');
ok(JSON.stringify(fleetA) === JSON.stringify(fleetB), 'fleet deterministic');
ok(new Set(fleetA.map(s => s.id)).size === 20, 'fleet ids unique');
ok(fleetA.every(s => s.classId === 'racer'), 'fleet class constrained');
ok(fleetA.every(s => s.wing && s.fins && s.nac && s.thr.length === 4), 'racer aero/thrusters complete');
ok(fleetA.every(s => s.stats.trait && s.stats.trait.driftRate >= 1.05), 'racer drift trait present');

// Non-aero classes omit aero pieces but retain twin thrusters.
for (const classId of HV.CLASS_IDS.filter(id => id !== 'racer')) {
  const spec = HV.variant(123, classId);
  ok(spec.wing === null && spec.fins === null && spec.nac === null, classId + ' no aero kit');
  ok(spec.thr.length === 2, classId + ' twin thrusters');
}

// Proportion/stat relationships: drag and mass proxies move stats in expected directions.
const lowDragParams = HV.defaultParams('coupe');
lowDragParams.heightR = HV.CLASSES.coupe.heightR[0];
lowDragParams.cabHR = HV.CLASSES.coupe.cabHR[0];
const highDragParams = HV.defaultParams('coupe');
highDragParams.heightR = HV.CLASSES.coupe.heightR[1];
highDragParams.cabHR = HV.CLASSES.coupe.cabHR[1];
const lowDrag = HV.buildSpec(lowDragParams, 1);
const highDrag = HV.buildSpec(highDragParams, 1);
ok(lowDrag.stats.top > highDrag.stats.top, 'lower frontal profile is faster');

const shortBase = HV.defaultParams('sedan');
shortBase.wheelbaseR = HV.CLASSES.sedan.wheelbaseR[0];
shortBase.trackR = HV.CLASSES.sedan.trackR[1];
const longBase = HV.defaultParams('sedan');
longBase.wheelbaseR = HV.CLASSES.sedan.wheelbaseR[1];
longBase.trackR = HV.CLASSES.sedan.trackR[0];
ok(HV.buildSpec(shortBase, 2).stats.handle > HV.buildSpec(longBase, 2).stats.handle, 'short/wide stance handles quicker');

const light = HV.buildSpec(HV.defaultParams('kart'), 3);
const heavy = HV.buildSpec(HV.defaultParams('hauler'), 3);
ok(heavy.stats.weight > light.stats.weight, 'hauler outweighs kart');
ok(light.stats.accel >= heavy.stats.accel, 'kart accelerates at least as well');

// Material zones cover all intended bands and produce stable RGB triplets.
const zoneSpec = HV.buildSpec(HV.defaultParams('sedan'), 99);
ok(HV.zoneAt(zoneSpec, -0.9, 0, 0) === 'under', 'underside zone');
ok(HV.zoneAt(zoneSpec, 0.95, 0, (zoneSpec.cab.f0 + zoneSpec.cab.f1) / 2) === 'glass', 'cabin glass zone');
ok(HV.zoneAt(zoneSpec, 0, 0.95, 0.45) === 'accent', 'belt accent zone');
ok(HV.zoneAt(zoneSpec, 0.9, 0, 0.45) === 'trim', 'roof trim zone');
ok(HV.zoneAt(zoneSpec, 0.4, 0, 0.45) === 'paint', 'paint zone');
const colorFn = HV.loftColorFn(zoneSpec);
for (let i = 0; i < zoneSpec.hull.length; i++) {
  const c = colorFn(0.2, 0.3, i);
  ok(c.length === 3 && c.every(v => v >= 0 && v <= 1), 'loft color triplet valid');
}
ok(near(HV.zoneColor(zoneSpec, 'glass'), 0x1b3a52, 0), 'glass color stable');
ok(HV.zoneColor(zoneSpec, 'trim') !== HV.zoneColor(zoneSpec, 'paint'), 'trim derived distinctly');

// Adapters match the existing hovercar descriptor shapes without requiring THREE.
const type = HV.toHoverType(zoneSpec);
ok(Object.keys(type).sort().join(',') === 'h,id,len,name,w', 'hover type keys exact');
const preset = HV.toShipPreset(zoneSpec);
ok(preset.hull.every(row => row.length === 5), 'ship hull rows have five fields');
ok(['f0', 'f1', 'h', 'k'].every(k => Number.isFinite(preset.cab[k])), 'ship cab fields finite');
ok(preset.hull.every((row, i) => row[3] <= zoneSpec.hull[i][3] + 1e-9), 'ship hull capped at belt line');
ok(Math.abs(0.3 + preset.cab.h - zoneSpec.type.h) < 0.01, 'ship canopy top reaches overall height');
ok(HV.glowAnchors(zoneSpec) === zoneSpec.glow, 'glow adapter returns spec glow');
const racerDefault = HV.buildSpec(HV.defaultParams('racer'), 5);
const sedanDefault = HV.buildSpec(HV.defaultParams('sedan'), 5);
ok(racerDefault.stats.top > sedanDefault.stats.top, 'racer outruns sedan');
ok(HV.buildSpec(HV.defaultParams('kart'), 5).stats.handle > sedanDefault.stats.handle, 'kart out-handles sedan');
ok(HV.toKartStats(zoneSpec) === zoneSpec.stats, 'kart stats adapter returns spec stats');
const glow = HV.glowAnchors(zoneSpec);
ok(glow.nose === zoneSpec.dims.len / 2 && glow.tail === -zoneSpec.dims.len / 2, 'glow anchors at hull ends');

// Triangle estimates grow with ring resolution and remain in the local budget.
ok(HV.triEstimate(zoneSpec, 18) > HV.triEstimate(zoneSpec, 10), 'triangles grow with ring size');
ok(zoneSpec.tris <= 900, 'default triangle estimate within budget');
ok(zoneSpec.bounds.max[0] > 0 && zoneSpec.bounds.min[0] === -zoneSpec.bounds.max[0], 'bounds symmetric in x');
ok(zoneSpec.bounds.max[1] > zoneSpec.bounds.min[1], 'bounds height positive');

// Hard points, section sampler, wheel mounts, steering envelope, lamps, LOD.
const hpSpec = HV.variant(4242, 'coupe');
const hp = hpSpec.hardPoints;
ok(Math.abs((hp.axleZ.front - hp.axleZ.rear) - hpSpec.dims.wheelbase) < 0.01, 'axle span equals wheelbase');
ok(hp.overhang.front > 0 && hp.overhang.rear > 0, 'overhangs positive');
ok(Math.abs(hp.overhang.front + hp.overhang.rear + hpSpec.dims.wheelbase - hpSpec.dims.len) < 0.02, 'overhangs + wheelbase = length');
ok(hp.roofPeak === hpSpec.type.h, 'roof peak is overall height');
ok(hp.tire.radius > 0 && hp.tire.width > 0 && hp.tire.hubDrop >= 0, 'tire hard points present');
ok(hpSpec.cab.surround.thickness > 0 && hpSpec.cab.surround.gasket > 0, 'windshield surround descriptor');
ok(hpSpec.seams.length === 2 && hpSpec.seams.every(s => s.lip > 0 && s.gasket > 0), 'panel seams carry lip + gasket');
const biased = HV.fleet(777, 12, 'sedan');
ok(biased.some(s => Math.abs(s.hardPoints.overhang.front - s.hardPoints.overhang.rear) > 0.02), 'variants have distinct overhangs');

const atAxle = HV.sectionAt(hpSpec, hp.axleZ.front);
ok(atAxle.wheelOpening && atAxle.wheelOpening.axle === 'front', 'section at front axle has wheel opening');
ok(atAxle.halfWidth > 0 && atAxle.deckHeight > atAxle.lowerEdge, 'section heights sane');
ok(atAxle.shoulderHeight > atAxle.lowerEdge && atAxle.shoulderHeight < atAxle.deckHeight, 'shoulder between edge and deck');
const midBody = HV.sectionAt(hpSpec, 0);
ok(midBody.wheelOpening === null || Math.abs(hp.axleZ.front) <= hp.tire.radius * 1.15, 'mid-body section opening only near axle');
// PCHIP sections never overshoot neighbouring station widths.
for (let zi = -20; zi <= 20; zi++) {
  const z = zi / 20 * hpSpec.dims.len / 2;
  const sec = HV.sectionAt(hpSpec, z);
  ok(sec.halfWidth >= 0 && sec.halfWidth <= hpSpec.dims.w / 2 + 0.01, 'section width within body');
  ok(sec.deckHeight >= sec.lowerEdge, 'section deck above lower edge');
}
const mounts = HV.wheelMounts(hpSpec);
ok(mounts.length === 4, 'four wheel mounts');
for (let i = 0; i < 4; i++) {
  const w = hpSpec.wheels[i], m = mounts[i];
  ok(Math.abs(m.x * hpSpec.dims.len - w.x) < 0.01, 'mount x round-trips to metres');
  ok(Math.abs(m.r * hpSpec.dims.len - w.radius) < 0.01, 'mount radius round-trips');
  ok(m.rimRatio > 0 && m.rimRatio < 1 && (m.side === -1 || m.side === 1), 'mount dimensionless fields sane');
}
ok(mounts.filter(m => m.steer).length === 2, 'two steering mounts');

const env0 = HV.steerEnvelope(hpSpec, 0);
const envLock = HV.steerEnvelope(hpSpec, hpSpec.steer.maxAngle);
ok(env0.ok && envLock.ok, 'tire envelope inside bounds at lock');
ok(envLock.maxX > env0.maxX, 'envelope grows with steering angle');
ok(HV.steerEnvelope(hpSpec, 99).angle === hpSpec.steer.maxAngle, 'steering angle clamped to lock');

ok(hpSpec.lamps.head.every(l => l.z > 0 && l.beamPitch < 0 && l.states.dipped > 0), 'headlamps aim down from nose');
ok(hpSpec.lamps.tail.every(l => l.z < 0 && l.states.brake > l.states.tail), 'tail lamps separate tail/brake states');
ok(hpSpec.lods.length === 3 && hpSpec.lods[0].tris > hpSpec.lods[1].tris && hpSpec.lods[1].tris > hpSpec.lods[2].tris, 'LOD triangles decrease');
ok(hpSpec.lods.every(l => l.keep.includes('roofline') && l.keep.includes('lampSignature')), 'LOD keeps roofline + lamp signature');
ok(hpSpec.lods[2].detail.tread === false && hpSpec.lods[0].detail.tread === true, 'LOD drops tread detail at distance');

// Validation catches deliberately broken descriptors.
const broken = JSON.parse(JSON.stringify(zoneSpec));
broken.hull[2][0] = broken.hull[1][0];
broken.cab.f1 = 0.75;
broken.pods[0].z = 99;
broken.stats.weight = 9;
const brokenResult = HV.validate(broken);
ok(!brokenResult.ok, 'broken spec rejected');
ok(brokenResult.issues.length >= 4, 'broken spec reports multiple issues: ' + brokenResult.issues.join('; '));
ok(!HV.validate(null).ok, 'null spec rejected safely');

console.log('harvest-vehicles: ' + pass + '/' + pass + ' PASS');
