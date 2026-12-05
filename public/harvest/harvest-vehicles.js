/* harvest-vehicles.js — PARAMETRIC VEHICLE SPEC BUILDER (Shaddai original, harvest family 04).
 *
 * Generates GEOMETRY DESCRIPTORS for hover cars / karts from a small set of
 * proportion parameters, instead of hand-authored station tables. The output
 * is plain data (no THREE dependency) shaped to feed the existing systems:
 *
 *   spec.type    {id, name, len, w, h}                    -> WorldHoverCars.TYPES entry
 *   spec.hull    [[f, k, y0, y1, n], ...] loft stations   -> WorldHoverCars SHIP preset hull
 *   spec.cab     {f0, f1, h, k}                           -> SHIP preset canopy
 *   spec.wing / spec.fins / spec.nac / spec.thr           -> SHIP preset aero + thrusters
 *   spec.stats   {top, handle, accel, weight, tall}       -> WorldHoverCars KARTS entry
 *   spec.pods    repulsor pod placements (hover "wheels") -> mount-ride / traffic glow anchors
 *   spec.seat    saddle anchor (hips point, head rise)    -> buildGroup userData.saddle
 *   spec.glow    {nose, tail, hw, y} light anchors        -> buildGroup / buildTraffic glow
 *   spec.wheels  ground-wheel descriptors (radius/spokes) -> future ground variants
 *   spec.zones   material-zone thresholds + zoneAt()      -> loft colour functions
 *
 * Conventions match world-hovercars.js: metres, +z nose, y up, hull stations
 * are fractions of length (f in [-0.5, 0.5]), k is half-width fraction,
 * y0/y1 are metres above the hover base line, n is superellipse squareness
 * (2 = ellipse, 4+ = boxy). Everything is deterministic: same seed, same car.
 *
 * Techniques (clean-room, standard parametric-modelling practice):
 *   - proportion classes: each class fixes ratios (width/length, wheelbase/
 *     length, cabin position/length) so variants stay believable;
 *   - profile-driven loft: hull stations are sampled from width and roofline
 *     profiles built from taper curves + a cabin bump, not typed by hand;
 *   - wheelbase/track anchoring: pods and wheels sit on the axle lines the
 *     proportions imply, so stance and handling stats agree with the mesh;
 *   - material zones by ring position: paint / glass / trim / accent /
 *     underbody decided from ring angle + station, palette derived by shade;
 *   - physics-from-proportions: kart stats derived from frontal area, mass
 *     proxy and wheelbase/track, so looks and handling cannot drift apart.
 */
(function (root) {
  'use strict';

  /* ── helpers ─────────────────────────────────────────────────────────── */
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function round(v, p) { var m = Math.pow(10, p || 3); return Math.round(v * m) / m; }
  /* smooth 0..1 ramp between edges (smoothstep) */
  function ramp(x, a, b) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  /* mulberry32: small deterministic PRNG, seeded per vehicle */
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hexRGB(h) { return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255]; }
  function rgbHex(r, g, b) {
    return (clamp(Math.round(r * 255), 0, 255) << 16) | (clamp(Math.round(g * 255), 0, 255) << 8) | clamp(Math.round(b * 255), 0, 255);
  }
  function shade(hex, f) { var c = hexRGB(hex); return rgbHex(c[0] * f, c[1] * f, c[2] * f); }
  function mixHex(a, b, t) { var A = hexRGB(a), B = hexRGB(b); return rgbHex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)); }

  /* ── proportion classes ────────────────────────────────────────────────
   * Ratios are the design language: a class is believable because its
   * width/length, wheelbase/length, cabin placement and taper ranges are
   * constrained, and every variant samples inside those ranges.
   *   len        overall length range (m)
   *   widthR     width / length          heightR  body height / length
   *   wheelbaseR axle span / length      trackR   pod span / width
   *   cabPos     cabin centre, 0 = tail .. 1 = nose (fraction of length)
   *   cabLenR    cabin length / length   cabHR    cabin height / body height
   *   noseTaper  width kept at the nose station (0..1)
   *   tailTaper  width kept at the tail station (0..1)
   *   square     superellipse exponent range for hull sections
   *   podR       repulsor pod radius / width
   *   aero       true => wing + fins + nacelles generated
   */
  var CLASSES = {
    kart:   { label: 'Kart',    len: [2.6, 3.4], widthR: [0.52, 0.62], heightR: [0.28, 0.36], wheelbaseR: [0.58, 0.66], trackR: [0.86, 0.95], cabPos: [0.42, 0.55], cabLenR: [0.30, 0.40], cabHR: [0.55, 0.75], noseTaper: [0.30, 0.5], tailTaper: [0.55, 0.75], square: [2.4, 3.0], podR: [0.16, 0.2], aero: false },
    coupe:  { label: 'Coupe',   len: [4.2, 4.8], widthR: [0.40, 0.44], heightR: [0.29, 0.33], wheelbaseR: [0.58, 0.63], trackR: [0.82, 0.9], cabPos: [0.44, 0.52], cabLenR: [0.34, 0.42], cabHR: [0.8, 0.95], noseTaper: [0.28, 0.42], tailTaper: [0.5, 0.68], square: [2.8, 3.4], podR: [0.1, 0.13], aero: false },
    sedan:  { label: 'Sedan',   len: [4.4, 5.2], widthR: [0.38, 0.43], heightR: [0.31, 0.35], wheelbaseR: [0.58, 0.64], trackR: [0.82, 0.9], cabPos: [0.46, 0.54], cabLenR: [0.4, 0.48], cabHR: [0.85, 1.0], noseTaper: [0.3, 0.45], tailTaper: [0.55, 0.72], square: [3.0, 3.6], podR: [0.1, 0.13], aero: false },
    wagon:  { label: 'Wagon',   len: [4.8, 5.6], widthR: [0.37, 0.42], heightR: [0.33, 0.39], wheelbaseR: [0.58, 0.64], trackR: [0.82, 0.9], cabPos: [0.4, 0.5], cabLenR: [0.5, 0.6], cabHR: [0.9, 1.05], noseTaper: [0.3, 0.45], tailTaper: [0.68, 0.85], square: [3.2, 3.8], podR: [0.1, 0.13], aero: false },
    van:    { label: 'Van',     len: [4.6, 5.6], widthR: [0.4, 0.46], heightR: [0.4, 0.48], wheelbaseR: [0.56, 0.62], trackR: [0.84, 0.92], cabPos: [0.5, 0.62], cabLenR: [0.55, 0.7], cabHR: [1.0, 1.15], noseTaper: [0.5, 0.7], tailTaper: [0.8, 0.95], square: [3.8, 4.6], podR: [0.11, 0.14], aero: false },
    racer:  { label: 'Racer',   len: [5.0, 6.4], widthR: [0.34, 0.5], heightR: [0.15, 0.2], wheelbaseR: [0.6, 0.68], trackR: [0.86, 0.98], cabPos: [0.44, 0.54], cabLenR: [0.26, 0.36], cabHR: [0.9, 1.2], noseTaper: [0.04, 0.14], tailTaper: [0.4, 0.62], square: [2.6, 3.4], podR: [0.09, 0.13], aero: true },
    hauler: { label: 'Hauler',  len: [5.6, 7.6], widthR: [0.32, 0.4], heightR: [0.34, 0.42], wheelbaseR: [0.56, 0.62], trackR: [0.84, 0.92], cabPos: [0.56, 0.68], cabLenR: [0.3, 0.42], cabHR: [1.0, 1.15], noseTaper: [0.55, 0.75], tailTaper: [0.85, 0.98], square: [3.6, 4.4], podR: [0.12, 0.16], aero: false }
  };
  var CLASS_IDS = Object.keys(CLASSES);

  /* original name parts (Shaddai fleet naming, combinatorial) */
  var NAME_A = ['Amber', 'Breeze', 'Cedar', 'Drift', 'Ember', 'Fable', 'Glimmer', 'Harbor', 'Indigo', 'Juniper', 'Kite', 'Lumen', 'Meadow', 'North', 'Opal', 'Prairie'];
  var NAME_B = { kart: ['Runner', 'Dart', 'Pup', 'Sprint'], coupe: ['Arc', 'Sleek', 'Curve', 'Ribbon'], sedan: ['Tourer', 'Glide', 'Saloon', 'Pacer'], wagon: ['Roam', 'Carrier', 'Meander', 'Trail'], van: ['Boxer', 'Haul', 'Porter', 'Nomad'], racer: ['Comet', 'Needle', 'Bolt', 'Razor'], hauler: ['Freighter', 'Tractor', 'Mule', 'Oxcart'] };
  var PAINTS = [0xf2f4f8, 0x3a9ad0, 0xc2332c, 0xe8c43a, 0x2f7a6e, 0x7a2bd6, 0xe8a04a, 0x16233a, 0x4f7a3a, 0xd8cf8a, 0x8a4a6a, 0x3a6a8f];
  var ACCENTS = [0x2bff88, 0x27e0ff, 0xffd25a, 0xff3ea5, 0xe9f23a, 0xff3b4e, 0xfff0b0, 0x4ac8ff];

  /* ── profile sampling ──────────────────────────────────────────────────
   * Width profile: full width amidships, tapering to nose/tail factors with
   * smooth ramps. Roofline: a low belt line plus a cabin bump (raised
   * plateau over the cabin span) plus nose drop. Sampling both profiles at
   * fixed station fractions yields the loft table.
   */
  var STATION_F = [-0.5, -0.42, -0.3, -0.16, -0.04, 0.08, 0.2, 0.32, 0.42, 0.5];
  function widthAt(p, f) {
    var t = f + 0.5; /* 0 tail .. 1 nose */
    var nose = lerp(1, p.noseTaper, ramp(t, 0.78, 1));
    var tail = lerp(p.tailTaper, 1, ramp(t, 0, 0.2));
    var shoulder = 0.94 + 0.06 * Math.sin(Math.PI * clamp(t, 0, 1)); /* gentle mid bulge */
    return clamp(Math.min(nose, tail) * shoulder, 0.03, 1);
  }
  function roofAt(p, f) {
    var t = f + 0.5;
    var belt = p.beltR; /* belt line as fraction of body height */
    var cabHalf = p.cabLenR / 2;
    var cab = ramp(t, p.cabPos - cabHalf - 0.06, p.cabPos - cabHalf + 0.05) * (1 - ramp(t, p.cabPos + cabHalf - 0.05, p.cabPos + cabHalf + 0.07));
    var noseDrop = 1 - 0.35 * ramp(t, 0.85, 1);
    var tailDrop = 1 - 0.18 * (1 - ramp(t, 0, 0.12));
    return clamp((belt + (1 - belt) * cab) * noseDrop * tailDrop, 0.12, 1);
  }
  function floorAt(p, f) {
    var t = f + 0.5;
    /* floor rises at both ends (approach/departure clearance) */
    return 0.02 + 0.1 * (1 - ramp(t, 0, 0.14)) + 0.08 * ramp(t, 0.86, 1);
  }

  /* ── spec builder ────────────────────────────────────────────────────── */
  function sampleParams(classId, rand) {
    var C = CLASSES[classId] || CLASSES.sedan;
    function pick(r) { return lerp(r[0], r[1], rand()); }
    return {
      classId: classId,
      len: pick(C.len), widthR: pick(C.widthR), heightR: pick(C.heightR),
      wheelbaseR: pick(C.wheelbaseR), trackR: pick(C.trackR),
      cabPos: pick(C.cabPos), cabLenR: pick(C.cabLenR), cabHR: pick(C.cabHR),
      noseTaper: pick(C.noseTaper), tailTaper: pick(C.tailTaper),
      square: pick(C.square), podR: pick(C.podR),
      axleBias: lerp(-0.03, 0.03, rand()), /* shifts both axles: distinct front/rear overhangs */
      beltR: lerp(0.5, 0.66, rand()),
      paint: PAINTS[Math.floor(rand() * PAINTS.length)],
      accent: ACCENTS[Math.floor(rand() * ACCENTS.length)],
      spokes: 3 + Math.floor(rand() * 5) /* 3..7 wheel spokes */
    };
  }
  function defaultParams(classId) {
    var C = CLASSES[classId] || CLASSES.sedan;
    function mid(r) { return (r[0] + r[1]) / 2; }
    return {
      classId: classId, len: mid(C.len), widthR: mid(C.widthR), heightR: mid(C.heightR),
      wheelbaseR: mid(C.wheelbaseR), trackR: mid(C.trackR), cabPos: mid(C.cabPos),
      cabLenR: mid(C.cabLenR), cabHR: mid(C.cabHR), noseTaper: mid(C.noseTaper),
      tailTaper: mid(C.tailTaper), square: mid(C.square), podR: mid(C.podR),
      beltR: 0.58, paint: PAINTS[0], accent: ACCENTS[0], spokes: 5
    };
  }

  function buildSpec(params, seed) {
    var p = params || defaultParams('sedan');
    var C = CLASSES[p.classId] || CLASSES.sedan;
    var L = round(p.len, 2), W = round(p.len * p.widthR, 2), H = round(p.len * p.heightR, 2);
    var hw = W / 2;

    /* hull loft stations, world-hovercars format: [f, k, y0, y1, n] */
    var hull = STATION_F.map(function (f) {
      var y1 = round(roofAt(p, f) * H, 3);
      var y0 = round(Math.min(floorAt(p, f) * H, y1 - 0.04), 3);
      var n = round(p.square * (0.92 + 0.08 * Math.sin((f + 0.5) * Math.PI)), 2);
      return [f, round(widthAt(p, f), 3), y0, y1, n];
    });

    /* cabin / greenhouse descriptor. Canopy height is human-anchored
     * (~1.02-1.20 m from its base) rather than proportional to hull height,
     * so a low racer hull still fits a seated rider under its canopy. */
    var cabF0 = round(p.cabPos - p.cabLenR / 2 - 0.5, 3);
    var cabF1 = round(p.cabPos + p.cabLenR / 2 - 0.5, 3);
    var cabH = p.classId === 'kart'
      ? round(0.32 + 0.18 * (p.cabHR - 0.55), 3)
      : round(clamp(1.06 + (p.cabHR - 0.9) * 0.35, 1.02, 1.2), 3);
    var cab = { f0: cabF0, f1: cabF1, h: cabH, k: round(clamp(0.34 + 0.3 * (1 - p.cabHR) + 0.18, 0.3, 0.62), 3), surround: { thickness: 0.04, gasket: 0.015, pillar: 0.06 } };
    /* overall height: canopy top (base offset 0.3 + cab.h) or hull top */
    var overallH = round(Math.max(H, 0.3 + cabH), 2);
    /* saddle anchor: hips point inside the cabin, placed so the seated head
     * (hips + headRise) stays under the canopy top on enclosed vehicles */
    var headRise = (p.classId === 'racer' || p.classId === 'kart') ? 0.78 : 0.9;
    var seat = {
      x: 0,
      y: round(clamp(overallH - headRise - 0.05, 0.42, 0.68), 3),
      z: round(((cabF0 + cabF1) / 2) * L, 3),
      headRise: headRise,
      enclosed: p.classId !== 'kart'
    };

    /* axle lines -> repulsor pods + ground wheels share the same anchors.
     * axleBias shifts both axles together, giving distinct overhangs. */
    var wb = L * p.wheelbaseR, track = W * p.trackR;
    var podR = round(W * p.podR, 3);
    var axleF = round((wb / 2) / L, 3); /* axle offset as length fraction */
    var biasZ = (p.axleBias || 0) * L;
    var pods = [], wheels = [];
    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        var az = round(sz * wb / 2 + biasZ, 3);
        pods.push({ x: round(sx * track / 2, 3), y: round(-podR * 0.35, 3), z: az, r: podR, axle: sz > 0 ? 'front' : 'rear' });
        wheels.push({ x: round(sx * track / 2, 3), y: round(podR * 1.13, 3), z: az, radius: round(podR * 1.15, 3), width: round(podR * 0.7, 3), spokes: p.spokes, hubR: round(podR * 0.45, 3), rimRatio: round(0.45 / 1.15, 3), side: sx, steer: sz > 0 });
      });
    });
    /* hard points: the measured anchors every other descriptor derives from */
    var rocker = Math.min.apply(null, hull.map(function (s) { return s[2]; }));
    var hardPoints = {
      length: L, track: round(track, 3),
      axleZ: { front: round(wb / 2 + biasZ, 3), rear: round(-wb / 2 + biasZ, 3) },
      overhang: { front: round(L / 2 - (wb / 2 + biasZ), 3), rear: round((-wb / 2 + biasZ) + L / 2, 3) },
      tire: { radius: round(podR * 1.15, 3), width: round(podR * 0.7, 3), hubDrop: round(podR * 0.02, 3) },
      rockerHeight: round(rocker, 3),
      windshieldBaseZ: round(cabF1 * L, 3),
      roofPeak: overallH
    };
    /* lamp descriptors: recessed units with optical centres + beam aim */
    var lampY = round(overallH * 0.45, 3), lampX = round(W / 2 - 0.35, 3);
    var lamps = {
      head: [-1, 1].map(function (sx) { return { x: round(sx * lampX, 3), y: lampY, z: round(L / 2 - 0.04, 3), housing: 'dark', beamPitch: -0.06, states: { dipped: 1, main: 1.6 } }; }),
      tail: [-1, 1].map(function (sx) { return { x: round(sx * lampX, 3), y: lampY, z: round(-L / 2 + 0.04, 3), housing: 'dark', states: { tail: 0.45, brake: 1 } }; })
    };
    /* panel closures share the hull surface; seams carry lip + gasket */
    var seams = [
      { atF: round(cabF1, 3), kind: 'windshield-base', lip: 0.02, gasket: 0.01 },
      { atF: round(cabF0, 3), kind: 'rear-glass', lip: 0.02, gasket: 0.01 }
    ];
    var steer = { maxAngle: 0.55, shared: true };

    /* thrusters: twin rear nozzles, quad on aero racers */
    var thr = C.aero
      ? [[-0.72, 0.2], [-0.3, 0.16], [0.3, 0.16], [0.72, 0.2]]
      : [[-0.45, round(podR * 0.8, 3)], [0.45, round(podR * 0.8, 3)]];

    /* aero kit (racers only): swept wing, canted fins, side nacelles */
    var wing = null, fins = null, nac = null;
    if (C.aero) {
      wing = { root: 0.45, span: round(clamp(0.62 - p.widthR, 0.25, 0.6), 3), c0: round(L * 0.26, 2), c1: round(L * 0.09, 2), sweep: round(L * 0.16, 2), z: round(-L * 0.05, 2), y: round(H * 0.42, 3), t: 0.07 };
      fins = { x: 0.42, h: round(H * 0.85, 3), z: -0.44, cant: 0.24 };
      nac = { x: 0.8, r: round(podR * 1.05, 3), len: round(L * 0.42, 2), z: round(-L * 0.08, 2) };
    }

    /* material zones: thresholds on ring sine (sy) / cosine (sx), matching
     * the colour-band logic the loft colour functions use. */
    var zones = {
      underBelow: -0.42,          /* sy below this = underbody */
      beltBand: 0.2,              /* |sy| within this at |sx| > beltSx = accent stripe */
      beltSx: 0.88,
      glassFrom: round(p.beltR + 0.12, 3), /* sy above this inside cabin span = glass */
      cabF0: cabF0, cabF1: cabF1
    };
    var palette = {
      paint: p.paint,
      accent: p.accent,
      glass: 0x1b3a52,
      trim: shade(p.paint, 0.35),
      under: 0x20242c,
      chrome: mixHex(p.paint, 0xffffff, 0.45)
    };

    /* kart stats from proportions (KARTS format): drag from frontal area
     * shaped by nose taper + aero kit, handling from track/wheelbase with a
     * height penalty, mass from hull volume. Small hulls carry less thrust,
     * so top speed also falls off below ~3.6 m of length. */
    var frontal = W * overallH * (0.55 + 0.45 * p.cabHR);   /* drag proxy */
    var dragEff = frontal * (0.45 + p.noseTaper) * (C.aero ? 0.72 : 1);
    var mass = L * W * H * 0.42;                            /* volume proxy */
    var top = round(clamp(58 - dragEff * 9 - Math.max(0, 3.6 - L) * 7, 24, 60), 1);
    var handle = round(clamp(1.15 + 1.55 * (track / Math.max(wb, 0.01)) + (C.aero ? 0.35 : 0) + (3.8 - L) * 0.08 - Math.max(0, overallH - 1.2) * 0.18, 1.1, 3.4), 2);
    var weight = clamp(Math.round(mass / 2.8), 1, 5);
    var accel = clamp(Math.round(6.2 - mass / 4.2), 1, 5);
    var stats = { top: top, handle: handle, accel: accel, weight: weight, tall: round(overallH + 0.18, 2) };
    if (C.aero) stats.trait = { driftRate: round(clamp(1 + (handle - 2) * 0.18, 1.05, 1.35), 2) };

    /* bounds incl. pods, wing span and fin tops */
    var wingSpan = wing ? hw * (wing.root + wing.span) : 0;
    var topY = Math.max(overallH, fins ? 0.3 + fins.h : 0);
    var bounds = {
      min: [round(-Math.max(hw, track / 2 + podR, wingSpan), 3), round(-podR * 0.85, 3), round(-L / 2 - 0.06, 3)],
      max: [round(Math.max(hw, track / 2 + podR, wingSpan), 3), round(topY, 3), round(L / 2, 3)]
    };
    var glow = { nose: L / 2, tail: -L / 2, hw: round(W / 2 - 0.35, 3), y: round(overallH * 0.45, 3) };

    var rand = rng((seed || 1) * 7919 + 13);
    var name = NAME_A[Math.floor(rand() * NAME_A.length)] + ' ' + NAME_B[p.classId][Math.floor(rand() * NAME_B[p.classId].length)];
    var id = 'hv-' + p.classId + '-' + ((seed || 0) >>> 0).toString(36);

    var spec = {
      id: id, name: name, classId: p.classId, seed: seed || 0,
      type: { id: id, name: name, len: L, w: W, h: overallH },
      params: p,
      dims: { len: L, w: W, h: H, overallH: overallH, wheelbase: round(wb, 3), track: round(track, 3), axleF: axleF },
      hull: hull, cab: cab, seat: seat, glow: glow, wing: wing, fins: fins, nac: nac, thr: thr,
      pods: pods, wheels: wheels, hardPoints: hardPoints, lamps: lamps, seams: seams, steer: steer,
      zones: zones, palette: palette, stats: stats, bounds: bounds
    };
    spec.tris = triEstimate(spec, 14);
    /* LOD ladder: panel sampling and fitting detail fall with distance,
     * while roofline, wheel openings and lamp signature are kept. */
    spec.lods = [
      { level: 'near', ring: 18, tris: triEstimate(spec, 18), detail: { tread: true, fittings: true, lamps: 'full' }, keep: ['roofline', 'wheelOpenings', 'lampSignature'] },
      { level: 'mid', ring: 12, tris: triEstimate(spec, 12), detail: { tread: false, fittings: true, lamps: 'full' }, keep: ['roofline', 'wheelOpenings', 'lampSignature'] },
      { level: 'far', ring: 8, tris: triEstimate(spec, 8), detail: { tread: false, fittings: false, lamps: 'signature' }, keep: ['roofline', 'wheelOpenings', 'lampSignature'] }
    ];
    return spec;
  }

  /* triangle estimate for a loft built from this spec at a given ring size:
   * hull (stations-1)*ring*2 + 2 caps*ring, cabin 5-station loft, pods as
   * 10-sided cylinders, wing 12 tris/side, fins 12 tris each. */
  function triEstimate(spec, ring) {
    ring = ring || 14;
    var hull = (spec.hull.length - 1) * ring * 2 + 2 * ring;
    var cab = 4 * 10 * 2 + 2 * 10;
    var pods = spec.pods.length * (10 * 2 + 2 * 10);
    var aero = spec.wing ? 2 * 12 + 2 * 12 + 2 * (10 * 2 + 2 * 10) : 0;
    return hull + cab + pods + aero;
  }

  /* shape-preserving cubic (PCHIP) interpolation: no bulge past a local
   * extremum, so sampled sections never overshoot neighbouring stations */
  function pchip(xs, ys, x) {
    var n = xs.length, i;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    var h = [], d = [];
    for (i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
    var m = [d[0]];
    for (i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m.push(0);
      else { var w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i])); }
    }
    m.push(d[n - 2]);
    i = 0; while (i < n - 2 && x > xs[i + 1]) i++;
    var t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  }
  /* section sampler: inspect the body section at any z before meshing.
   * Returns half-width, deck/shoulder heights, lower edge, and the wheel
   * opening when z falls inside an axle's arch span. */
  function sectionAt(spec, z) {
    var L = spec.dims.len, f = clamp(z / L, -0.5, 0.5);
    var fs = spec.hull.map(function (s) { return s[0]; });
    var k = pchip(fs, spec.hull.map(function (s) { return s[1]; }), f);
    var y1 = pchip(fs, spec.hull.map(function (s) { return s[3]; }), f);
    var y0 = pchip(fs, spec.hull.map(function (s) { return s[2]; }), f);
    var opening = null, hp = spec.hardPoints;
    ['front', 'rear'].forEach(function (ax) {
      var az = hp.axleZ[ax], r = hp.tire.radius * 1.15;
      if (Math.abs(z - az) <= r) opening = { axle: ax, centerZ: az, radius: round(r, 3), archTop: round(hp.tire.radius * 2 + hp.rockerHeight, 3) };
    });
    return {
      f: round(f, 4), z: round(z, 3),
      halfWidth: round(k * spec.dims.w / 2, 3),
      deckHeight: round(y1, 3),
      shoulderHeight: round(y0 + (y1 - y0) * 0.78, 3),
      lowerEdge: round(y0, 3),
      wheelOpening: opening
    };
  }
  /* normalized wheel mounts: fractions of overall length (multiply x, y, z,
   * r, width by length for metres; rimRatio and side are dimensionless) */
  function wheelMounts(spec) {
    var L = spec.dims.len;
    return spec.wheels.map(function (w) {
      return { x: round(w.x / L, 5), y: round(w.y / L, 5), z: round(w.z / L, 5), r: round(w.radius / L, 5), width: round(w.width / L, 5), rimRatio: w.rimRatio, side: w.side, steer: w.steer };
    });
  }
  /* front-tire envelope at a steering angle: swept half-extent of the
   * steered tire rectangle vs the body bounds margin */
  function steerEnvelope(spec, angle) {
    var a = clamp(Math.abs(angle || 0), 0, spec.steer.maxAngle);
    var front = spec.wheels.filter(function (w) { return w.steer; })[0];
    var extent = Math.abs(front.x) + (front.width / 2) * Math.cos(a) + front.radius * Math.sin(a);
    return { angle: round(a, 4), maxX: round(extent, 3), limit: spec.bounds.max[0], ok: extent <= spec.bounds.max[0] + 0.05 };
  }

  /* material zone at a loft ring point. sy = sin(angle) -1..1 (down..up),
   * sx = cos(angle) -1..1 (left..right), f = station fraction. */
  function zoneAt(spec, sy, sx, f) {
    var z = spec.zones;
    if (sy < z.underBelow) return 'under';
    if (f >= z.cabF0 && f <= z.cabF1 && sy > z.glassFrom) return 'glass';
    if (Math.abs(sy) < z.beltBand && Math.abs(sx) > z.beltSx) return 'accent';
    if (sy > 0.82) return 'trim'; /* roof cap band */
    return 'paint';
  }
  function zoneColor(spec, zone) {
    var P = spec.palette;
    return zone === 'glass' ? P.glass : zone === 'accent' ? P.accent : zone === 'under' ? P.under : zone === 'trim' ? P.trim : P.paint;
  }
  /* loft colour function with the world-hovercars signature (sy, sx, i) */
  function loftColorFn(spec) {
    var cache = {};
    return function (sy, sx, i) {
      var f = spec.hull[Math.min(i, spec.hull.length - 1)][0];
      var zone = zoneAt(spec, sy, sx, f);
      if (!cache[zone]) cache[zone] = hexRGB(zoneColor(spec, zone));
      return cache[zone];
    };
  }

  /* ── validation ──────────────────────────────────────────────────────── */
  function validate(spec) {
    var issues = [];
    if (!spec || !spec.hull) return { ok: false, issues: ['missing spec/hull'] };
    var C = CLASSES[spec.classId];
    if (C) {
      if (spec.dims.len < C.len[0] - 0.01 || spec.dims.len > C.len[1] + 0.01) issues.push('length outside class range');
      var wr = spec.dims.w / spec.dims.len;
      if (wr < C.widthR[0] - 0.01 || wr > C.widthR[1] + 0.01) issues.push('width ratio outside class range');
    }
    for (var i = 0; i < spec.hull.length; i++) {
      var s = spec.hull[i];
      if (i > 0 && s[0] <= spec.hull[i - 1][0]) issues.push('stations not increasing at ' + i);
      if (s[1] <= 0 || s[1] > 1) issues.push('station width frac out of (0,1] at ' + i);
      if (s[3] <= s[2]) issues.push('station roof <= floor at ' + i);
      if (s[4] < 2 || s[4] > 5) issues.push('squareness out of [2,5] at ' + i);
    }
    if (spec.cab.f0 < -0.5 || spec.cab.f1 > 0.5 || spec.cab.f1 <= spec.cab.f0) issues.push('cabin outside hull span');
    if (spec.cab.h <= 0 || spec.cab.k <= 0 || spec.cab.k > 1) issues.push('cabin size invalid');
    if (!spec.seat) issues.push('seat anchor missing');
    else {
      if (spec.seat.z < spec.cab.f0 * spec.dims.len - 0.01 || spec.seat.z > spec.cab.f1 * spec.dims.len + 0.01) issues.push('seat outside cabin span');
      if (spec.seat.y < 0.4) issues.push('seat below hull floor clearance');
      if (spec.seat.enclosed && spec.seat.y + spec.seat.headRise > spec.type.h + 0.02) issues.push('seated head above canopy top');
    }
    if (!spec.glow || spec.glow.nose !== spec.dims.len / 2 || spec.glow.tail !== -spec.dims.len / 2) issues.push('glow anchors off hull ends');
    spec.pods.forEach(function (pd, j) {
      if (Math.abs(pd.z) > spec.dims.len / 2) issues.push('pod ' + j + ' beyond hull length');
      if (Math.abs(pd.x) + pd.r > spec.dims.w / 2 + 0.35) issues.push('pod ' + j + ' beyond body width margin');
      if (pd.r <= 0) issues.push('pod ' + j + ' radius invalid');
    });
    if (spec.pods.length !== 4) issues.push('expected 4 pods, got ' + spec.pods.length);
    if (!spec.hardPoints) issues.push('hard points missing');
    else {
      var hp = spec.hardPoints;
      if (Math.abs((hp.axleZ.front - hp.axleZ.rear) - spec.dims.wheelbase) > 0.01) issues.push('axle span != wheelbase');
      if (hp.overhang.front < 0 || hp.overhang.rear < 0) issues.push('negative overhang');
      if (Math.abs(hp.roofPeak - spec.type.h) > 0.01) issues.push('roof peak != overall height');
      if (hp.windshieldBaseZ < spec.cab.f0 * spec.dims.len - 0.01 || hp.windshieldBaseZ > spec.cab.f1 * spec.dims.len + 0.01) issues.push('windshield base outside cabin span');
    }
    if (!spec.lamps || spec.lamps.head.length !== 2 || spec.lamps.tail.length !== 2) issues.push('lamp descriptors incomplete');
    else {
      spec.lamps.head.forEach(function (lm) { if (lm.z <= 0 || Math.abs(lm.x) > spec.dims.w / 2) issues.push('headlamp outside nose bounds'); });
      spec.lamps.tail.forEach(function (lm) { if (lm.z >= 0 || Math.abs(lm.x) > spec.dims.w / 2) issues.push('tail lamp outside tail bounds'); });
    }
    if (!spec.lods || spec.lods.length !== 3) issues.push('LOD ladder missing');
    else if (!(spec.lods[0].tris > spec.lods[1].tris && spec.lods[1].tris > spec.lods[2].tris)) issues.push('LOD triangles not decreasing');
    if (!steerEnvelope(spec, spec.steer ? spec.steer.maxAngle : 0).ok) issues.push('steered tire envelope exceeds body bounds');
    var st = spec.stats;
    if (st.top < 20 || st.top > 65) issues.push('top speed out of range');
    if (st.handle < 1 || st.handle > 3.5) issues.push('handling out of range');
    if (st.accel < 1 || st.accel > 5 || st.weight < 1 || st.weight > 5) issues.push('accel/weight out of 1..5');
    if (spec.tris > 900) issues.push('triangle estimate over budget: ' + spec.tris);
    if (spec.bounds.max[1] <= spec.bounds.min[1]) issues.push('bounds height invalid');
    return { ok: issues.length === 0, issues: issues };
  }

  /* ── seeded variants / fleets ────────────────────────────────────────── */
  function variant(seed, classId) {
    var rand = rng(seed);
    var cid = classId || CLASS_IDS[Math.floor(rand() * CLASS_IDS.length)];
    return buildSpec(sampleParams(cid, rand), seed);
  }
  function fleet(seed, count, classId) {
    var out = [], seen = {};
    for (var i = 0; i < count; i++) {
      var spec = variant(seed + i * 101, classId);
      var base = spec.id, n = 2;
      while (seen[spec.id]) { spec.id = base + '-' + n; spec.type.id = spec.id; n++; }
      seen[spec.id] = 1;
      out.push(spec);
    }
    return out;
  }

  /* ── adapters to existing systems ────────────────────────────────────── */
  function toHoverType(spec) { return { id: spec.type.id, name: spec.type.name, len: spec.type.len, w: spec.type.w, h: spec.type.h }; }
  /* SHIP preset: the existing ship builder lofts a lower hull and a separate
   * canopy whose base sits 0.3 m above the hover line, so cap the hull at
   * the belt line and convert canopy height to that convention. */
  function toShipPreset(spec) {
    var belt = spec.dims.h * spec.params.beltR + spec.dims.h * 0.06;
    var hull = spec.hull.map(function (s) { return [s[0], s[1], s[2], round(Math.min(s[3], belt), 3), s[4]]; });
    var cab = { f0: spec.cab.f0, f1: spec.cab.f1, h: round(spec.type.h - 0.3, 3), k: spec.cab.k };
    return { hull: hull, cab: cab, wing: spec.wing, fins: spec.fins, nac: spec.nac, thr: spec.thr };
  }
  function toKartStats(spec) { return spec.stats; }
  /* glow anchors for traffic instancing (nose/tail light positions) */
  function glowAnchors(spec) { return spec.glow; }

  var api = {
    CLASSES: CLASSES, CLASS_IDS: CLASS_IDS,
    buildSpec: buildSpec, defaultParams: defaultParams, sampleParams: sampleParams,
    variant: variant, fleet: fleet, validate: validate,
    zoneAt: zoneAt, zoneColor: zoneColor, loftColorFn: loftColorFn,
    sectionAt: sectionAt, wheelMounts: wheelMounts, steerEnvelope: steerEnvelope,
    triEstimate: triEstimate,
    toHoverType: toHoverType, toShipPreset: toShipPreset, toKartStats: toKartStats, glowAnchors: glowAnchors
  };
  root.HarvestVehicles = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
