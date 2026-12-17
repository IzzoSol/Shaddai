/* world-reef-fish.js — undersea line life (2026-11-28).
 * Israel: "you can see the fish when you're taking it thru the window since you're going thru
 * the water and you end up at an elevator to go up to the reef city".
 * The physical glass tube (bootReef in world-main.js) had no fish mesh — only the tunnel-line
 * cutscene showed CSS silhouettes. This module adds instanced low-poly fish schools + a whale +
 * rising bubbles OUTSIDE the tube along window.__reefLine, teal glow strips so the water reads
 * through the train windows, and arrival signage at both ends (Reef City elevator / shore).
 * Code-built originals (no fish GLB exists in the served set; salmon is a fishing icon/species,
 * not a mesh). Round 3 (2026-11-28, Israel: "real coral and water around the train ... a
 * submarine dock ... an Atlantian city"): layered coral formations + rock arches + kelp +
 * light rays along the span, schools pinned to the train window band, a submarine dock with
 * a berthed sub, and Atlantian dressing (columns, domed pavilion, statues, paved slabs) on
 * city surfaces only — reef home GLBs untouched. Animation only while the player is near the
 * line. Off switch: ?reeffish=0.
 * API: .schoolAnchors/.coralAnchors/.archAnchors/.dockPlan/.atlantisPlan/.windowBand (pure) · .stats()
 */
(function (root) {
  'use strict';

  // pure: deterministic school anchors along the line (s in world units, side ±1, lateral metres)
  // round 2 (2026-11-28): 13 schools hugging the window sightlines (8–12 m lateral), 16–24 fish
  // each, so the water reads populated from the train. Still instanced; still proximity-gated.
  // lane5 refill-2 (2026-12-01): window-view frame showed coral/kelp but no discernible fish —
  // laterals tightened to 8–10.4 m (still outside the tube) so schools sit closer to the glass.
  // underwater pass (2026-12-03, Izzo: "more fish"): 15 schools, 18–26 fish each (330 total).
  // Draws unchanged (same instanced body/tail/fin/eye meshes); only instance counts grow.
  function schoolAnchors(total, U) {
    var out = [], schools = 15;
    for (var i = 0; i < schools; i++) {
      var s = total * (0.05 + 0.8 * (i / (schools - 1)));
      out.push({ s: s, side: i % 2 ? 1 : -1, lateral_m: 8 + (i % 3) * 1.2, fish: 18 + (i % 3) * 4, speed: 0.45 + (i % 4) * 0.12 });
    }
    return out;
  }
  // pure: dragon serpent plan (2026-12-03, Izzo: "add the dragon serpent into the water/reef
  // area"). One long undulating body patrolling beside the line, always >= 16 m from the tube
  // centre so it never crosses the glass. Presentation only — no combat numbers here.
  function serpentPlan(total, U) {
    return { s_frac: 0.47, side: 1, lateral_m: 21, y_m: 4.8, segments: 30, length_m: 28, wave_m: 2.6, fins: 9, speed: 0.16 };   // patrol centre clear of wreck B (0.63): 96 m gap > 60 m patrol + 28 m body
  }
  // pure: serpent segment pose at time t — bounded sine undulation along the body, head
  // leading a slow along-line patrol. Returns metres in line space (s, lateral, y).
  function serpentPose(plan, seg, t) {
    var k = plan.segments > 1 ? seg / (plan.segments - 1) : 0;   // 0 head .. 1 tail
    var patrol = Math.sin(t * plan.speed) * 60;                    // ±60 m along-line patrol
    var wave = Math.sin(t * 1.15 - k * 7.5) * plan.wave_m * (0.35 + k * 0.65);
    var lift = Math.sin(t * 0.8 - k * 9) * 1.5 * (0.3 + k * 0.7);
    return {
      s_m: patrol - k * plan.length_m,
      lateral_m: plan.lateral_m + wave,
      y_m: plan.y_m + lift,
      yaw: Math.cos(t * 1.15 - k * 5.2) * 0.5,
      scale: 1 - k * 0.55
    };
  }
  // pure: broken-ship wrecks (2026-12-03, Izzo: "big broken ships with interior compartments
  // you can swim or submarine into and explore"). Two hulls resting off the line, each with
  // hull breaches and named interior compartments (cargo hold, cabin, engine room) carrying
  // loot/interior detail. Lateral >= 22 m keeps them clear of the tube and train path.
  function wreckPlan(total, U) {
    return [
      { id: 'reef-wreck-a', s_frac: 0.34, side: -1, lateral_m: 24, length_m: 34, beam_m: 9, yaw_off: 0.55, breaches: 2, loot: 8, compartments: ['cargo', 'cabin', 'engine'] },
      { id: 'reef-wreck-b', s_frac: 0.63, side: 1, lateral_m: 27, length_m: 28, beam_m: 8, yaw_off: -0.7, breaches: 3, loot: 6, compartments: ['cargo', 'cabin', 'engine'] }
    ];
  }
  // pure: underwater depth dressing plan — surface sheet seen from below + deep backdrop
  // segments so distance reads as deep water instead of a flat backdrop.
  function depthPlan(total, U) {
    return { surfaceSegs: 14, surface_y_m: 6.05, backdropSegs: 16, backdrop_lat_m: 70, snow: 160, bubbles: 128 };
  }
  // pure: sculpted reef floor plan (quality rebuild 2026-12-03). The floor is built by
  // this module along the reef line so coral, track, arches and wrecks sit on sand/rock
  // instead of floating over a flat stand-in plane.
  function seabedPlan(total, U) {
    return { width_m: 96, step_m: 1.5, cross: 17, floor_y_m: -0.95, ripple_m: 0.04, rocks: 180, mounds: 96 };
  }
  // pure: dragon-serpent body profile — a tapered tube, not a chain of spheres. k is
  // 0 at the neck/head joint and 1 at the tail tip; radius stays bounded for the tube build.
  function serpentProfile(k) {
    var kk = Math.max(0, Math.min(1, +k || 0));
    var radius = 0.14 + (1 - kk) * 0.54 + Math.sin(kk * Math.PI) * 0.38;
    return { radius_m: radius, widthK: 0.78, heightK: 1.08, fin_m: 0.16 + Math.pow(Math.sin(kk * Math.PI), 1.2) * 0.39 };
  }
  // pure: wreck detail budget — hull ribs/strakes/growth/shafts are named so tests can
  // prove the ships are built as hulls with readable compartments, not boxes.
  function wreckDetailPlan(wp) {
    return { ribs: 7, strakes: 3, growth: 46, shafts: wp ? wp.breaches : 0, compartments: wp ? wp.compartments.length : 0 };
  }
  // pure: the Colosseum -> Reef route as the player rides it (readout for proof/tests)
  function routeStops() {
    return [
      { id: 'colosseum', name: 'Colosseum Underground', step: 'board' },
      { id: 'shore', name: 'Reef Line Shore', step: 'underwater' },
      { id: 'reef', name: 'Reef City', step: 'arrive' },
      { id: 'reef-elevator', name: 'Reef City Elevator', step: 'elevator-up' }
    ];
  }
  // pure: the reef train's window band (metres above the tube floor line): capsule cars carry
  // their window band centred at 2.6 m (world-main reefTrain), so schools and coral that must
  // read THROUGH the windows live in this height band at window sightline distance.
  function windowBand() { return { min_m: 2.05, max_m: 3.15, centre_m: 2.6 }; }
  // pure: coral formation anchors along the underwater span (round 3, Israel: "real coral and
  // water around the train"). Clusters sit 5.5-13 m off the tube on both sides so they fill
  // the window view without touching the glass; kinds cycle staghorn/brain/fan/anemone/kelp.
  function coralAnchors(total, U) {
    var out = [], kinds = ['staghorn', 'brain', 'fan', 'anemone', 'kelp'], n = 30;
    for (var i = 0; i < n; i++) {
      out.push({ s: total * (0.04 + 0.82 * (i / (n - 1))), side: i % 2 ? 1 : -1, lateral_m: 5.5 + (i % 4) * 2.2, kind: kinds[i % kinds.length], n: 8 + (i % 3) * 3 });
    }
    return out;
  }
  // pure: rock arches spanning the tube (the train passes under them)
  function archAnchors(total, U) {
    var out = [];
    for (var i = 0; i < 9; i++) out.push({ s: total * (0.1 + 0.72 * (i / 8)) });
    return out;
  }
  // pure: submarine dock plan at the reef end (Israel: "we can make a submarine dock")
  function dockPlan() { return { s_m: 38, lateral_m: 16, arms: 2, posts: 8, berths: 2, sign: 'SUBMARINE DOCK' }; }
  // pure: Atlantian city dressing plan (city surfaces only; reef home GLBs untouched)
  function atlantisPlan() { return { columns: 12, ring_r_m: 9, statues: 4, slabs: 18, pavilion: 1 }; }
  // pure: round-4 motion polish — deterministic sway/pulse phases so kelp, fans, anemone
  // tips and light rays move in the current without per-instance state or Math.random.
  function swayPhase(seed, t) { return Math.sin(t * 0.9 + seed * 1.7) * 0.14 + Math.sin(t * 0.37 + seed) * 0.06; }
  function tipPulse(seed, t) { return 1 + Math.sin(t * 2.1 + seed * 2.3) * 0.28; }
  function rayBreath(t) { return 0.07 + (0.5 + 0.5 * Math.sin(t * 0.45)) * 0.06; }
  // pure: deterministic schooling — cohesion tightens during short dart bursts, then relaxes;
  // phaseBoost is a bounded offset so angular motion never jumps when the burst starts/ends.
  function schoolMotion(seed, t) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 0.31 + seed * 1.91) * Math.sin(t * 0.113 + seed * 0.7);
    var dartK = Math.max(0, Math.min(1, (pulse - 0.72) / 0.28));
    return { dartK: dartK, spreadK: 1 - dartK * 0.28, phaseBoost: Math.sin(t * 0.9 + seed * 2.17) * (0.12 + dartK * 0.3), bobK: 0.7 + dartK * 0.6 };
  }
  function clampWindowY(yM) { var b = windowBand(); return Math.max(b.min_m, Math.min(b.max_m, yM)); }
  // pure: pond waterline in U above the pond bed — the surface disc and ripple ring
  // share this height so the painted puddle has one waterline (water-fish pass).
  function pondSurfaceU() { return 0.3; }
  // pure: pond fish centre height in U above the bed — stays below the surface disc
  // with the body top clear of the waterline at every bob phase.
  function pondFishCenterU(t, ph) { return 0.14 + Math.sin((+t || 0) * 1.6 + (+ph || 0)) * 0.02; }   // slim-profile top (0.395·sc ≤ 0.134) stays under the 0.3 surface; belly stays over the bed
  // pure: swim-cycle states (water-fish pass 2026-12-02) — original rebuild of the
  // idle/swim/dart creature-state pattern: a deterministic per-fish cycle so fish
  // hover, cruise, then burst, with tail beat and body pitch/roll following state.
  // startle (0..1) from a near player/train forces the dart state. All outputs bounded.
  function startleK(distanceM) { var d = Math.max(0, +distanceM || 0); if (d <= 4) return 1; if (d >= 24) return 0; var x = (d - 4) / 20; return 1 - x * x * (3 - 2 * x); }
  function swimCycle(seed, t, swimK, startle) {
    var sk = Math.max(0.4, Math.min(2.2, +swimK || 1)), st = Math.max(0, Math.min(1, +startle || 0));
    var ph = (((t || 0) / 9 + (seed || 0) * 0.37) % 1 + 1) % 1;
    var state = st > 0.35 ? 'dart' : (ph < 0.22 ? 'idle' : (ph < 0.82 ? 'cruise' : 'dart'));
    var speedK = state === 'idle' ? 0.35 : (state === 'cruise' ? 1 : 1.9);
    speedK *= 1 + st * 0.8;
    return { state: state, speedK: Math.min(3, speedK), beatHz: (state === 'idle' ? 1.1 : (state === 'cruise' ? 2.2 : 4.2)) * sk, tailAmp: (state === 'idle' ? 0.22 : (state === 'cruise' ? 0.5 : 0.85)) + st * 0.15, pitch: state === 'dart' ? 0.12 : (state === 'idle' ? -0.03 : 0.04), roll: state === 'dart' ? 0.16 : 0.06, lift: state === 'idle' ? 0.04 : (state === 'dart' ? 0.14 : 0.08) };
  }
  // pure: dock school reacts to the fishing fight — fish gather and dart while a fish
  // is on, scatter briefly on the catch card. Presentation only; fight numbers untouched.
  function dockReact(fishState) {
    if (!fishState) return { speedK: 1, radiusK: 1, tailK: 1 };
    if (fishState.phase === 'fighting') return { speedK: 1.6, radiusK: 0.75, tailK: 1.5 };
    if (fishState.catchCard) return { speedK: 1.3, radiusK: 1.25, tailK: 1.3 };
    return { speedK: fishState.near ? 1.1 : 1, radiusK: 1, tailK: 1 };
  }
  // pure: CPU mirror of the terrain shader hash noise (world-terrain-v4 tvH/tvN) so
  // pond fish anchor to the same puddle noise the ground shader paints.
  function tvHash(x, y) { var px = x * 127.1, py = y * 311.7; px = px - Math.floor(px); py = py - Math.floor(py); var d = px * (px + 34.5) + py * (py + 34.5); px += d; py += d; var r = px * py; return r - Math.floor(r); }
  function tvNoise(x, y) { var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy); var a = tvHash(ix, iy), b = tvHash(ix + 1, iy), c = tvHash(ix, iy + 1), d = tvHash(ix + 1, iy + 1); return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy; }
  function pondNoise(kind, x, z) { return kind === 'swamp' ? tvNoise(x * 0.005 + 23, z * 0.005 + 23) : tvNoise(x * 0.006 + 11, z * 0.006 + 11); }
  function pondMask(kind, x, z) { var pn = pondNoise(kind, x, z), lo = kind === 'swamp' ? 0.47 : 0.57, hi = kind === 'swamp' ? 0.55 : 0.62; var v = Math.max(0, Math.min(1, (pn - lo) / (hi - lo))); return v * v * (3 - 2 * v); }
  // pure: deterministic pond anchors — grid-search each centre for flat ground where
  // the shader puddle mask is strong, keep the best separated spots. Bounded counts.
  function pondAnchors(opts) {
    opts = opts || {}; var centers = opts.centers || [], heightAt = opts.heightAt || function () { return 0; }, normalYAt = opts.normalYAt || function () { return 1; };
    var radius = opts.radius || 260, step = opts.step || 10, maxPer = opts.maxPerCenter || 3, minSep = opts.minSep || 46, out = [];
    centers.forEach(function (c) {
      var kind = c.kind === 'swamp' ? 'swamp' : 'forest', cand = [];
      for (var dx = -radius; dx <= radius; dx += step) for (var dz = -radius; dz <= radius; dz += step) {
        if (dx * dx + dz * dz > radius * radius) continue;
        var x = c.x + dx, z = c.z + dz, mask = pondMask(kind, x, z); if (mask < 0.55) continue;
        var ny = normalYAt(x, z), flo = kind === 'swamp' ? 0.86 : 0.9, fhi = kind === 'swamp' ? 0.96 : 0.97;   // the shader's own flat gates (fl/fl7)
        var fx2 = Math.max(0, Math.min(1, (ny - flo) / (fhi - flo))), flatK = fx2 * fx2 * (3 - 2 * fx2);
        if (!(flatK > 0.25)) continue;
        cand.push({ x: x, z: z, y: heightAt(x, z), score: mask * flatK });
      }
      cand.sort(function (a, b) { return b.score - a.score; });
      var kept = [];
      cand.forEach(function (p) { if (kept.length >= maxPer) return; for (var i = 0; i < kept.length; i++) { var ddx = p.x - kept[i].x, ddz = p.z - kept[i].z; if (ddx * ddx + ddz * ddz < minSep * minSep) return; } kept.push(p); });
      kept.forEach(function (p, i) { out.push({ id: (c.id || kind) + '-' + i, kind: kind, x: p.x, z: p.z, y: p.y, score: p.score }); });
    });
    return out;
  }
  // pure: mini-pond fish plan — small existing species only (silverside/goldenCarp
  // looks), five fish per pond, tight orbit so they stay inside the painted puddle.
  function pondFishPlan(anchors) {
    var out = [], ids = ['silverside', 'goldenCarp', 'silverside', 'riverTrout', 'silverside'];
    (anchors || []).forEach(function (a, ai) { for (var i = 0; i < 5; i++) out.push({ pond: a, ai: ai, species: ids[(ai + i) % ids.length], ph: (i * 2.399 + ai * 1.7) % (Math.PI * 2), r: 0.9 + (i % 3) * 0.45, sc: 0.22 + (i % 3) * 0.06, speed: 0.5 + (i % 3) * 0.14 }); });   // fish visual fix: 0.41–0.64 m pond fish inside a ~4 m puddle
    return out;
  }
  // pure: fish visible where fishing happens — a small deterministic school orbiting the Reef
  // fishing anchor (ocean dock) so anglers see fish in the water before they cast. Offsets are
  // metres from the anchor; the build scales them by U like the line schools.
  // pure: deterministic species cycle for visible schools — only existing coast species that
  // live on reef/pier water in the fishing table (no new species invented here).
  function dockSpecies(i) {
    var ids = [];
    try {
      var S = root.WorldFishing && root.WorldFishing.SPECIES;
      if (S) Object.keys(S).forEach(function (id) { var s = S[id]; if (s.realms.indexOf('coast') >= 0 && (s.habitat.reef || s.habitat.pier)) ids.push(id); });
    } catch (e) { }
    if (!ids.length) ids = ['grunt', 'yellowtail', 'hogfish', 'silverside', 'mullet', 'jack', 'salmon', 'grouper'];
    return ids[((i % ids.length) + ids.length) % ids.length];
  }
  function dockSchoolAnchors(anchor) {
    var pos = anchor && anchor.pos ? anchor.pos : anchor;
    if (!pos || pos.length < 2) return [];
    var out = [];
    for (var i = 0; i < 24; i++) {
      out.push({ x: pos[0], z: pos[1], r: 5 + (i % 4) * 2.6, ph: (i * 2.399) % (Math.PI * 2), sc: 0.3 + (i % 5) * 0.07, v: i % 3, species: dockSpecies(i), speed: 0.3 + (i % 4) * 0.09, dir: i % 3 === 2 ? -1 : 1 });   // fish visual fix: 0.56–1.08 m dock fish; a third counter-orbits so the dock water reads alive, not a carousel
    }
    return out;
  }
  // pure: 3D surface marks for a species look (fish-surface-marks lane, 2026-12-01).
  // The plan is read from the species' own mark descriptor (world-fishing LOOK), never
  // hand-invented per fish: longitudinal stripes/bands and flank spots/blotches in body
  // fractions (fz: -1 tail .. +1 head; fy: -1 belly .. +1 back). The build turns the plan
  // into surface-conforming patch geometry on the stacked-slice body (see surfacePoint),
  // bound to a named pigment material slot with renderer params. Unknown mark kinds fail
  // closed (eyes only) instead of guessing a pattern. Presentation only.
  var MARK_RECIPES = {
    'pigment-matte': { roughness: 0.55, metalness: 0, emissive: 0x000000, emissiveIntensity: 0 },
    'pigment-sheen': { roughness: 0.38, metalness: 0, emissive: 0x0a1a22, emissiveIntensity: 0.35 }
  };
  var MARK_KINDS = { 'lateral-band': 'pigment-sheen', longitudinal: 'pigment-matte', blotch: 'pigment-matte', speckle: 'pigment-matte', 'pale-spot': 'pigment-matte' };
  function clampN(v, lo, hi) { return Math.max(lo, Math.min(hi, +v || 0)); }
  // pure: bind the fish-mark material slot to a named recipe and emit renderer params.
  // Slots come from the composed body plan (markPlan), recipes are never guessed: an
  // unknown kind returns valid:false with no params.
  function markMaterial(look) {
    var out = { slot: 'fish-mark', recipe: null, valid: false, params: null };
    if (!look) return out;
    var kind = look.mark ? look.mark.kind : ((look.stripe || look.spots) ? 'longitudinal' : null);
    var recipe = kind ? MARK_KINDS[kind] : null;
    if (!recipe || !MARK_RECIPES[recipe]) return out;
    var p = MARK_RECIPES[recipe];
    out.recipe = recipe; out.valid = true;
    out.params = { roughness: p.roughness, metalness: p.metalness, emissive: p.emissive, emissiveIntensity: p.emissiveIntensity, color: look.mark ? look.mark.color : look.fin };
    return out;
  }
  function markPlan(look) {
    var plan = { stripes: [], spots: [], eyes: [{ side: -1 }, { side: 1 }], color: null, kind: null, material: markMaterial(look) };
    if (!look || !plan.material.valid) return plan;
    var m = look.mark;
    if (m) {
      plan.color = m.color; plan.kind = m.kind;
      (m.stripes || []).forEach(function (st) { plan.stripes.push({ fy: clampN(st.fy, -0.85, 0.85), width: clampN(st.width || 0.08, 0.02, 0.3), z0: clampN(st.z0, -0.85, 0.85), z1: clampN(st.z1, -0.85, 0.85) }); });
      (m.spots || []).forEach(function (sp, i) {
        [-1, 1].forEach(function (side) { plan.spots.push({ side: side, fz: clampN(sp.fz, -0.8, 0.8), fy: clampN(sp.fy + (side > 0 ? (i % 2 ? 0.04 : -0.03) : 0), -0.8, 0.8), r: clampN(sp.r || 0.07, 0.03, 0.16) }); });
      });
      return plan;
    }
    // legacy look without a descriptor: keep the old flags readable, nothing invented beyond them
    plan.color = look.fin; plan.kind = 'longitudinal';
    if (look.stripe) plan.stripes = [{ fy: 0, width: 0.12, z0: -0.6, z1: 0.5 }];
    if (look.spots) {
      var zf = [0.3, 0.05, -0.2, -0.42], yf = [0.35, -0.1, 0.2, -0.25];
      for (var si = 0; si < zf.length; si++) { plan.spots.push({ side: -1, fz: zf[si], fy: yf[si], r: 0.08 }); plan.spots.push({ side: 1, fz: zf[si], fy: yf[(si + 2) % yf.length], r: 0.08 }); }
    }
    return plan;
  }
  // pure: dorsal-ridge / flattened-belly factor of the stacked-slice body at a slice angle.
  // The body builder and the mark patches share this exact function, so marks sit on the
  // composed surface instead of floating beside it.
  function sliceYk(fz, sa) { var ridge = Math.exp(-Math.pow(fz - 0.05, 2) / 0.18); return sa > 0 ? 1 + 0.16 * ridge * sa : 0.94; }
  // pure: normalized point on the fish surface (unit radii; the build scales by the profile).
  function surfacePoint(fz, angle, off) { var k = shapeK(fz), ca = Math.cos(angle), sa = Math.sin(angle), o = off || 1.015; return { x: ca * k * o, y: sa * k * sliceYk(fz, sa) * o, z: fz }; }
  // pure: slice angle for a flank height fy on a side (+1 right flank, -1 left flank)
  function flankAngle(fy, side) { var a = Math.asin(clampN(fy, -0.9, 0.9)); return side > 0 ? a : Math.PI - a; }
  // pure: body taper factor at a body fraction (mirrors the build's taperFish so marks hug the hull)
  function taperK(fz) { return fz < 0 ? 1 + fz * 0.55 : 1 - fz * 0.18; }
  // pure: slice cross-section scale at a body fraction — the stacked-slice shape function the
  // body geometry is built from (round cross-section closing at both ends, tapered peduncle).
  function shapeK(fz) { var c = Math.max(-1, Math.min(1, fz)); return Math.sqrt(Math.max(0, 1 - c * c)) * taperK(c); }
  // pure: caustic light patches on the seabed beside the tube (window sightline distance)
  function causticAnchors(total) {
    var out = [];
    for (var i = 0; i < 40; i++) out.push({ s: total * (0.05 + 0.8 * (i / 39)), side: i % 2 ? 1 : -1, lateral_m: 4 + (i % 4) * 1.8, sc: 1.4 + (i % 3) * 0.7, seed: i * 1.61 });
    return out;
  }
  // pure: marine-snow drift — bounded slow sink/sway so the water column reads deep, never noisy
  function snowDrift(seed, t) {
    return { dx: Math.sin(t * 0.21 + seed * 1.3) * 0.9, dy: -((t * 0.07 + seed * 0.37) % 1) * 3.2, dz: Math.cos(t * 0.17 + seed) * 0.9 };
  }
  // pure: dock surface ripple — expanding ring that fades as it grows (fish moving below).
  // Loop 2 readability pass: brighter early phase and a wider final ring so the surface
  // read survives the dock capture angle instead of washing out.
  function ripplePhase(seed, t) {
    var p = ((t * 0.22 + seed * 0.37) % 1 + 1) % 1;
    return { scale: 0.55 + p * 3.0, opacity: (1 - p) * 0.85 };
  }

  var stats = { built: false, fish: 0, schools: 0, draws: 0, signs: 0, active: false };
  var api = { schoolAnchors: schoolAnchors, routeStops: routeStops, windowBand: windowBand, coralAnchors: coralAnchors, archAnchors: archAnchors, dockPlan: dockPlan, atlantisPlan: atlantisPlan, swayPhase: swayPhase, tipPulse: tipPulse, rayBreath: rayBreath, schoolMotion: schoolMotion, clampWindowY: clampWindowY, pondSurfaceU: pondSurfaceU, pondFishCenterU: pondFishCenterU, startleK: startleK, swimCycle: swimCycle, dockReact: dockReact, tvNoise: tvNoise, pondNoise: pondNoise, pondMask: pondMask, pondAnchors: pondAnchors, pondFishPlan: pondFishPlan, dockSchoolAnchors: dockSchoolAnchors, dockSpecies: dockSpecies, markPlan: markPlan, markMaterial: markMaterial, surfacePoint: surfacePoint, flankAngle: flankAngle, sliceYk: sliceYk, taperK: taperK, shapeK: shapeK, causticAnchors: causticAnchors, snowDrift: snowDrift, ripplePhase: ripplePhase, serpentPlan: serpentPlan, serpentPose: serpentPose, serpentProfile: serpentProfile, wreckPlan: wreckPlan, wreckDetailPlan: wreckDetailPlan, depthPlan: depthPlan, seabedPlan: seabedPlan, stats: function () { return stats; } };
  root.WorldReefFish = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  try { if (/[?&]reeffish=0\b/.test(root.location.search)) return; } catch (e) { /* keep going */ }

  var tries = 0;
  var iv = setInterval(function () {
    if (++tries > 900) { clearInterval(iv); return; }
    var D = root.__w3dDebug, L = root.__reefLine;
    if (!D || !D.THREE || !D.scene || !L || !L.at || !L.tileY) return;
    clearInterval(iv); build(D.THREE, D.scene, L);
  }, 1000);

  function build(THREE, scene, L) {
    var U = L.total / Math.max(1, L.length_m);
    var anchors = schoolAnchors(L.total, U);
    var fishList = [];
    anchors.forEach(function (a, ai) {
      // round 3: tighter orbit (<=3 m) so schools never clip the glass, heights pinned to the
      // train window band (2.05-3.15 m) so fish read through the windows from inside the car
      // fish visual fix (2026-12-02): true reef-fish size (0.37–0.71 m bodies) on a wide
      // elongated school (2.4–5.2 m orbits + ±3.5 m along-line offsets + layered heights)
      // so individuals separate instead of overlapping into one blob.
      for (var i = 0; i < a.fish; i++) fishList.push({ a: a, ai: ai, ph: (i * 2.399) % (Math.PI * 2), r: 2.4 + (i % 6) * 0.55, sOff: (((i * 0.618) % 1) - 0.5) * 7, dy: (i % 5) * 0.32, sc: 0.2 + (i % 5) * 0.045, v: i % 3 });
    });
    // fishing water: a dock school at the Reef fishing anchor so fish read where anglers cast
    var dockAnchorPos = null;
    try { var fa = root.WorldFishingHost && root.WorldFishingHost.reefAnchor(); if (fa && fa.pos) dockAnchorPos = fa.pos; } catch (e) { }
    var dockFish = dockAnchorPos ? dockSchoolAnchors(dockAnchorPos) : [];
    dockFish.forEach(function (d) { fishList.push({ dock: d, ph: d.ph, r: d.r, sc: d.sc, v: d.v }); });
    stats.dockFish = dockFish.length;
    // mini ponds (water-fish pass 2026-12-02): small fish in the forest/darkforest
    // puddles the terrain shader paints — anchors found by mirroring that shader's
    // puddle noise on the CPU, so fish sit in real painted ponds, not on dry grass.
    var pondList = [];
    try {
      var T4 = root.__w3dDebug && root.__w3dDebug.terrainV4, LB = (root.WORLD_LAYOUT && root.WORLD_LAYOUT.biomes) || [];
      if (T4 && T4.heightAt) {
        var centers = [];
        [['forest', 'forest'], ['darkforest', 'swamp']].forEach(function (pr) { var b = LB.filter(function (x) { return x.id === pr[0]; })[0]; if (b && b.center) centers.push({ id: pr[0], kind: pr[1], x: b.center[0], z: b.center[1] }); });   // layout centres are already world units
        var anchorsP = pondAnchors({ centers: centers, radius: 420, step: 12, maxPerCenter: 3, heightAt: function (x, z) { return T4.heightAt(x, z); }, normalYAt: function (x, z) { try { var n = T4.normalAt && T4.normalAt(x, z); return n ? n.y : 1; } catch (e) { return 1; } } });
        pondList = pondFishPlan(anchorsP);
        pondList.forEach(function (pf) { fishList.push({ pond: pf, ph: pf.ph, r: pf.r, sc: pf.sc, species: pf.species, v: 0 }); });
        stats.ponds = anchorsP.length; stats.pondAnchors = anchorsP;
      }
    } catch (e) { pondList = []; }
    stats.pondFish = pondList.length;
    var N = fishList.length;
    // fish-look round: species-readable bodies — five tapered profiles from the fishing table's
    // speciesLook (slim / standard / deep / long / eel), species colours on body + fins, forked
    // tails, dorsal + pectoral fins. Presentation only; no species/prices/drops/fight changes.
    function lookOf(f, i) {
      var id = f.species || (f.dock && f.dock.species) || dockSpecies(i);
      var l = null; try { l = root.WorldFishing && root.WorldFishing.speciesLook(id); } catch (e) { }
      return l || { species: id, profile: 'standard', body: 0x9fe8ff, belly: 0xe8f4f8, fin: 0x7fd4e8, tail: 'fork', finK: 1, swimK: 1 };
    }
    var PROFILES = { slim: [0.38, 0.62, 2.1], standard: [0.52, 0.8, 1.7], deep: [0.62, 1.05, 1.35], long: [0.42, 0.66, 2.5], eel: [0.3, 0.42, 3.0] };
    var PKEYS = Object.keys(PROFILES);
    // Stacked-slice body: elliptical cross-sections ("slices") laid along the body axis from a
    // shape function — blunt head, dorsal ridge, flattened belly, narrow peduncle — with baked
    // top/side/belly shading in vertex colours (multiplies the per-instance species colour).
    function sliceFishGeometry(s) {
      var FZ = [-0.96, -0.8, -0.6, -0.38, -0.16, 0.05, 0.26, 0.46, 0.64, 0.8, 0.93], SEG = 10;
      var pos = [], colArr = [], idx = [];
      FZ.forEach(function (fz) {
        var k = shapeK(fz);
        for (var a = 0; a < SEG; a++) {
          var ang = a / SEG * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
          var yk = sliceYk(fz, sa);   // shared with surfacePoint so mark patches hug this exact surface
          pos.push(ca * 0.55 * s[0] * k, sa * 0.55 * s[1] * k * yk, fz * 0.55 * s[2]);
          var shade = sa > 0.35 ? 0.84 : (sa < -0.35 ? 1.16 : 1.0);
          colArr.push(shade, shade, shade);
        }
      });
      for (var r = 0; r < FZ.length - 1; r++) for (var a2 = 0; a2 < SEG; a2++) {
        var i0 = r * SEG + a2, i1 = r * SEG + (a2 + 1) % SEG, i2 = (r + 1) * SEG + a2, i3 = (r + 1) * SEG + (a2 + 1) % SEG;
        idx.push(i0, i2, i1, i1, i2, i3);
      }
      var tailC = pos.length / 3; pos.push(0, 0, -1.02 * 0.55 * s[2]); colArr.push(1, 1, 1);
      var headC = pos.length / 3; pos.push(0, 0, 1.0 * 0.55 * s[2]); colArr.push(1, 1, 1);
      for (var a3 = 0; a3 < SEG; a3++) { idx.push(tailC, (a3 + 1) % SEG, a3); var h0 = (FZ.length - 1) * SEG + a3, h1 = (FZ.length - 1) * SEG + (a3 + 1) % SEG; idx.push(headC, h0, h1); }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      return g;
    }
    var geos = PKEYS.map(function (pk) { return sliceFishGeometry(PROFILES[pk]); });
    // fish visual fix (2026-12-02): flat forked tail + low triangular fins as thin
    // shape blades in the body's YZ plane — cone pyramids read as party hats, not fish.
    function finBlade(pts) {
      var sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
      for (var pi = 1; pi < pts.length; pi++) sh.lineTo(pts[pi][0], pts[pi][1]);
      sh.closePath();
      var g = new THREE.ShapeGeometry(sh, 1); g.rotateY(-Math.PI / 2); return g;   // shape X (back) -> -Z, Y stays up
    }
    var tailGeo = finBlade([[0, 0.07], [-0.18, 0.18], [-0.46, 0.34], [-0.38, 0.12], [-0.3, 0], [-0.38, -0.12], [-0.46, -0.34], [-0.18, -0.18], [0, -0.07]]);   // reef detail pass: deeper fork + swept lobes, same approved silhouette
    var fishMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35, emissive: 0x10333f, emissiveIntensity: 1.0, side: THREE.DoubleSide });   // refill-2: brighter emissive floor so dark species keep a silhouette against dark water
    var bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.38, emissive: 0x10333f, emissiveIntensity: 1.0, vertexColors: true });   // baked slice shading rides the species instance colour
    var byVar = PKEYS.map(function () { return []; });
    fishList.forEach(function (f, i) { f.look = lookOf(f, i); f.v = Math.max(0, PKEYS.indexOf(f.look.profile)); f.slot = byVar[f.v].length; byVar[f.v].push(i); });
    var bodies = geos.map(function (g, vi) { var im = new THREE.InstancedMesh(g, bodyMat, Math.max(1, byVar[vi].length)); im.name = 'reef-fish-bodies-' + vi; im.frustumCulled = false; scene.add(im); return im; });
    var tails = new THREE.InstancedMesh(tailGeo, fishMat, N); tails.name = 'reef-fish-tails'; tails.frustumCulled = false;
    var col = new THREE.Color();
    fishList.forEach(function (f, i) { col.setHex(f.look.body); bodies[f.v].setColorAt(f.slot, col); col.setHex(f.look.fin); tails.setColorAt(i, col); });
    bodies.forEach(function (im) { if (im.instanceColor) im.instanceColor.needsUpdate = true; });
    if (tails.instanceColor) tails.instanceColor.needsUpdate = true;
    scene.add(tails);
    // dorsal fins sized per species (finK), plus pectoral fins so the silhouette reads at distance
    var finGeo = finBlade([[0.22, 0], [0.05, 0.2], [-0.05, 0.25], [-0.14, 0.13], [-0.3, 0.02], [-0.12, 0]]);   // reef detail pass: two-lobed dorsal with a rear notch
    var fins = new THREE.InstancedMesh(finGeo, fishMat, N); fins.name = 'reef-fish-fins'; fins.frustumCulled = false;
    fishList.forEach(function (f, i) { col.setHex(f.look.fin); fins.setColorAt(i, col); });
    if (fins.instanceColor) fins.instanceColor.needsUpdate = true;
    scene.add(fins);
    var pecGeo = finBlade([[0.13, 0], [0.02, 0.08], [-0.08, 0.14], [-0.24, 0.03], [-0.1, -0.01]]);   // reef detail pass: swept pectoral fan
    var pecs = new THREE.InstancedMesh(pecGeo, fishMat, N * 2); pecs.name = 'reef-fish-pectorals'; pecs.frustumCulled = false;
    fishList.forEach(function (f, i) { col.setHex(f.look.fin); pecs.setColorAt(i * 2, col); pecs.setColorAt(i * 2 + 1, col); });
    if (pecs.instanceColor) pecs.instanceColor.needsUpdate = true;
    scene.add(pecs);
    // 3D surface marks (2026-12-01): species patterns as surface-conforming patch geometry
    // on the stacked-slice body — longitudinal stripe/band ribbons and curved spot/blotch
    // patches sampled from surfacePoint (the same shapeK/sliceYk surface the body is built
    // from), one instanced pattern mesh per marked species, bound to the named pigment
    // material slot from markMaterial. No hoops, no protruding blobs; unmarked species
    // keep eyes only. Patterns ride each body matrix like the fins do.
    function markPatternGeometry(plan) {
      var pos = [], idx = [];
      function pushPt(p) { pos.push(p.x, p.y, p.z); return pos.length / 3 - 1; }
      plan.stripes.forEach(function (st) {
        [-1, 1].forEach(function (side) {
          var a0 = flankAngle(st.fy, side), hw = (st.width * 0.5) / Math.max(0.35, Math.abs(Math.cos(a0))), NZ = 18, NA = 4, base = pos.length / 3;
          for (var iz = 0; iz <= NZ; iz++) {
            var tz = iz / NZ, fz = st.z0 + (st.z1 - st.z0) * tz, taper = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, tz))), 0.25);
            for (var ia = 0; ia <= NA; ia++) pushPt(surfacePoint(fz, a0 + (ia / NA * 2 - 1) * hw * taper, 1.02));
          }
          for (var rz = 0; rz < NZ; rz++) for (var ra = 0; ra < NA; ra++) { var i0 = base + rz * (NA + 1) + ra, i1 = i0 + 1, i2 = i0 + NA + 1, i3 = i2 + 1; idx.push(i0, i2, i1, i1, i2, i3); }
        });
      });
      plan.spots.forEach(function (sp) {
        var a0 = flankAngle(sp.fy, sp.side), SEG = 12, RINGS = 3, base = pos.length / 3;
        pushPt(surfacePoint(sp.fz, a0, 1.028));
        for (var ring = 1; ring <= RINGS; ring++) {
          var rr = ring / RINGS;
          for (var sg = 0; sg < SEG; sg++) {
            var th = sg / SEG * Math.PI * 2, dz = Math.cos(th) * rr * sp.r * 0.95, da = Math.sin(th) * rr * sp.r * 1.25 / Math.max(0.4, Math.abs(Math.cos(a0)));
            pushPt(surfacePoint(sp.fz + dz, a0 + da, 1.02 + 0.008 * (1 - rr * rr)));
          }
        }
        for (var sg2 = 0; sg2 < SEG; sg2++) idx.push(base, base + 1 + sg2, base + 1 + (sg2 + 1) % SEG);
        for (var ring2 = 1; ring2 < RINGS; ring2++) {
          var b0 = base + 1 + (ring2 - 1) * SEG, b1 = base + 1 + ring2 * SEG;
          for (var sg3 = 0; sg3 < SEG; sg3++) { var n0 = b0 + sg3, n1 = b0 + (sg3 + 1) % SEG, n2 = b1 + sg3, n3 = b1 + (sg3 + 1) % SEG; idx.push(n0, n2, n1, n1, n2, n3); }
        }
      });
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
      return g;
    }
    var eyeList = [], markBySpecies = {};
    fishList.forEach(function (f, i) {
      var plan = markPlan(f.look), s = PROFILES[f.look.profile] || PROFILES.standard;
      f.markPlan = plan;
      plan.eyes.forEach(function (ey) { eyeList.push({ i: i, side: ey.side, s: s }); });
      if (plan.stripes.length || plan.spots.length) {
        if (!markBySpecies[f.look.species]) markBySpecies[f.look.species] = { plan: plan, list: [] };
        markBySpecies[f.look.species].list.push(i);
      }
    });
    var marks = [], stripeCount = 0, spotCount = 0;
    Object.keys(markBySpecies).forEach(function (sp) {
      var rec = markBySpecies[sp], mp = rec.plan.material.params;
      var mm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: mp.roughness, metalness: mp.metalness, emissive: mp.emissive, emissiveIntensity: mp.emissiveIntensity, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      var im = new THREE.InstancedMesh(markPatternGeometry(rec.plan), mm, rec.list.length);
      im.name = 'reef-fish-marks-' + sp; im.frustumCulled = false;
      col.setHex(rec.plan.color); rec.list.forEach(function (fi, mi) { im.setColorAt(mi, col); });
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      scene.add(im); marks.push({ im: im, list: rec.list });
      stripeCount += rec.plan.stripes.length * rec.list.length; spotCount += rec.plan.spots.length * rec.list.length;
    });
    var eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 5), new THREE.MeshBasicMaterial({ color: 0x0b1c26 }), Math.max(1, eyeList.length)); eyes.name = 'reef-fish-eyes'; eyes.frustumCulled = false;   // fish visual fix: eye ~6% of body height, not a black ball
    scene.add(eyes);
    stats.marks = { stripes: stripeCount, spots: spotCount, eyes: eyeList.length, patterns: marks.length, species: Object.keys(markBySpecies).sort() };
    stats.speciesLooks = {}; fishList.forEach(function (f) { stats.speciesLooks[f.look.species] = 1; }); stats.speciesLooks = Object.keys(stats.speciesLooks).length;
    // whale: one big slow silhouette far off the tube
    var whale = new THREE.Group(); whale.name = 'reef-whale';
    var wBody = new THREE.Mesh(new THREE.CapsuleGeometry(1.6, 7, 4, 10), new THREE.MeshStandardMaterial({ color: 0x1d3a4a, roughness: 0.6, emissive: 0x0a2432, emissiveIntensity: 0.8 }));
    wBody.rotation.x = Math.PI / 2; whale.add(wBody);
    var wTail = new THREE.Mesh(new THREE.ConeGeometry(1.4, 2.4, 4), wBody.material); wTail.rotation.x = -Math.PI / 2; wTail.scale.set(0.2, 1, 1); wTail.position.z = -5.4; whale.add(wTail);
    scene.add(whale);
    // bubbles rising beside the tube (underwater pass 2026-12-03: denser particle field,
    // same single instanced draw — counts live in depthPlan so tests can bound them)
    var NB = depthPlan(L.total, U).bubbles, bubGeo = new THREE.SphereGeometry(0.16, 6, 5);
    var bubbles = new THREE.InstancedMesh(bubGeo, new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.55, depthWrite: false }), NB);
    bubbles.name = 'reef-bubbles'; bubbles.frustumCulled = false; scene.add(bubbles);
    var bubSeed = []; for (var bi = 0; bi < NB; bi++) bubSeed.push({ s: L.total * (0.08 + 0.74 * ((bi * 0.618) % 1)), side: bi % 2 ? 1 : -1, lat: 5 + (bi % 4) * 1.6, ph: (bi * 1.7) % 6.28 });
    // teal glow strips under the tube so the water reads through the windows
    var NG = 60, glow = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 6), new THREE.MeshBasicMaterial({ color: 0x1fb6c9, transparent: true, opacity: 0.5, depthWrite: false }), NG);
    glow.name = 'reef-tube-glow'; glow.frustumCulled = false; scene.add(glow);
    var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
    var fishMats = fishList.map(function () { return new THREE.Matrix4(); });
    var mkLocal = new THREE.Matrix4(), mkWorld = new THREE.Matrix4(), mkPos = new THREE.Vector3(), mkQuat = new THREE.Quaternion(), mkScale = new THREE.Vector3();
    function put(im, i, x, y, z, yaw, sc) { e.set(0, yaw, 0); q.setFromEuler(e); v.set(x, y, z); sv.setScalar(sc); m4.compose(v, q, sv); im.setMatrixAt(i, m4); }
    for (var gi = 0; gi < NG; gi++) { var gp = L.at(L.total * (0.05 + 0.8 * gi / (NG - 1))); put(glow, gi, gp.x, L.tileY(gp.x, gp.z) - 1.2 * U, gp.z, gp.yaw, U); }
    glow.instanceMatrix.needsUpdate = true;
    // ── reef detail pass (2026-12-03): real coral forms + a readable track bed ──
    // Geometry helpers merge transformed primitives into one instanced geometry, so a
    // branching coral colony costs one draw instead of a pile of cone spikes.
    function mergeGeos(parts) {
      var pos = [], nor = [], colr = [];
      parts.forEach(function (part) {
        var g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
        var gg = g.clone(); gg.applyMatrix4(part.m);
        var pa = gg.attributes.position, na = gg.attributes.normal, ca = gg.attributes.color;
        for (var i = 0; i < pa.count; i++) {
          pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
          nor.push(na ? na.getX(i) : 0, na ? na.getY(i) : 1, na ? na.getZ(i) : 0);
          if (ca) colr.push(ca.getX(i), ca.getY(i), ca.getZ(i));
          else if (part.color) colr.push(part.color[0], part.color[1], part.color[2]);
          else colr.push(1, 1, 1);
        }
      });
      var out = new THREE.BufferGeometry();
      out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      out.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
      out.computeBoundingSphere(); return out;
    }
    function xform(x, y, z, rx, ry, rz, sx, sy, sz) {
      var mm = new THREE.Matrix4(), qq = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
      mm.compose(new THREE.Vector3(x || 0, y || 0, z || 0), qq, new THREE.Vector3(sx == null ? 1 : sx, sy == null ? 1 : sy, sz == null ? 1 : sz)); return mm;
    }
    function branchCoralGeometry() {
      // Staghorn colony: an irregular rock foot (not a flat disc), thick tapered
      // branches leaning gently outward, small elongated growing tips, and secondary
      // twigs — close-up frames showed lollipop tips on pancake bases before this.
      var parts = [{ geo: new THREE.DodecahedronGeometry(0.4, 0), m: xform(0, 0.02, 0, 0.3, 0.7, 0.15, 1.15, 0.5, 1.05) },
        { geo: new THREE.DodecahedronGeometry(0.22, 0), m: xform(0.3, 0.0, -0.18, 0.8, 0.2, 0.5, 1, 0.6, 1) },
        { geo: new THREE.DodecahedronGeometry(0.18, 0), m: xform(-0.28, 0.0, 0.2, 0.1, 1.1, 0.9, 1, 0.55, 1) }];
      var branches = [[0, 0.62, 0, 0.05, 0, 0.03, 1.25], [0.22, 0.5, 0.09, 0.3, 0.4, -0.22, 0.95], [-0.2, 0.52, -0.07, -0.26, -0.3, 0.28, 1.0], [0.09, 0.48, -0.22, 0.15, 0.9, -0.36, 0.85], [-0.11, 0.46, 0.2, -0.36, 0.2, 0.18, 0.8], [0.3, 0.36, -0.16, 0.42, 1.2, -0.4, 0.62], [-0.3, 0.38, 0.12, -0.4, -0.8, 0.4, 0.66], [0.05, 0.55, 0.27, 0.38, 1.6, 0.08, 0.72], [-0.05, 0.58, -0.27, -0.18, 2.4, -0.14, 0.78], [0.27, 0.42, 0.22, 0.22, 0.8, -0.46, 0.7]];
      branches.forEach(function (b, bi) {
        parts.push({ geo: new THREE.CylinderGeometry(0.022, 0.085, 1, 5, 1, true), m: xform(b[0], b[1], b[2], b[3], b[4], b[5], 1, b[6], 1) });   // open-ended: caps are embedded/invisible, tris saved
        parts.push({ geo: new THREE.SphereGeometry(0.03, 4, 3), m: xform(b[0] + Math.sin(b[5]) * b[6] * 0.42, b[1] + b[6] * 0.52, b[2] - Math.sin(b[3]) * b[6] * 0.42, 0, 0, 0, 1, 1.9, 1) });   // small elongated growing tip
        if (bi < 7) parts.push({ geo: new THREE.CylinderGeometry(0.012, 0.035, 0.5, 4, 1, true), m: xform(b[0] + 0.1, b[1] + 0.26, b[2] - 0.05, b[3] + 0.42, b[4] + 0.7, b[5] - 0.3, 1, 1, 1) });   // secondary twig
        if (bi < 3) parts.push({ geo: new THREE.CylinderGeometry(0.01, 0.026, 0.34, 4, 1, true), m: xform(b[0] - 0.07, b[1] + 0.4, b[2] + 0.07, b[3] - 0.38, b[4] - 0.6, b[5] + 0.34, 1, 1, 1) });   // tertiary twig
      });
      return mergeGeos(parts);
    }
    function brainCoralGeometry() {
      var g = new THREE.SphereGeometry(0.85, 32, 20), pa = g.attributes.position, cols = [];
      for (var i = 0; i < pa.count; i++) {
        var x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), th = Math.atan2(z, x);
        var maze = (Math.abs(Math.sin(th * 9 + y * 5.2)) - 0.5) * 0.28 + Math.sin(th * 17 - y * 8) * 0.05 + Math.sin(th * 27 + y * 13) * 0.02;
        var ridge = 1 + maze;   // maze ridges carved into the dome; grooves shade darker so the maze reads in still frames
        pa.setXYZ(i, x * ridge, y * 0.58 * ridge, z * ridge);
        var shade = Math.max(0.34, Math.min(1.15, 0.82 + maze * 2.4));
        cols.push(shade, shade * 0.97, shade * 0.9);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      g.computeVertexNormals(); g.computeBoundingSphere(); return g;
    }
    function anemoneGeometry() {
      var parts = [{ geo: new THREE.CylinderGeometry(0.18, 0.36, 0.62, 9), m: xform(0, 0.31, 0) }, { geo: new THREE.SphereGeometry(0.32, 9, 5), m: xform(0, 0.66, 0, 0, 0, 0, 1, 0.42, 1) }];
      for (var i = 0; i < 18; i++) {
        var a = i / 18 * Math.PI * 2, rr = i % 3 === 0 ? 0.08 : (i % 3 === 1 ? 0.17 : 0.25), hh = i % 3 === 0 ? 0.34 : 0.46;
        parts.push({ geo: new THREE.CylinderGeometry(0.018, 0.04, hh, 4, 1, true), m: xform(Math.cos(a) * rr, 0.78 + hh * 0.18, Math.sin(a) * rr, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5) });
        parts.push({ geo: new THREE.SphereGeometry(0.04, 5, 4), m: xform(Math.cos(a) * (rr + 0.09), 0.98 + hh * 0.2, Math.sin(a) * (rr + 0.09)) });
      }
      return mergeGeos(parts);
    }
    function kelpGeometry() {
      // Tapered curved blades on a holdfast: width narrows to the tip, the centreline
      // bends in the current, and vertex colour runs dark base -> green tip (no white tips).
      var parts = [{ geo: new THREE.DodecahedronGeometry(0.24, 0), m: xform(0, 0.05, 0, 0.4, 0.8, 0.2, 1.2, 0.55, 1.1), color: [0.22, 0.27, 0.24] }];
      for (var bi = 0; bi < 8; bi++) {
        var phase = bi * 1.37, g = new THREE.PlaneGeometry(0.22, 3.6, 2, 10), pa = g.attributes.position, cols = [];
        g.translate(0, 1.8, 0);
        for (var vi = 0; vi < pa.count; vi++) {
          var yy = pa.getY(vi), tt = Math.max(0, Math.min(1, yy / 3.6)), xx = pa.getX(vi);
          var taper = (1 - tt * 0.82) * (0.72 + 0.28 * Math.sin(tt * Math.PI));
          var fold = Math.abs(xx) * 0.55;   // V-folded blade, not a flat ribbon
          var tw = tt * 1.15 + phase * 0.22, cx = xx * taper, cz = fold + Math.sin(tt * 2.3 + phase) * 0.16 * tt;
          pa.setX(vi, cx * Math.cos(tw) - cz * Math.sin(tw));
          pa.setZ(vi, cx * Math.sin(tw) + cz * Math.cos(tw));
          var cr = 0.04 + tt * 0.1, cg = 0.18 + tt * 0.24, cb = 0.08 + tt * 0.08;
          cols.push(cr, cg, cb);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
        g.computeVertexNormals();
        parts.push({ geo: g, m: xform(Math.cos(phase) * 0.08, 0.02, Math.sin(phase) * 0.08, Math.sin(phase) * 0.08, phase, Math.cos(phase) * 0.08) });
      }
      return mergeGeos(parts);
    }
    function fanTexture() {
      var c = document.createElement('canvas'); c.width = 128; c.height = 128; var x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128); x.strokeStyle = 'rgba(70,20,60,0.55)'; x.lineWidth = 2;
      for (var i = 0; i <= 10; i++) { x.beginPath(); x.moveTo(64, 128); x.lineTo(i * 12.8, 0); x.stroke(); }
      for (var r = 12; r < 140; r += 14) { x.beginPath(); x.arc(64, 128, r, Math.PI, Math.PI * 2); x.stroke(); }
      var tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(0.42, 0.42); tex.offset.set(0.5, 0.02); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    }
    var branchCoralGeo = branchCoralGeometry(), brainCoralGeo = brainCoralGeometry(), anemoneGeo = anemoneGeometry(), kelpGeo = kelpGeometry();
    // Track bed INSIDE the glass tube (2026-12-05 real-kit measure: glass_tube_18m
    // centre tile+3.6 m, radius 4.2 m, floor tile-0.6 m): ballast narrowed to the
    // floor chord, rail tops at tile+0.2 m meet the train skid bottom (tile+0.2 m).
    var trackMeshes = [];
    (function buildTrack() {
      var segM = 6, nSeg = Math.max(1, Math.ceil(L.total / (segM * U))), nTie = Math.max(1, Math.ceil(L.total / (1.5 * U))), nLight = Math.max(1, Math.ceil(L.total / (12 * U)));
      var ballast = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.3, segM + 0.15), new THREE.MeshStandardMaterial({ color: 0x5d665f, roughness: 1, emissive: 0x0a1512, emissiveIntensity: 0.5 }), nSeg);
      ballast.name = 'reef-track-ballast'; ballast.frustumCulled = false;
      var ties = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.13, 0.34), new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 0.92 }), nTie);
      ties.name = 'reef-track-sleepers'; ties.frustumCulled = false;
      var rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.13, 0.2, segM + 0.12), new THREE.MeshStandardMaterial({ color: 0xb9c8cf, roughness: 0.28, metalness: 0.85, emissive: 0x10242c, emissiveIntensity: 0.5 }), nSeg * 2);
      rails.name = 'reef-track-rails'; rails.frustumCulled = false;
      var conduit = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.16, segM + 0.12), new THREE.MeshStandardMaterial({ color: 0x2b3844, roughness: 0.6, metalness: 0.4 }), nSeg);
      conduit.name = 'reef-track-conduit'; conduit.frustumCulled = false;
      var lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: 0x7df2ff }), nLight);
      lights.name = 'reef-track-guide-lights'; lights.frustumCulled = false;
      function trackAt(s, latM, dyM) { var p = L.at(Math.max(0, Math.min(L.total - 1, s))); return { x: p.x + Math.cos(p.yaw) * latM * U, y: L.tileY(p.x, p.z) + dyM * U, z: p.z - Math.sin(p.yaw) * latM * U, yaw: p.yaw }; }
      for (var i = 0; i < nSeg; i++) {
        var s = (i + 0.5) * segM * U, bp = trackAt(s, 0, -0.25); put(ballast, i, bp.x, bp.y, bp.z, bp.yaw, U);
        [-0.75, 0.75].forEach(function (lat, li) { var rp = trackAt(s, lat, 0.1); put(rails, i * 2 + li, rp.x, rp.y, rp.z, rp.yaw, U); });
        var cp = trackAt(s, 1.55, 0.0); put(conduit, i, cp.x, cp.y, cp.z, cp.yaw, U);
      }
      for (var ti = 0; ti < nTie; ti++) { var tp = trackAt((ti + 0.5) * 1.5 * U, 0, -0.05); put(ties, ti, tp.x, tp.y, tp.z, tp.yaw, U); }
      for (var li2 = 0; li2 < nLight; li2++) { var lp = trackAt((li2 + 0.5) * 12 * U, li2 % 2 ? 1.85 : -1.85, 0.12); put(lights, li2, lp.x, lp.y, lp.z, 0, U); }
      [ballast, ties, rails, conduit, lights].forEach(function (im) { im.instanceMatrix.needsUpdate = true; scene.add(im); trackMeshes.push(im); });
      stats.track = { ballast: nSeg, sleepers: nTie, rails: nSeg * 2, conduit: nSeg, lights: nLight, draws: trackMeshes.length };
    })();
    // ── round 3: real coral + water around the train (Israel: "super basic" on round 2) ──
    // Layered code-built formations along the whole underwater span, both sides, at window
    // sightline distance: branching staghorn, brain-coral domes with ring slices, fan corals,
    // anemone clusters with glowing tips, kelp forests, rock arches the train passes under,
    // and slanted light-ray sheets. All instanced; gated with the fish.
    var lineLife = trackMeshes.slice();   // track bed gates with the rest of the line life
    function putTilt(im, i, x, y, z, rx, ry, rz, sc) { e.set(rx, ry, rz); q.setFromEuler(e); v.set(x, y, z); sv.setScalar(sc); m4.compose(v, q, sv); im.setMatrixAt(i, m4); }
    function atLat(s, latM, dyM) { var p = L.at(s); return { x: p.x + Math.cos(p.yaw) * latM * U, y: L.tileY(p.x, p.z) + dyM * U, z: p.z - Math.sin(p.yaw) * latM * U, yaw: p.yaw }; }
    // Sculpted reef floor (quality rebuild): a sand/rock ribbon follows the line at
    // tileY-0.95 m with undulation, ripple relief, algae/rock colour variation, rock
    // outcrops and sand mounds. Coral/track/wrecks are seated against this floor.
    var sbPlan = seabedPlan(L.total, U);
    function seabedYAt(s, latM) {
      var p = L.at(Math.max(0, Math.min(L.total - 1, s)));
      var und = Math.sin(s * 0.021 + latM * 0.11) * 0.3 + Math.sin(s * 0.047 - latM * 0.23) * 0.16;
      var ripple = Math.sin(s * 0.55 + latM * 0.42 + Math.sin(latM * 0.7) * 0.6) * sbPlan.ripple_m * Math.max(0, 1 - Math.abs(latM) / 20);
      var edge = -Math.max(0, Math.abs(latM) - 18) * 0.012;
      var channel = Math.abs(latM) < 3.2 ? -0.03 : 0;
      return L.tileY(p.x, p.z) + (sbPlan.floor_y_m + und + ripple + edge + channel) * U;
    }
    function putScale(im, i, x, y, z, yaw, sx, sy, sz) { e.set(0, yaw, 0); q.setFromEuler(e); v.set(x, y, z); sv.set(sx, sy, sz); m4.compose(v, q, sv); im.setMatrixAt(i, m4); }
    (function buildSeabed() {
      var cross = [-48, -36, -27, -19, -13, -8, -4.5, -2, 0, 2, 4.5, 8, 13, 19, 27, 36, 48];
      var nSeg = Math.max(2, Math.ceil(L.total / (sbPlan.step_m * U))), pos = [], colr = [], idx = [];
      for (var si = 0; si <= nSeg; si++) {
        var s = Math.min(L.total - 1, si * sbPlan.step_m * U), p = L.at(s);
        for (var ci = 0; ci < cross.length; ci++) {
          var lat = cross[ci], x = p.x + Math.cos(p.yaw) * lat * U, z = p.z - Math.sin(p.yaw) * lat * U;
          pos.push(x, seabedYAt(s, lat), z);
          var n1 = 0.5 + 0.5 * Math.sin(s * 0.035 + lat * 0.31), n2 = 0.5 + 0.5 * Math.sin(s * 0.011 - lat * 0.17 + 2.1);
          var rockK = Math.max(0, Math.min(1, (n1 - 0.52) * 2.4)) * (0.5 + Math.min(0.5, Math.abs(lat) / 48));
          var algaeK = Math.max(0, Math.min(1, (n2 - 0.58) * 2.2)) * 0.55;
          var rippleShade = 0.94 + 0.06 * Math.sin(s * 0.55 + lat * 0.42 + Math.sin(lat * 0.7) * 0.6);
          var r = 0.27 * (1 - rockK) + 0.1 * rockK, gg = 0.29 * (1 - rockK) + 0.14 * rockK, b = 0.2 * (1 - rockK) + 0.12 * rockK;
          r = (r * (1 - algaeK) + 0.08 * algaeK) * rippleShade; gg = (gg * (1 - algaeK) + 0.24 * algaeK) * rippleShade; b = (b * (1 - algaeK) + 0.16 * algaeK) * rippleShade;
          colr.push(r, gg, b);
        }
      }
      for (var sj = 0; sj < nSeg; sj++) for (var cj = 0; cj < cross.length - 1; cj++) {
        var a = sj * cross.length + cj, b2 = a + 1, c2 = a + cross.length, d = c2 + 1;
        idx.push(a, c2, b2, b2, c2, d);
      }
      var seabedGeo = new THREE.BufferGeometry();
      seabedGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      seabedGeo.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
      seabedGeo.setIndex(idx); seabedGeo.computeVertexNormals(); seabedGeo.computeBoundingSphere();
      var seabed = new THREE.Mesh(seabedGeo, new THREE.MeshStandardMaterial({ color: 0x9db8a6, vertexColors: true, roughness: 1, metalness: 0, emissive: 0x061a16, emissiveIntensity: 0.3 }));
      seabed.name = 'reef-seabed'; seabed.frustumCulled = false; scene.add(seabed); lineLife.push(seabed);
      var rockGeo = mergeGeos([
        { geo: new THREE.DodecahedronGeometry(0.72, 0), m: xform(0, 0.18, 0, 0.3, 0.7, 0.15, 1.25, 0.72, 1.05) },
        { geo: new THREE.DodecahedronGeometry(0.42, 0), m: xform(0.48, 0.05, -0.2, 0.8, 0.2, 0.5, 1, 0.62, 1) },
        { geo: new THREE.DodecahedronGeometry(0.3, 0), m: xform(-0.42, 0.02, 0.24, 0.1, 1.1, 0.9, 1, 0.58, 1) }
      ]);
      var rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.96, flatShading: true, emissive: 0x0a1a16, emissiveIntensity: 0.3 }), sbPlan.rocks);
      rocks.name = 'reef-seabed-rocks'; rocks.frustumCulled = false;
      var rockPal = [0x5d6a63, 0x6a6255, 0x4d6a5f, 0x74685a];
      for (var ri2 = 0; ri2 < sbPlan.rocks; ri2++) {
        var rs = L.total * (0.03 + 0.9 * ((ri2 * 0.618) % 1)), rside = ri2 % 2 ? 1 : -1, rlat = rside * (5 + ((ri2 * 37) % 38));
        var rp3 = atLat(rs, rlat, 0); col.setHex(rockPal[ri2 % rockPal.length]); rocks.setColorAt(ri2, col);
        putScale(rocks, ri2, rp3.x, seabedYAt(rs, rlat) + 0.12 * U, rp3.z, ri2 * 1.71, U * (0.9 + (ri2 % 5) * 0.38), U * (0.65 + (ri2 % 3) * 0.24), U * (0.9 + (ri2 % 4) * 0.32));
      }
      if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
      rocks.instanceMatrix.needsUpdate = true; scene.add(rocks); lineLife.push(rocks);
      var moundGeo = new THREE.SphereGeometry(1, 10, 6);
      var mounds = new THREE.InstancedMesh(moundGeo, new THREE.MeshStandardMaterial({ color: 0x4c5240, roughness: 1, emissive: 0x101408, emissiveIntensity: 0.22 }), sbPlan.mounds);
      mounds.name = 'reef-sand-mounds'; mounds.frustumCulled = false;
      for (var mi = 0; mi < sbPlan.mounds; mi++) {
        var ms = L.total * (0.04 + 0.88 * ((mi * 0.754) % 1)), mlat = (mi % 2 ? 1 : -1) * (14 + ((mi * 23) % 30));
        var mp = atLat(ms, mlat, 0);
        putScale(mounds, mi, mp.x, seabedYAt(ms, mlat) - 0.08 * U, mp.z, mi * 0.83, U * (2.2 + (mi % 4) * 0.6), U * 0.12, U * (1.6 + (mi % 3) * 0.4));
      }
      mounds.instanceMatrix.needsUpdate = true; scene.add(mounds); lineLife.push(mounds);
      stats.seabed = { segments: nSeg, cross: cross.length, tris: idx.length / 3, rocks: sbPlan.rocks, mounds: sbPlan.mounds, floor_y_m: sbPlan.floor_y_m };
    })();
    var cAnchors = coralAnchors(L.total, U);
    var stagList = [], brainList = [], fanList = [], anemList = [], kelpList = [];
    cAnchors.forEach(function (c, ci) {
      for (var i = 0; i < c.n; i++) {
        var sOff = (i - c.n / 2) * 1.1 * U, lat = c.lateral_m * c.side + ((i * 0.618) % 1) * 2.4 * c.side;
        var rec = { s: c.s + sOff, lat: lat, seed: ci * 17 + i * 2.39, sc: 0.8 + (i % 4) * 0.3 };
        if (c.kind === 'staghorn') stagList.push(rec); else if (c.kind === 'brain') brainList.push(rec);
        else if (c.kind === 'fan') fanList.push(rec); else if (c.kind === 'anemone') anemList.push(rec); else kelpList.push(rec);
      }
    });
    var stagPal = [0xd96f4e, 0xb84a6b, 0xd9a441, 0x7a5fb0, 0x3f9a7a];
    var stag = new THREE.InstancedMesh(branchCoralGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, emissive: 0x160a06, emissiveIntensity: 0.35 }), Math.max(1, stagList.length));
    stag.name = 'reef-staghorn'; stag.frustumCulled = false;
    stagList.forEach(function (r, i) {
      var base = atLat(r.s, r.lat, -0.92);
      col.setHex(stagPal[i % stagPal.length]); stag.setColorAt(i, col);
      putTilt(stag, i, base.x, base.y, base.z, Math.sin(r.seed) * 0.08, r.seed, Math.cos(r.seed) * 0.08, r.sc * U * 1.35);   // one branching colony per anchor, seated on the reef floor
    });
    if (stag.instanceColor) stag.instanceColor.needsUpdate = true;
    stag.instanceMatrix.needsUpdate = true; scene.add(stag); lineLife.push(stag);
    var brainPal = [0xa98a4f, 0x77813f, 0xb45f35, 0x7d6a86, 0x4f7d6a];   // brain coral reads olive/tan/rust, not pastel cake
    var brainD = new THREE.InstancedMesh(brainCoralGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86, emissive: 0x120a08, emissiveIntensity: 0.32 }), Math.max(1, brainList.length));
    brainD.name = 'reef-brain-domes'; brainD.frustumCulled = false;
    brainList.forEach(function (r, i) {
      var p = atLat(r.s, r.lat, -0.78);
      col.setHex(brainPal[i % brainPal.length]); brainD.setColorAt(i, col);
      put(brainD, i, p.x, p.y + 0.22 * U * r.sc, p.z, r.seed, r.sc * U * 0.82);   // the ridged dome carries the maze; the old torus rings protruded as cake slices and are gone
    });
    if (brainD.instanceColor) brainD.instanceColor.needsUpdate = true;
    brainD.instanceMatrix.needsUpdate = true;
    scene.add(brainD); lineLife.push(brainD);
    // REFILL-6 (2026-12-02): single broadside rectangles read as flat colour cards at
    // window distance and walled off the plus-side view (frames R02R/R02RB/R05R). Each
    // fan is now a bowed fan-shaped blade (narrow base, scalloped rim) presented at an
    // angled yaw with a smaller crossed blade, so the formation reads as coral volume
    // with sightline gaps for the fish. Same single instanced draw; fan count unchanged.
    var fanShape = new THREE.Shape();
    fanShape.moveTo(0, 0);
    for (var fa = 0; fa <= 10; fa++) { var fang = Math.PI * (0.16 + 0.68 * fa / 10), frad = 1.22 + Math.sin(fa * 2.4) * 0.07; fanShape.lineTo(Math.cos(fang) * frad, Math.sin(fang) * frad); }
    fanShape.lineTo(0, 0);
    var fanGeo = new THREE.ShapeGeometry(fanShape, 2);
    var fanPos = fanGeo.attributes.position;
    for (var fv = 0; fv < fanPos.count; fv++) { var fx = fanPos.getX(fv); fanPos.setZ(fv, 0.16 * (1 - Math.min(1, (fx / 1.25) * (fx / 1.25)))); }
    fanGeo.computeVertexNormals();
    var fans = new THREE.InstancedMesh(fanGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, map: fanTexture(), roughness: 0.6, emissive: 0x2a1030, emissiveIntensity: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }), Math.max(1, fanList.length * 2));   // lattice ribs in the fan membrane
    fans.name = 'reef-fan-coral'; fans.frustumCulled = false;
    var fanBase = [];
    var fanPal = [0x8a4a7a, 0xb45a3a, 0x3f7d8a, 0x6a5fb0];
    fanList.forEach(function (r, i) { var p = atLat(r.s, r.lat, -0.9); var bias = (Math.sin(r.seed * 3.1) > 0 ? 1 : -1) * (0.5 + Math.abs(Math.sin(r.seed)) * 0.25); var rec = { x: p.x, y: p.y, z: p.z, yaw: p.yaw + Math.PI / 2 + bias, rz: Math.sin(r.seed * 2) * 0.12, sc: r.sc * U * 1.05, seed: r.seed }; fanBase.push(rec); col.setHex(fanPal[i % fanPal.length]); fans.setColorAt(i * 2, col); putTilt(fans, i * 2, rec.x, rec.y, rec.z, 0, rec.yaw, rec.rz, rec.sc); col.setHex(fanPal[(i + 1) % fanPal.length]); fans.setColorAt(i * 2 + 1, col); putTilt(fans, i * 2 + 1, rec.x, rec.y, rec.z, 0, rec.yaw + 1.05, rec.rz * 0.6, rec.sc * 0.7); });
    if (fans.instanceColor) fans.instanceColor.needsUpdate = true;
    fans.instanceMatrix.needsUpdate = true; scene.add(fans); lineLife.push(fans);
    var anem = new THREE.InstancedMesh(anemoneGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0x2a0a2a, emissiveIntensity: 0.7 }), Math.max(1, anemList.length));   // tentacle crown merged into the body
    anem.name = 'reef-anemones'; anem.frustumCulled = false;
    var tips = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff9fe8 }), Math.max(1, anemList.length));
    tips.name = 'reef-anemone-tips'; tips.frustumCulled = false;
    var tipBase = [];
    anemList.forEach(function (r, i) { var p = atLat(r.s, r.lat, -0.92); col.setHex(stagPal[(i + 1) % stagPal.length]); anem.setColorAt(i, col); put(anem, i, p.x, p.y, p.z, r.seed, r.sc * U * 1.12); var tr = { x: p.x, y: p.y + 1.08 * U * r.sc, z: p.z, sc: r.sc * U, seed: r.seed }; tipBase.push(tr); put(tips, i, tr.x, tr.y, tr.z, 0, tr.sc); });
    if (anem.instanceColor) anem.instanceColor.needsUpdate = true;
    anem.instanceMatrix.needsUpdate = true; tips.instanceMatrix.needsUpdate = true;
    scene.add(anem); scene.add(tips); lineLife.push(anem, tips);
    var kelpF = new THREE.InstancedMesh(kelpGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, emissive: 0x062414, emissiveIntensity: 0.35, side: THREE.DoubleSide }), Math.max(1, kelpList.length));
    kelpF.name = 'reef-kelp-forest'; kelpF.frustumCulled = false;
    var kelpBase = [];
    kelpList.forEach(function (r, i) { var p = atLat(r.s, r.lat, -0.95); var kr = { x: p.x, y: p.y, z: p.z, rx: Math.sin(r.seed) * 0.08, yaw: r.seed, rz: Math.cos(r.seed) * 0.08, sc: r.sc * U * 0.72, seed: r.seed }; kelpBase.push(kr); putTilt(kelpF, i, kr.x, kr.y, kr.z, kr.rx, kr.yaw, kr.rz, kr.sc); });
    kelpF.instanceMatrix.needsUpdate = true; scene.add(kelpF); lineLife.push(kelpF);
    function rockArchGeometry() {
      var R = 4.6, pts = [new THREE.Vector3(-R, -4.2, 0), new THREE.Vector3(-R, -2.2, 0), new THREE.Vector3(-R, -0.4, 0)];
      for (var ai = 1; ai < 10; ai++) { var ang = Math.PI * (1 - ai / 10); pts.push(new THREE.Vector3(Math.cos(ang) * R, Math.sin(ang) * R, 0)); }
      pts.push(new THREE.Vector3(R, -0.4, 0), new THREE.Vector3(R, -2.2, 0), new THREE.Vector3(R, -4.2, 0));
      var tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.08), 36, 0.34, 7, false), pa = tube.attributes.position;
      for (var vi = 0; vi < pa.count; vi++) {
        var x = pa.getX(vi), y = pa.getY(vi), z = pa.getZ(vi), n = Math.sin(x * 2.7 + y * 3.1) * 0.07 + Math.sin(z * 5.3 + y * 1.7) * 0.05;
        pa.setXYZ(vi, x * (1 + n * 0.4), y + n, z * (1 + n));
      }
      tube.computeVertexNormals();
      var parts = [{ geo: tube, m: xform(0, 0, 0, 0, 0, 0) }];
      [-1, 1].forEach(function (sd) {
        parts.push({ geo: new THREE.DodecahedronGeometry(0.78, 0), m: xform(sd * (R + 0.25), -4.05, 0, 0.4, sd * 0.7, 0.2, 1.35, 0.55, 1.15) });
        parts.push({ geo: new THREE.DodecahedronGeometry(0.5, 0), m: xform(sd * (R - 0.25), -4.25, -0.55, 0.9, sd * 0.4, 0.6, 1.1, 0.62, 0.9) });
      });
      return mergeGeos(parts);
    }
    var archGeo = rockArchGeometry();
    var arches = new THREE.InstancedMesh(archGeo, new THREE.MeshStandardMaterial({ color: 0x6a7a70, roughness: 0.98, emissive: 0x0a1a16, emissiveIntensity: 0.3 }), 9);
    arches.name = 'reef-rock-arches'; arches.frustumCulled = false;
    archAnchors(L.total, U).forEach(function (a, i) { var p = L.at(a.s); putTilt(arches, i, p.x, L.tileY(p.x, p.z) + 3.1 * U, p.z, 0, p.yaw, 0, U); });   // arch centre on the tube centre; rock pillars land on the reef floor
    arches.instanceMatrix.needsUpdate = true; scene.add(arches); lineLife.push(arches);
    // light rays (underwater pass 2026-12-03): tapered shafts with a soft alpha gradient —
    // bright at the surface, feathered out with depth and at the edges — instead of flat
    // uniform cards. One canvas texture, still one instanced draw.
    var rayGeo = new THREE.PlaneGeometry(2.6, 11, 1, 4);
    (function () { var rp2 = rayGeo.attributes.position; for (var rvi = 0; rvi < rp2.count; rvi++) { var ry2 = rp2.getY(rvi), rk = (ry2 + 5.5) / 11; rp2.setX(rvi, rp2.getX(rvi) * (1.2 - 0.75 * rk)); } rayGeo.computeVertexNormals(); })();
    var rayTex = (function () {
      var c = document.createElement('canvas'); c.width = 64; c.height = 128; var x = c.getContext('2d');
      var gv = x.createLinearGradient(0, 0, 0, 128); gv.addColorStop(0, 'rgba(255,255,255,0.95)'); gv.addColorStop(0.55, 'rgba(255,255,255,0.38)'); gv.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gv; x.fillRect(0, 0, 64, 128);
      x.globalCompositeOperation = 'destination-in';
      var gh = x.createLinearGradient(0, 0, 64, 0); gh.addColorStop(0, 'rgba(255,255,255,0)'); gh.addColorStop(0.5, 'rgba(255,255,255,1)'); gh.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gh; x.fillRect(0, 0, 64, 128);
      var tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
    })();
    var rays = new THREE.InstancedMesh(rayGeo, new THREE.MeshBasicMaterial({ color: 0x9fe8ff, map: rayTex, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }), 24);
    rays.name = 'reef-light-rays'; rays.frustumCulled = false;
    for (var ri = 0; ri < 24; ri++) { var rp = atLat(L.total * (0.06 + 0.8 * ri / 23), (ri % 2 ? 1 : -1) * (4 + (ri % 3) * 2), 5.5); putTilt(rays, ri, rp.x, rp.y, rp.z, 0, rp.yaw, 0.38, U); }
    rays.instanceMatrix.needsUpdate = true; scene.add(rays); lineLife.push(rays);
    // finish polish: caustic light patches breathing on the seabed + marine snow in the column,
    // so the water around the train reads as sunlit depth, not a flat backdrop.
    var causticGeo = new THREE.CircleGeometry(1, 12); causticGeo.rotateX(-Math.PI / 2);
    // shader-lit caustic pools: warped Voronoi web inside an irregular feathered envelope,
    // per-patch phase, exponential depth attenuation, sun-azimuth dispersion. Same 40 anchors,
    // same single instanced draw, no new textures; stats.caustics stays 40.
    var causticSeed = new Float32Array(40), causticDepth = new Float32Array(40);
    var causticMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uU: { value: U }, uSunElev: { value: 0.8 }, uSunAz: { value: new THREE.Vector2(0.55, 0.35).normalize() } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: [
        'attribute float aSeed; attribute float aDepth;',
        'varying vec2 vLocal; varying vec3 vWorld; varying float vSeed; varying float vDepth;',
        'void main() {',
        '  vLocal = position.xz; vSeed = aSeed; vDepth = aDepth;',
        '  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);',
        '  vWorld = wp.xyz;',
        '  gl_Position = projectionMatrix * viewMatrix * wp;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uTime, uU, uSunElev; uniform vec2 uSunAz;',
        'varying vec2 vLocal; varying vec3 vWorld; varying float vSeed; varying float vDepth;',
        'vec2 c_hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }',
        'float c_noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(c_hash2(i).x, c_hash2(i + vec2(1.0, 0.0)).x, f.x), mix(c_hash2(i + vec2(0.0, 1.0)).x, c_hash2(i + vec2(1.0, 1.0)).x, f.x), f.y); }',
        'float c_fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { v += a * c_noise(p); p *= 2.03; a *= 0.5; } return v; }',
        'vec2 c_rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }',
        'float c_voroEdge(vec2 p, float t) {',
        '  vec2 ip = floor(p), fp = fract(p); float f1 = 8.0, f2 = 8.0;',
        '  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {',
        '    vec2 g = vec2(float(i), float(j)); vec2 o = c_hash2(ip + g);',
        '    o = 0.5 + 0.42 * sin(t * 0.7 + 6.2831 * o);',
        '    vec2 r = g + o - fp; float d = dot(r, r);',
        '    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }',
        '  }',
        '  return sqrt(f2) - sqrt(f1);',
        '}',
        'float c_web(vec2 p, float t) {',
        '  vec2 warp = vec2(c_fbm(p * 0.55 + vec2(t * 0.05, 0.0)), c_fbm(p * 0.55 + vec2(4.2, -t * 0.04))) - 0.5;',
        '  vec2 pw = p + warp * 1.35;',
        '  float e1 = c_voroEdge(pw * 1.15, t);',
        '  float e2 = c_voroEdge(c_rot(pw, 0.63) * 2.05 + 3.1, t * 1.23);',
        '  return clamp(pow(clamp(1.0 - e1 * 2.2, 0.0, 1.0), 4.0) * 0.80 + pow(clamp(1.0 - e2 * 2.7, 0.0, 1.0), 6.0) * 0.45, 0.0, 1.0);',
        '}',
        'void main() {',
        '  vec2 qq = vLocal - uSunAz * (1.0 - clamp(uSunElev, 0.0, 1.0)) * 0.35;   // low sun displaces the landing pool along the azimuth',
        '  float r = length(qq); float ang = atan(qq.y, qq.x);',
        '  float wob = 0.13 * sin(ang * 3.0 + vSeed) + 0.07 * sin(ang * 5.0 - vSeed * 1.7);   // irregular edge: pools feather out, no disc rim',
        '  float env = exp(-r * r * 1.9) * smoothstep(1.25, 0.45, r + wob);',
        '  float phase = 0.84 + 0.16 * sin(uTime * 0.7 + vSeed * 2.1);   // per-patch phase, not one global breath',
        '  vec2 p = vWorld.xz / uU * 0.9;   // web sampled in world space so the light field is continuous across pools',
        '  vec2 disp = uSunAz * 0.014 * min(vDepth, 4.0);',
        '  vec3 web = vec3(c_web(p + disp, uTime), c_web(p, uTime), c_web(p - disp, uTime));',
        '  float atten = exp(-vDepth * 0.34);   // exponential depth attenuation, no hard cutoff',
        '  float sunK = 0.35 + 0.65 * clamp(uSunElev, 0.0, 1.0);',
        '  vec3 col = vec3(1.0, 0.98, 0.88) * web * env * phase * atten * sunK * 0.68;',
        '  col += vec3(0.65, 0.9, 0.9) * env * atten * (0.14 + 0.22 * clamp(uSunElev, 0.0, 1.0));   // soft pool glow, depth/sun coupled',
        '  col += vec3(0.55, 0.85, 0.85) * web * atten * sunK * 0.07 * smoothstep(1.0, 0.6, r);   // faint continuous field so pools sit in real light',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var caustics = new THREE.InstancedMesh(causticGeo, causticMat, 40);
    caustics.name = 'reef-caustics'; caustics.frustumCulled = false;
    causticAnchors(L.total).forEach(function (c, i) { var p = atLat(c.s, c.lateral_m * c.side, 0.12); put(caustics, i, p.x, p.y, p.z, c.seed, c.sc * U); causticSeed[i] = c.seed; causticDepth[i] = Math.max(0.3, 2.42 - 0.12); });
    causticGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(causticSeed, 1));
    causticGeo.setAttribute('aDepth', new THREE.InstancedBufferAttribute(causticDepth, 1));
    caustics.instanceMatrix.needsUpdate = true; scene.add(caustics); lineLife.push(caustics);
    var NSNOW = depthPlan(L.total, U).snow, snow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 5, 4), new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.5, depthWrite: false }), NSNOW);
    snow.name = 'reef-marine-snow'; snow.frustumCulled = false;
    var snowSeed = []; for (var sni = 0; sni < NSNOW; sni++) snowSeed.push({ s: L.total * (0.05 + 0.82 * ((sni * 0.754) % 1)), side: sni % 2 ? 1 : -1, lat: 3.5 + (sni % 5) * 1.7, seed: sni * 0.618 });
    scene.add(snow); lineLife.push(snow);
    // ── underwater pass (2026-12-03, Izzo: "better underwater water ... deeper water
    // color, high-quality look"): surface seen from below + deep backdrop + dragon
    // serpent + broken ships. All instanced or merged-static, all gated with lineLife.
    var dPlan = depthPlan(L.total, U);
    var surfGeo = new THREE.PlaneGeometry(64, 40); surfGeo.rotateX(Math.PI / 2);   // normal faces down: visible from below only; length matches segment spacing so seams vanish
    var surfMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.FrontSide,
      vertexShader: ['varying vec2 vUv; varying vec3 vWorld;', 'void main() { vUv = uv; vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }'].join('\n'),
      fragmentShader: [
        'uniform float uTime; varying vec2 vUv; varying vec3 vWorld;',
        'float s_hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float s_noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(s_hash(i), s_hash(i + vec2(1.0, 0.0)), f.x), mix(s_hash(i + vec2(0.0, 1.0)), s_hash(i + vec2(1.0, 1.0)), f.x), f.y); }',
        'void main() {',
        '  vec2 c = vUv - 0.5; float r = length(c * vec2(1.0, 1.9));',
        '  float win = exp(-r * r * 3.4);   // Snell window: bright overhead, falling to deep blue at the rim',
        '  float brk = 0.72 + 0.28 * s_noise(vWorld.xz * 0.08 + vec2(uTime * 0.22, -uTime * 0.16));   // moving surface breakup',
        '  vec3 deep = vec3(0.012, 0.10, 0.20); vec3 bright = vec3(0.55, 0.92, 1.0);',
        '  vec3 col = mix(deep, bright, win) * brk * (0.55 + 0.45 * win);',
        '  float edge = (1.0 - smoothstep(0.32, 0.5, abs(c.x))) * (1.0 - smoothstep(0.36, 0.5, abs(c.y)));   // feather segment borders so the sheet reads as one surface',
        '  gl_FragColor = vec4(col, (0.08 + 0.5 * win) * edge);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var surfSheet = new THREE.InstancedMesh(surfGeo, surfMat, dPlan.surfaceSegs);
    surfSheet.name = 'reef-surface-from-below'; surfSheet.frustumCulled = false; surfSheet.renderOrder = 3;
    for (var ssi = 0; ssi < dPlan.surfaceSegs; ssi++) { var ssp = L.at(L.total * (0.05 + 0.85 * ssi / (dPlan.surfaceSegs - 1))); put(surfSheet, ssi, ssp.x, L.tileY(ssp.x, ssp.z) + dPlan.surface_y_m * U, ssp.z, ssp.yaw, U); }
    surfSheet.instanceMatrix.needsUpdate = true; scene.add(surfSheet); lineLife.push(surfSheet);
    var backMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: ['varying vec2 vUv; varying vec3 vWorld;', 'void main() { vUv = uv; vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }'].join('\n'),
      fragmentShader: [
        'uniform float uTime; varying vec2 vUv; varying vec3 vWorld;',
        'void main() {',
        '  vec3 top = vec3(0.10, 0.38, 0.52); vec3 bot = vec3(0.008, 0.05, 0.11);',
        '  vec3 col = mix(bot, top, pow(vUv.y, 1.6));',
        '  col += vec3(0.25, 0.5, 0.55) * pow(0.5 + 0.5 * sin(vWorld.x * 0.05 + vWorld.z * 0.03 + uTime * 0.3), 6.0) * vUv.y * 0.16;   // faint god-ray streaks in the distance',
        '  float bEdge = 1.0 - smoothstep(0.4, 0.5, abs(vUv.x - 0.5));   // feather joins between backdrop segments',
        '  gl_FragColor = vec4(col, (0.22 + 0.18 * (1.0 - vUv.y)) * bEdge);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n')
    });
    var backdrop = new THREE.InstancedMesh(new THREE.PlaneGeometry(76, 34), backMat, dPlan.backdropSegs);   // width ≈ segment spacing: no overlap banding
    backdrop.name = 'reef-deep-backdrop'; backdrop.frustumCulled = false; backdrop.renderOrder = 1;
    for (var bdi = 0; bdi < dPlan.backdropSegs; bdi++) {
      var bdSide = bdi % 2 ? 1 : -1, bdp = L.at(L.total * (0.06 + 0.84 * Math.floor(bdi / 2) / (dPlan.backdropSegs / 2 - 1)));
      put(backdrop, bdi, bdp.x + Math.cos(bdp.yaw) * dPlan.backdrop_lat_m * U * bdSide, L.tileY(bdp.x, bdp.z) + 8 * U, bdp.z - Math.sin(bdp.yaw) * dPlan.backdrop_lat_m * U * bdSide, bdp.yaw + Math.PI / 2, U);
    }
    backdrop.instanceMatrix.needsUpdate = true; scene.add(backdrop); lineLife.push(backdrop);
    stats.water = { surfaceSegs: dPlan.surfaceSegs, backdropSegs: dPlan.backdropSegs, snow: NSNOW, bubbles: NB, rays: 24, caustics: 40 };
    // dragon serpent (quality rebuild): a tapered articulated tube with scale-band
    // vertex shading, a dorsal fin membrane, tail fan, wake motes and a jawed head.
    var sPlan = serpentPlan(L.total, U);
    var serpRings = sPlan.segments, serpSides = 14;
    var serpCenters = []; for (var sci = 0; sci < serpRings; sci++) serpCenters.push(new THREE.Vector3());
    var serpTan = new THREE.Vector3(), serpSide = new THREE.Vector3(), serpUp = new THREE.Vector3(), serpTmp = new THREE.Vector3(), serpWorldUp = new THREE.Vector3(0, 1, 0);
    function serpentTubeGeometry() {
      var pos = new Float32Array(serpRings * (serpSides + 1) * 3), colr = new Float32Array(serpRings * (serpSides + 1) * 3), idx = [];
      for (var r = 0; r < serpRings; r++) {
        var k = serpRings > 1 ? r / (serpRings - 1) : 0;
        for (var a = 0; a <= serpSides; a++) {
          var ang = a / serpSides * Math.PI * 2, sn = Math.sin(ang), vi = (r * (serpSides + 1) + a) * 3;
          var band = (r % 2 === 0) ? 1 : 0.82;
          var cr, cg, cb;
          if (sn > 0.35) { cr = 0.03; cg = 0.3; cb = 0.34; }        // dorsal teal
          else if (sn < -0.35) { cr = 0.42; cg = 0.52; cb = 0.4; }  // muted belly
          else { cr = 0.06; cg = 0.42; cb = 0.3; }                  // flank green
          var headK = 1 - k * 0.35;
          colr[vi] = cr * band * headK; colr[vi + 1] = cg * band * headK; colr[vi + 2] = cb * band * (1 - k * 0.2);
        }
      }
      for (var r2 = 0; r2 < serpRings - 1; r2++) for (var a2 = 0; a2 < serpSides; a2++) {
        var v0 = r2 * (serpSides + 1) + a2, v1 = v0 + 1, v2 = v0 + serpSides + 1, v3 = v2 + 1;
        idx.push(v0, v2, v1, v1, v2, v3);
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
      g.setIndex(idx); return g;
    }
    var serpBodyGeo = serpentTubeGeometry();
    var serpBody = new THREE.Mesh(serpBodyGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.12, emissive: 0x06231c, emissiveIntensity: 0.45 }));
    serpBody.name = 'reef-dragon-serpent'; serpBody.frustumCulled = false;
    var serpDorsalGeo = new THREE.BufferGeometry();
    serpDorsalGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(serpRings * 2 * 3), 3));
    (function () { var di = [], dc = []; for (var dr = 0; dr < serpRings - 1; dr++) { var b0 = dr * 2; di.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3); } for (var dci = 0; dci < serpRings; dci++) dc.push(0.02, 0.32, 0.28, 0.16, 0.85, 0.68); serpDorsalGeo.setIndex(di); serpDorsalGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(dc), 3)); })();
    var serpFinMat = new THREE.MeshStandardMaterial({ color: 0x2fe8c9, roughness: 0.5, emissive: 0x0d4a3a, emissiveIntensity: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
    var serpDorsal = new THREE.Mesh(serpDorsalGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.5, emissive: 0x0d4a3a, emissiveIntensity: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.92 }));
    serpDorsal.name = 'reef-serpent-dorsal-membrane'; serpDorsal.frustumCulled = false;
    var serpTail = new THREE.Mesh(finBlade([[0, 0], [-0.85, 0.72], [-1.3, 0.16], [-1.05, 0], [-1.3, -0.16], [-0.85, -0.72]]), serpFinMat);
    serpTail.name = 'reef-serpent-tail-fan'; serpTail.frustumCulled = false;
    var serpWake = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 5, 4), new THREE.MeshBasicMaterial({ color: 0xbfefff, transparent: true, opacity: 0.34, depthWrite: false }), 28);
    serpWake.name = 'reef-serpent-wake'; serpWake.frustumCulled = false;
    var serpHead = new THREE.Group(); serpHead.name = 'reef-serpent-head';
    var headGeo = mergeGeos([
      { geo: new THREE.SphereGeometry(0.82, 12, 9), m: xform(0, 0, 0.25, 0, 0, 0, 0.78, 0.66, 1.35) },
      { geo: new THREE.CylinderGeometry(0.3, 0.52, 1.35, 8), m: xform(0, -0.04, 1.28, Math.PI / 2, 0, 0) },
      { geo: new THREE.BoxGeometry(0.72, 0.16, 1.25), m: xform(0, -0.38, 1.12, 0.16, 0, 0) },
      { geo: new THREE.BoxGeometry(0.5, 0.12, 0.42), m: xform(-0.42, 0.28, 0.72, 0, 0.25, 0.18) },
      { geo: new THREE.BoxGeometry(0.5, 0.12, 0.42), m: xform(0.42, 0.28, 0.72, 0, -0.25, -0.18) },
      { geo: new THREE.ConeGeometry(0.13, 1.35, 6), m: xform(-0.48, 0.55, -0.35, -0.85, 0, 0.35) },
      { geo: new THREE.ConeGeometry(0.13, 1.35, 6), m: xform(0.48, 0.55, -0.35, -0.85, 0, -0.35) },
      { geo: new THREE.ConeGeometry(0.09, 0.72, 5), m: xform(0, 0.58, 0.42, -0.5, 0, 0) },
      { geo: new THREE.ConeGeometry(0.05, 0.28, 4), m: xform(-0.18, -0.2, 1.78, Math.PI, 0, 0) },
      { geo: new THREE.ConeGeometry(0.05, 0.28, 4), m: xform(0.18, -0.2, 1.78, Math.PI, 0, 0) },
      { geo: new THREE.ConeGeometry(0.045, 0.24, 4), m: xform(-0.3, -0.22, 1.45, Math.PI, 0, 0) },
      { geo: new THREE.ConeGeometry(0.045, 0.24, 4), m: xform(0.3, -0.22, 1.45, Math.PI, 0, 0) }
    ]);
    var headMesh = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial({ color: 0x2fbf96, roughness: 0.4, metalness: 0.14, emissive: 0x07291f, emissiveIntensity: 0.5 }));
    headMesh.name = 'reef-serpent-head-mesh'; serpHead.add(headMesh);
    var headFinGeo = mergeGeos([
      { geo: finBlade([[0, 0], [0.55, 0.5], [0.9, 0.05], [0.4, -0.12]]), m: xform(-0.55, 0.05, -0.15, 0, 0.5, 0.25) },
      { geo: finBlade([[0, 0], [0.55, 0.5], [0.9, 0.05], [0.4, -0.12]]), m: xform(0.55, 0.05, -0.15, 0, -0.5, -0.25) }
    ]);
    var headFinMesh = new THREE.Mesh(headFinGeo, serpFinMat);
    headFinMesh.name = 'reef-serpent-head-fins'; serpHead.add(headFinMesh);
    var eyeGeo = mergeGeos([
      { geo: new THREE.SphereGeometry(0.13, 6, 5), m: xform(-0.56, 0.16, 0.78, 0, 0, 0) },
      { geo: new THREE.SphereGeometry(0.13, 6, 5), m: xform(0.56, 0.16, 0.78, 0, 0, 0) }
    ]);
    var eyeMesh = new THREE.Mesh(eyeGeo, new THREE.MeshBasicMaterial({ color: 0xffd24a }));
    eyeMesh.name = 'reef-serpent-eyes'; serpHead.add(eyeMesh);
    function updateSerpent(t) {
      for (var ci2 = 0; ci2 < serpRings; ci2++) {
        var pose = serpentPose(sPlan, ci2, t), ss = Math.max(0, Math.min(L.total - 1, sPlan.s_frac * L.total + pose.s_m * U)), pp = L.at(ss);
        serpCenters[ci2].set(pp.x + Math.cos(pp.yaw) * pose.lateral_m * U * sPlan.side, L.tileY(pp.x, pp.z) + pose.y_m * U, pp.z - Math.sin(pp.yaw) * pose.lateral_m * U * sPlan.side);
      }
      var bp = serpBodyGeo.attributes.position.array, dp = serpDorsalGeo.attributes.position.array;
      for (var r3 = 0; r3 < serpRings; r3++) {
        var prev = serpCenters[Math.max(0, r3 - 1)], next = serpCenters[Math.min(serpRings - 1, r3 + 1)];
        serpTan.subVectors(next, prev); if (serpTan.lengthSq() < 1e-6) serpTan.set(0, 0, 1); serpTan.normalize();
        serpSide.crossVectors(serpWorldUp, serpTan); if (serpSide.lengthSq() < 1e-6) serpSide.set(1, 0, 0); serpSide.normalize();
        serpUp.crossVectors(serpTan, serpSide).normalize();
        var kk = serpRings > 1 ? r3 / (serpRings - 1) : 0, prof = serpentProfile(kk), pose2 = serpentPose(sPlan, r3, t);
        var rad = prof.radius_m * U * (0.9 + 0.1 * pose2.scale), rx = rad * prof.widthK, ry = rad * prof.heightK, ctr = serpCenters[r3];
        for (var a3 = 0; a3 <= serpSides; a3++) {
          var ang2 = a3 / serpSides * Math.PI * 2, ca = Math.cos(ang2), sa = Math.sin(ang2), vi2 = (r3 * (serpSides + 1) + a3) * 3;
          var ridge = sa > 0.82 ? (sa - 0.82) * rad * 0.55 : 0;
          bp[vi2] = ctr.x + serpSide.x * ca * rx + serpUp.x * (sa * ry + ridge);
          bp[vi2 + 1] = ctr.y + serpSide.y * ca * rx + serpUp.y * (sa * ry + ridge);
          bp[vi2 + 2] = ctr.z + serpSide.z * ca * rx + serpUp.z * (sa * ry + ridge);
        }
        var finH = prof.fin_m * U * (0.82 + 0.18 * Math.sin(kk * 22)), di2 = r3 * 6;
        dp[di2] = ctr.x + serpUp.x * ry * 0.92; dp[di2 + 1] = ctr.y + serpUp.y * ry * 0.92; dp[di2 + 2] = ctr.z + serpUp.z * ry * 0.92;
        dp[di2 + 3] = ctr.x + serpUp.x * (ry + finH) - serpTan.x * 0.12 * U; dp[di2 + 4] = ctr.y + serpUp.y * (ry + finH) - serpTan.y * 0.12 * U; dp[di2 + 5] = ctr.z + serpUp.z * (ry + finH) - serpTan.z * 0.12 * U;
        if (r3 === 0) {
          serpTmp.subVectors(ctr, next).normalize();   // head faces away from the body, not back into it
          serpHead.position.copy(ctr).addScaledVector(serpTmp, 0.55 * U);
          serpTmp.add(serpHead.position); serpHead.lookAt(serpTmp); serpHead.scale.setScalar(U * 1.45);
        }
        if (r3 === serpRings - 1) {
          serpTail.position.copy(ctr).addScaledVector(serpTan, -0.15 * U);
          serpTmp.copy(serpTail.position).add(serpTan); serpTail.lookAt(serpTmp); serpTail.scale.setScalar(U * 1.35);
        }
      }
      serpBodyGeo.attributes.position.needsUpdate = true; serpBodyGeo.computeVertexNormals(); serpBodyGeo.computeBoundingSphere();
      serpDorsalGeo.attributes.position.needsUpdate = true; serpDorsalGeo.computeVertexNormals(); serpDorsalGeo.computeBoundingSphere();
      for (var wi = 0; wi < 28; wi++) {
        var wr = Math.min(serpRings - 1, Math.floor(wi / 28 * serpRings)), wc = serpCenters[wr];
        put(serpWake, wi, wc.x + Math.sin(t * 1.3 + wi) * 0.4 * U, wc.y + Math.cos(t * 1.1 + wi * 0.7) * 0.3 * U, wc.z + Math.cos(t * 1.2 + wi) * 0.4 * U, 0, U * (0.7 + (wi % 3) * 0.25));
      }
      serpWake.instanceMatrix.needsUpdate = true;
    }
    updateSerpent(0);
    scene.add(serpBody); scene.add(serpDorsal); scene.add(serpTail); scene.add(serpWake); scene.add(serpHead); lineLife.push(serpBody, serpDorsal, serpTail, serpWake, serpHead);
    stats.serpent = { segments: sPlan.segments, fins: sPlan.fins, draws: 6, lateral_m: sPlan.lateral_m, length_m: sPlan.length_m, tubeSides: serpSides, wake: 28 };
    // broken ships (quality rebuild): lofted hull language — keel, V-bottom, sheer
    // line, bow stem, rounded stern, ribs, strakes, torn breaches, growth and sand
    // mounds — with readable cargo/cabin/engine compartments lit through breaches.
    var hullMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0.18, emissive: 0x16211a, emissiveIntensity: 0.3, side: THREE.DoubleSide });
    var propMat = new THREE.MeshStandardMaterial({ color: 0x8a7355, roughness: 0.82, metalness: 0.2, emissive: 0x1c1408, emissiveIntensity: 0.45, side: THREE.DoubleSide });
    var growthMat = new THREE.MeshStandardMaterial({ color: 0x39543a, roughness: 0.95, emissive: 0x0a1f14, emissiveIntensity: 0.25 });
    var glowMat = new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.32, metalness: 0.55, emissive: 0x8a5a10, emissiveIntensity: 1.0 });
    var shaftMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    var sandMat = new THREE.MeshStandardMaterial({ color: 0x5f5a42, roughness: 1, emissive: 0x101408, emissiveIntensity: 0.25 });
    function wreckGeometry(wp) {
      var L2 = wp.length_m, B = wp.beam_m, hull = [], props = [], growth = [], glow = [], shafts = [], mound = [];
      function box(arr, w, h, d, x, y, z, rx, ry, rz) { arr.push({ geo: new THREE.BoxGeometry(w, h, d), m: xform(x, y, z, rx || 0, ry || 0, rz || 0) }); }
      function cyl(arr, r1, r2, h, seg, x, y, z, rx, ry, rz) { arr.push({ geo: new THREE.CylinderGeometry(r1, r2, h, seg), m: xform(x, y, z, rx || 0, ry || 0, rz || 0) }); }
      function rock(arr, r, x, y, z, sx, sy, sz, seed) { arr.push({ geo: new THREE.DodecahedronGeometry(r, 0), m: xform(x, y, z, seed || 0, (seed || 0) * 1.3, (seed || 0) * 0.7, sx || 1, sy || 1, sz || 1) }); }
      function halfBeam(t) { return B / 2 * (0.5 + 0.5 * Math.sin(Math.PI * Math.max(0.04, Math.min(0.96, t)))) * (t > 0.84 ? 0.62 : 1); }
      function bottomY(t) { return 0.24 + 1.05 * Math.pow(Math.abs(t - 0.5) * 2, 2); }
      function sheerY(t) { return bottomY(t) + 2.95 + 0.35 * Math.sin(Math.PI * t) + (t > 0.82 ? 0.95 : 0) + (t < 0.18 ? 0.5 : 0); }
      function isBreach(sd, i) { return (sd < 0 && i === 3) || (sd > 0 && i === 5) || (sd > 0 && wp.breaches >= 3 && i === 1); }   // hull breach: swimmers/submarines enter here
      var segN = 7, segL = L2 / segN;
      for (var i = 0; i < segN; i++) {
        var t = (i + 0.5) / segN, z = -L2 / 2 + segL * (i + 0.5), hb = halfBeam(t), by = bottomY(t), sy = sheerY(t);
        box(hull, 0.55, 0.5, segL * 1.04, 0, by, z, 0, 0, 0);   // keel segments
        [-1, 1].forEach(function (sd) {
          box(hull, hb * 0.95, 0.26, segL * 1.02, sd * hb * 0.46, by + 0.24, z, 0, 0, sd * -0.3);   // V-bottom panels
          if (isBreach(sd, i)) {
            box(hull, 0.34, 1.0, segL * 0.96, sd * hb, by + 0.55, z, 0, sd * (t - 0.5) * 0.2, sd * -0.06);   // torn lower fragment
            box(hull, 0.34, 0.85, segL * 0.96, sd * hb, sy - 0.42, z, 0, sd * (t - 0.5) * 0.2, sd * -0.06);   // torn upper fragment
            for (var sp = 0; sp < 4; sp++) hull.push({ geo: new THREE.ConeGeometry(0.09, 0.55, 4), m: xform(sd * (hb + 0.05), by + 1.15 + sp * 0.42, z - segL * 0.36 + sp * segL * 0.22, 0, 0, sd * (0.7 + sp * 0.16)) });
            shafts.push({ geo: new THREE.PlaneGeometry(2.6, 5.4), m: xform(sd * (hb - 0.7), 2.35, z, 0, Math.PI / 2, sd * 0.48) });
          } else {
            box(hull, 0.34, sy - by, segL * 0.98, sd * hb, (by + sy) / 2, z, 0, sd * (t - 0.5) * 0.22, sd * -0.06);   // side panel on the sheer line
          }
          [0.85, 1.75, 2.65].forEach(function (off) { if (!(isBreach(sd, i) && off > 1.2 && off < 2.4)) box(hull, 0.12, 0.13, segL * 0.96, sd * (hb + 0.2), by + off, z, 0, sd * (t - 0.5) * 0.22, 0); });   // strakes
          if (i < segN - 1) box(hull, 0.16, sy - by, 0.18, sd * (hb + 0.24), (by + sy) / 2, z + segL / 2, 0, sd * (t - 0.5) * 0.22, 0);   // frame timbers break the flat side
          box(hull, 0.42, 0.28, segL * 0.98, sd * hb, sy + 0.12, z, 0, sd * (t - 0.5) * 0.22, 0);   // gunwale
        });
      }
      hull.push({ geo: new THREE.CylinderGeometry(0.08, B * 0.34, L2 * 0.2, 4, 1), m: xform(0, 2.0, L2 * 0.43, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.62) });   // bow wedge
      box(hull, 0.42, 5.2, 0.6, 0, 2.8, L2 * 0.52, -0.42, 0, 0);   // bow stem post
      cyl(hull, 0.07, 0.11, 3.6, 6, 0, 4.6, L2 * 0.56, 1.05, 0, 0);   // bowsprit remnant
      hull.push({ geo: new THREE.SphereGeometry(1, 12, 7), m: xform(0, 2.05, -L2 * 0.48, 0, 0, 0, B * 0.46, 1.75, 0.55) });   // rounded stern
      [-0.36, -0.2, -0.04, 0.12, 0.28, 0.4].forEach(function (zf) {
        hull.push({ geo: new THREE.TorusGeometry(B * 0.42, 0.09, 5, 14, Math.PI), m: xform(0, 0.78, zf * L2, 0, 0, 0, 1, 0.78, 1) });   // exposed ribs
      });
      [-0.34, -0.18, 0, 0.18, 0.34].forEach(function (zf, di) {
        if (di === 2) return;   // open hatch over the cabin/cargo break
        box(hull, B * 0.9, 0.22, 0.34, 0, 4.02 + (di % 2) * 0.12, zf * L2, 0, 0, di === 3 ? 0.14 : 0.02);   // deck beams
        box(hull, B * 0.72, 0.12, 1.15, (di % 2 ? 0.5 : -0.4), 4.18, zf * L2 + 0.55, di === 1 ? 0.1 : 0, di * 0.12, di === 3 ? 0.2 : 0);   // broken deck planks
      });
      cyl(hull, 0.2, 0.3, 7.4, 7, 0, 6.5, L2 * 0.08, 0.18, 0, 0.42);   // broken mast
      cyl(hull, 0.11, 0.11, 4.4, 6, 0.9, 8.15, L2 * 0.08, 0, 0, Math.PI / 2 - 0.42);   // yardarm
      cyl(hull, 0.09, 0.14, 4.6, 6, 1.8, 4.35, L2 * 0.18, 0.2, 0, 1.2);   // fallen spar on deck
      cyl(hull, 0.025, 0.025, L2 * 0.52, 4, 0.55, 6.4, L2 * 0.28, 1.02, 0, 0.12);   // rigging remnant to bow
      cyl(hull, 0.025, 0.025, L2 * 0.5, 4, -0.55, 6.35, -L2 * 0.2, -1.05, 0, -0.1);   // rigging remnant to stern
      [-L2 * 0.14, L2 * 0.18].forEach(function (bz) {   // bulkheads with a door gap
        box(hull, B * 0.3, 2.8, 0.35, -B * 0.31, 2.0, bz, 0, 0, 0);
        box(hull, B * 0.3, 2.8, 0.35, B * 0.31, 2.0, bz, 0, 0, 0);
        box(hull, B * 0.86, 0.8, 0.35, 0, 3.6, bz, 0, 0, 0);   // lintel over the door
        box(hull, 0.18, 2.5, 0.42, -0.82, 1.95, bz, 0, 0, 0); box(hull, 0.18, 2.5, 0.42, 0.82, 1.95, bz, 0, 0, 0);   // door frame
      });
      function crate(x, y, z, s, ry) {
        box(props, s, s, s, x, y, z, 0, ry || 0, 0);
        [-0.5, 0.5].forEach(function (e) { box(props, 0.12, s * 1.02, 0.12, x + e * s, y, z - s / 2, 0, ry || 0, 0); box(props, 0.12, s * 1.02, 0.12, x + e * s, y, z + s / 2, 0, ry || 0, 0); });
        box(props, s * 1.02, 0.12, s * 1.02, x, y + s / 2, z, 0, ry || 0, 0);
      }
      function barrel(x, z) {
        cyl(props, 0.55, 0.55, 1.3, 9, x, 1.55, z, 0, 0, 0);
        [1.08, 1.98].forEach(function (yy) { props.push({ geo: new THREE.TorusGeometry(0.56, 0.045, 5, 12), m: xform(x, yy, z, Math.PI / 2, 0, 0) }); });
      }
      crate(-2.4, 1.55, -L2 * 0.3, 1.25, 0.2); crate(2.6, 1.55, -L2 * 0.37, 1.25, -0.15); crate(2.5, 1.5, -L2 * 0.22, 1.1, 0.4); crate(-2.5, 2.75, -L2 * 0.31, 1.05, 0.1);   // cargo kept to the sides so the hold aisle reads
      barrel(-3, -L2 * 0.2); barrel(3, -L2 * 0.22); barrel(1.6, -L2 * 0.18);
      box(props, 2.2, 0.18, 1.2, 0, 1.95, L2 * 0.02, 0, 0, 0);   // cabin table
      [-0.9, 0.9].forEach(function (lx) { [-0.45, 0.45].forEach(function (lz) { box(props, 0.14, 0.95, 0.14, lx, 1.42, L2 * 0.02 + lz, 0, 0, 0); }); });
      box(props, 1.1, 0.32, 2.6, -B * 0.3, 1.3, L2 * 0.03, 0, 0, 0); box(props, 1.1, 0.32, 2.6, -B * 0.3, 2.5, L2 * 0.03, 0, 0, 0);   // bunks
      box(props, 0.95, 0.16, 2.3, -B * 0.3, 1.52, L2 * 0.03, 0, 0, 0); box(props, 0.95, 0.16, 2.3, -B * 0.3, 2.72, L2 * 0.03, 0, 0, 0);
      glow.push({ geo: new THREE.SphereGeometry(0.16, 7, 5), m: xform(0.7, 2.35, L2 * 0.02, 0, 0, 0) });   // cabin lantern
      props.push({ geo: new THREE.TorusGeometry(0.24, 0.035, 5, 10), m: xform(0.7, 2.35, L2 * 0.02, 0, 0, 0) });
      [-1, 1].forEach(function (sd) {
        props.push({ geo: new THREE.TorusGeometry(0.42, 0.09, 5, 12), m: xform(sd * (B / 2 - 0.12), 2.9, L2 * 0.02, 0, Math.PI / 2, 0) });
        glow.push({ geo: new THREE.CircleGeometry(0.36, 12), m: xform(sd * (B / 2 - 0.16), 2.9, L2 * 0.02, 0, Math.PI / 2, 0) });
      });
      cyl(props, 0.85, 0.85, 3.4, 10, 0, 1.75, L2 * 0.3, Math.PI / 2, 0, 0);   // engine boiler
      box(props, 1.7, 1.5, 1.1, 0, 1.45, L2 * 0.38, 0, 0, 0);   // firebox
      cyl(props, 0.22, 0.22, 4.4, 7, -1.35, 3.05, L2 * 0.3, Math.PI / 2, 0, 0);
      cyl(props, 0.22, 0.22, 4.4, 7, 1.35, 3.05, L2 * 0.3, Math.PI / 2, 0, 0);
      cyl(props, 0.18, 0.18, 1.8, 7, -1.35, 2.25, L2 * 0.24, 0, 0, 0);
      props.push({ geo: new THREE.TorusGeometry(0.5, 0.08, 5, 12), m: xform(0, 2.55, L2 * 0.4, 0, 0, 0) });   // valve wheel
      box(props, 0.95, 0.1, 0.1, 0, 2.55, L2 * 0.4, 0, 0, 0); box(props, 0.1, 0.95, 0.1, 0, 2.55, L2 * 0.4, 0, 0, 0);
      glow.push({ geo: new THREE.CylinderGeometry(0.16, 0.16, 0.08, 10), m: xform(0.85, 2.75, L2 * 0.36, Math.PI / 2, 0, 0) });   // gauge
      for (var li = 0; li < wp.loot; li++) {   // chests + coin stacks, readable as treasure not gold blobs
        var lz = li % 2 ? L2 * 0.04 : -L2 * 0.27, lx = ((li * 1.37) % 3) - 1.2;
        box(props, 0.95, 0.58, 0.68, lx, 1.28, lz + (li % 3) * 0.72, 0, li * 0.4, 0);
        box(props, 0.98, 0.16, 0.7, lx, 1.62, lz + (li % 3) * 0.72, li % 2 ? 0.22 : 0, li * 0.4, 0);
        glow.push({ geo: new THREE.CylinderGeometry(0.3, 0.3, 0.14, 9), m: xform(lx + 0.72, 1.12, lz + (li % 3) * 0.72, 0, 0, 0) });
      }
      for (var gi = 0; gi < 72; gi++) {
        var gt = (gi * 0.618) % 1, gz = -L2 / 2 + gt * L2, gsd = gi % 2 ? 1 : -1;
        rock(growth, 0.16 + (gi % 3) * 0.06, gsd * (halfBeam(gt) + 0.22), 0.65 + (gi % 6) * 0.48, gz, 1.25, 0.75, 1.05, gi * 0.7);
        if (gi % 3 === 0) cyl(growth, 0.03, 0.055, 0.62, 4, gsd * (halfBeam(gt) + 0.3), 1.05 + (gi % 4) * 0.5, gz + 0.2, gsd * 0.35, 0, gsd * -0.3);
      }
      mound.push({ geo: new THREE.SphereGeometry(1, 12, 7), m: xform(0, -0.04, 0, 0, 0, 0, B * 0.78, 0.24, L2 * 0.5) });
      mound.push({ geo: new THREE.SphereGeometry(1, 10, 6), m: xform(1.2, -0.05, L2 * 0.34, 0, 0.4, 0, B * 0.48, 0.18, L2 * 0.22) });
      mound.push({ geo: new THREE.SphereGeometry(1, 10, 6), m: xform(-1.1, -0.05, -L2 * 0.34, 0, -0.3, 0, B * 0.5, 0.2, L2 * 0.22) });
      var hullGeo = mergeGeos(hull), hp = hullGeo.attributes.position, hc = [];
      for (var hvi = 0; hvi < hp.count; hvi++) {
        var hx = hp.getX(hvi), hy = hp.getY(hvi), hz = hp.getZ(hvi), hn = 0.5 + 0.5 * Math.sin(hz * 1.7 + hy * 2.3 + hx * 0.8), hr = 0.07 + hn * 0.05, hg = 0.06 + hn * 0.04, hb2 = 0.04 + hn * 0.02;
        if (hy < 1.35) { hr = hr * 0.55 + 0.02; hg = hg * 0.55 + 0.045; hb2 = hb2 * 0.55 + 0.03; }
        hc.push(hr, hg, hb2);
      }
      hullGeo.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
      return { hull: hullGeo, props: mergeGeos(props), growth: mergeGeos(growth), glow: mergeGeos(glow), shafts: mergeGeos(shafts), mound: mergeGeos(mound) };
    }
    var wreckAnchors = [], wreckTris = 0;
    wreckPlan(L.total, U).forEach(function (wp) {
      var p = L.at(wp.s_frac * L.total), g = new THREE.Group(); g.name = wp.id;
      var geos = wreckGeometry(wp);
      var hm = new THREE.Mesh(geos.hull, hullMat); hm.name = wp.id + '-hull'; g.add(hm);
      var pm = new THREE.Mesh(geos.props, propMat); pm.name = wp.id + '-interior'; g.add(pm);
      var gm = new THREE.Mesh(geos.growth, growthMat); gm.name = wp.id + '-growth'; g.add(gm);
      var lm = new THREE.Mesh(geos.glow, glowMat); lm.name = wp.id + '-loot'; g.add(lm);
      var sm = new THREE.Mesh(geos.shafts, shaftMat); sm.name = wp.id + '-light-shafts'; sm.renderOrder = 4; g.add(sm);
      var mm = new THREE.Mesh(geos.mound, sandMat); mm.name = wp.id + '-sand-mound'; g.add(mm);
      var bl = new THREE.PointLight(0x9fe8ff, 6.5, 42 * U, 1.4); bl.name = wp.id + '-breach-light'; bl.position.set(0, 2.7, -wp.length_m * 0.08); g.add(bl);
      wreckTris += (geos.hull.attributes.position.count + geos.props.attributes.position.count + geos.growth.attributes.position.count + geos.glow.attributes.position.count + geos.shafts.attributes.position.count + geos.mound.attributes.position.count) / 3;
      g.position.set(p.x + Math.cos(p.yaw) * wp.lateral_m * U * wp.side, L.tileY(p.x, p.z) - 1.12 * U, p.z - Math.sin(p.yaw) * wp.lateral_m * U * wp.side);
      g.rotation.set(0.03, p.yaw + wp.yaw_off, 0.06 * wp.side); g.scale.setScalar(U);
      scene.add(g); lineLife.push(g);
      g.updateMatrixWorld(true);
      var compAt = { cargo: [0, 2.2, -wp.length_m * 0.27], cabin: [0, 2.2, wp.length_m * 0.02], engine: [0, 2.2, wp.length_m * 0.3] }, compWorld = {};
      Object.keys(compAt).forEach(function (ck) { var vv = new THREE.Vector3(compAt[ck][0], compAt[ck][1], compAt[ck][2]).applyMatrix4(g.matrixWorld); compWorld[ck] = [vv.x, vv.y, vv.z]; });
      wreckAnchors.push({ id: wp.id, x: g.position.x, y: g.position.y, z: g.position.z, yaw: p.yaw + wp.yaw_off, compartments: compWorld });
    });
    stats.wrecks = { ships: wreckAnchors.length, compartments: 3, breaches: 5, draws: wreckAnchors.length * 6, tris: wreckTris, detail: wreckDetailPlan(wreckPlan(L.total, U)[0]) };
    stats.wreckAnchors = wreckAnchors;
    // dock surface ripples: expanding rings above the fishing school so the water reads occupied.
    // Loop 2: thicker near-white rings on three offset centres over the school orbit, lifted a
    // touch above the surface sheet so they read at the dock capture angle (same 3 draws).
    var ripples = [];
    if (dockAnchorPos) {
      [[-4, 0], [3, -3], [2, 4]].forEach(function (off, rpi) {
        var rip = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40), new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
        rip.rotation.x = -Math.PI / 2; rip.name = 'reef-dock-ripple'; rip.renderOrder = 5;
        rip.position.set(dockAnchorPos[0] + off[0] * U, L.tileY(dockAnchorPos[0], dockAnchorPos[1]) + 2.42 * U, dockAnchorPos[1] + off[1] * U);
        rip.userData.seed = rpi * 0.37; scene.add(rip); ripples.push(rip);
      });
    }
    // pond surface rings: one expanding ring per mini pond so the painted puddle reads
    // occupied from shore height (single instanced draw, same ripplePhase as the dock)
    var pondRipples = null;
    if (stats.pondAnchors && stats.pondAnchors.length) {
      var prGeo = new THREE.RingGeometry(0.72, 1, 28); prGeo.rotateX(-Math.PI / 2);
      pondRipples = new THREE.InstancedMesh(prGeo, new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }), stats.pondAnchors.length);
      pondRipples.name = 'pond-fish-ripple'; pondRipples.frustumCulled = false; pondRipples.renderOrder = 5;
      stats.pondAnchors.forEach(function (a, i) { put(pondRipples, i, a.x, a.y + pondSurfaceU() * U, a.z, 0, U); });
      pondRipples.instanceMatrix.needsUpdate = true; scene.add(pondRipples);
      // pond surface: a dark glossy disc under the fish so the mini pond reads as
      // water at player height even where the shader puddle tint is faint
      var psGeo = new THREE.CircleGeometry(2.1, 24); psGeo.rotateX(-Math.PI / 2);
      var pondSurf = new THREE.InstancedMesh(psGeo, new THREE.MeshStandardMaterial({ color: 0x0a2e2a, roughness: 0.08, metalness: 0.1, emissive: 0x06201c, emissiveIntensity: 0.7, transparent: true, opacity: 0.94 }), stats.pondAnchors.length);
      pondSurf.name = 'pond-fish-surface'; pondSurf.frustumCulled = false;
      stats.pondAnchors.forEach(function (a, i) { put(pondSurf, i, a.x, a.y + pondSurfaceU() * U, a.z, 0, U); });   // surface disc at the ripple waterline; fish centres stay below it
      pondSurf.instanceMatrix.needsUpdate = true; scene.add(pondSurf); pondRipples.userData.surface = pondSurf;
    }
    stats.coral = { clusters: cAnchors.length, staghorn: stagList.length * 3, brain: brainList.length, fans: fanList.length, anemones: anemList.length, kelp: kelpList.length, arches: 9, rays: 24, caustics: 40, snow: NSNOW, ripples: ripples.length, branchTris: branchCoralGeo.attributes.position.count / 3, brainTris: brainCoralGeo.index ? brainCoralGeo.index.count / 3 : brainCoralGeo.attributes.position.count / 3, anemoneTris: anemoneGeo.attributes.position.count / 3, kelpTris: kelpGeo.attributes.position.count / 3 };
    // arrival signage at both ends of the line
    function sign(text, sub, s, dy) {
      var c = document.createElement('canvas'); c.width = 1024; c.height = 256; var x = c.getContext('2d');
      x.fillStyle = 'rgba(4,20,28,0.92)'; x.fillRect(0, 0, 1024, 256); x.strokeStyle = '#4ac8ff'; x.lineWidth = 8; x.strokeRect(8, 8, 1008, 240);
      x.textAlign = 'center'; x.fillStyle = '#eafff3'; x.font = '700 84px Georgia, serif'; x.fillText(text, 512, 118);
      x.fillStyle = '#4ac8ff'; x.font = '600 44px Georgia, serif'; x.fillText(sub, 512, 196);
      var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      // back-to-back FrontSide panels sharing one texture: a single DoubleSide plane renders
      // its canvas mirrored from behind, so each approach direction gets its own face.
      var p = L.at(s), signMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false });
      var nx = Math.sin(p.yaw) * 0.02 * U, nz = Math.cos(p.yaw) * 0.02 * U, sy = L.tileY(p.x, p.z) + dy * U;
      var mesh = new THREE.Mesh(new THREE.PlaneGeometry(16 * U, 4 * U), signMat);
      mesh.position.set(p.x + nx, sy, p.z + nz); mesh.rotation.y = p.yaw; mesh.name = 'reef-line-sign'; scene.add(mesh);
      var back = new THREE.Mesh(new THREE.PlaneGeometry(16 * U, 4 * U), signMat);
      back.position.set(p.x - nx, sy, p.z - nz); back.rotation.y = p.yaw + Math.PI; back.name = 'reef-sign-back'; scene.add(back);
      stats.signs++;
    }
    sign('REEF CITY', 'ELEVATOR UP TO THE REEF BUILDINGS', 26 * U, 7);
    sign('REEF LINE SHORE', 'COLOSSEUM · J TUNNEL LINE', L.total - 26 * U, 7);
    // ── subway vision pass (2026-12-03): the Reef leg is a GLASS TUNNEL on an underground
    // line (Colosseum ↔ Marketplace ↔ Reef). Arch ribs + a crown light strip make the glass
    // read from inside the train; a station platform with door-aligned markers receives
    // the train at the Reef end; the train itself gets themed sections (below).
    var trainDoors = [], trainThemed = false;
    (function glassTunnel() {
      var nRib = Math.max(1, Math.ceil(L.total / (18 * U)));
      // Real-kit measure (2026-12-05): glass centre tile+3.6 m, radius 4.2 m. Ribs hug
      // the glass at r=4.05 m and run past the half-arch so both feet seat on the tube
      // floor chord (foot centre tile+0.15 m); crown sits just inside the glass crown.
      var ribGeo = new THREE.TorusGeometry(4.05, 0.055, 6, 28, 5.18); ribGeo.rotateZ(Math.PI / 2 - 5.18 / 2);
      var ribs = new THREE.InstancedMesh(ribGeo, new THREE.MeshStandardMaterial({ color: 0xcfe9f4, roughness: 0.22, metalness: 0.85, envMapIntensity: 1.25, emissive: 0x14424e, emissiveIntensity: 0.6 }), nRib);
      ribs.name = 'reef-glass-tunnel-ribs'; ribs.frustumCulled = false;
      var crown = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.045, 18), new THREE.MeshBasicMaterial({ color: 0xbdf3ff }), nRib);
      crown.name = 'reef-tunnel-crown-lights'; crown.frustumCulled = false;
      for (var i = 0; i < nRib; i++) {
        var s = (i + 0.5) * 18 * U, p = L.at(Math.min(s, L.total - 1)), y = L.tileY(p.x, p.z) + 3.6 * U;
        e.set(0, p.yaw, 0); q.setFromEuler(e); v.set(p.x, y, p.z); sv.setScalar(U); m4.compose(v, q, sv); ribs.setMatrixAt(i, m4);
        put(crown, i, p.x, y + 3.85 * U, p.z, p.yaw, U);   // crown strip just inside the glass crown (tile+7.45 m vs glass tile+7.8 m), continuous 18 m runs
      }
      ribs.instanceMatrix.needsUpdate = true; crown.instanceMatrix.needsUpdate = true;
      scene.add(ribs); scene.add(crown); lineLife.push(ribs, crown);
      stats.tunnel = { ribs: nRib, crownLights: nRib, glass: 1 };
    })();
    (function reefStation() {
      // Platform INSIDE the glass beside the Reef-end dwell (train centre s=30 m, cars
      // at 10/30/50 m): deck spans lateral 1.88-3.03 m (train side 1.78 m, glass chord
      // 3.06 m at deck height), top tile+0.66 m under the door bottoms (tile+0.8 m).
      var deck = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.35, 6), new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.85, emissive: 0x141008, emissiveIntensity: 0.4 }), 10);
      deck.name = 'reef-station-platform'; deck.frustumCulled = false;
      var edge = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.1, 5.8), new THREE.MeshBasicMaterial({ color: 0x2fe8c9 }), 10);
      edge.name = 'reef-station-edge-lights'; edge.frustumCulled = false;
      for (var i = 0; i < 10; i++) {
        var s = (3 + i * 6) * U, p = L.at(s), nx = Math.cos(p.yaw), nz = -Math.sin(p.yaw), y = L.tileY(p.x, p.z);
        put(deck, i, p.x + nx * 2.45 * U, y + 0.48 * U, p.z + nz * 2.45 * U, p.yaw, U);
        put(edge, i, p.x + nx * 1.95 * U, y + 0.68 * U, p.z + nz * 1.95 * U, p.yaw, U);
      }
      deck.instanceMatrix.needsUpdate = true; edge.instanceMatrix.needsUpdate = true;
      scene.add(deck); scene.add(edge); lineLife.push(deck, edge);
      var markers = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.06, 3.2), new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.35, metalness: 0.6, emissive: 0x33270a, emissiveIntensity: 0.7 }), 3);
      markers.name = 'reef-station-door-markers'; markers.frustumCulled = false;
      [10, 30, 50].forEach(function (sm, i) { var p = L.at(sm * U); put(markers, i, p.x + Math.cos(p.yaw) * 2.1 * U, L.tileY(p.x, p.z) + 0.69 * U, p.z - Math.sin(p.yaw) * 2.1 * U, p.yaw, U); });
      markers.instanceMatrix.needsUpdate = true; scene.add(markers); lineLife.push(markers);
      stats.station = { platform: 10, edgeLights: 10, doorMarkers: 3, dwell_m: 30 };
    })();
    sign('REEF CITY STATION', 'COLOSSEUM · MARKETPLACE · REEF', 30 * U, 8);
    // themed train sections: the host train (window.__reefTrain, three capsule cars)
    // gains a glass dome top, a themed trim + destination screen per car
    // (Colosseum gold / Marketplace violet / Reef teal), corridor bellows, and side doors
    // that slide open at the Reef dwell. Applied once, retried until the train exists.
    function themeTrain() {
      var g = root.__reefTrain; if (!g || trainThemed) return false;
      var themes = [
        { name: 'COLOSSEUM', trim: 0xe8c45c, glow: 0xffc35a },
        { name: 'MARKETPLACE', trim: 0xc89fff, glow: 0xb070ff },
        { name: 'REEF CITY', trim: 0x2fe8c9, glow: 0x2fe8c9 }
      ];
      var glassM = new THREE.MeshPhysicalMaterial({ color: 0xbfe9f7, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, envMapIntensity: 1.6, clearcoat: 0.6, clearcoatRoughness: 0.08, side: THREE.DoubleSide, depthWrite: false, emissive: 0x0a2e3a, emissiveIntensity: 0.25 });   // sleek glass: subtle tint, clean reflections, no transmission cost
      themes.forEach(function (th, c) {
        var z0 = (c - 1) * 20 * U;
        var dome = new THREE.Mesh(new THREE.SphereGeometry(1.55 * U, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), glassM);
        dome.name = 'reef-train-glass-dome'; dome.position.set(0, 3.55 * U, z0); dome.scale.set(1, 0.62, 3.4); g.add(dome);
        var trimM = new THREE.MeshStandardMaterial({ color: th.trim, roughness: 0.35, metalness: 0.55, emissive: th.glow, emissiveIntensity: 0.55 });
        var ring = new THREE.Mesh(new THREE.TorusGeometry(1.72 * U, 0.09 * U, 5, 20), trimM); ring.name = 'reef-train-theme-ring'; ring.position.set(0, 2.2 * U, z0); g.add(ring);
        var skirt = new THREE.Mesh(new THREE.BoxGeometry(3.55 * U, 0.22 * U, 15 * U), trimM); skirt.name = 'reef-train-theme-skirt'; skirt.position.set(0, 1.55 * U, z0); g.add(skirt);
        var sc2 = document.createElement('canvas'); sc2.width = 512; sc2.height = 96; var sx = sc2.getContext('2d');
        sx.fillStyle = '#05080e'; sx.fillRect(0, 0, 512, 96); sx.fillStyle = '#' + th.glow.toString(16).padStart(6, '0'); sx.font = '700 44px monospace'; sx.textAlign = 'center'; sx.textBaseline = 'middle'; sx.fillText(th.name, 256, 50);
        var stex = new THREE.CanvasTexture(sc2); stex.colorSpace = THREE.SRGBColorSpace;
        [-1, 1].forEach(function (sd) {
          var scr = new THREE.Mesh(new THREE.PlaneGeometry(4.6 * U, 0.85 * U), new THREE.MeshBasicMaterial({ map: stex, toneMapped: false }));
          scr.name = 'reef-train-destination'; scr.position.set(sd * 1.78 * U, 3.15 * U, z0); scr.rotation.y = sd > 0 ? Math.PI / 2 : -Math.PI / 2; g.add(scr);
          [-0.85, 0.85].forEach(function (dz) {
            var door = new THREE.Mesh(new THREE.BoxGeometry(0.08 * U, 2.1 * U, 0.8 * U), new THREE.MeshStandardMaterial({ color: 0x2b4a5a, roughness: 0.3, metalness: 0.5, emissive: th.glow, emissiveIntensity: 0.35 }));
            door.name = 'reef-train-door'; door.position.set(sd * 1.74 * U, 1.85 * U, z0 + dz * U); door.userData = { z0: z0 + dz * U, dir: dz > 0 ? 1 : -1 };
            g.add(door); trainDoors.push(door);
          });
        });
      });
      [-10, 10].forEach(function (zb) {   // corridor bellows between cars
        var bel = new THREE.Mesh(new THREE.CylinderGeometry(1.35 * U, 1.35 * U, 1.6 * U, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0x22303c, roughness: 0.85, side: THREE.DoubleSide }));
        bel.name = 'reef-train-bellows'; bel.rotation.x = Math.PI / 2; bel.position.set(0, 2.2 * U, zb * U); g.add(bel);
      });
      trainThemed = true;
      stats.train = { themed: 1, cars: 3, domes: 3, doors: trainDoors.length, bellows: 2, themes: 'colosseum,marketplace,reef' };
      return true;
    }
    themeTrain();
    // reef-city arrival dressing (round 2, Israel: "Reef city look looks basic"): coral garden,
    // kelp, a glow path to the elevator end, a landing ring and light posts — city surfaces only,
    // reef home GLBs untouched. All instanced, gated with the fish.
    var city = [];
    function cityPut(im, i, s, lat, dy, yaw, sc) { var p = L.at(s); put(im, i, p.x + Math.cos(p.yaw) * lat * U, L.tileY(p.x, p.z) + dy * U, p.z - Math.sin(p.yaw) * lat * U, yaw + p.yaw, sc * U); }
    var coral = new THREE.InstancedMesh(branchCoralGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.66, emissive: 0x331111, emissiveIntensity: 0.5 }), 90);   // reef detail pass: branching colonies replace faceted rocks
    coral.name = 'reef-city-coral'; coral.frustumCulled = false;
    var brain = new THREE.InstancedMesh(brainCoralGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, emissive: 0x1a0f2a, emissiveIntensity: 0.5 }), 40);   // ridged maze domes
    brain.name = 'reef-city-brain-coral'; brain.frustumCulled = false;
    var cityFans = new THREE.InstancedMesh(fanGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, map: fanTexture(), roughness: 0.6, emissive: 0x2a1030, emissiveIntensity: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }), 24);
    cityFans.name = 'reef-city-fans'; cityFans.frustumCulled = false;
    var cityAnem = new THREE.InstancedMesh(anemoneGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0x2a0a2a, emissiveIntensity: 0.7 }), 24);
    cityAnem.name = 'reef-city-anemones'; cityAnem.frustumCulled = false;
    var coralPal = [0xff7a5c, 0xffa0c8, 0xffc45c, 0x7dffd4, 0xc89fff];
    // Loop 2 terrain pass: coral sits in six spaced beds flanking the path (not scattered
    // dots), brain coral clusters at bed centres, kelp in four groves — same counts/draws.
    var coralBeds = [[14, -8], [26, 9], [38, -10], [50, 8], [62, -9], [74, 10]];
    for (var ci = 0; ci < 90; ci++) {
      var bed = coralBeds[ci % coralBeds.length], ring = Math.floor(ci / coralBeds.length), ang = ring * 2.399;
      col.setHex(coralPal[ci % coralPal.length]); coral.setColorAt(ci, col);
      cityPut(coral, ci, (bed[0] + Math.cos(ang) * (1.2 + (ring % 4) * 0.8)) * U, bed[1] + Math.sin(ang) * (1.0 + (ring % 3) * 0.7), -0.15, ci * 1.7, 0.75 + (ci % 4) * 0.4);
    }
    for (var bi2 = 0; bi2 < 40; bi2++) {
      var bbed = coralBeds[bi2 % coralBeds.length], bring = Math.floor(bi2 / coralBeds.length), bang = bring * 2.399 + 0.8;
      col.setHex(brainPal[bi2 % brainPal.length]); brain.setColorAt(bi2, col);
      cityPut(brain, bi2, (bbed[0] + Math.cos(bang) * (0.6 + (bring % 3) * 0.7)) * U, bbed[1] + Math.sin(bang) * (0.5 + (bring % 2) * 0.6), -0.05, bi2 * 2.3, 0.7 + (bi2 % 3) * 0.4);
    }
    for (var fi2 = 0; fi2 < 24; fi2++) {
      var fbed = coralBeds[fi2 % coralBeds.length], fring = Math.floor(fi2 / coralBeds.length), fang = fring * 2.399 + 1.6;
      col.setHex(coralPal[(fi2 + 1) % coralPal.length]); cityFans.setColorAt(fi2, col);
      cityPut(cityFans, fi2, (fbed[0] + Math.cos(fang) * 2.2) * U, fbed[1] + Math.sin(fang) * 1.8, -0.1, fi2 * 1.3, 0.75 + (fi2 % 3) * 0.25);
      col.setHex(coralPal[(fi2 + 3) % coralPal.length]); cityAnem.setColorAt(fi2, col);
      cityPut(cityAnem, fi2, (fbed[0] + Math.cos(fang + 0.7) * 1.5) * U, fbed[1] + Math.sin(fang + 0.7) * 1.3, -0.15, fi2 * 2.1, 0.7 + (fi2 % 3) * 0.3);
    }
    if (coral.instanceColor) coral.instanceColor.needsUpdate = true;
    if (brain.instanceColor) brain.instanceColor.needsUpdate = true;
    if (cityFans.instanceColor) cityFans.instanceColor.needsUpdate = true;
    if (cityAnem.instanceColor) cityAnem.instanceColor.needsUpdate = true;
    coral.instanceMatrix.needsUpdate = true; brain.instanceMatrix.needsUpdate = true; cityFans.instanceMatrix.needsUpdate = true; cityAnem.instanceMatrix.needsUpdate = true;
    scene.add(coral); scene.add(brain); scene.add(cityFans); scene.add(cityAnem); city.push(coral, brain, cityFans, cityAnem);
    var kelp = new THREE.InstancedMesh(kelpGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.82, emissive: 0x062414, emissiveIntensity: 0.32, side: THREE.DoubleSide }), 48);
    kelp.name = 'reef-city-kelp'; kelp.frustumCulled = false;
    var cityKelpBase = [];
    var kelpGroves = [[20, -13], [34, 14], [56, -14], [70, 13]];
    for (var ki = 0; ki < 48; ki++) { var grove = kelpGroves[ki % kelpGroves.length], gring = Math.floor(ki / kelpGroves.length), gang = gring * 2.399; var kp = L.at((grove[0] + Math.cos(gang) * (0.8 + (gring % 4) * 0.6)) * U), klat = grove[1] + Math.sin(gang) * (0.7 + (gring % 3) * 0.5); var krec = { x: kp.x + Math.cos(kp.yaw) * klat * U, y: L.tileY(kp.x, kp.z) - 0.9 * U, z: kp.z - Math.sin(kp.yaw) * klat * U, yaw: ki * 0.9 + kp.yaw, sc: (0.8 + (ki % 3) * 0.3) * U, seed: ki * 1.31 }; cityKelpBase.push(krec); put(kelp, ki, krec.x, krec.y, krec.z, krec.yaw, krec.sc); }
    kelp.instanceMatrix.needsUpdate = true; scene.add(kelp); city.push(kelp);
    var path = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.05, 1.2, 0.12, 10), new THREE.MeshStandardMaterial({ color: 0x9db8ad, roughness: 0.85, emissive: 0x0d3a30, emissiveIntensity: 0.8 }), 14);   // stone stepping discs, not glow rectangles
    path.name = 'reef-city-path'; path.frustumCulled = false;
    for (var pi2 = 0; pi2 < 14; pi2++) cityPut(path, pi2, (4 + pi2 * 2.2) * U, 0, 0.15, 0, 1);
    path.instanceMatrix.needsUpdate = true; scene.add(path); city.push(path);
    var ringP = L.at(10 * U);
    var ring = new THREE.Mesh(new THREE.RingGeometry(4.4 * U, 5.2 * U, 40), new THREE.MeshBasicMaterial({ color: 0xe8c45c, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(ringP.x, L.tileY(ringP.x, ringP.z) + 0.2 * U, ringP.z); ring.name = 'reef-city-landing-ring'; scene.add(ring); city.push(ring);
    var posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 2.6, 5), new THREE.MeshStandardMaterial({ color: 0x2b3844, roughness: 0.6 }), 6);
    posts.name = 'reef-city-posts'; posts.frustumCulled = false;
    var globes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ color: 0x9fe8ff }), 6);
    globes.name = 'reef-city-globes'; globes.frustumCulled = false;
    for (var li = 0; li < 6; li++) { var ls = (6 + li * 5) * U, ll = (li % 2 ? 1 : -1) * 3.4; cityPut(posts, li, ls, ll, 1.3, 0, 1); cityPut(globes, li, ls, ll, 2.8, 0, 1); }
    posts.instanceMatrix.needsUpdate = true; globes.instanceMatrix.needsUpdate = true;
    scene.add(posts); scene.add(globes); city.push(posts, globes);
    stats.city = { coral: 90, brain: 40, fans: 24, anemones: 24, kelp: 48, path: 14, posts: 6 };
    // ── round 3: submarine dock + Atlantian city dressing (city surfaces only; the 27 reef
    // home GLBs are never touched — md5-verified in the lane receipt) ──
    var stone = new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.85, emissive: 0x141008, emissiveIntensity: 0.4 });
    var goldM = new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.35, metalness: 0.6, emissive: 0x33270a, emissiveIntensity: 0.6 });
    var tealGlow = new THREE.MeshBasicMaterial({ color: 0x2fe8c9 });
    // submarine dock: platform + two berthing arms + mooring posts + signage + a berthed sub
    var dock = new THREE.Group(); dock.name = 'reef-submarine-dock';
    var dp = L.at(dockPlan().s_m * U);
    dock.position.set(dp.x + Math.cos(dp.yaw) * dockPlan().lateral_m * U, L.tileY(dp.x, dp.z) + 0.4 * U, dp.z - Math.sin(dp.yaw) * dockPlan().lateral_m * U);
    dock.rotation.y = dp.yaw; dock.scale.setScalar(U);
    var dockMeshes = 0;
    function dockAdd(mesh) { dock.add(mesh); dockMeshes++; return mesh; }
    var plat = dockAdd(new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 16), stone)); plat.position.set(2.5, 0.25, 0);
    var platTrim = dockAdd(new THREE.Mesh(new THREE.BoxGeometry(6.3, 0.16, 16.3), goldM)); platTrim.position.set(2.5, 0.56, 0);
    [-5.2, 5.2].forEach(function (z) { var arm = dockAdd(new THREE.Mesh(new THREE.BoxGeometry(9, 0.4, 1.5), stone)); arm.position.set(-2.5, 0.2, z); });
    // Loop 2 dock terrain: a spaced rock apron grounds the platform/berth edges (one instanced draw)
    var dockTerrain = dockAdd(new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.55, 0), new THREE.MeshStandardMaterial({ color: 0x8a7a5f, roughness: 0.95 }), 12));
    dockTerrain.name = 'reef-dock-terrain'; dockTerrain.frustumCulled = false;
    (function () {
      var tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), te = new THREE.Euler(), tv = new THREE.Vector3(), ts = new THREE.Vector3();
      for (var ti = 0; ti < 12; ti++) {
        var east = ti < 6, tz = -7 + (ti % 6) * 2.8;
        te.set(0, ti * 1.7, 0); tq.setFromEuler(te);
        tv.set(east ? 6.2 : -7.5, -0.3, tz); ts.set(0.8 + (ti % 3) * 0.3, 0.55, 0.8 + (ti % 2) * 0.3);
        tm.compose(tv, tq, ts); dockTerrain.setMatrixAt(ti, tm);
      }
      dockTerrain.instanceMatrix.needsUpdate = true;
    })();
    var postGeo = new THREE.CylinderGeometry(0.18, 0.22, 1.7, 6);
    [[-6.6, -5.2], [-6.6, 5.2], [-2.5, -5.2], [-2.5, 5.2], [5.2, -7.4], [5.2, 7.4], [5.2, 0], [-0.2, 0]].forEach(function (xz) {
      var post = dockAdd(new THREE.Mesh(postGeo, stone)); post.position.set(xz[0], 0.85, xz[1]);
      var tip = dockAdd(new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), tealGlow)); tip.position.set(xz[0], 1.8, xz[1]);
    });
    var sub = new THREE.Group(); sub.name = 'reef-berthed-sub'; sub.position.set(-4.2, -0.15, 0);
    var hull = new THREE.Mesh(new THREE.CapsuleGeometry(1.15, 7.5, 4, 10), new THREE.MeshStandardMaterial({ color: 0x2b4a5a, roughness: 0.4, metalness: 0.5, emissive: 0x0a2432, emissiveIntensity: 0.7 }));
    hull.rotation.x = Math.PI / 2; sub.add(hull);
    var tower = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.95, 8), hull.material); tower.position.set(0, 1.15, 0.6); sub.add(tower);
    var peri = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 5), hull.material); peri.position.set(0, 1.9, 0.6); sub.add(peri);
    var periLight = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 5), tealGlow); periLight.position.set(0, 2.35, 0.6); sub.add(periLight);
    [-1, 1].forEach(function (sd) { var fin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 0.7), hull.material); fin.position.set(sd * 1.2, 0, -4.2); sub.add(fin); });
    for (var ph = 0; ph < 5; ph++) {
      var port = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), tealGlow); port.position.set(1.12, 0.25, -2.4 + ph * 1.2); sub.add(port);
      var pframe = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 5, 12), goldM); pframe.rotation.y = Math.PI / 2; pframe.position.set(1.13, 0.25, -2.4 + ph * 1.2); sub.add(pframe);   // finished porthole frames, not bare glow dots
    }
    // tower hatch: framed door slab with a wheel handle (detail pass)
    var hatchFrame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.74, 0.08), goldM); hatchFrame.name = 'reef-sub-hatch'; hatchFrame.position.set(0, 1.15, 1.16); sub.add(hatchFrame);
    var hatchSlab = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.05), hull.material); hatchSlab.position.set(0, 1.15, 1.21); sub.add(hatchSlab);
    var hatchWheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 5, 12), goldM); hatchWheel.position.set(0, 1.15, 1.27); sub.add(hatchWheel);
    // Loop 3 boats pass: hull detail so the berthed sub reads as a vessel, not a capsule —
    // hull band rings, deck casing, bow planes, vertical rudder, tower window band, stern light
    [-2.6, 0, 2.6].forEach(function (z) { var hb = new THREE.Mesh(new THREE.TorusGeometry(1.16, 0.05, 5, 18), goldM); hb.name = 'reef-sub-hull-band'; hb.position.set(0, 0, z); sub.add(hb); });
    var casing = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 5.2), hull.material); casing.name = 'reef-sub-casing'; casing.position.set(0, 1.08, -0.4); sub.add(casing);
    [-1, 1].forEach(function (sd) { var bp = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.55), hull.material); bp.name = 'reef-sub-bow-plane'; bp.position.set(sd * 1.15, -0.15, 3.3); sub.add(bp); });
    var rudder = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.7), hull.material); rudder.name = 'reef-sub-rudder'; rudder.position.set(0, 0, -4.2); sub.add(rudder);
    var towerBand = new THREE.Mesh(new THREE.CylinderGeometry(0.57, 0.57, 0.22, 8, 1, true), tealGlow); towerBand.name = 'reef-sub-tower-band'; towerBand.position.set(0, 1.32, 0.6); sub.add(towerBand);
    var sternLight = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), tealGlow); sternLight.position.set(0, 0.3, -4.95); sub.add(sternLight);
    // reef detail pass: propeller, sail planes, panel seams, deck cleats, bow light
    var propHub = new THREE.Mesh(new THREE.SphereGeometry(0.17, 7, 5), goldM); propHub.name = 'reef-sub-propeller'; propHub.position.set(0, 0, -5.05); sub.add(propHub);
    for (var pb = 0; pb < 3; pb++) { var blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.85, 0.05), goldM); blade.name = 'reef-sub-prop-blade'; var bang2 = pb / 3 * Math.PI * 2; blade.position.set(Math.cos(bang2) * 0.42, Math.sin(bang2) * 0.42, -5.08); blade.rotation.z = bang2 + 0.5; sub.add(blade); }
    [-1, 1].forEach(function (sd) { var sail = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.09, 0.42), hull.material); sail.name = 'reef-sub-sail-plane'; sail.position.set(sd * 0.85, 1.0, 0.6); sub.add(sail); });
    [-1.3, 1.3].forEach(function (z) { var seam = new THREE.Mesh(new THREE.TorusGeometry(1.155, 0.022, 4, 20), new THREE.MeshStandardMaterial({ color: 0x16242e, roughness: 0.7 })); seam.name = 'reef-sub-panel-seam'; seam.position.set(0, 0, z); sub.add(seam); });
    [[-0.35, 3.2], [0.35, 3.2], [-0.35, -3.2], [0.35, -3.2]].forEach(function (xz) { var cleat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.12), goldM); cleat.name = 'reef-sub-cleat'; cleat.position.set(xz[0], 1.2, xz[1]); sub.add(cleat); });
    var bowLight = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 5), tealGlow); bowLight.name = 'reef-sub-bow-light'; bowLight.position.set(0, 0.45, 4.85); sub.add(bowLight);
    dock.add(sub);
    // mooring: lines from the sub's cleats to the berthing-arm posts so the berth reads tied up
    var ropeMat = new THREE.MeshStandardMaterial({ color: 0xc9b98a, roughness: 0.9 });
    function mooringLine(ax, ay, az, bx, by, bz) {
      var a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), d = b.clone().sub(a), len = d.length();
      var line = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 5), ropeMat); line.name = 'reef-mooring-line';
      line.position.copy(a).add(b).multiplyScalar(0.5); line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      dock.add(line); return line;
    }
    mooringLine(-3.4, 0.35, 3.4, -2.5, 1.15, 5.2); mooringLine(-3.4, 0.35, -3.4, -2.5, 1.15, -5.2);
    mooringLine(-5.0, 0.35, 3.4, -6.6, 1.15, 5.2); mooringLine(-5.0, 0.35, -3.4, -6.6, 1.15, -5.2);
    // reef detail pass dock fittings: hull fenders, boarding gangway with rails, bollard caps, platform edge lights
    var fenders = dockAdd(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 7), new THREE.MeshStandardMaterial({ color: 0x22303c, roughness: 0.85 }), 8));
    fenders.name = 'reef-dock-fenders'; fenders.frustumCulled = false;
    (function () { var fm = new THREE.Matrix4(); [[-2.9, -3.6], [-2.9, -1.2], [-2.9, 1.2], [-2.9, 3.6], [-5.5, -3.6], [-5.5, -1.2], [-5.5, 1.2], [-5.5, 3.6]].forEach(function (xz, i) { fm.makeTranslation(xz[0], 0.1, xz[1]); fenders.setMatrixAt(i, fm); }); fenders.instanceMatrix.needsUpdate = true; })();
    var gang = dockAdd(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.8), stone)); gang.name = 'reef-dock-gangway'; gang.position.set(-1.5, 0.95, 0.6); gang.rotation.z = 0.1;
    [-0.34, 0.34].forEach(function (dz) { var rail = dockAdd(new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 0.06), goldM)); rail.name = 'reef-dock-gangway-rail'; rail.position.set(-1.5, 1.45, 0.6 + dz); rail.rotation.z = 0.1; });
    var bollCaps = dockAdd(new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 7, 5), goldM, 8));
    bollCaps.name = 'reef-dock-bollard-caps'; bollCaps.frustumCulled = false;
    (function () { var bm = new THREE.Matrix4(); [[-6.6, -5.2], [-6.6, 5.2], [-2.5, -5.2], [-2.5, 5.2], [5.2, -7.4], [5.2, 7.4], [5.2, 0], [-0.2, 0]].forEach(function (xz, i) { bm.makeTranslation(xz[0], 1.78, xz[1]); bollCaps.setMatrixAt(i, bm); }); bollCaps.instanceMatrix.needsUpdate = true; })();
    var edgeLights = dockAdd(new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 5), tealGlow, 10));
    edgeLights.name = 'reef-dock-edge-lights'; edgeLights.frustumCulled = false;
    (function () { var em = new THREE.Matrix4(); for (var i = 0; i < 10; i++) { em.makeTranslation(-0.6, 0.62, -7.2 + i * 1.6); edgeLights.setMatrixAt(i, em); } edgeLights.instanceMatrix.needsUpdate = true; })();
    // subway vision pass: boat purchase/mount point for surface travel — pad ring + sign
    var boatPad = dockAdd(new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.09, 5, 24), goldM)); boatPad.name = 'reef-boat-mount-pad'; boatPad.rotation.x = Math.PI / 2; boatPad.position.set(2.5, 0.62, 4.6);
    var boatPadGlow = dockAdd(new THREE.Mesh(new THREE.RingGeometry(1.1, 1.45, 24), new THREE.MeshBasicMaterial({ color: 0x2fe8c9, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }))); boatPadGlow.name = 'reef-boat-mount-glow'; boatPadGlow.rotation.x = -Math.PI / 2; boatPadGlow.position.set(2.5, 0.63, 4.6);
    (function boatSign() {
      var c = document.createElement('canvas'); c.width = 1024; c.height = 256; var x = c.getContext('2d');
      x.fillStyle = 'rgba(4,20,28,0.92)'; x.fillRect(0, 0, 1024, 256); x.strokeStyle = '#2fe8c9'; x.lineWidth = 8; x.strokeRect(8, 8, 1008, 240);
      x.textAlign = 'center'; x.fillStyle = '#eafff3'; x.font = '700 72px Georgia, serif'; x.fillText('BOATS · SURFACE TRAVEL', 512, 118);
      x.fillStyle = '#2fe8c9'; x.font = '600 42px Georgia, serif'; x.fillText('MOUNT HERE · SHOPS AT THE TERMINAL', 512, 196);
      var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      var m = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false }));
      m.name = 'reef-boat-sign'; m.position.set(2.5 - 0.02, 2.6, 4.6); m.rotation.y = -Math.PI / 2; dock.add(m); dockMeshes++;
      var mb = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false }));
      mb.position.set(2.5 + 0.02, 2.6, 4.6); mb.rotation.y = Math.PI / 2; mb.name = 'reef-sign-back'; dock.add(mb); dockMeshes++;
      stats.signs++;
    })();
    // wake read for a berthed hull: waterline foam collar + two stern rings breathing on ripplePhase
    var foamRingMat = new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.5, depthWrite: false });
    var subFoam = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 5, 24), foamRingMat); subFoam.name = 'reef-sub-foam-collar';
    subFoam.rotation.x = Math.PI / 2; subFoam.scale.set(1.7, 5.4, 1); subFoam.position.set(-4.2, -0.08, 0); dock.add(subFoam);
    var wakeRings = [];
    [0, 1].forEach(function (wi) {
      var wr = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 32), new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
      wr.name = 'reef-sub-wake-ring'; wr.rotation.x = -Math.PI / 2; wr.position.set(-4.2, -0.02, -5.6 - wi * 1.6); wr.userData.seed = wi * 0.5; dock.add(wr); wakeRings.push(wr);
    });
    // second berth: a small enclosed Atlantian submersible tender alongside the south arm
    // (fit check 2026-11-30: the berth is underwater, so the vessel is sealed — canopy dome,
    // side planes, rear fin — not an open skiff; surface harbor boats stay host-side GLB)
    var skiff = new THREE.Group(); skiff.name = 'reef-moored-tender'; skiff.position.set(-4.2, -0.05, -7.9);
    var skiffHull = new THREE.Mesh(new THREE.CapsuleGeometry(0.85, 2.8, 4, 10), new THREE.MeshStandardMaterial({ color: 0x2e7a6a, roughness: 0.5, metalness: 0.2, emissive: 0x0a2a22, emissiveIntensity: 0.5 }));
    skiffHull.rotation.x = Math.PI / 2; skiffHull.scale.set(1, 1, 0.5); skiffHull.name = 'reef-tender-hull'; skiff.add(skiffHull);
    var gunwale = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 5, 20), goldM); gunwale.rotation.x = Math.PI / 2; gunwale.scale.set(0.92, 2.3, 1); gunwale.position.y = 0.32; skiff.add(gunwale);
    var canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x9fd8e8, roughness: 0.06, transparent: true, opacity: 0.55, depthWrite: false, emissive: 0x0a2e3a, emissiveIntensity: 0.5 }));
    canopy.name = 'reef-tender-canopy'; canopy.scale.set(1, 0.8, 1.6); canopy.position.set(0, 0.3, 0.5); skiff.add(canopy);
    [-1, 1].forEach(function (sd) { var plane = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.09, 0.45), goldM); plane.name = 'reef-tender-plane'; plane.position.set(sd * 0.95, -0.05, -1.7); skiff.add(plane); });
    var rearFin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.5), goldM); rearFin.name = 'reef-tender-fin'; rearFin.position.set(0, 0.25, -2.3); skiff.add(rearFin);
    var lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 5), goldM); lampPost.position.set(0, 0.8, 1.9); skiff.add(lampPost);
    var lampLight = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), tealGlow); lampLight.position.set(0, 1.42, 1.9); skiff.add(lampLight);
    var skiffFoam = new THREE.Mesh(new THREE.TorusGeometry(1, 0.11, 5, 20), foamRingMat); skiffFoam.name = 'reef-tender-foam-collar';
    skiffFoam.rotation.x = Math.PI / 2; skiffFoam.scale.set(1.15, 2.6, 1); skiffFoam.position.y = -0.12; skiff.add(skiffFoam);
    dock.add(skiff);
    mooringLine(-4.9, 0.3, -6.4, -6.6, 1.15, -5.2); mooringLine(-3.5, 0.3, -6.4, -2.5, 1.15, -5.2);
    dockMeshes += 59;   // sub 41 (detail-pass fittings incl.) + mooring 6 + foam/wake 3 + tender 9; fenders/gangway/caps/lights counted via dockAdd
    // dock control hut: stone walls, gold roof trim, framed glazed door + windows (detail pass)
    var hut = new THREE.Group(); hut.name = 'reef-dock-hut'; hut.position.set(2.5, 0.5, -5.6);
    var hutWalls = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.2), stone); hutWalls.position.y = 1.1; hut.add(hutWalls);
    var hutRoof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.18, 2.6), goldM); hutRoof.position.y = 2.3; hut.add(hutRoof);
    var hutGlass = new THREE.MeshPhysicalMaterial({ color: 0x9fd8e8, roughness: 0.06, transparent: true, opacity: 0.55, depthWrite: false });
    var hutDoorF = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.7, 0.1), goldM); hutDoorF.position.set(-0.6, 0.9, 1.12); hut.add(hutDoorF);
    var hutDoor = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.52, 0.06), hutGlass); hutDoor.position.set(-0.6, 0.88, 1.16); hut.add(hutDoor);
    var hutWinF = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.08), goldM); hutWinF.position.set(0.65, 1.45, 1.12); hut.add(hutWinF);
    var hutWin = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.54, 0.05), hutGlass); hutWin.position.set(0.65, 1.45, 1.15); hut.add(hutWin);
    var hutWinF2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.9), goldM); hutWinF2.position.set(1.32, 1.45, 0); hut.add(hutWinF2);
    var hutWin2 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.54, 0.74), hutGlass); hutWin2.position.set(1.35, 1.45, 0); hut.add(hutWin2);
    var hutStep = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 0.5), stone); hutStep.position.set(-0.6, 0.07, 1.4); hut.add(hutStep);
    [[-1.3, -1.1], [1.3, -1.1], [-1.3, 1.1], [1.3, 1.1]].forEach(function (xz) { var cp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.14), goldM); cp.position.set(xz[0], 1.1, xz[1]); hut.add(cp); });   // gold corner trim so walls read finished on every side
    var hutWinF3 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.9), goldM); hutWinF3.position.set(-1.32, 1.45, 0); hut.add(hutWinF3);
    var hutWin3 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.54, 0.74), hutGlass); hutWin3.position.set(-1.35, 1.45, 0); hut.add(hutWin3);
    var hutPlinth = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.22, 2.5), stone); hutPlinth.position.y = 0.11; hut.add(hutPlinth);   // foundation skirt grounds the hut on the platform
    var hutCanopy = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.09, 0.7), goldM); hutCanopy.position.set(-0.6, 1.92, 1.35); hutCanopy.rotation.x = 0.18; hut.add(hutCanopy);   // door canopy
    dock.add(hut); dockMeshes += 17;
    (function dockSign() {
      var c = document.createElement('canvas'); c.width = 1024; c.height = 256; var x = c.getContext('2d');
      x.fillStyle = 'rgba(4,20,28,0.92)'; x.fillRect(0, 0, 1024, 256); x.strokeStyle = '#e8c45c'; x.lineWidth = 8; x.strokeRect(8, 8, 1008, 240);
      x.textAlign = 'center'; x.fillStyle = '#eafff3'; x.font = '700 76px Georgia, serif'; x.fillText('SUBMARINE DOCK', 512, 118);
      x.fillStyle = '#2fe8c9'; x.font = '600 42px Georgia, serif'; x.fillText('REEF CITY · ATLANTIS', 512, 196);
      var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      // back-to-back FrontSide panels (see sign()): the platform side reads its own face,
      // not the mirrored back of a DoubleSide plane. Front normal is dock-local -X.
      var dockSignMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide, toneMapped: false });
      var m = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), dockSignMat);
      m.position.set(2.5 - 0.02, 3.4, 0); m.rotation.y = -Math.PI / 2; dock.add(m);
      var mb = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), dockSignMat);
      mb.position.set(2.5 + 0.02, 3.4, 0); mb.rotation.y = Math.PI / 2; mb.name = 'reef-sign-back'; dock.add(mb);
      dockMeshes += 2; stats.signs++;
      [-3.4, 3.4].forEach(function (z) { var p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 3.2, 5), stone); p.position.set(2.5, 1.6, z); dock.add(p); dockMeshes++; });
    })();
    scene.add(dock);
    stats.dock = { berths: dockPlan().berths, posts: dockPlan().posts, sub: 1, hut: 1, hatch: 1, terrain: 12, boats: 1, mooring: 6, wakeRings: wakeRings.length, hullBands: 3, propeller: 1, sailPlanes: 2, panelSeams: 2, cleats: 4, fenders: 8, gangway: 1, bollardCaps: 8, edgeLights: 10, boatPad: 1 };
    // Atlantian dressing: column ring around the landing ring, a domed pavilion, statue
    // silhouettes flanking the path, gold/teal trim, paved slabs toward the elevator end
    var atl = new THREE.Group(); atl.name = 'reef-atlantis'; scene.add(atl);
    var atlMeshes = 0;
    var ringC = atLat(10 * U, 0, 0);
    var colGeo = new THREE.CylinderGeometry(0.42, 0.5, 5.6, 8);
    var cols = new THREE.InstancedMesh(colGeo, stone, atlantisPlan().columns); cols.name = 'atlantis-columns'; cols.frustumCulled = false;
    var caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.5, 1.15), goldM, atlantisPlan().columns); caps.name = 'atlantis-capitals'; caps.frustumCulled = false;
    var trimGeo = new THREE.TorusGeometry(0.52, 0.09, 5, 12); trimGeo.rotateX(Math.PI / 2);
    var trims = new THREE.InstancedMesh(trimGeo, tealGlow, atlantisPlan().columns); trims.name = 'atlantis-trim'; trims.frustumCulled = false;
    for (var coi = 0; coi < atlantisPlan().columns; coi++) {
      var ca = coi / atlantisPlan().columns * Math.PI * 2, cx = ringC.x + Math.cos(ca) * atlantisPlan().ring_r_m * U, cz = ringC.z + Math.sin(ca) * atlantisPlan().ring_r_m * U;
      put(cols, coi, cx, ringC.y + 2.8 * U, cz, 0, U); put(caps, coi, cx, ringC.y + 5.85 * U, cz, ca, U); put(trims, coi, cx, ringC.y + 5.3 * U, cz, 0, U);
    }
    cols.instanceMatrix.needsUpdate = true; caps.instanceMatrix.needsUpdate = true; trims.instanceMatrix.needsUpdate = true;
    atl.add(cols); atl.add(caps); atl.add(trims); atlMeshes += 3;
    // finish polish: the ring reads as one Atlantian rotunda — plinths under the columns, a
    // beam ring joining their tops, and a teal inlay ring on the floor between them.
    var plinthGeo = new THREE.BoxGeometry(1.5, 0.5, 1.5);
    var colPlinths = new THREE.InstancedMesh(plinthGeo, stone, atlantisPlan().columns); colPlinths.name = 'atlantis-column-plinths'; colPlinths.frustumCulled = false;
    for (var pli = 0; pli < atlantisPlan().columns; pli++) {
      var pa = pli / atlantisPlan().columns * Math.PI * 2;
      put(colPlinths, pli, ringC.x + Math.cos(pa) * atlantisPlan().ring_r_m * U, ringC.y + 0.25 * U, ringC.z + Math.sin(pa) * atlantisPlan().ring_r_m * U, pa, U);
    }
    colPlinths.instanceMatrix.needsUpdate = true; atl.add(colPlinths); atlMeshes += 1;
    var beamGeo = new THREE.TorusGeometry(atlantisPlan().ring_r_m, 0.2, 6, 40); beamGeo.rotateX(Math.PI / 2);
    var beam = new THREE.Mesh(beamGeo, goldM); beam.name = 'atlantis-ring-beam';
    beam.position.set(ringC.x, ringC.y + 5.6 * U, ringC.z); beam.scale.setScalar(U); atl.add(beam); atlMeshes += 1;
    var inlay = new THREE.Mesh(new THREE.RingGeometry(atlantisPlan().ring_r_m - 0.5, atlantisPlan().ring_r_m + 0.5, 40), tealGlow);
    inlay.name = 'atlantis-floor-inlay'; inlay.rotation.x = -Math.PI / 2;
    inlay.position.set(ringC.x, ringC.y + 0.07 * U, ringC.z); inlay.scale.setScalar(U); atl.add(inlay); atlMeshes += 1;
    var pavP = atLat(24 * U, -13, 0);
    var pav = new THREE.Group(); pav.name = 'atlantis-pavilion'; pav.position.set(pavP.x, pavP.y, pavP.z); pav.rotation.y = pavP.yaw; pav.scale.setScalar(U);
    var drum = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.7, 2.4, 12, 1, true), stone); drum.position.y = 1.2; pav.add(drum);
    var dome = new THREE.Mesh(new THREE.SphereGeometry(3.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), goldM); dome.position.y = 2.4; pav.add(dome);
    var finial = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), tealGlow); finial.position.y = 6.3; pav.add(finial);
    var pavRing = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.12, 5, 24), tealGlow); pavRing.rotation.x = Math.PI / 2; pavRing.position.y = 2.4; pav.add(pavRing);
    // pavilion doorway + window slits: gold-framed opening and glazed slots in the drum
    [-0.85, 0.85].forEach(function (x) { var post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 0.3), goldM); post.position.set(x, 1.1, 3.45); pav.add(post); });
    var pavLintel = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.32, 0.34), goldM); pavLintel.position.set(0, 2.3, 3.45); pav.add(pavLintel);
    [-2.2, 0, 2.2].forEach(function (a) { var slit = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.1, 0.08), tealGlow); slit.position.set(Math.sin(a) * 3.55, 1.5, Math.cos(a) * 3.55); slit.rotation.y = a; pav.add(slit); });
    atl.add(pav); atlMeshes += 10;
    // elevator portal at the train arrival: framed double doors with glazed insets + indicators
    var elevP = atLat(3.5 * U, 0, 0);
    var elev = new THREE.Group(); elev.name = 'atlantis-elevator'; elev.position.set(elevP.x, elevP.y, elevP.z); elev.rotation.y = elevP.yaw; elev.scale.setScalar(U);   // doors face arriving passengers, like the arrival sign
    [-1.7, 1.7].forEach(function (x) { var ep = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.2, 0.5), stone); ep.position.set(x, 2.1, 0); elev.add(ep); });
    var eLintel = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.6, 0.6), goldM); eLintel.position.y = 4.2; elev.add(eLintel);
    var doorMat = new THREE.MeshStandardMaterial({ color: 0x2b4a5a, roughness: 0.35, metalness: 0.55, emissive: 0x0a2432, emissiveIntensity: 0.6 });
    [-0.78, 0.78].forEach(function (x) {
      var slab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.6, 0.15), doorMat); slab.position.set(x, 1.8, 0); elev.add(slab);
      var inset = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.05), tealGlow); inset.position.set(x, 2.2, 0.1); elev.add(inset);
      var ind = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), tealGlow); ind.position.set(x, 3.85, 0.32); elev.add(ind);
    });
    atl.add(elev); atlMeshes += 9;
    // subway vision pass: see-through elevator shaft behind the portal — glass tube,
    // gold collars, and a cab that rides up toward the reef buildings and back
    var glassCab = null;
    (function glassElevator() {
      var shaft = new THREE.Group(); shaft.name = 'reef-glass-elevator'; shaft.position.set(elevP.x, elevP.y, elevP.z); shaft.rotation.y = elevP.yaw; shaft.scale.setScalar(U);
      var tubeM = new THREE.MeshPhysicalMaterial({ color: 0xbfe9f7, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, envMapIntensity: 1.6, clearcoat: 0.6, clearcoatRoughness: 0.08, side: THREE.DoubleSide, depthWrite: false, emissive: 0x0a2e3a, emissiveIntensity: 0.25 });
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 14, 16, 1, true), tubeM); tube.name = 'reef-glass-elevator-shaft'; tube.position.set(0, 7, -2.6); shaft.add(tube);
      [0.3, 7, 13.7].forEach(function (y) { var col = new THREE.Mesh(new THREE.TorusGeometry(1.74, 0.09, 5, 20), goldM); col.rotation.x = Math.PI / 2; col.position.set(0, y, -2.6); shaft.add(col); });
      glassCab = new THREE.Group(); glassCab.name = 'reef-glass-elevator-cab'; glassCab.position.set(0, 1.4, -2.6);
      var cabGlass = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 2.4, 12, 1, true), tubeM); glassCab.add(cabGlass);
      var cabFloor = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.16, 12), goldM); cabFloor.position.y = -1.2; glassCab.add(cabFloor);
      var cabRoof = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.16, 12), goldM); cabRoof.position.y = 1.2; glassCab.add(cabRoof);
      var cabLight = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), tealGlow); cabLight.position.y = 1.45; glassCab.add(cabLight);
      for (var cp2 = 0; cp2 < 4; cp2++) { var cpa = cp2 / 4 * Math.PI * 2 + 0.4; var cpost = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.5, 0.06), goldM); cpost.name = 'reef-glass-elevator-post'; cpost.position.set(Math.cos(cpa) * 1.32, 0, Math.sin(cpa) * 1.32); glassCab.add(cpost); }   // slim cab posts: the cab reads polished, not chunky
      var cabRing = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.035, 5, 20), goldM); cabRing.rotation.x = Math.PI / 2; glassCab.add(cabRing);
      shaft.add(glassCab);
      atl.add(shaft); atlMeshes += 13;
    })();
    // community terminal at the arrival: line map + homes/shops/boats wayfinding
    (function communityTerminal() {
      var tp = atLat(12 * U, 5.2, 0);
      var term = new THREE.Group(); term.name = 'reef-community-terminal'; term.position.set(tp.x, tp.y, tp.z); term.rotation.y = tp.yaw + Math.PI; term.scale.setScalar(U);
      var post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 2.6, 0.35), stone); post.position.y = 1.3; term.add(post);
      var frame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.2, 0.18), goldM); frame.position.y = 3.4; term.add(frame);
      var c = document.createElement('canvas'); c.width = 1024; c.height = 640; var x = c.getContext('2d');
      x.fillStyle = '#04141c'; x.fillRect(0, 0, 1024, 640); x.strokeStyle = '#2fe8c9'; x.lineWidth = 8; x.strokeRect(10, 10, 1004, 620);
      x.textAlign = 'center'; x.fillStyle = '#eafff3'; x.font = '700 62px Georgia, serif'; x.fillText('REEF CITY TERMINAL', 512, 92);
      x.strokeStyle = '#e8c45c'; x.lineWidth = 10; x.beginPath(); x.moveTo(150, 250); x.lineTo(874, 250); x.stroke();
      [['COLOSSEUM', 150, '#ffc35a'], ['MARKETPLACE', 512, '#c89fff'], ['REEF CITY', 874, '#2fe8c9']].forEach(function (st) {
        x.fillStyle = st[2]; x.beginPath(); x.arc(st[1], 250, 26, 0, Math.PI * 2); x.fill();
        x.font = '700 44px monospace'; x.fillText(st[0], st[1], 340);
      });
      x.fillStyle = '#4ac8ff'; x.font = '600 46px monospace'; x.fillText('HOMES · SHOPS · BOATS', 512, 460);
      x.fillStyle = '#eafff3'; x.font = '500 38px monospace'; x.fillText('GLASS ELEVATOR ↑ REEF BUILDINGS', 512, 540);
      var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      var scr = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.94), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); scr.position.set(0, 3.4, 0.11); term.add(scr);
      var scrB = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.94), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); scrB.position.set(0, 3.4, -0.11); scrB.rotation.y = Math.PI; term.add(scrB);
      atl.add(term); atlMeshes += 5;
      stats.terminal = { kiosk: 1, stops: 'colosseum,marketplace,reef', links: 'homes,shops,boats' };
    })();
    var statueMat = new THREE.MeshStandardMaterial({ color: 0xb8ac96, roughness: 0.85, emissive: 0x141008, emissiveIntensity: 0.35 });   // carved stone, not blue robot grey
    var plinths = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1.1, 1.3), stone, atlantisPlan().statues); plinths.name = 'atlantis-plinths'; plinths.frustumCulled = false;
    var bodiesS = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.42, 1.5, 3, 8), statueMat, atlantisPlan().statues); bodiesS.name = 'atlantis-statues'; bodiesS.frustumCulled = false;
    var heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.34, 8, 6), statueMat, atlantisPlan().statues); heads.name = 'atlantis-statue-heads'; heads.frustumCulled = false;
    var spears = new THREE.InstancedMesh(new THREE.ConeGeometry(0.09, 2.6, 5), goldM, atlantisPlan().statues); spears.name = 'atlantis-spears'; spears.frustumCulled = false;
    for (var sti = 0; sti < atlantisPlan().statues; sti++) {
      var sp = atLat((10 + sti * 7) * U, (sti % 2 ? 1 : -1) * 5.6, 0);
      put(plinths, sti, sp.x, sp.y + 0.55 * U, sp.z, sp.yaw, U);
      put(bodiesS, sti, sp.x, sp.y + 2.15 * U, sp.z, sp.yaw + Math.PI, U);
      put(heads, sti, sp.x, sp.y + 3.35 * U, sp.z, 0, U);
      put(spears, sti, sp.x + Math.cos(sp.yaw) * 0.6 * U, sp.y + 2.4 * U, sp.z - Math.sin(sp.yaw) * 0.6 * U, 0, U);
    }
    plinths.instanceMatrix.needsUpdate = true; bodiesS.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; spears.instanceMatrix.needsUpdate = true;
    atl.add(plinths); atl.add(bodiesS); atl.add(heads); atl.add(spears); atlMeshes += 4;
    // statue finish: shoulder bar + spear arm + crest so the figures read as carved guardians,
    // not plain capsules (detail bar: silhouette + trim, instanced like the rest)
    var shoulders = new THREE.InstancedMesh(new THREE.BoxGeometry(0.92, 0.26, 0.38), statueMat, atlantisPlan().statues); shoulders.name = 'atlantis-statue-shoulders'; shoulders.frustumCulled = false;
    var armsS = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.13, 0.85, 3, 6), statueMat, atlantisPlan().statues); armsS.name = 'atlantis-statue-arms'; armsS.frustumCulled = false;
    var crestGeo = new THREE.TorusGeometry(0.36, 0.05, 5, 14); crestGeo.rotateX(Math.PI / 2);   // gold headband at the head's equator, not a halo above it
    var crests = new THREE.InstancedMesh(crestGeo, goldM, atlantisPlan().statues); crests.name = 'atlantis-statue-crests'; crests.frustumCulled = false;
    for (var sti2 = 0; sti2 < atlantisPlan().statues; sti2++) {
      var sp2 = atLat((10 + sti2 * 7) * U, (sti2 % 2 ? 1 : -1) * 5.6, 0);
      put(shoulders, sti2, sp2.x, sp2.y + 2.85 * U, sp2.z, sp2.yaw + Math.PI, U);
      putTilt(armsS, sti2, sp2.x + Math.cos(sp2.yaw) * 0.55 * U, sp2.y + 2.35 * U, sp2.z - Math.sin(sp2.yaw) * 0.55 * U, 0.5, sp2.yaw, 0.35, U);
      put(crests, sti2, sp2.x, sp2.y + 3.42 * U, sp2.z, sp2.yaw, U);
    }
    shoulders.instanceMatrix.needsUpdate = true; armsS.instanceMatrix.needsUpdate = true; crests.instanceMatrix.needsUpdate = true;
    atl.add(shoulders); atl.add(armsS); atl.add(crests); atlMeshes += 3;
    var slabs = new THREE.InstancedMesh(new THREE.BoxGeometry(2.7, 0.12, 2.7), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), atlantisPlan().slabs * 3);
    slabs.name = 'atlantis-slabs'; slabs.frustumCulled = false;
    for (var sli = 0; sli < atlantisPlan().slabs; sli++) {
      var slp = atLat((5 + sli * 2.3) * U, 0, 0.06); col.setHex(sli % 3 ? 0xd8cfb8 : 0xe8c45c); slabs.setColorAt(sli, col); put(slabs, sli, slp.x, slp.y, slp.z, slp.yaw, U);
      [-1.9, 1.9].forEach(function (elat, ei) {   // Loop 2 path edging: smaller edge stones in the same slabs draw
        var ep = atLat((5 + sli * 2.3) * U, elat, 0.04), eidx = atlantisPlan().slabs + sli * 2 + ei;
        col.setHex(ei ? 0xc9b98a : 0x9a8a68); slabs.setColorAt(eidx, col); put(slabs, eidx, ep.x, ep.y, ep.z, ep.yaw, U * 0.5);
      });
    }
    if (slabs.instanceColor) slabs.instanceColor.needsUpdate = true;
    slabs.instanceMatrix.needsUpdate = true; atl.add(slabs); atlMeshes += 1;
    // reef detail pass street finish: raised curbs both sides + a gold centre inlay strip,
    // so the slab run reads as a finished street, not loose tiles (two instanced draws)
    var curbs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.32, 0.22, 2.35), stone, atlantisPlan().slabs * 2);
    curbs.name = 'atlantis-street-curbs'; curbs.frustumCulled = false;
    var inlay = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.05, 2.2), goldM, atlantisPlan().slabs);
    inlay.name = 'atlantis-street-inlay'; inlay.frustumCulled = false;
    for (var sli2 = 0; sli2 < atlantisPlan().slabs; sli2++) {
      [-1.55, 1.55].forEach(function (clat, ci3) { var cp2 = atLat((5 + sli2 * 2.3) * U, clat, 0.12); put(curbs, sli2 * 2 + ci3, cp2.x, cp2.y, cp2.z, cp2.yaw, U); });
      var ip = atLat((5 + sli2 * 2.3) * U, 0, 0.14); put(inlay, sli2, ip.x, ip.y, ip.z, ip.yaw, U);
    }
    curbs.instanceMatrix.needsUpdate = true; inlay.instanceMatrix.needsUpdate = true;
    atl.add(curbs); atl.add(inlay); atlMeshes += 2;
    stats.atlantis = { columns: atlantisPlan().columns, statues: atlantisPlan().statues, slabs: slabs.count, curbs: curbs.count, streetInlay: inlay.count, pavilion: 1, beam: 1, plinths: atlantisPlan().columns, inlay: 1, elevator: 1 };
    stats.motion = { fins: N, kelpSway: kelpBase.length + cityKelpBase.length, fanSway: fanBase.length, tipPulse: tipBase.length, rays: 24, schooling: anchors.length };
    stats.built = true; stats.fish = N; stats.schools = anchors.length; stats.draws = bodies.length + 3 + marks.length + 1 + 3 + ripples.length + stats.signs + city.length + lineLife.length + dockMeshes + atlMeshes;
    root.__reefFish = stats;
    // animation: only while the player is within 1.8 km of the line's reef half
    var t0 = performance.now(), near = false;
    setInterval(function () {
      var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P) return;
      var p0 = L.at(L.total * 0.4), d2 = (P.x - p0.x) * (P.x - p0.x) + (P.z - p0.z) * (P.z - p0.z);
      near = d2 < Math.pow(1800 * U, 2);
      if (!near && dockAnchorPos) { var dd2 = (P.x - dockAnchorPos[0]) * (P.x - dockAnchorPos[0]) + (P.z - dockAnchorPos[1]) * (P.z - dockAnchorPos[1]); near = dd2 < Math.pow(500 * U, 2); }   // dock school animates for anglers too
      if (!near && stats.pondAnchors) { for (var pi2 = 0; pi2 < stats.pondAnchors.length; pi2++) { var pa2 = stats.pondAnchors[pi2], pd2 = (P.x - pa2.x) * (P.x - pa2.x) + (P.z - pa2.z) * (P.z - pa2.z); if (pd2 < Math.pow(160 * U, 2)) { near = true; break; } } }   // pond fish animate at their ponds too
      if (pondRipples) { pondRipples.visible = near; if (pondRipples.userData.surface) pondRipples.userData.surface.visible = near; }
      stats.active = near;
      bodies.forEach(function (im) { im.visible = near; }); marks.forEach(function (mk) { mk.im.visible = near; }); tails.visible = fins.visible = pecs.visible = eyes.visible = whale.visible = bubbles.visible = glow.visible = near; ripples.forEach(function (m) { m.visible = near; }); city.forEach(function (m) { m.visible = near; }); lineLife.forEach(function (m) { m.visible = near; }); dock.visible = atl.visible = near;
    }, 500);
    var tickN = 0;
    (function tick() {
      requestAnimationFrame(tick);
      if (!near) return;
      tickN++;
      var now = performance.now(), t = (now - t0) / 1000;
      var PP = root.__w3dDebug && root.__w3dDebug.playerPos;
      var fishState = null; try { fishState = root.__fishing && root.__fishing.state(); } catch (e2) { }
      var dReact = dockReact(fishState);
      fishList.forEach(function (f, i) {
        var x, y, z, yaw, wagK = 0, ax = 0, az = 0;
        if (f.pond) {   // mini-pond fish: tight orbit inside the painted puddle, just over the bed
          var pa = f.pond.pond, pang = f.ph + t * f.pond.speed;
          x = pa.x + Math.cos(pang) * f.r * U; z = pa.z + Math.sin(pang) * f.r * U;
          y = pa.y + pondFishCenterU(t, f.ph) * U;   // below the pond surface disc at every bob phase
          yaw = Math.atan2(-Math.sin(pang), Math.cos(pang)); ax = pa.x; az = pa.z;
        } else if (f.dock) {   // fishing-anchor school: slow orbit in the water where anglers cast (a third counter-orbit)
          var dang = f.ph + t * f.dock.speed * dReact.speedK * (f.dock.dir || 1);
          x = dockAnchorPos[0] + Math.cos(dang) * f.r * dReact.radiusK * U; z = dockAnchorPos[1] + Math.sin(dang) * f.r * dReact.radiusK * U;
          y = L.tileY(dockAnchorPos[0], dockAnchorPos[1]) + (1.6 + Math.sin(t * 1.4 + f.ph) * 0.3) * U;
          yaw = Math.atan2(-Math.sin(dang), Math.cos(dang)) + ((f.dock.dir || 1) < 0 ? Math.PI : 0); ax = dockAnchorPos[0]; az = dockAnchorPos[1]; wagK = dReact.tailK - 1;
        } else {
          var sm = schoolMotion(f.ai, t);   // cohesion + dart bursts, deterministic per school
          var sDrift = f.a.s + (f.sOff || 0) * U + Math.sin(t * 0.07 + f.ai * 1.3) * 6 * U;   // round 2: schools drift gently along the line; sOff elongates the school (fish visual fix)
          var p = L.at(sDrift), lat = f.a.lateral_m * U * f.a.side, nx = Math.cos(p.yaw), nz = -Math.sin(p.yaw);
          var orbitR = Math.min(f.r * sm.spreadK, Math.max(1.2, f.a.lateral_m - 4.2));   // orbit capped so no fish crosses inside 4.2 m of the tube centre (glass at ~3.1 m)
          var ang = f.ph + t * f.a.speed + sm.phaseBoost, ox = Math.cos(ang) * orbitR * U, oz = Math.sin(ang) * orbitR * U;
          var yBand = clampWindowY(2.05 + f.dy * 0.38 + Math.sin(t * 1.3 + f.ph) * 0.22 * sm.bobK);   // window-band-safe bob
          x = p.x + nx * lat + ox; z = p.z + nz * lat + oz; y = L.tileY(p.x, p.z) + yBand * U;
          yaw = Math.atan2(-Math.sin(ang), Math.cos(ang)) + (f.a.side > 0 ? 0 : Math.PI); wagK = sm.dartK; ax = x; az = z;
        }
        // shared wave-field current (water mechanics pass 2026-12-02): line schools drift
        // with the orbital current at their depth and beat harder against it; bounded so
        // fish hold their school instead of being swept away.
        var curBoost = f.curBoost || 0;
        if (!f.pond && !f.dock) {
          var WV = root.__w3dDebug && root.__w3dDebug.waterV4;
          if (WV && WV.currentAt) {
            // FPS refill (2026-12-03): stagger current sampling — each fish re-samples
            // the wave field every 3rd tick and reuses its drift between samples, so
            // 310 fish cost ~1/3 the wave evaluations with no visible stepping.
            if (((tickN + i) % 3) === 0 || !f.curDrift) {
              var depthM = Math.max(0.3, Math.min(6, ((L.tileY(x, z) + 2.42 * U) - y) / U));
              var cu = WV.currentAt(x, z, t, depthM);
              f.curDrift = cu ? [Math.max(-0.5 * U, Math.min(0.5 * U, cu.vx * 0.3)), Math.max(-0.2 * U, Math.min(0.2 * U, cu.vy * 0.15)), Math.max(-0.5 * U, Math.min(0.5 * U, cu.vz * 0.3))] : [0, 0, 0];
              f.curBoost = cu ? Math.min(0.6, Math.hypot(cu.vx, cu.vz) / (2 * U)) : 0;
            }
            x += f.curDrift[0]; y += f.curDrift[1]; z += f.curDrift[2]; curBoost = f.curBoost;
          }
        }
        // swim cycle: idle/cruise/dart states drive beat + pitch/roll; a near player
        // or passing train startles fish into a dart (bounded, deterministic)
        var stK = PP ? startleK(Math.hypot(PP.x - ax, PP.z - az) / U) : 0;
        var cyc = swimCycle(f.ph * 3.7 + (f.ai || 0), t, f.look.swimK || 1, stK);
        y += cyc.lift * U * 0.4;
        if (!f.pond && !f.dock) { var _tb = L.tileY(x, z); y = _tb + clampWindowY((y - _tb) / U) * U; }   // band clamp LAST: current drift + swim lift must not push line fish out of the window band
        var beat = t * (2.2 + cyc.beatHz * 1.6 + curBoost * 2) + f.ph * 3;   // beat harder against the current
        var sway = Math.sin(beat) * (0.08 + cyc.tailAmp * 0.1);
        e.set(cyc.pitch + Math.sin(beat) * 0.06, yaw + sway, Math.sin(beat + 0.6) * cyc.roll); q.setFromEuler(e); v.set(x, y, z); sv.setScalar(f.sc * U); m4.compose(v, q, sv); bodies[f.v].setMatrixAt(f.slot, m4); fishMats[i].copy(m4);
        var wag = Math.sin(beat) * (0.25 + cyc.tailAmp * 0.55 + wagK * 0.15);
        e.set(0, yaw + wag, 0); q.setFromEuler(e); v.set(x - Math.sin(yaw) * 0.9 * f.sc * U, y, z - Math.cos(yaw) * 0.9 * f.sc * U); sv.setScalar(f.sc * U); m4.compose(v, q, sv); tails.setMatrixAt(i, m4);
        put(fins, i, x, y + 0.36 * f.sc * U, z, yaw + sway, f.sc * U * (f.look.finK || 1));
        var flap = Math.sin(beat * 0.9) * 0.35;
        e.set(0, yaw + 0.7 + flap, 0.5); q.setFromEuler(e); v.set(x + Math.cos(yaw) * 0.3 * f.sc * U, y - 0.08 * f.sc * U, z - Math.sin(yaw) * 0.3 * f.sc * U); sv.setScalar(f.sc * U); m4.compose(v, q, sv); pecs.setMatrixAt(i * 2, m4);
        e.set(0, yaw - 0.7 - flap, -0.5); q.setFromEuler(e); v.set(x - Math.cos(yaw) * 0.3 * f.sc * U, y - 0.08 * f.sc * U, z + Math.sin(yaw) * 0.3 * f.sc * U); m4.compose(v, q, sv); pecs.setMatrixAt(i * 2 + 1, m4);
      });
      bodies.forEach(function (im) { im.instanceMatrix.needsUpdate = true; }); tails.instanceMatrix.needsUpdate = true; fins.instanceMatrix.needsUpdate = true; pecs.instanceMatrix.needsUpdate = true;
      // surface marks ride the body matrices: pattern geometry is normalized to the slice
      // surface, so the local transform is just the profile scale under each body matrix
      marks.forEach(function (mk) {
        mk.list.forEach(function (fi, mi) { var s = PROFILES[fishList[fi].look.profile] || PROFILES.standard; mkLocal.compose(mkPos.set(0, 0, 0), mkQuat.identity(), mkScale.set(0.55 * s[0], 0.55 * s[1], 0.55 * s[2])); mkWorld.multiplyMatrices(fishMats[fi], mkLocal); mk.im.setMatrixAt(mi, mkWorld); });
        mk.im.instanceMatrix.needsUpdate = true;
      });
      eyeList.forEach(function (m, mi) { var k = shapeK(0.68); mkLocal.compose(mkPos.set(m.side * 0.55 * m.s[0] * k * 1.0, 0.3 * 0.55 * m.s[1] * k, 0.68 * 0.55 * m.s[2]), mkQuat.identity(), mkScale.setScalar(0.6)); mkWorld.multiplyMatrices(fishMats[m.i], mkLocal); eyes.setMatrixAt(mi, mkWorld); });
      eyes.instanceMatrix.needsUpdate = true;
      // round 4: current motion — kelp/fans sway, anemone tips pulse, rays breathe
      kelpBase.forEach(function (kr, i) { putTilt(kelpF, i, kr.x, kr.y, kr.z, kr.rx + swayPhase(kr.seed, t), kr.yaw, kr.rz + swayPhase(kr.seed + 4, t) * 0.7, kr.sc); });
      kelpF.instanceMatrix.needsUpdate = true;
      cityKelpBase.forEach(function (kr, i) { putTilt(kelp, i, kr.x, kr.y, kr.z, swayPhase(kr.seed, t), kr.yaw, swayPhase(kr.seed + 2, t) * 0.7, kr.sc); });
      kelp.instanceMatrix.needsUpdate = true;
      fanBase.forEach(function (fr, i) { var fsw = swayPhase(fr.seed, t) * 0.5, fsw2 = swayPhase(fr.seed + 1, t) * 0.4; putTilt(fans, i * 2, fr.x, fr.y, fr.z, fsw, fr.yaw, fr.rz + fsw2, fr.sc); putTilt(fans, i * 2 + 1, fr.x, fr.y, fr.z, fsw * 0.7, fr.yaw + 1.05, fr.rz * 0.6 + fsw2 * 0.7, fr.sc * 0.7); });
      fans.instanceMatrix.needsUpdate = true;
      tipBase.forEach(function (tr, i) { put(tips, i, tr.x, tr.y, tr.z, 0, tr.sc * tipPulse(tr.seed, t)); });
      tips.instanceMatrix.needsUpdate = true;
      rays.material.opacity = rayBreath(t);
      caustics.material.uniforms.uTime.value = t;   // seabed caustic shader: one uniform time write drives per-patch phase + web motion
      snowSeed.forEach(function (sn, i) {
        var p = L.at(sn.s), dr = snowDrift(sn.seed, t);
        put(snow, i, p.x + Math.cos(p.yaw) * sn.lat * U * sn.side + dr.dx * U, L.tileY(p.x, p.z) + (4.6 + dr.dy) * U, p.z - Math.sin(p.yaw) * sn.lat * U * sn.side + dr.dz * U, 0, U);
      });
      snow.instanceMatrix.needsUpdate = true;
      surfSheet.material.uniforms.uTime.value = t; backdrop.material.uniforms.uTime.value = t;   // surface breakup + backdrop ray streaks share the tick clock
      // dragon serpent: tapered tube + dorsal membrane follow the pure pose seam
      updateSerpent(t);
      ripples.forEach(function (rip) { var rp = ripplePhase(rip.userData.seed, t); rip.scale.setScalar(rp.scale * U); rip.material.opacity = rp.opacity; });
      if (pondRipples) { stats.pondAnchors.forEach(function (a, i) { var rp2 = ripplePhase(i * 0.37, t); put(pondRipples, i, a.x, a.y + 0.3 * U, a.z, 0, rp2.scale * U * 0.8); }); pondRipples.instanceMatrix.needsUpdate = true; pondRipples.material.opacity = 0.55; }
      var wp = L.at(L.total * (0.3 + 0.25 * (0.5 + 0.5 * Math.sin(t * 0.05))));
      whale.position.set(wp.x + Math.cos(wp.yaw) * 26 * U, L.tileY(wp.x, wp.z) + 3 * U, wp.z - Math.sin(wp.yaw) * 26 * U);
      whale.rotation.y = wp.yaw + Math.PI / 2; whale.scale.setScalar(U);
      wTail.rotation.z = Math.sin(t * 1.1) * 0.18;   // slow tail sway so the silhouette reads alive
      bubSeed.forEach(function (b, i) {
        var p = L.at(b.s), rise = ((t * 0.5 + b.ph) % 5);
        put(bubbles, i, p.x + Math.cos(p.yaw) * b.lat * U * b.side, L.tileY(p.x, p.z) + rise * U, p.z - Math.sin(p.yaw) * b.lat * U * b.side, 0, U * (0.7 + (i % 3) * 0.3));
      });
      bubbles.instanceMatrix.needsUpdate = true;
      sub.position.y = -0.15 + Math.sin(t * 0.8) * 0.09; sub.rotation.z = Math.sin(t * 0.6) * 0.02;   // berthed sub rides the swell
      if (glassCab) glassCab.position.y = 1.4 + (0.5 + 0.5 * Math.sin(t * 0.22)) * 10.5;   // glass elevator cab rides the shaft
      if (!trainThemed) themeTrain();   // host train may land after this module builds
      if (trainThemed && trainDoors.length && root.__reefTrain) {
        var tp0 = L.at(30 * U), trp = root.__reefTrain.position;
        var docked = Math.hypot(trp.x - tp0.x, trp.z - tp0.z) < 26 * U;   // doors open at the Reef dwell
        trainDoors.forEach(function (d) { d.position.z = d.userData.z0 + (docked ? d.userData.dir * 0.75 * U : 0); });
      }
      wakeRings.forEach(function (wr) { var wp2 = ripplePhase(wr.userData.seed, t); wr.scale.setScalar(0.6 + wp2.scale * 0.8); wr.material.opacity = wp2.opacity * 0.7; });   // stern wake breathes
      skiff.position.y = -0.05 + Math.sin(t * 0.9 + 1.7) * 0.07; skiff.rotation.z = Math.sin(t * 0.7 + 0.6) * 0.03;   // moored tender rides the same swell, out of phase
    })();
    console.info('[reef-fish]', N, 'fish in', anchors.length, 'schools + whale + bubbles along the undersea line');
  }
})(typeof window !== 'undefined' ? window : globalThis);
