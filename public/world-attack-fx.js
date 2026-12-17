/* world-attack-fx.js — attack VFX layer (2026-11-30 sacred-geometry redesign).
 * Visual only: sacred-geometry cast telegraphs, sweeping cleave arcs, light streaks,
 * sparkle bursts and cast-pose offsets. It NEVER touches balance numbers or hit timing —
 * the host schedules these effects around the existing hit frames (world-anim attackPhase /
 * _clipHitDelay), and the combat core keeps owning every number.
 *
 *   var fx = WorldAttackFx.create({ THREE, scene });
 *   fx.spawnCleave({ x, y, z, yaw, element|agent, windup, strike, recover, scale? })
 *   fx.spawnCastCircle({ x, y, z, element|agent, dur, radius? })
 *   fx.update(dt) · fx.stats() -> { spawned, active }
 * Pure helpers (Node-testable, no THREE): ELEMENTS, AGENT_ELEMENT, elementFor(id),
 * patternForElement(id), sacredPatternSpec(id), fxPhase(windup, strike, recover, t),
 * castPose(phase, t01).
 * Original code/art only — geometry is built from circles, polygons and ribbons in code.
 */
(function (root) {
  'use strict';

  var PHI = (1 + Math.sqrt(5)) / 2;
  var ELEMENTS = {
    fire:   { color: 0xff5a1a, glow: 0xffa02a, pattern: 'radiant-star' },
    ice:    { color: 0x2ec5ff, glow: 0x4fd8ff, pattern: 'metatron-lattice' },
    wind:   { color: 0x1fe8b0, glow: 0x4dffc8, pattern: 'flower-arcs' },
    nature: { color: 0x1fe84d, glow: 0x7dff4d, pattern: 'seed-of-life' },
    sun:    { color: 0xffb52e, glow: 0xffd23f, pattern: 'hexagram-golden' },
    void:   { color: 0x8a2be2, glow: 0xd24dff, pattern: 'torus-ring-stack' },
    water:  { color: 0x1a9fff, glow: 0x4dd2ff, pattern: 'flower-ripples' },
    blade:  { color: 0x00c8ff, glow: 0x4df3ff, pattern: 'golden-star' },
    storm:  { color: 0xffe14d, glow: 0xfff3a0, pattern: 'vesica-spiral' }
  };
  var SPELL_BAR = [
    { key: 'fire', label: 'Fire', mark: '▲' }, { key: 'ice', label: 'Ice', mark: '◆' },
    { key: 'wind', label: 'Wind', mark: '◐' }, { key: 'nature', label: 'Leaf', mark: '❧' },
    { key: 'sun', label: 'Sun', mark: '✺' }, { key: 'void', label: 'Void', mark: '◎' },
    { key: 'water', label: 'Water', mark: '◍' }, { key: 'blade', label: 'Blade', mark: '✦' },
    { key: 'storm', label: 'Storm', mark: 'ϟ' }
  ];
  function spellKeyIndex(key) {
    var n = parseInt(String(key || ''), 10);
    return n >= 1 && n <= SPELL_BAR.length ? n - 1 : -1;
  }
  function spellBarSpec(selected) {
    var sel = elementFor(selected || 'blade');
    return SPELL_BAR.map(function (s, i) {
      var el = ELEMENTS[s.key];
      return { index: i, key: s.key, keyLabel: String(i + 1), label: s.label, mark: s.mark, pattern: el.pattern, color: '#' + el.color.toString(16).padStart(6, '0'), glow: '#' + el.glow.toString(16).padStart(6, '0'), selected: s.key === sel, window: 'shd-window' };
    });
  }
  function elementFxSpec(id, kind) {
    var elKey = elementFor(id), el = ELEMENTS[elKey];
    kind = kind === 'kill' ? 'kill' : kind === 'hit' ? 'hit' : kind === 'cast' ? 'cast' : kind === 'hammer-smash' ? 'hammer-smash' : 'cleave';
    var burst = { fire: 'ember-rise', ice: 'shard-bloom', wind: 'petal-swirl', nature: 'leaf-rise', sun: 'ray-burst', void: 'torus-pulse', water: 'ripple-rise', blade: 'edge-flash', storm: 'arc-bloom' }[elKey];
    return {
      element: elKey, kind: kind, pattern: el.pattern, burst: burst,
      layers: ['halo', 'glow-pattern', 'core-pattern', 'counter-pattern', 'orbit-ring', 'rays', 'motes', 'node-bloom', 'shock-ring', 'flash'],
      layerCount: 10, column: kind !== 'hit' && kind !== 'hammer-smash', shockRing: kind === 'kill' || kind === 'hit' || kind === 'cast' || kind === 'hammer-smash',
      orbitCount: kind === 'kill' ? 3 : kind === 'hit' ? 1 : 2, nodeBloom: true,
      rayCount: kind === 'kill' ? 14 : 10, moteCount: kind === 'kill' ? 34 : 22,
      scale: kind === 'kill' ? 1.45 : kind === 'hit' ? 0.72 : kind === 'hammer-smash' ? 1.15 : 1
    };
  }
  // Outcome feedback language (visual only): each combat outcome reads differently in
  // sacred geometry — hit blooms outward, block holds a steady guard ring, parry snaps a
  // counter-rotating flash, dodge sweeps a vesica arc past, kill opens the full pattern.
  // No numbers here feed combat; the host already decided the outcome before spawning.
  var OUTCOMES = {
    hit:   { shape: 'star-bloom',    spin: 1.4,  counterSpin: -0.65, ringFrom: 0.55, ringTo: 1.4,  flashK: 0.5,  hold: 0 },
    block: { shape: 'guard-hexagon', spin: 0.25, counterSpin: 0,     ringFrom: 1.0,  ringTo: 1.05, flashK: 0.35, hold: 1 },
    parry: { shape: 'counter-flash', spin: 2.6,  counterSpin: -2.2,  ringFrom: 0.7,  ringTo: 1.25, flashK: 0.95, hold: 0 },
    dodge: { shape: 'vesica-sweep',  spin: 3.2,  counterSpin: 1.6,   ringFrom: 0.8,  ringTo: 1.6,  flashK: 0.25, hold: 0 },
    kill:  { shape: 'full-bloom',    spin: 1.8,  counterSpin: -0.9,  ringFrom: 0.55, ringTo: 1.9,  flashK: 0.75, hold: 0 }
  };
  function outcomeFxSpec(outcome, id) {
    var key = OUTCOMES[outcome] ? outcome : 'hit';
    var o = OUTCOMES[key];
    return {
      outcome: key, element: elementFor(id), pattern: patternForElement(id), shape: o.shape,
      spin: o.spin, counterSpin: o.counterSpin, ringFrom: o.ringFrom, ringTo: o.ringTo,
      flashK: o.flashK, hold: o.hold, visualOnly: true
    };
  }
  // PIKADON hammer smash read: ground waves radiate from the impact point with crack
  // lines and dust. Presentation only; the host schedules it on the existing strike frame.
  function hammerSmashSpec(id) {
    return {
      kind: 'hammer-smash', element: elementFor(id), pattern: patternForElement(id),
      waves: 3, crackReads: true, dust: true, impactFlash: true, visualOnly: true
    };
  }
  var AGENT_ELEMENT = {
    zerox: 'blade', nexus: 'water', pikadon: 'fire', oracle: 'void',
    turtle: 'nature', quill: 'wind', shaddai: 'sun',
    vanguard: 'blade', ghost: 'void', artisan: 'fire', 'oracle-arch': 'void', 'oracle-forge': 'void',
    'street-deity': 'blade', 'gaia-link': 'nature', psionic: 'void', harvester: 'nature'
  };
  function elementFor(id) {
    if (id && ELEMENTS[id]) return id;
    var key = String(id || '').toLowerCase();
    // Host codes for Forge archetypes arrive as FORGE-<ID> (world-operatives);
    // resolve them to the loadout id so their cleaves carry their own element
    // instead of the blade fallback. FORGE-ORACLE is the archetype
    // 'oracle-forge', never the council ORACLE (both read void today).
    if (key.indexOf('forge-') === 0) { var rest = key.slice(6); key = rest === 'oracle' ? 'oracle-forge' : rest; }
    return AGENT_ELEMENT[key] || 'blade';
  }
  function patternForElement(id) { return ELEMENTS[elementFor(id)].pattern; }
  function clamp01(v) { return !(v > 0) ? 0 : v > 1 ? 1 : v; } // NaN reads 0, never poisons a pose
  function finiteOr(v, dflt) { v = +v; return isFinite(v) ? v : dflt; }
  function durOr(v, dflt) { v = +v; return isFinite(v) ? Math.min(10, Math.max(0.01, v || dflt)) : dflt; } // Infinity/huge duration reads bounded (real envelopes ≤0.55 s), never leaks an effect
  function easeOut(v) { return 1 - Math.pow(1 - clamp01(v), 3); }
  function easeIn(v) { var t = clamp01(v); return t * t * t; }
  // Smootherstep: zero first derivative at both ends, so an onset rises without a
  // visible snap and lands without a kink (attack-fluidity 2026-12-06).
  function smoother(v) { var t = clamp01(v); return t * t * t * (t * (t * 6 - 15) + 10); }

  // Phase envelope for one attack's visuals. t is seconds since the swing started.
  // telegraph: 0..1 sacred-geometry build during windup (full at the strike frame).
  // slash: 0..1 sweep progress across the strike window. flash: strike pop, decays in recover.
  function fxPhase(windup, strike, recover, t) {
    windup = durOr(windup, 0.3); strike = durOr(strike, 0.16); recover = durOr(recover, 0.3);
    t = Math.max(0, +t || 0);
    if (t < windup) { var w = t / windup; return { phase: 'windup', phaseT01: w, telegraph: easeOut(w), slash: 0, flash: 0, done: false }; }
    if (t < windup + strike) { var s = (t - windup) / strike; var rise = smoother(s / 0.15); return { phase: 'strike', phaseT01: s, telegraph: 1 - s * 0.6, slash: easeOut(s), flash: rise * (1 - s * 0.35), done: false }; } // flash rises over the first 15% instead of snapping 0→1; peak still reads on contact, 0.65 at strike end stays continuous with recover
    var r = (t - windup - strike) / recover;
    if (r >= 1) return { phase: 'done', phaseT01: 1, telegraph: 0, slash: 1, flash: 0, done: true };
    return { phase: 'recover', phaseT01: r, telegraph: Math.max(0, 0.4 * (1 - r)), slash: 1, flash: Math.max(0, 0.65 * (1 - easeIn(r))), done: false };
  }

  // Procedural cast pose offsets (unitless 0..1 drives; the host scales them to metres/radians).
  // windup: raise + twist build; strike: thrust snaps out; recover: settle back to guard.
  function castPose(phase, t01) {
    t01 = clamp01(t01);
    if (phase === 'windup') { var w = easeOut(t01); return { raise: w, twist: w * 0.8, dip: w * 0.4, thrust: 0 }; }
    if (phase === 'strike') { var s = easeOut(t01); return { raise: 1 - s * 0.7, twist: 0.8 * (1 - s), dip: 0.4 * (1 - s), thrust: s }; }
    if (phase === 'recover') { var r = easeOut(t01); return { raise: 0.3 * (1 - r), twist: 0, dip: 0, thrust: 1 - r }; }
    return { raise: 0, twist: 0, dip: 0, thrust: 0 };
  }

  // Hit-stop (attack-fluidity 2026-12-06): a brief presentation time-scale dip on
  // contact so a landed swing reads weighty instead of passing through. Pure
  // presentation — the host still owns every contact frame and number; this only
  // scales how fast the visual clock runs. Durations are bounded (≤0.14 s) and
  // the dip eases in and out with smootherstep, so time never snaps.
  var HIT_STOP = {
    hit:   { seconds: 0.06, floor: 0.08 },
    block: { seconds: 0.03, floor: 0.35 },
    parry: { seconds: 0.08, floor: 0.05 },
    kill:  { seconds: 0.11, floor: 0.05 },
    dodge: { seconds: 0,    floor: 1 }
  };
  function hitStopFor(outcome) {
    var h = HIT_STOP[outcome] || HIT_STOP.hit;
    return { seconds: h.seconds, floor: h.floor, visualOnly: true };
  }
  // Time-scale at `elapsed` seconds after contact: 1 → floor → 1, smootherstep
  // both ways, exactly 1 outside the window. Non-finite elapsed reads 1 (fail open
  // to normal speed, never a frozen frame).
  function hitStopScaleAt(outcome, elapsed) {
    var h = HIT_STOP[outcome] || HIT_STOP.hit;
    var e = +elapsed;
    if (!isFinite(e) || e < 0 || h.seconds <= 0 || e >= h.seconds) return 1;
    var half = h.seconds / 2;
    var k = e < half ? smoother(e / half) : 1 - smoother((e - half) / half);
    return 1 - (1 - h.floor) * k;
  }

  // ── sacred-geometry pattern specs (pure, unit radius) ─────────────────────
  function pt(a, r, y) { return { x: Math.sin(a) * r, z: Math.cos(a) * r, y: y || 0 }; }
  function addCircleSpec(spec, x, z, r, y, start, length) {
    spec.circles.push({ x: x, z: z, r: r, y: y || 0, start: start || 0, length: length == null ? Math.PI * 2 : length });
  }
  function addSegSpec(spec, p, q) { spec.segments.push({ x1: p.x, z1: p.z, y1: p.y || 0, x2: q.x, z2: q.z, y2: q.y || 0 }); }
  function polygonPoints(n, r, rot, y) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(pt((rot || 0) + (i / n) * Math.PI * 2, r, y));
    return out;
  }
  function addPolygonSpec(spec, points) {
    for (var i = 0; i < points.length; i++) addSegSpec(spec, points[i], points[(i + 1) % points.length]);
  }
  function addStarSpec(spec, n, step, r, rot, y) {
    var points = polygonPoints(n, r, rot, y);
    for (var i = 0; i < n; i++) addSegSpec(spec, points[i], points[(i + step) % n]);
    return points;
  }
  function addGoldenRings(spec, radii) {
    radii = radii || [1, 1 / PHI, 1 / (PHI * PHI), 1 / (PHI * PHI * PHI)];
    radii.forEach(function (r) { addCircleSpec(spec, 0, 0, r, 0); });
  }
  function addSeedOfLife(spec, boundary) {
    addCircleSpec(spec, 0, 0, 0.5, 0);
    spec.nodes.push({ x: 0, z: 0, r: 0.055, y: 0 });
    for (var i = 0; i < 6; i++) {
      var c = pt((i / 6) * Math.PI * 2, 0.5, 0);
      addCircleSpec(spec, c.x, c.z, 0.5, 0);
      spec.nodes.push({ x: c.x, z: c.z, r: 0.045, y: 0 });
    }
    if (boundary) addCircleSpec(spec, 0, 0, 1, 0);
  }
  function addFlowerArcs(spec) {
    addSeedOfLife(spec, false);
    for (var i = 0; i < 6; i++) {
      var ca = (i / 6) * Math.PI * 2 + Math.PI / 6;
      var c = pt(ca, 0.72, 0);
      addCircleSpec(spec, c.x, c.z, 0.38, 0, ca + Math.PI - 1.05, 2.1);
    }
    addCircleSpec(spec, 0, 0, 1, 0);
    addCircleSpec(spec, 0, 0, 1 / PHI, 0);
  }
  function sacredPatternSpec(id) {
    var elKey = elementFor(id);
    var spec = { element: elKey, name: ELEMENTS[elKey].pattern, circles: [], segments: [], nodes: [] };
    if (elKey === 'nature') {
      addSeedOfLife(spec, true);
      addCircleSpec(spec, 0, 0, 1 / (PHI * PHI * PHI), 0);
    } else if (elKey === 'wind') {
      addFlowerArcs(spec);
      addPolygonSpec(spec, polygonPoints(6, 1 / (PHI * PHI), Math.PI / 6, 0));
    } else if (elKey === 'water') {
      addFlowerArcs(spec);
      addCircleSpec(spec, 0, 0, 1 / (PHI * PHI), 0);
    } else if (elKey === 'sun') {
      addGoldenRings(spec);
      var sunPts = addStarSpec(spec, 6, 2, 0.74, -Math.PI / 2, 0);
      sunPts.forEach(function (p) { spec.nodes.push({ x: p.x, z: p.z, r: 0.045, y: 0 }); });
      addCircleSpec(spec, 0, 0, 0.18, 0);
    } else if (elKey === 'fire') {
      addGoldenRings(spec, [1, 1 / PHI, 1 / (PHI * PHI)]);
      var firePts = addStarSpec(spec, 8, 3, 0.74, -Math.PI / 2, 0);
      firePts.forEach(function (p) { spec.nodes.push({ x: p.x, z: p.z, r: 0.04, y: 0 }); });
      addPolygonSpec(spec, polygonPoints(6, 0.34, Math.PI / 6, 0));
      addCircleSpec(spec, 0, 0, 0.16, 0);
    } else if (elKey === 'ice') {
      var inner = polygonPoints(6, 0.42, -Math.PI / 2, 0);
      var outer = polygonPoints(6, 0.86, -Math.PI / 2, 0);
      addCircleSpec(spec, 0, 0, 1, 0);
      addCircleSpec(spec, 0, 0, 1 / PHI, 0);
      addCircleSpec(spec, 0, 0, 0.18, 0);
      inner.forEach(function (p, i) {
        addCircleSpec(spec, p.x, p.z, 0.14, 0);
        addSegSpec(spec, { x: 0, z: 0, y: 0 }, p);
        addSegSpec(spec, p, outer[i]);
        addSegSpec(spec, p, outer[(i + 1) % 6]);
        spec.nodes.push({ x: p.x, z: p.z, r: 0.04, y: 0 });
      });
      addPolygonSpec(spec, inner);
      addPolygonSpec(spec, outer);
    } else if (elKey === 'void') {
      var radii = [1, 0.78, 0.56, 0.34], heights = [0, 0.035, 0.07, 0.105];
      radii.forEach(function (r, i) { addCircleSpec(spec, 0, 0, r, heights[i]); });
      addPolygonSpec(spec, polygonPoints(6, 0.56, Math.PI / 6, 0.07));
      addPolygonSpec(spec, polygonPoints(3, 0.34, -Math.PI / 2, 0.105));
      polygonPoints(6, 1, -Math.PI / 2, 0).forEach(function (p) { spec.nodes.push({ x: p.x, z: p.z, r: 0.045, y: 0 }); });
    } else if (elKey === 'storm') {
      addGoldenRings(spec, [1, 1 / PHI, 1 / (PHI * PHI)]);
      var vesica = polygonPoints(2, 0.5, 0, 0);
      addCircleSpec(spec, vesica[0].x, vesica[0].z, 0.5, 0);
      addCircleSpec(spec, vesica[1].x, vesica[1].z, 0.5, 0);
      var stormPts = addStarSpec(spec, 12, 5, 0.82, -Math.PI / 2, 0);
      stormPts.forEach(function (p) { spec.nodes.push({ x: p.x, z: p.z, r: 0.035, y: 0 }); });
      addPolygonSpec(spec, polygonPoints(6, 0.28, Math.PI / 6, 0));
      addCircleSpec(spec, 0, 0, 0.14, 0);
    } else { // blade
      addGoldenRings(spec);
      var bladePts = addStarSpec(spec, 8, 3, 0.78, -Math.PI / 2, 0);
      bladePts.forEach(function (p) { spec.nodes.push({ x: p.x, z: p.z, r: 0.04, y: 0 }); });
      addPolygonSpec(spec, polygonPoints(6, 0.3, Math.PI / 6, 0));
    }
    return spec;
  }

  // ── geometry builders (THREE) ──────────────────────────────────────────────
  function arcBandGeometry(T, radius, width, sweep, segments) {
    segments = segments || 24;
    var pos = [], col = [], idx = [];
    var rows = [-0.5, 0, 0.5];
    for (var i = 0; i <= segments; i++) {
      var t = i / segments;
      var a = -sweep / 2 + t * sweep;
      var along = Math.pow(Math.sin(t * Math.PI), 1.35);
      for (var r = 0; r < rows.length; r++) {
        var rr = radius + rows[r] * width;
        var c = r === 1 ? along : 0;
        pos.push(Math.sin(a) * rr, 0, Math.cos(a) * rr);
        col.push(c, c, c);
      }
      if (i < segments) {
        var b = i * 3;
        idx.push(b, b + 3, b + 1, b + 3, b + 4, b + 1, b + 1, b + 4, b + 2, b + 4, b + 5, b + 2);
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  function ribbonBuilder() {
    var pos = [], col = [], idx = [], v = 0;
    function vert(x, y, z, c) { pos.push(x, y, z); col.push(c, c, c); return v++; }
    function quad(a, b, c, d) { idx.push(a, b, c, b, d, c); }
    return {
      addRing: function (cx, cz, r, width, y, start, length, soft) {
        var segments = Math.max(20, Math.round(72 * Math.min(1, length / (Math.PI * 2))));
        var rows = [-0.5, 0, 0.5], base = v;
        for (var i = 0; i <= segments; i++) {
          var t = i / segments, a = start + t * length;
          var fade = soft && length < Math.PI * 2 - 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.65) : 1;
          for (var k = 0; k < rows.length; k++) {
            var rr = r + rows[k] * width;
            vert(cx + Math.sin(a) * rr, y, cz + Math.cos(a) * rr, soft ? (k === 1 ? fade : 0) : 1);
          }
          if (i < segments) {
            var b = base + i * 3;
            quad(b, b + 3, b + 1, b + 4);
            quad(b + 1, b + 4, b + 2, b + 5);
          }
        }
      },
      addSegment: function (x1, z1, y1, x2, z2, y2, width, soft) {
        var dx = x2 - x1, dz = z2 - z1, len = Math.sqrt(dx * dx + dz * dz) || 1;
        var nx = -dz / len, nz = dx / len, rows = [-0.5, 0, 0.5], base = v;
        for (var end = 0; end < 2; end++) {
          var x = end ? x2 : x1, z = end ? z2 : z1, y = end ? y2 : y1;
          for (var k = 0; k < rows.length; k++) vert(x + nx * rows[k] * width, y, z + nz * rows[k] * width, soft ? (k === 1 ? 1 : 0) : 1);
        }
        quad(base, base + 3, base + 1, base + 4);
        quad(base + 1, base + 4, base + 2, base + 5);
      },
      addDisc: function (cx, cz, r, y, soft) {
        var segments = 18, center = vert(cx, y, cz, soft ? 0.9 : 1), base = v;
        for (var i = 0; i <= segments; i++) {
          var a = (i / segments) * Math.PI * 2;
          vert(cx + Math.sin(a) * r, y, cz + Math.cos(a) * r, soft ? 0 : 1);
          if (i < segments) idx.push(center, base + i, base + i + 1);
        }
      },
      build: function (T) {
        var g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
        g.setIndex(idx);
        return g;
      }
    };
  }

  function patternGeometry(T, spec, soft) {
    var b = ribbonBuilder();
    var circleWidth = soft ? 0.115 : 0.034;
    var segWidth = soft ? 0.095 : 0.027;
    spec.circles.forEach(function (c) { b.addRing(c.x, c.z, c.r, circleWidth, c.y, c.start, c.length, soft); });
    spec.segments.forEach(function (s) { b.addSegment(s.x1, s.z1, s.y1, s.x2, s.z2, s.y2, segWidth, soft); });
    if (soft) spec.nodes.forEach(function (n) { b.addDisc(n.x, n.z, n.r || 0.05, n.y || 0, true); });
    return b.build(T);
  }

  function haloGeometry(T) {
    var pos = [], col = [], idx = [], segments = 48;
    var rings = [{ r: 0.28, c: 0.55 }, { r: 0.62, c: 0.28 }, { r: 1, c: 0 }];
    pos.push(0, 0, 0); col.push(0.72, 0.72, 0.72);
    rings.forEach(function (ring) {
      for (var i = 0; i <= segments; i++) {
        var a = (i / segments) * Math.PI * 2;
        pos.push(Math.sin(a) * ring.r, 0, Math.cos(a) * ring.r);
        col.push(ring.c, ring.c, ring.c);
      }
    });
    for (var i = 0; i < segments; i++) idx.push(0, 1 + i, 2 + i);
    for (var ringIndex = 0; ringIndex < rings.length - 1; ringIndex++) {
      var a0 = 1 + ringIndex * (segments + 1), b0 = a0 + segments + 1;
      for (var j = 0; j < segments; j++) idx.push(a0 + j, b0 + j, a0 + j + 1, b0 + j, b0 + j + 1, a0 + j + 1);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  function streakGeometry(T) {
    var pos = [], col = [], idx = [], segments = 14, rows = [-0.5, 0, 0.5];
    for (var i = 0; i <= segments; i++) {
      var t = i / segments, c = Math.pow(Math.sin(Math.PI * t), 0.8);
      for (var k = 0; k < rows.length; k++) {
        pos.push(rows[k], 0, t);
        var v = k === 1 ? c : 0;
        col.push(v, v, v);
      }
      if (i < segments) {
        var b = i * 3;
        idx.push(b, b + 3, b + 1, b + 3, b + 4, b + 1, b + 1, b + 4, b + 2, b + 4, b + 5, b + 2);
      }
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  function rayGeometry(T) {
    var b = ribbonBuilder();
    for (var i = 0; i < 10; i++) {
      var a = (i / 10) * Math.PI * 2 + (i % 2) * 0.13;
      var p = pt(a, 0.18, 0.02), q = pt(a, 1.05 + ((i * 29) % 40) / 100, 0.02);
      b.addSegment(p.x, p.z, p.y, q.x, q.z, q.y, 0.035, true);
    }
    return b.build(T);
  }

  function sparkGeometry(T) {
    var pos = [];
    for (var i = 0; i < 22; i++) {
      var a = i * 2.399963229728653;
      var r = 0.25 + 0.75 * (((i * 37) % 100) / 100);
      var y = 0.04 + 0.5 * (((i * 53) % 100) / 100);
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    return g;
  }

  function sparkTexture(T) {
    if (!T.DataTexture || !T.RGBAFormat || typeof Uint8Array === 'undefined') return null;
    var size = 32, data = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
        var d = Math.sqrt(dx * dx + dy * dy);
        var a = Math.max(0, 1 - d);
        a = a * a * (3 - 2 * a);
        var o = (y * size + x) * 4;
        data[o] = 255; data[o + 1] = 255; data[o + 2] = 255; data[o + 3] = Math.round(a * 255);
      }
    }
    var tex = new T.DataTexture(data, size, size, T.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }

  function sacredGeometry(T, el, elKey, radius, sparkTex) {
    var spec = sacredPatternSpec(elKey);
    var group = new T.Group();
    var coreMat = new T.MeshBasicMaterial({ color: el.color, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var glowMat = new T.MeshBasicMaterial({ color: el.glow, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var haloMat = new T.MeshBasicMaterial({ color: el.glow, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var rayMat = new T.MeshBasicMaterial({ color: el.glow, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var flashMat = new T.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var sparkMat = new T.PointsMaterial({ color: el.glow, size: 0.09, map: sparkTex || undefined, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    var counterMat = new T.MeshBasicMaterial({ color: el.glow, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var moteMat = new T.PointsMaterial({ color: 0xffffff, size: 0.055, map: sparkTex || undefined, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true });
    var orbitMat = new T.MeshBasicMaterial({ color: el.glow, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var shockMat = new T.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
    var bloomMat = new T.PointsMaterial({ color: el.glow, size: 0.12, map: sparkTex || undefined, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true });

    var coreGeo = patternGeometry(T, spec, false);
    var glowGeo = patternGeometry(T, spec, true);
    var haloGeo = haloGeometry(T);
    var rayGeo = rayGeometry(T);
    var sparkGeo = sparkGeometry(T);
    var orbitGeo = arcBandGeometry(T, 0.82, 0.05, Math.PI * 2, 72);
    var shockGeo = arcBandGeometry(T, 1, 0.16, Math.PI * 2, 72);

    var halo = new T.Mesh(haloGeo, haloMat);
    halo.scale.setScalar(radius * 1.18); halo.position.y = 0.01; halo.renderOrder = 39;
    var glow = new T.Mesh(glowGeo, glowMat);
    glow.scale.setScalar(radius); glow.position.y = 0.03; glow.renderOrder = 40;
    var core = new T.Mesh(coreGeo, coreMat);
    core.scale.setScalar(radius); core.position.y = 0.015; core.renderOrder = 41;
    var rays = new T.Mesh(rayGeo, rayMat);
    rays.scale.setScalar(radius); rays.position.y = 0.045; rays.renderOrder = 42;
    var sparks = new T.Points(sparkGeo, sparkMat);
    sparks.scale.setScalar(radius); sparks.position.y = 0.05; sparks.renderOrder = 43;
    var flash = new T.Mesh(haloGeo, flashMat);
    flash.scale.setScalar(radius * 0.9); flash.position.y = 0.06; flash.renderOrder = 44;
    var counter = new T.Mesh(coreGeo, counterMat);
    counter.scale.setScalar(radius * 0.62); counter.position.y = 0.09; counter.renderOrder = 42;
    var motes = new T.Points(sparkGeo, moteMat);
    motes.scale.setScalar(radius * 0.8); motes.position.y = 0.12; motes.renderOrder = 43;
    var orbit = new T.Mesh(orbitGeo, orbitMat);
    orbit.scale.setScalar(radius); orbit.position.y = 0.16; orbit.renderOrder = 42;
    var shock = new T.Mesh(shockGeo, shockMat);
    shock.scale.setScalar(radius * 0.55); shock.position.y = 0.07; shock.renderOrder = 44;
    var bloom = new T.Points(sparkGeo, bloomMat);
    bloom.scale.setScalar(radius * 0.9); bloom.position.y = 0.2; bloom.renderOrder = 45;

    group.add(halo); group.add(glow); group.add(core); group.add(counter); group.add(orbit); group.add(rays); group.add(sparks); group.add(motes); group.add(shock); group.add(bloom); group.add(flash);
    group.traverse(function (o) { if (o.isMesh || o.isPoints) o.frustumCulled = false; });
    return {
      group: group, spec: spec, core: core, glow: glow, halo: halo, rays: rays, sparks: sparks, flash: flash, counter: counter, motes: motes, orbit: orbit, shock: shock, bloom: bloom,
      mats: [coreMat, glowMat, haloMat, rayMat, sparkMat, flashMat, counterMat, moteMat, orbitMat, shockMat, bloomMat],
      geometries: [coreGeo, glowGeo, haloGeo, rayGeo, sparkGeo, orbitGeo, shockGeo]
    };
  }

  function createSpellBar(doc, opts) {
    opts = opts || {};
    if (!doc || !doc.createElement) return null;
    var selected = elementFor(opts.selected || 'blade');
    var el = doc.createElement('div');
    el.className = 'shd-window shd-spellbar';
    el.setAttribute('data-shd-spellbar', '1');
    el.setAttribute('role', 'toolbar');
    el.setAttribute('aria-label', 'Spell elements');
    el.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:62;display:flex;flex-direction:column;align-items:center;gap:6px;padding:8px;border-radius:18px;background:linear-gradient(150deg,rgba(0,229,160,.10),rgba(255,255,255,.035) 42%,rgba(4,10,16,.92));border:3px solid rgba(0,229,160,.78);box-shadow:0 0 0 1px rgba(0,229,160,.22),0 0 30px rgba(0,229,160,.20),0 24px 60px rgba(0,0,0,.52),inset 0 1px 0 rgba(255,212,94,.28);pointer-events:auto;max-width:96vw;box-sizing:border-box';
    var readout = doc.createElement('div');
    readout.setAttribute('aria-live', 'polite');
    readout.style.cssText = 'font:700 11px/1.2 sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#eafff6;text-align:center;white-space:nowrap';
    var row = doc.createElement('div');
    row.style.cssText = 'display:flex;gap:5px;max-width:100%;overflow-x:auto;padding:1px';
    var buttons = {};
    spellBarSpec(selected).forEach(function (s) {
      var b = doc.createElement('button');
      b.type = 'button'; b.title = s.label + ' (' + s.keyLabel + ')'; b.setAttribute('aria-label', s.label + ' spell, key ' + s.keyLabel);
      b.innerHTML = '<span aria-hidden="true" style="display:block;font:700 17px/1 sans-serif">' + s.mark + '</span><span aria-hidden="true" style="display:block;font:700 8px/1.1 sans-serif;letter-spacing:.04em;text-transform:uppercase">' + s.label + '</span>';
      b.style.cssText = 'width:44px;min-width:44px;height:52px;border-radius:13px;border:1px solid ' + s.glow + ';background:rgba(8,18,24,.85);color:' + s.glow + ';cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:4px 2px';
      b.addEventListener('click', function () { setSelected(s.key); if (opts.onSelect) opts.onSelect(s.key); });
      buttons[s.key] = b; row.appendChild(b);
    });
    el.appendChild(readout); el.appendChild(row);
    function setSelected(key) {
      selected = elementFor(key);
      spellBarSpec(selected).forEach(function (s) {
        var b = buttons[s.key]; if (!b) return;
        b.style.boxShadow = s.selected ? '0 0 0 2px #ffd45e,0 0 16px ' + s.glow : 'none';
        b.style.background = s.selected ? 'rgba(38,34,10,.95)' : 'rgba(8,18,24,.85)';
        b.setAttribute('aria-pressed', s.selected ? 'true' : 'false');
        if (s.selected) readout.textContent = s.label + ' · ' + s.pattern + ' · key ' + s.keyLabel;
      });
      return selected;
    }
    function onKey(e) {
      var t = e && e.target;
      if (t && (t.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(t.tagName || ''))) return;
      var i = spellKeyIndex(e && e.key);
      if (i < 0) return;
      setSelected(SPELL_BAR[i].key);
      if (opts.onSelect) opts.onSelect(SPELL_BAR[i].key);
    }
    if (doc.addEventListener) doc.addEventListener('keydown', onKey);
    setSelected(selected);
    (doc.body || doc.documentElement).appendChild(el);
    return { el: el, readout: readout, setSelected: setSelected, getSelected: function () { return selected; }, dispose: function () { if (doc.removeEventListener) doc.removeEventListener('keydown', onKey); if (el.parentNode) el.parentNode.removeChild(el); } };
  }

  function create(opts) {
    opts = opts || {};
    var T = opts.THREE, scene = opts.scene;
    if (!T || !scene) throw new Error('WorldAttackFx.create: THREE and scene required');
    var effects = [], spawned = 0;
    var spellBar = null;
    if (opts.spellBar) {
      try { spellBar = createSpellBar(opts.doc || (typeof document !== 'undefined' ? document : null), { selected: opts.spellElement || 'blade', onSelect: opts.onSpellSelect }); } catch (_) { spellBar = null; }
    }
    // Visual-detail layer (world-visual-detail.js): layered splat bursts +
    // sacred line work + slice-stacked trim, spawned on the strike frame.
    // Optional and guarded — absent modules leave attack FX unchanged.
    var detail = null;
    if (root.WorldVisualDetail && root.WorldSplats && root.WorldSplatFx) {
      try {
        detail = root.WorldVisualDetail.createVisualDetailLayer({
          THREE: T, scene: scene, tier: opts.tier || 'desktop',
          Splats: root.WorldSplats, SplatFx: root.WorldSplatFx, AttackFx: api
        });
      } catch (_) { detail = null; }
    }
    var _arcGeo = arcBandGeometry(T, 1, 0.55, 2.4, 32);
    var _streakGeo = streakGeometry(T);
    var _sparkTex = sparkTexture(T);
    if (_arcGeo.userData) _arcGeo.userData.shared = true;
    if (_streakGeo.userData) _streakGeo.userData.shared = true;

    function addEffect(kind, o) {
      var elKey = elementFor(o.element || o.agent);
      var el = ELEMENTS[elKey];
      var group = new T.Group();
      group.position.set(finiteOr(o.x, 0), finiteOr(o.y, 0), finiteOr(o.z, 0));
      group.rotation.y = finiteOr(o.yaw, 0);
      var scale = finiteOr(o.scale, 1); if (!(scale > 0)) scale = 1; scale = Math.min(scale, 10);
      var radius = finiteOr(o.radius, 2.2); if (!(radius > 0)) radius = 2.2; radius = Math.min(radius, 25) * scale; // huge finite size stays bounded, never Infinity geometry
      var pattern = sacredGeometry(T, el, elKey, radius, _sparkTex);
      pattern.group.position.y = 0.06;
      group.add(pattern.group);
      var slash = null, slashMat = null, streakMat = null, streakMeshes = [];
      var fxSpec = elementFxSpec(elKey, kind === 'block' || kind === 'parry' || kind === 'dodge' ? 'hit' : kind);
      var column = null, columnMat = null, columnGeo = null;
      if (fxSpec.column && T.CylinderGeometry) {
        columnGeo = new T.CylinderGeometry(radius * 0.24, radius * 0.38, radius * 1.5, 18, 1, true);
        columnMat = new T.MeshBasicMaterial({ color: el.glow, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
        column = new T.Mesh(columnGeo, columnMat);
        column.position.y = radius * 0.75; column.frustumCulled = false; column.renderOrder = 38;
        group.add(column);
      }
      if (kind === 'cleave') {
        slashMat = new T.MeshBasicMaterial({ color: el.color, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
        slash = new T.Mesh(_arcGeo, slashMat);
        slash.scale.setScalar(3.4 * scale);
        slash.position.y = 1.35 * scale;
        slash.rotation.x = -0.22;
        slash.frustumCulled = false; slash.renderOrder = 45;
        group.add(slash);
        streakMat = new T.MeshBasicMaterial({ color: el.glow, vertexColors: true, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
        for (var i = 0; i < 2; i++) {
          var streak = new T.Mesh(_streakGeo, streakMat);
          streak.scale.set(0.22 * scale, 1, 5.8 * scale);
          streak.position.set(0, 1.05 * scale, 0.1 * scale);
          if (i === 1) streak.rotation.z = Math.PI / 2;
          streak.frustumCulled = false; streak.renderOrder = 46;
          group.add(streak); streakMeshes.push(streak);
        }
      }
      var smash = null;
      if (kind === 'hammer-smash' && T.RingGeometry && T.BufferGeometry) {
        var smashGroup = new T.Group(); smashGroup.name = 'hammer_smash_waves'; group.add(smashGroup);
        var smashMats = [], smashGeos = [], smashRings = [];
        for (var sri = 0; sri < 3; sri++) {
          var ringGeo = new T.RingGeometry(0.9, 1, 48); ringGeo.rotateX(-Math.PI / 2); smashGeos.push(ringGeo);
          var ringMat = new T.MeshBasicMaterial({ color: sri % 2 ? el.glow : el.color, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false });
          smashMats.push(ringMat);
          var ringMesh = new T.Mesh(ringGeo, ringMat); ringMesh.position.y = 0.035 + sri * 0.008; ringMesh.frustumCulled = false; ringMesh.renderOrder = 42; smashGroup.add(ringMesh); smashRings.push(ringMesh);
        }
        var crackPos = [];
        for (var ci = 0; ci < 9; ci++) {
          var ca = ci * Math.PI * 2 / 9, cr0 = 0.16, cr1 = 0.52 + (ci % 3) * 0.07, cr2 = 0.92 + (ci % 2) * 0.1;
          var ca1 = ca + (ci % 2 ? 0.09 : -0.07), ca2 = ca1 + (ci % 3 ? -0.08 : 0.1);
          crackPos.push(Math.sin(ca) * cr0, 0.045, Math.cos(ca) * cr0, Math.sin(ca1) * cr1, 0.045, Math.cos(ca1) * cr1);
          crackPos.push(Math.sin(ca1) * cr1, 0.045, Math.cos(ca1) * cr1, Math.sin(ca2) * cr2, 0.045, Math.cos(ca2) * cr2);
        }
        var crackGeo = new T.BufferGeometry(); crackGeo.setAttribute('position', new T.Float32BufferAttribute(crackPos, 3)); smashGeos.push(crackGeo);
        var crackMat = new T.LineBasicMaterial({ color: el.color, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }); smashMats.push(crackMat);
        var cracks = new T.LineSegments(crackGeo, crackMat); cracks.frustumCulled = false; cracks.renderOrder = 43; smashGroup.add(cracks);
        var dustPos = [];
        for (var di = 0; di < 42; di++) {
          var da = di * 2.399963, dr = 0.18 + ((di * 37) % 100) / 100 * 0.95;
          dustPos.push(Math.sin(da) * dr, 0.02 + ((di * 53) % 100) / 100 * 0.16, Math.cos(da) * dr);
        }
        var dustGeo = new T.BufferGeometry(); dustGeo.setAttribute('position', new T.Float32BufferAttribute(dustPos, 3)); smashGeos.push(dustGeo);
        var dustMat = new T.PointsMaterial({ color: el.glow, size: 0.07, map: _sparkTex, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }); smashMats.push(dustMat);
        var dust = new T.Points(dustGeo, dustMat); dust.frustumCulled = false; dust.renderOrder = 44; smashGroup.add(dust);
        var flashGeo = new T.CircleGeometry(0.34, 24); flashGeo.rotateX(-Math.PI / 2); smashGeos.push(flashGeo);
        var flashMat = new T.MeshBasicMaterial({ color: el.glow, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, toneMapped: false }); smashMats.push(flashMat);
        var impactFlash = new T.Mesh(flashGeo, flashMat); impactFlash.position.y = 0.052; impactFlash.frustumCulled = false; impactFlash.renderOrder = 45; smashGroup.add(impactFlash);
        smash = { group: smashGroup, rings: smashRings, cracks: cracks, dust: dust, flash: impactFlash, mats: smashMats, geos: smashGeos, spec: hammerSmashSpec(elKey) };
      }
      scene.add(group);
      var fx = {
        kind: kind, group: group, circle: pattern, pattern: pattern, slash: slash, slashMat: slashMat,
        streakMat: streakMat, streakMeshes: streakMeshes, column: column, columnMat: columnMat, columnGeo: columnGeo, smash: smash,
        fxSpec: fxSpec, outcomeSpec: outcomeFxSpec(o.outcome || (kind === 'kill' ? 'kill' : kind === 'hit' ? 'hit' : ''), elKey), scale: scale, radius: radius, t: 0,
        windup: durOr(o.windup, 0.3), strike: durOr(o.strike, 0.16), recover: durOr(o.recover, 0.3),
        arcDir: o.arcDir === -1 ? -1 : 1,   // combat-moves: combo steps alternate the sweep direction (visual only)
        spin: 0, el: el, element: elKey
      };
      if (spellBar) spellBar.setSelected(elKey);
      effects.push(fx); spawned++;
      return fx;
    }

    function disposeEffect(fx) {
      scene.remove(fx.group);
      fx.pattern.geometries.forEach(function (g) { if (g && g.dispose) g.dispose(); });
      fx.pattern.mats.forEach(function (m) { if (m && m.dispose) m.dispose(); });
      if (fx.slashMat) fx.slashMat.dispose();
      if (fx.streakMat) fx.streakMat.dispose();
      if (fx.columnMat) fx.columnMat.dispose();
      if (fx.columnGeo) fx.columnGeo.dispose();
      if (fx.smash) { fx.smash.geos.forEach(function (g) { if (g && g.dispose) g.dispose(); }); fx.smash.mats.forEach(function (m) { if (m && m.dispose) m.dispose(); }); }
    }

    function update(dt) {
      dt = +dt; dt = isFinite(dt) && dt > 0 ? dt : 0; // bad clock reads as the frozen frame; spin/t never NaN
      for (var i = effects.length - 1; i >= 0; i--) {
        var fx = effects[i];
        fx.t += dt;
        var p = fxPhase(fx.windup, fx.strike, fx.recover, fx.t);
        if (detail && !fx._detailSpawned && p.phase === 'strike') {
          fx._detailSpawned = true;
          var fwd = fx.kind === 'cleave' ? 1.4 * fx.scale : 0;
          var yaw = fx.group.rotation.y;
          detail.spawnHit([
            fx.group.position.x + Math.sin(yaw) * fwd,
            fx.group.position.y + 1.2 * fx.scale,
            fx.group.position.z + Math.cos(yaw) * fwd
          ], fx.element, { scale: fx.scale * 2.2 });
        }
        fx.spin += dt * (p.phase === 'windup' ? 1.15 : fx.outcomeSpec.spin);
        fx.pattern.group.rotation.y = fx.spin;
        fx.pattern.glow.rotation.y = 0;
        fx.pattern.rays.rotation.y = fx.spin * 0.7;
        fx.pattern.sparks.rotation.y = fx.spin * 1.4;
        var pop = p.phase === 'strike' ? 1 + 0.08 * (1 - p.phaseT01) : 1;
        fx.pattern.group.scale.setScalar(pop);
        fx.pattern.rays.scale.setScalar(fx.radius * (0.72 + p.slash * 0.5));
        fx.pattern.sparks.scale.setScalar(fx.radius * (0.78 + p.slash * 0.42));
        fx.pattern.flash.scale.setScalar(fx.radius * (0.82 + p.slash * 0.28));
        fx.pattern.mats[0].opacity = p.telegraph * 0.92;
        fx.pattern.mats[1].opacity = p.telegraph * 0.3 + p.flash * 0.16;
        fx.pattern.mats[2].opacity = p.telegraph * 0.1 + p.flash * 0.2;
        fx.pattern.mats[3].opacity = p.flash * 0.55;
        fx.pattern.mats[4].opacity = Math.min(1, p.telegraph * 0.22 + p.flash * 0.85);
        fx.pattern.mats[5].opacity = p.flash * 0.22;
        if (fx.pattern.counter) { fx.pattern.counter.rotation.y = fx.spin * fx.outcomeSpec.counterSpin; fx.pattern.counter.scale.setScalar(fx.radius * (0.58 + p.slash * 0.12 + fx.outcomeSpec.hold * 0.18)); }
        if (fx.pattern.motes) { fx.pattern.motes.rotation.y = -fx.spin * 1.1; fx.pattern.motes.position.y = 0.12 + p.flash * 0.35 * fx.scale; }
        if (fx.pattern.mats[6]) fx.pattern.mats[6].opacity = p.telegraph * 0.5 + p.flash * 0.35;
        if (fx.pattern.mats[7]) fx.pattern.mats[7].opacity = Math.min(1, p.telegraph * 0.3 + p.flash * 0.9);
        if (fx.pattern.orbit) { fx.pattern.orbit.rotation.y = -fx.spin * 0.9; fx.pattern.orbit.scale.setScalar(fx.radius * (0.82 + p.slash * 0.18)); fx.pattern.orbit.position.y = 0.16 + p.flash * 0.2 * fx.scale; }
        if (fx.pattern.shock) { fx.pattern.shock.rotation.y = fx.spin * 0.35; fx.pattern.shock.scale.setScalar(fx.radius * (fx.outcomeSpec.ringFrom + p.slash * (fx.outcomeSpec.ringTo - fx.outcomeSpec.ringFrom))); }
        if (fx.pattern.bloom) { fx.pattern.bloom.rotation.y = fx.spin * 1.8; fx.pattern.bloom.scale.setScalar(fx.radius * (0.9 + p.slash * 0.3)); fx.pattern.bloom.position.y = 0.2 + p.flash * 0.45 * fx.scale; }
        if (fx.pattern.mats[8]) fx.pattern.mats[8].opacity = p.telegraph * 0.45 + p.flash * 0.4;
        if (fx.pattern.mats[9]) {
          // Late-windup contact cue: the boundary ring converges as the strike frame nears,
          // so the moment of contact reads at fight distance. Visual only — phase math untouched.
          var cue = p.phase === 'windup' && p.telegraph > 0.7 ? (p.telegraph - 0.7) / 0.3 : 0;
          if (cue > 0 && fx.pattern.shock) fx.pattern.shock.scale.setScalar(fx.radius * (1.3 - cue * 0.3));
          fx.pattern.mats[9].opacity = Math.max(fx.fxSpec.shockRing ? p.flash * fx.outcomeSpec.flashK : 0, cue * 0.4);
        }
        if (fx.pattern.mats[10]) fx.pattern.mats[10].opacity = Math.min(1, p.telegraph * 0.25 + p.flash * 0.95);
        if (fx.columnMat) { fx.columnMat.opacity = p.telegraph * 0.05 + p.flash * 0.11; fx.column.scale.set(1 + p.slash * 0.25, 0.7 + p.flash * 0.5, 1 + p.slash * 0.25); }
        if (fx.slash) {
          fx.slash.rotation.y = fx.arcDir * (-1.2 + p.slash * 2.4);
          fx.slashMat.opacity = p.flash * 0.95;
          fx.streakMat.opacity = p.flash * 0.85;
          fx.streakMeshes.forEach(function (streak) { streak.scale.z = (0.35 + p.slash * 0.65) * 5.8 * fx.scale; });
        }
        if (fx.smash) {
          var impact = p.phase === 'windup' ? 0 : Math.min(1, p.slash + (p.phase === 'recover' ? p.phaseT01 * 0.35 : 0));
          fx.smash.rings.forEach(function (ring, ri) {
            var wave = Math.max(0, Math.min(1, impact * 1.15 - ri * 0.22));
            ring.scale.setScalar(fx.radius * (0.16 + wave * 1.2));
            ring.material.opacity = wave > 0 ? (0.28 + 0.72 * (1 - wave)) * p.flash * 0.92 : 0;
            ring.rotation.y = fx.spin * 0.08 + ri * 0.22;
          });
          fx.smash.cracks.scale.setScalar(fx.radius * (0.3 + impact * 0.9));
          fx.smash.cracks.material.opacity = p.flash * 0.78;
          var dustR = fx.radius * (0.45 + impact * 0.85);
          fx.smash.dust.scale.set(dustR, dustR * 0.35, dustR);
          fx.smash.dust.position.y = impact * 0.1 * fx.scale;
          fx.smash.dust.rotation.y = -fx.spin * 0.3;
          fx.smash.dust.material.opacity = p.flash * 0.58;
          fx.smash.flash.scale.setScalar(fx.radius * (0.45 + impact * 0.9));
          fx.smash.flash.material.opacity = p.flash * 0.72;
        }
        if (p.done) {
          disposeEffect(fx);
          effects.splice(i, 1);
        }
      }
      if (detail) detail.update(dt, opts.camera || null, opts.getSize ? opts.getSize() : null);
    }

    return {
      spawnCleave: function (o) { return addEffect('cleave', o || {}); },
      spawnHammerSmash: function (o) { o = o || {}; if (o.windup == null) o.windup = 0.05; if (o.strike == null) o.strike = 0.18; if (o.recover == null) o.recover = 0.55; if (o.radius == null) o.radius = 2.8; if (!o.agent && !o.element) o.agent = 'pikadon'; return addEffect('hammer-smash', o); },
      spawnCastCircle: function (o) { o = o || {}; if (o.windup == null) o.windup = o.dur || 0.5; if (o.strike == null) o.strike = 0.12; if (o.recover == null) o.recover = 0.25; return addEffect('cast', o); },
      spawnHit: function (o) { o = o || {}; if (o.windup == null) o.windup = 0.05; if (o.strike == null) o.strike = 0.12; if (o.recover == null) o.recover = 0.3; if (o.radius == null) o.radius = 1.4; return addEffect('hit', o); },
      spawnKill: function (o) { o = o || {}; if (o.windup == null) o.windup = 0.08; if (o.strike == null) o.strike = 0.18; if (o.recover == null) o.recover = 0.55; if (o.radius == null) o.radius = 2.6; return addEffect('kill', o); },
      // Outcome feedback at the point of contact. The host passes the outcome combat
      // already decided (hit/block/parry/dodge/kill); this only chooses the visual language.
      spawnOutcome: function (o) {
        o = o || {}; var key = OUTCOMES[o.outcome] ? o.outcome : 'hit';
        if (key === 'kill') return this.spawnKill(o);
        if (key === 'hit') return this.spawnHit(o);
        if (o.windup == null) o.windup = 0.03;
        if (o.strike == null) o.strike = key === 'parry' ? 0.1 : 0.14;
        if (o.recover == null) o.recover = key === 'block' ? 0.4 : 0.28;
        if (o.radius == null) o.radius = key === 'block' ? 1.7 : 1.5;
        return addEffect(key, o);
      },
      setSpellElement: function (key) { return spellBar ? spellBar.setSelected(key) : elementFor(key); },
      spellElement: function () { return spellBar ? spellBar.getSelected() : 'blade'; },
      spellBar: spellBar,
      update: update,
      stats: function () { return { spawned: spawned, active: effects.length, detail: detail ? detail.stats() : null, spellElement: spellBar ? spellBar.getSelected() : null }; },
      detail: detail
    };
  }

  var api = {
    create: create, ELEMENTS: ELEMENTS, AGENT_ELEMENT: AGENT_ELEMENT, elementFor: elementFor,
    patternForElement: patternForElement, sacredPatternSpec: sacredPatternSpec,
    fxPhase: fxPhase, castPose: castPose, hitStopFor: hitStopFor, hitStopScaleAt: hitStopScaleAt, arcBandGeometry: arcBandGeometry,
    SPELL_BAR: SPELL_BAR, spellBarSpec: spellBarSpec, spellKeyIndex: spellKeyIndex, elementFxSpec: elementFxSpec, createSpellBar: createSpellBar,
    OUTCOMES: OUTCOMES, outcomeFxSpec: outcomeFxSpec, hammerSmashSpec: hammerSmashSpec
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldAttackFx = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
