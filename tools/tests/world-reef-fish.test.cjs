/* world-reef-fish tests (2026-11-28): undersea line fish schools + route readout + wiring. */
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; console.log('  ok ' + name); } else { fail++; console.log('  FAIL ' + name); } }

const api = require(path.join(root, 'public', 'world-reef-fish.js'));
const U = 7 / 1.8, total = 4200 * U;
const anchors = api.schoolAnchors(total, U);
ok('schools exist along the underwater span', anchors.length >= 12 && anchors.every(a => a.s > 0 && a.s < total));
ok('schools sit outside the tube (lateral >= 8 m)', anchors.every(a => a.lateral_m >= 8));
ok('fish counts are perf-bounded', anchors.reduce((n, a) => n + a.fish, 0) <= 340);
ok('round 2 densifies the window sightlines', anchors.reduce((n, a) => n + a.fish, 0) >= 200 && anchors.every(a => a.lateral_m <= 12));
ok('underwater pass: more fish (15 schools, >= 300 school fish, instanced draws unchanged)', anchors.length === 15 && anchors.reduce((n, a) => n + a.fish, 0) >= 300);
const stops = api.routeStops();
ok('route reads board -> underwater -> arrive -> elevator-up', stops.map(s => s.step).join(',') === 'board,underwater,arrive,elevator-up');
ok('route ends at the reef elevator', stops[stops.length - 1].id === 'reef-elevator');

// round 3: window band, coral, arches, dock, atlantis
const band = api.windowBand();
ok('window band brackets the 2.6 m train window centre', band.min_m < 2.6 && band.max_m > 2.6 && band.max_m - band.min_m <= 1.2);
const coral = api.coralAnchors(total, U);
ok('coral clusters span the underwater line', coral.length >= 24 && coral.every(c => c.s > 0 && c.s < total));
ok('coral sits outside the glass at window distance', coral.every(c => c.lateral_m >= 5.5 && c.lateral_m <= 13));
ok('coral kinds cover staghorn/brain/fan/anemone/kelp', ['staghorn', 'brain', 'fan', 'anemone', 'kelp'].every(k => coral.some(c => c.kind === k)));
const arches = api.archAnchors(total, U);
ok('rock arches span the ride', arches.length >= 8 && arches.every(a => a.s > 0 && a.s < total));
const dock = api.dockPlan();
ok('submarine dock has berths, arms, posts, signage', dock.berths >= 1 && dock.arms === 2 && dock.posts >= 6 && dock.sign === 'SUBMARINE DOCK');
const atl = api.atlantisPlan();
ok('atlantis dressing has columns, statues, slabs, pavilion', atl.columns >= 10 && atl.statues >= 4 && atl.slabs >= 12 && atl.pavilion === 1);

const html = fs.readFileSync(path.join(root, 'public', 'SHADDAI-WORLD-3D.html'), 'utf8');
ok('fish module is wired into the realm page', html.includes('/world-reef-fish.js'));
const src = fs.readFileSync(path.join(root, 'public', 'world-reef-fish.js'), 'utf8');
ok('fish read the published reef line, not a parallel route', src.includes('__reefLine'));
ok('arrival signage names the reef elevator', src.includes('ELEVATOR UP TO THE REEF BUILDINGS'));
ok('off switch exists', src.includes('reeffish=0'));
ok('dock signage is built', src.includes('SUBMARINE DOCK'));
ok('signs use back-to-back FrontSide panels, never a mirrored DoubleSide face', src.includes('reef-sign-back') && !src.includes('map: tex, side: THREE.DoubleSide'));
ok('fish heights are pinned to the window band', src.includes('2.05 + f.dy * 0.38'));
ok('coral formations are built along the line', src.includes('reef-staghorn') && src.includes('reef-rock-arches') && src.includes('reef-light-rays'));
ok('fan corals are crossed bowed blades, not broadside cards (REFILL-6)', src.includes('reef-fan-coral') && src.includes('fanList.length * 2') && src.includes('rec.yaw + 1.05') && src.includes('ShapeGeometry(fanShape') && !src.includes('PlaneGeometry(1.9, 1.6'));
ok('atlantis dressing is built', src.includes('atlantis-columns') && src.includes('atlantis-pavilion'));
ok('subway vision: glass tunnel ribs + crown lights', src.includes('reef-glass-tunnel-ribs') && src.includes('reef-tunnel-crown-lights'));
ok('subway vision: reef station platform with door markers', src.includes('reef-station-platform') && src.includes('reef-station-door-markers') && src.includes('REEF CITY STATION'));
ok('subway vision: themed train domes, doors, bellows', src.includes('reef-train-glass-dome') && src.includes('reef-train-door') && src.includes('reef-train-bellows') && src.includes('themeTrain'));
ok('subway vision: glass elevator + community terminal + boat pad', src.includes('reef-glass-elevator-shaft') && src.includes('reef-community-terminal') && src.includes('reef-boat-mount-pad'));
const metroSrc = fs.readFileSync(path.join(root, 'public', 'world-colosseum-metro.js'), 'utf8');
ok('subway vision: colosseum entry stairs + line map', metroSrc.includes('colosseum-subway-sign') && metroSrc.includes('colosseum-line-map') && metroSrc.includes('UNDERGROUND LINE'));
ok('subway finish: visible stairwell mouth, parapets, sloped rails', metroSrc.includes('colosseum-stairwell-mouth') && metroSrc.includes('colosseum-stairwell-parapet') && metroSrc.includes('colosseum-stair-rail') && metroSrc.includes('colosseum-subway-step'));
ok('coral finish: staghorn rock foot + elongated tips, brain rings gone', src.includes('DodecahedronGeometry(0.4') && src.includes('1, 1.9, 1') && !src.includes('reef-brain-rings') && src.includes('brainPal'));
ok('subway finish: crown lights inside the glass, cab frame posts, fish orbit capped', src.includes('y + 3.85 * U') && src.includes('reef-glass-elevator-post') && src.includes('lateral_m - 4.2'));

const cut = fs.readFileSync(path.join(root, 'public', 'world-cutscene-travel.js'), 'utf8');
ok('tunnel lines connect colosseum and reef both ways', /colosseum: \[[^\]]*'reef'/.test(cut) && /reef: \[[^\]]*'colosseum'/.test(cut));
ok('reef legs use the water style (fish cutscene)', cut.includes("reef: 1") && cut.includes("'water'"));

// fishing water: dock school orbits the Reef fishing anchor where anglers cast
{ const dockFish = api.dockSchoolAnchors([900, 900]);
  ok('dock school exists at the fishing anchor', dockFish.length === 24 && dockFish.every(d => d.x === 900 && d.z === 900));
  ok('dock school orbits close enough to read from the dock', dockFish.every(d => d.r >= 5 && d.r <= 13 && d.v >= 0 && d.v <= 2));
  ok('dock school is deterministic', JSON.stringify(api.dockSchoolAnchors([900, 900])) === JSON.stringify(dockFish));
  require(path.join(root, 'public', 'world-fishing.js')); const F2 = global.WorldFishing;
  ok('dock fish carry existing coast reef/pier species', dockFish.every(d => F2.SPECIES[d.species] && F2.SPECIES[d.species].realms.includes('coast') && (F2.SPECIES[d.species].habitat.reef || F2.SPECIES[d.species].habitat.pier)));
  ok('dock school mixes at least five readable species', new Set(dockFish.map(d => d.species)).size >= 5);
  ok('dockSpecies is deterministic and table-bound', api.dockSpecies(3) === api.dockSpecies(3) && !!F2.SPECIES[api.dockSpecies(3)]);
  ok('dock school refuses a missing anchor', api.dockSchoolAnchors(null).length === 0);
  ok('build wires the dock school from the fishing anchor', src.includes('dockSchoolAnchors(dockAnchorPos)') && src.includes('stats.dockFish')); }

// round 2 schooling: bounded deterministic cohesion/dart motion, window-band clamp
{ let sawDart = false, bounded = true; for (let t = 0; t < 80; t += 0.37) { const sm = api.schoolMotion(3, t); if (sm.dartK > 0) sawDart = true; bounded = bounded && sm.dartK >= 0 && sm.dartK <= 1 && sm.spreadK >= 0.72 && sm.spreadK <= 1 && Math.abs(sm.phaseBoost) <= 0.42 && sm.bobK >= 0.7 && sm.bobK <= 1.3; }
  ok('schoolMotion is bounded and produces dart bursts', bounded && sawDart);
  ok('schoolMotion is deterministic', JSON.stringify(api.schoolMotion(3, 7.4)) === JSON.stringify(api.schoolMotion(3, 7.4)));
  ok('clampWindowY keeps fish in the window band', api.clampWindowY(-99) === band.min_m && api.clampWindowY(99) === band.max_m && api.clampWindowY(2.6) === 2.6); }

// finish polish: 3D surface marks, caustics, marine snow, dock ripples, counter-orbit
{ require(path.join(root, 'public', 'world-fishing.js')); const F3 = global.WorldFishing;
  const grunt = api.markPlan(F3.speciesLook('grunt'));
  ok('grunt gets four longitudinal blue stripes + eyes', grunt.stripes.length === 4 && grunt.spots.length === 0 && grunt.eyes.length === 2 && grunt.kind === 'longitudinal' && grunt.color === 0x2f7fe0 && grunt.stripes.every(s => s.z1 > s.z0 && s.width > 0));
  const silverside = api.markPlan(F3.speciesLook('silverside'));
  ok('silverside gets one wide lateral band', silverside.stripes.length === 1 && silverside.kind === 'lateral-band' && silverside.stripes[0].width >= 0.2);
  const mullet = api.markPlan(F3.speciesLook('mullet'));
  ok('mullet stripes are dark and thin, distinct from grunt', mullet.stripes.length === 4 && mullet.color === 0x3f5a4c && mullet.stripes[0].width < grunt.stripes[0].width);
  const grouper = api.markPlan(F3.speciesLook('grouper'));
  ok('grouper gets large blotches on both flanks', grouper.spots.length === 10 && grouper.kind === 'blotch' && grouper.spots.some(s => s.side === -1) && grouper.spots.some(s => s.side === 1) && grouper.spots.every(s => s.r >= 0.09));
  const salmon = api.markPlan(F3.speciesLook('salmon'));
  ok('salmon gets small upper-flank speckles, distinct from grouper blotches', salmon.spots.length === 12 && salmon.kind === 'speckle' && salmon.spots.every(s => s.r <= 0.07));
  const plain = api.markPlan(F3.speciesLook('yellowtail'));
  ok('unmarked species keep eyes only (no invented markings)', plain.stripes.length === 0 && plain.spots.length === 0 && plain.eyes.length === 2 && plain.material.valid === false);
  ok('markPlan refuses a missing look with eyes-only fallback', api.markPlan(null).stripes.length === 0 && api.markPlan(null).eyes.length === 2);
  ok('unknown mark kinds fail closed instead of guessing a pattern', api.markPlan({ mark: { kind: 'plaid', color: 1, stripes: [{ fy: 0, width: 0.1, z0: -0.5, z1: 0.5 }] } }).stripes.length === 0 && api.markMaterial({ mark: { kind: 'plaid', color: 1 } }).valid === false);
  ok('mark material slot binds named pigment recipes with renderer params', api.markMaterial(F3.speciesLook('grunt')).recipe === 'pigment-matte' && api.markMaterial(F3.speciesLook('grunt')).params.metalness === 0 && api.markMaterial(F3.speciesLook('silverside')).recipe === 'pigment-sheen' && grunt.material.valid === true);
  ok('surfacePoint sits on the slice surface (flank, ridge, closed ends)', Math.abs(api.surfacePoint(0, 0).x - 1.015) < 1e-9 && api.surfacePoint(0, 0).y === 0 && api.surfacePoint(0, Math.PI / 2).y > 1.1 && api.surfacePoint(1, 0).x === 0 && api.surfacePoint(-1, 0).x === 0);
  ok('flankAngle maps flank height to slice angles per side', api.flankAngle(0, 1) === 0 && Math.abs(api.flankAngle(0, -1) - Math.PI) < 1e-9 && api.flankAngle(0.5, 1) > 0 && api.flankAngle(0.5, -1) > Math.PI / 2);
  ok('taperK mirrors the body taper (blunt head, narrow peduncle)', Math.abs(api.taperK(1) - 0.82) < 1e-9 && Math.abs(api.taperK(-1) - 0.45) < 1e-9 && api.taperK(0) === 1);
  ok('shapeK is the slice cross-section function (full amidships, closed at both ends)', api.shapeK(0) === 1 && api.shapeK(1) === 0 && api.shapeK(-1) === 0 && Math.abs(api.shapeK(0.5) - Math.sqrt(0.75) * 0.91) < 1e-9 && api.shapeK(99) === 0);
  ok('mark plans are perf-bounded (max 16 marks per fish)', ['grunt', 'grouper', 'salmon', 'riverTrout', 'voidEel'].every(id => { const p = api.markPlan(F3.speciesLook(id)); return p.stripes.length + p.spots.length + p.eyes.length <= 16; }));
  ok('build uses stacked-slice bodies with baked shading', src.includes('sliceFishGeometry') && src.includes('vertexColors: true'));
  ok('mark patches share the body slice surface function', src.includes('var yk = sliceYk(fz, sa)') && src.includes('markPatternGeometry') && src.includes('surfacePoint(fz, a0')); 
  const ca = api.causticAnchors(total);
  ok('caustic patches span the line at window distance', ca.length === 40 && ca.every(c => c.s > 0 && c.s < total && c.lateral_m >= 4 && c.lateral_m <= 10));
  let minGap = Infinity; for (let i = 1; i < ca.length; i++) minGap = Math.min(minGap, ca[i].s - ca[i - 1].s);
  ok('caustic scatter keeps proven minimum spacing (>= 4 m)', minGap >= 4 * U);
  let snowOk = true; for (let t = 0; t < 60; t += 0.41) { const d = api.snowDrift(2.3, t); snowOk = snowOk && Math.abs(d.dx) <= 0.9 && Math.abs(d.dz) <= 0.9 && d.dy <= 0 && d.dy >= -3.2; }
  ok('marine snow drift is bounded and sinks slowly', snowOk);
  let ripOk = true, ripMax = 0; for (let t = 0; t < 40; t += 0.37) { const r = api.ripplePhase(0.37, t); ripOk = ripOk && r.scale >= 0.55 && r.scale <= 3.55 && r.opacity >= 0 && r.opacity <= 0.85; ripMax = Math.max(ripMax, r.opacity); }
  ok('dock ripples expand and fade within readable bounds', ripOk && ripMax > 0.8 && JSON.stringify(api.ripplePhase(0.37, 3.3)) === JSON.stringify(api.ripplePhase(0.37, 3.3)));
  const dock2 = api.dockSchoolAnchors([900, 900]);
  ok('a third of the dock school counter-orbits', dock2.filter(d => d.dir === -1).length === 8 && dock2.every(d => d.dir === 1 || d.dir === -1));
  ok('build wires surface marks, caustics, snow, ripples, atlantis beam', src.includes('reef-fish-marks-') && src.includes('reef-fish-eyes') && src.includes('reef-caustics') && src.includes('reef-marine-snow') && src.includes('reef-dock-ripple') && src.includes('atlantis-ring-beam') && src.includes('stats.marks') && !src.includes('reef-fish-stripes') && !src.includes('TorusGeometry(1, 0.055'));
  ok('detail pass wires dock hut, sub hatch, elevator portal', src.includes('reef-dock-hut') && src.includes('reef-sub-hatch') && src.includes('atlantis-elevator'));
  ok('loop 2 terrain pass clusters coral beds, kelp groves, dock rock apron and path edging', src.includes('coralBeds') && src.includes('kelpGroves') && src.includes('reef-dock-terrain') && src.includes('terrain: 12') && src.includes('atlantisPlan().slabs * 3'));
  ok('loop 3 boats pass wires sub hull detail, mooring, wake foam and the moored tender', src.includes('reef-sub-hull-band') && src.includes('reef-sub-bow-plane') && src.includes('reef-sub-rudder') && src.includes('reef-mooring-line') && src.includes('reef-sub-wake-ring') && src.includes('reef-moored-tender') && src.includes('reef-tender-canopy') && src.includes('boats: 1') && src.includes('mooring: 6'));
  ok('seabed caustics are shader-lit web pools, flat-disc breath gone', src.includes('c_voroEdge') && src.includes('exp(-vDepth * 0.34)') && src.includes('aSeed') && src.includes('uniforms.uTime.value = t') && !src.includes('0.12 + (0.5 + 0.5 * Math.sin(t * 0.7)) * 0.09') && !src.includes('color: 0xbff2ff'));
  ok('loop 2 ripples use thick offset rings', src.includes('RingGeometry(0.72, 1, 40)') && src.includes('[[-4, 0], [3, -3], [2, 4]]')); }
// water-fish pass: swim cycles, startle, dock reaction, pond anchors/fish
{ let states = new Set(), bounded = true;
  for (let t = 0; t < 120; t += 0.31) { const c = api.swimCycle(1.7, t, 1.2, 0); states.add(c.state); bounded = bounded && c.speedK >= 0.3 && c.speedK <= 3 && c.beatHz > 0 && c.beatHz <= 10 && c.tailAmp >= 0.2 && c.tailAmp <= 1.05 && Math.abs(c.pitch) <= 0.15 && Math.abs(c.roll) <= 0.2 && c.lift >= 0 && c.lift <= 0.2; }
  ok('swimCycle visits idle/cruise/dart within bounds', states.has('idle') && states.has('cruise') && states.has('dart') && bounded);
  ok('swimCycle is deterministic and startle forces dart', JSON.stringify(api.swimCycle(2, 5, 1, 0)) === JSON.stringify(api.swimCycle(2, 5, 1, 0)) && api.swimCycle(2, 5, 1, 1).state === 'dart' && api.swimCycle(2, 5, 1, 1).speedK > api.swimCycle(2, 5, 1, 0).speedK);
  ok('startleK decays from 1 at 4 m to 0 at 24 m', api.startleK(0) === 1 && api.startleK(4) === 1 && api.startleK(24) === 0 && api.startleK(14) > 0.4 && api.startleK(14) < 0.6);
  ok('dockReact gathers fish during a fight, neutral otherwise', api.dockReact({ phase: 'fighting' }).speedK > 1 && api.dockReact({ phase: 'fighting' }).radiusK < 1 && api.dockReact(null).speedK === 1 && api.dockReact({ phase: 'idle' }).radiusK === 1);
  ok('pondMask mirrors shader thresholds (bounded 0..1)', [0, 500, -900, 3000].every(x => { const m = api.pondMask('forest', x, x * 0.7); return m >= 0 && m <= 1; }) && api.tvNoise(3.3, 7.7) >= 0 && api.tvNoise(3.3, 7.7) <= 1);
  const pa = api.pondAnchors({ centers: [{ id: 'forest', kind: 'forest', x: 4200, z: 250 }, { id: 'darkforest', kind: 'swamp', x: -7600, z: -2500 }], radius: 420, step: 12, maxPerCenter: 3, heightAt: () => 10, normalYAt: () => 1 });
  ok('pondAnchors finds separated flat puddle spots, bounded', pa.length >= 2 && pa.length <= 6 && pa.every(a => a.score > 0.4 && a.y === 10));
  ok('pondAnchors refuses steep ground', api.pondAnchors({ centers: [{ id: 'forest', kind: 'forest', x: 4200, z: 250 }], heightAt: () => 0, normalYAt: () => 0.2 }).length === 0);
  const pf = api.pondFishPlan(pa);
  require(path.join(root, 'public', 'world-fishing.js')); const F4 = global.WorldFishing;
  ok('pond fish use existing species, five per pond, tight orbit', pf.length === pa.length * 5 && pf.every(f => !!F4.SPECIES[f.species] && f.r <= 1.9 && f.sc <= 0.55));
  ok('build wires pond fish, swim cycles, startle and dock reaction', src.includes('pondFishPlan(anchorsP)') && src.includes('pond-fish-ripple') && src.includes('swimCycle(f.ph') && src.includes('startleK(Math.hypot') && src.includes('dockReact(fishState)') && src.includes('stats.pondFish'));
  // fish visual fix (2026-12-02): true fish size, flat forked tails/fins, small eyes, spread schools
  ok('fish are true reef-fish size with flat forked tails and fins', pf.every(f => f.sc <= 0.36) && api.dockSchoolAnchors([900, 900]).every(d => d.sc <= 0.6) && src.includes('finBlade') && src.includes('sc: 0.2 + (i % 5) * 0.045') && src.includes('SphereGeometry(0.045') && !src.includes('ConeGeometry(0.46, 0.85') && !src.includes('ConeGeometry(0.3, 0.6'));
  ok('schools spread with along-line offsets so fish separate', src.includes('sOff') && src.includes('r: 2.4 + (i % 6) * 0.55'));
  ok('fish respond to the shared wave-field current, bounded', src.includes('WV.currentAt') && src.includes('curBoost') && src.includes('0.5 * U'));
  ok('current sampling is staggered for FPS (every 3rd tick per fish)', src.includes('(tickN + i) % 3') && src.includes('f.curDrift')); }
// underwater pass (2026-12-03): deeper water, sleek glass, dragon serpent, broken ships
{ const sp = api.serpentPlan(total, U);
  ok('serpent plan is a long segmented body clear of the tube', sp.segments >= 20 && sp.length_m >= 20 && sp.lateral_m >= 18 && sp.fins >= 6);
  let clear = true, bounded = true;
  for (let t = 0; t < 120; t += 0.53) for (let sgi = 0; sgi < sp.segments; sgi++) { const pose = api.serpentPose(sp, sgi, t); clear = clear && pose.lateral_m >= 16; bounded = bounded && Math.abs(pose.s_m) <= 90 && pose.y_m >= 3 && pose.y_m <= 6.5 && pose.scale > 0.3 && pose.scale <= 1; }
  ok('serpent pose never crosses inside 16 m of the tube centre', clear);
  ok('serpent pose is bounded (patrol, height, taper)', bounded);
  ok('serpent pose is deterministic', JSON.stringify(api.serpentPose(sp, 4, 9.1)) === JSON.stringify(api.serpentPose(sp, 4, 9.1)));
  const wp = api.wreckPlan(total, U);
  ok('two big broken ships rest clear of the tube', wp.length === 2 && wp.every(w => w.length_m >= 24 && w.lateral_m >= 22 && w.s_frac > 0 && w.s_frac < 1));
  ok('each wreck has breaches and three named compartments with loot', wp.every(w => w.breaches >= 2 && w.loot >= 4 && ['cargo', 'cabin', 'engine'].every(c => w.compartments.includes(c))));
  const dp = api.depthPlan(total, U);
  ok('depth plan bounds surface, backdrop and particles', dp.surfaceSegs >= 10 && dp.backdropSegs >= 12 && dp.backdrop_lat_m >= 40 && dp.snow <= 200 && dp.bubbles <= 160 && dp.surface_y_m > 5.5);
  ok('build wires surface-from-below, deep backdrop, serpent and wrecks', src.includes('reef-surface-from-below') && src.includes('reef-deep-backdrop') && src.includes('reef-dragon-serpent') && src.includes('reef-wreck-a') && src.includes('reef-wreck-b') && src.includes('stats.wreckAnchors') && src.includes('serpentPose(sPlan'));
  ok('wrecks are merged static geometry with door-gap bulkheads', src.includes('wreckGeometry') && src.includes('mergeGeos(hull)') && src.includes('lintel over the door') && src.includes('hull breach'));
  const sb = api.seabedPlan(total, U);
  ok('seabed plan is bounded and seats dressing below the tube floor', sb.width_m >= 80 && sb.step_m <= 4 && sb.cross >= 13 && sb.floor_y_m < -0.8 && sb.rocks <= 220 && sb.mounds <= 120);
  ok('serpent profile tapers from neck to tail within bounds', api.serpentProfile(0).radius_m > api.serpentProfile(1).radius_m && api.serpentProfile(0.5).radius_m >= api.serpentProfile(0).radius_m && [0, 0.25, 0.5, 0.75, 1].every(k => api.serpentProfile(k).radius_m > 0.1 && api.serpentProfile(k).radius_m < 0.85 && api.serpentProfile(k).fin_m > 0.1));
  ok('wreck detail plan names ribs, strakes, growth and shafts', api.wreckDetailPlan(wp[0]).ribs >= 6 && api.wreckDetailPlan(wp[0]).strakes === 3 && api.wreckDetailPlan(wp[0]).growth >= 40 && api.wreckDetailPlan(wp[0]).shafts === wp[0].breaches && api.wreckDetailPlan(wp[0]).compartments === 3);
  ok('quality rebuild wires sculpted seabed, rock arches and seated coral', src.includes('reef-seabed') && src.includes('reef-seabed-rocks') && src.includes('reef-sand-mounds') && src.includes('rockArchGeometry') && src.includes('arch centre on the tube centre') && src.includes('seabedYAt'));
  ok('quality rebuild serpent is a tapered tube with dorsal membrane and wake', src.includes('serpentTubeGeometry') && src.includes('reef-serpent-dorsal-membrane') && src.includes('reef-serpent-tail-fan') && src.includes('reef-serpent-wake') && src.includes('updateSerpent(t)') && !src.includes('SphereGeometry(0.85, 10, 8)'));
  ok('quality rebuild wrecks have hull language, growth, shafts and mounds', src.includes('bow stem post') && src.includes('rounded stern') && src.includes('exposed ribs') && src.includes('-growth') && src.includes('-light-shafts') && src.includes('-sand-mound') && src.includes('-breach-light'));
  ok('sleek glass: slim ribs, clearcoat domes and cab, host tube polished', src.includes('TorusGeometry(4.05, 0.055') && src.includes('clearcoat: 0.6') && !src.includes('TorusGeometry(4.05, 0.1') && fs.readFileSync(path.join(root, 'public', 'world-main.js'), 'utf8').includes("m.name === 'glass_tube'"));
  ok('light rays are tapered gradient shafts, not flat cards', src.includes('rayTex') && src.includes('1.2 - 0.75 * rk') && src.includes('AdditiveBlending'));
  ok('deeper water colour in the host underwater overlay', fs.readFileSync(path.join(root, 'public', 'world-main.js'), 'utf8').includes('linear-gradient(180deg,rgba(24,110,142,0.30),rgba(4,44,78,0.46))')); }
// water-fish pass (2026-12-05): pond fish stay under the surface disc; band clamp runs last
{ let below = true; for (let t = 0; t < 60; t += 0.37) for (let ph = 0; ph < 6.3; ph += 0.9) below = below && api.pondFishCenterU(t, ph) + 0.34 * 0.395 < api.pondSurfaceU() && api.pondFishCenterU(t, ph) - 0.34 * 0.32 > 0;
  ok('pond fish centres keep the largest body top below the pond surface', below && api.pondSurfaceU() === 0.3);
  ok('pond surface disc and ripple ring share one waterline', src.includes('a.y + pondSurfaceU() * U') && !src.includes('a.y + 0.16 * U'));
  ok('line-school band clamp runs after current drift and swim lift', src.includes('clampWindowY((y - _tb) / U)') && src.indexOf('clampWindowY((y - _tb) / U)') > src.indexOf('y += cyc.lift')); }
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
