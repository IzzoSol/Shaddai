/*
 * world-sky-v4.js — SHADDAI Map v4 sky + day/night cycle (three.js r160+, no build step, classic <script>).
 *
 * ONE sky mesh (1 draw call): analytic Rayleigh/Mie-lite gradient, sun disc + glow, warm dusk band with the
 * SHADDAI obsidian / emerald / gold accents, hashed twinkling starfield (0 extra draws), moon disc with phase,
 * fbm cloud band (0 extra draws). The sky is drawn AFTER the opaque world at depth = far plane, so early-Z
 * rejects every covered pixel (the full-screen shader only runs where sky is actually visible).
 *
 * ONE DirectionalLight carries the sun by day and the moon by night (blue, ~15 %), with a single 2048² shadow
 * map whose ortho frustum follows the player (±60 m, texel-snapped → no shimmer). Hemisphere light, fog colour
 * + density, scene background and tone-mapping exposure all follow the sky, so the 10 km world fades into the
 * horizon colour exactly.
 *
 * BUILD:  window.buildWorldSkyV4({ THREE, scene, renderer, camera, sunLight?, hemiLight?, ambientLight?, fog?,
 *                                 water?, dayLengthMin: 24, startTime: 0.35, ...tunables })
 *   → api { update(dt, playerPos), setTime(0..1), getTime(), isNight(), setPaused(b), sunDir, lightDir, moonDir,
 *           nightFactor, phase, onPhase(cb) → unsubscribe, setWater(w), setQuality(name), setShadowMapSize(n),
 *           enableShadowsOn(obj, {cast, receive}), addNightRamp(obj, key, day, night), addEmissive(mat, {dayMul, nightMul}),
 *           mesh, uniforms, stats(), dispose() }
 * Time convention (same as world-water.js sunDirectionForTime): 0 midnight · 0.25 sunrise · 0.5 noon · 0.75 sunset.
 * URL: ?time=0.8 (start time) · ?daylen=6 (real minutes per game day) · ?cloudrim=1 (opt-in cloud
 *      silver-lining, default off = previous shader exactly; ?cloudrim=0.5 sets strength 0..1).
 * Node: require('./world-sky-v4.js') → the pure helpers (tests: tools/tests/sky.test.cjs). Docs: docs/SKY-DAYNIGHT.md
 */
(function (root) {
  'use strict';
  var TWO_PI = Math.PI * 2;

  // ───────────────────────────── pure helpers (no THREE; unit-tested) ──
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smoothstep(e0, e1, x) { var t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); }
  function frac(x) { return x - Math.floor(x); }
  function s2l(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function hexToLinear(hex) { return [s2l(((hex >> 16) & 255) / 255), s2l(((hex >> 8) & 255) / 255), s2l((hex & 255) / 255)]; }

  // Identical to world-water.js sunDirectionForTime so the water's sky/sun colours agree with this sky.
  function sunDirection(t, out) {
    var el = Math.sin((t - 0.25) * TWO_PI), az = t * TWO_PI + 0.6, ea = el * 1.2;   // noon ≈ 69° high
    var c = Math.cos(ea);
    out = out || [0, 0, 0]; out[0] = Math.cos(az) * c; out[1] = Math.sin(ea); out[2] = Math.sin(az) * c;
    return out;
  }
  function sunElevation(t) { return Math.sin(Math.sin((((t % 1) + 1) % 1 - 0.25) * TWO_PI) * 1.2); }   // sine of the sun's altitude
  function nightFactor(e) { return 1 - smoothstep(-0.16, 0.04, e); }    // 1 = full night · 0 = day (e = sunElevation)
  function dayFactor(e) { return smoothstep(-0.04, 0.25, e); }
  function nightRamp(nf, dayValue, nightValue) { return dayValue + (nightValue - dayValue) * clamp(nf, 0, 1); }
  // A global theme tints the cycle; it must not replace daylight. At full day the sky rig carries
  // 88% of the result (the theme remains a visible tint), while at night the theme value is exact.
  function themeDayBlend(day, themeValue, skyValue) { return lerp(themeValue, skyValue, clamp(day, 0, 1) * 0.88); }
  function themeDayColor(day, themeColor, skyColor) {
    return [themeDayBlend(day, themeColor[0], skyColor[0]), themeDayBlend(day, themeColor[1], skyColor[1]), themeDayBlend(day, themeColor[2], skyColor[2])];
  }
  function phaseFor(t) {
    t = ((t % 1) + 1) % 1;
    var e = sunElevation(t);
    if (e > 0.12) return 'day';
    if (e < -0.12) return 'night';
    return t < 0.5 ? 'dawn' : 'dusk';
  }
  // LIGHTING DEPTH 2026-11-30: one cycle-clock snapshot every system can read (presentation only —
  // NPCs/enemies may key behaviour off phase later; nothing here moves balance numbers).
  // golden: 1 at the warm horizon band (sun just up / just setting), 0 at noon and deep night.
  function clockState(t) {
    t = ((t % 1) + 1) % 1;
    var e = sunElevation(t);
    return {
      t: t, hour: t * 24, phase: phaseFor(t), sunElev: e,
      night: nightFactor(e), day: dayFactor(e), isNight: nightFactor(e) >= 0.5,
      golden: smoothstep(-0.06, 0.02, e) * (1 - smoothstep(0.08, 0.3, e))
    };
  }
  // Shared fire/lantern flicker curve: bounded, seed-stable, depth 0..1 (0 = steady). One curve so
  // campfires, lanterns and interior fire pools breathe alike instead of each inventing a wobble.
  function flicker(t, seed, depth) {
    var d = depth == null ? 0.12 : clamp(depth, 0, 1), s = seed || 0;
    return 1 + d * (0.7 * Math.sin(t * 17 + s) * Math.sin(t * 7.3 + s * 2) + 0.3 * Math.sin(t * 31 + s));
  }
  // Aurora rig lift (finish loop 2, raised loop 3): how strongly the aurora level raises each
  // existing rig light at night. Bounded multipliers on the SAME three lights
  // (directional/hemi/ambient) — no new light is ever added, so the night floor rises without
  // an unbounded light count. Loop 3 raised the bounds after the loop-2 ground-level frame
  // still read as silhouette in context: flat ground is carried by hemi+moon, path edges and
  // slopes by the ground bounce below, so both terms rose together. The aurora stays the main
  // night light (its level drives every multiplier; al = 0 by day → day is untouched).
  function auroraRigLift(al) {
    al = clamp(al || 0, 0, 1);
    return { hemi: 1 + 1.25 * al, ambient: 1 + 0.8 * al, dir: 0.85 + 0.95 * al };
  }
  // Aurora ground bounce (finish loop 2, raised loop 3): the hemisphere GROUND colour catches
  // the aurora the way real ground bounce would — terrain slopes and path edges facing away
  // from the sky stop reading as black silhouette, while up-facing ground keeps the hemi sky
  // colour. Target is the aurora mid dimmed by the theme glow (bounce stays dimmer than the
  // sky it came from). Loop 3: k 0.35+0.45al → 0.55+0.4al and target mid·0.55+glow·0.45 →
  // mid·0.7+glow·0.4, so slope/edge irradiance rises ~80% at emerald midnight while the
  // bounce colour stays below the aurora mid luminance.
  // k = 0 by day (night 0) → the palette ground colour is returned exactly, day is untouched.
  function groundBounce(gnd, mid, glow, al, night, out) {
    out = out || [0, 0, 0];
    var k = clamp(night || 0, 0, 1) * (0.55 + 0.4 * clamp(al || 0, 0, 1));
    for (var i = 0; i < 3; i++) out[i] = lerp(gnd[i], mid[i] * 0.7 + glow[i] * 0.4, k);
    return out;
  }
  // Theme-locked night readability (finish loop 3): the same luminance estimate as readability()
  // but for a WAVE2 theme palette (world-themes.js skyPalette() shape: hex colours + intensities).
  // Theme nights are theme-exact by contract (no aurora lift on top), so the floor has to live
  // in the authored palette itself — this helper is the testable floor every shipped theme's
  // palette must clear (hemi + ambient by colour luminance, sun at half weight, ground bounce
  // slope term at 0.35). Pure; returns 0 for a missing palette.
  function themeNightReadability(pal) {
    if (!pal || !pal.hemi || !pal.sun || !pal.ambient) return 0;
    function lum(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
    var hemiI = pal.hemi.intensity || 0;
    return lum(hexToLinear(pal.hemi.color || 0)) * hemiI
      + lum(hexToLinear(pal.ambient.color || 0)) * (pal.ambient.intensity || 0)
      + lum(hexToLinear(pal.sun.color || 0)) * (pal.sun.intensity || 0) * 0.5
      + lum(hexToLinear(pal.hemi.groundColor || 0)) * hemiI * 0.35;
  }
  // Night readability estimate: combined linear luminance of hemisphere + ambient + directional
  // + ground bounce at time t under tunables T. Used to prove the night floor never collapses
  // to black. With a night theme, the aurora is the MAIN night light: its colours drive
  // hemi/ambient/moon and its level lifts night intensity via auroraRigLift (fire/lanterns
  // stay warm accents on top). The ground-bounce term (0.35 weight = a slope-facing read)
  // is what finish loop 2 raised: slopes/edges, not just up-facing ground, stay readable.
  function readability(t, T, theme) {
    var ls = lightState(t, T), pal = samplePalette(ls.e);
    function lum(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
    var hemiC = pal.hSky, hemiI = ls.hemi, dirC = ls.color, dirI = ls.intensity, ambI = ls.ambient, gndC = pal.hGnd;
    if (theme) {
      var al = auroraLevel(ls.night, theme.auroraStrength), mid = hexToLinear(theme.aurora[1]), low = hexToLinear(theme.aurora[0]), glow = hexToLinear(theme.glow), k = ls.night * theme.tint, lift = auroraRigLift(al);
      hemiC = [lerp(pal.hSky[0], mid[0], k), lerp(pal.hSky[1], mid[1], k), lerp(pal.hSky[2], mid[2], k)];
      hemiI = ls.hemi * lift.hemi; ambI = ls.ambient * lift.ambient;
      gndC = groundBounce(pal.hGnd, mid, glow, al, ls.night);
      if (ls.moon) { dirC = [lerp(ls.color[0], low[0], 0.65 * al), lerp(ls.color[1], low[1], 0.65 * al), lerp(ls.color[2], low[2], 0.65 * al)]; dirI = ls.intensity * lift.dir; }
    }
    return lum(hemiC) * hemiI + 0.35 * ambI + lum(dirC) * dirI * 0.5 + lum(gndC) * hemiI * 0.35;
  }
  // PLANET NIGHT THEMES 2026-11-30 (Israel: "different planets at night… aurora borealis looking
  // lights"): each realm carries its own night glow family. glow = horizon/aurora base colour,
  // aurora = [low, mid, high] curtain colours (sRGB hex), tint = how strongly the theme colours
  // the hemisphere light at full night, auroraStrength = curtain visibility at full night.
  // SKY PATTERNS (finish loop 4): colour alone left three realm groups reading identical at
  // night (grid/forest/darkforest, desert/volcano, suburb/meadow shared one family each), and
  // every curtain/starfield had the same shape. Each theme now also carries a pattern —
  // rays = curtain ray frequency, sway = curtain sway amount, falloff = curtain vertical
  // falloff exponent, stars = starfield density multiplier, band = galactic-band strength —
  // blended through the same theme ease as the colours, so a realm crossing cross-fades the
  // pattern instead of popping it. Split families (canopy/deepwood/ember/bloom) keep the
  // emerald home glow for the inner city exactly as before.
  // PLANET EMPHASIS (finish loop 5): the three night-sky planets (ringed gas giant, violet-teal
  // ice world, ember world — world-nightsky-extras.js) stay at their global positions, but each
  // realm family now emphasises the planet that matches its sky: multipliers in [0.55, 1] so no
  // planet ever vanishes from any night sky. Emerald is 1/1/1 — the home sky is unchanged.
  // Emphasis rides the same theme ease as the pattern, so realm crossings cross-fade it.
  var NIGHT_THEMES = {
    emerald: { glow: 0x0b3d2a, aurora: [0x2affa8, 0x12d98a, 0x0a7a5c], tint: 0.55, auroraStrength: 0.9, pattern: { rays: 140, sway: 1.0, falloff: 1.6, stars: 1.0, band: 1.0 }, planets: { gas: 1, ice: 1, ember: 1 } },
    canopy: { glow: 0x0a2e1e, aurora: [0x4dff9e, 0x0fae6e, 0x075c3a], tint: 0.55, auroraStrength: 0.8, pattern: { rays: 190, sway: 0.7, falloff: 1.9, stars: 0.8, band: 0.7 }, planets: { gas: 1, ice: 0.7, ember: 0.6 } },
    deepwood: { glow: 0x140f2e, aurora: [0x7a6aff, 0x2a8a6e, 0x123a2e], tint: 0.5, auroraStrength: 0.55, pattern: { rays: 90, sway: 0.5, falloff: 2.3, stars: 1.5, band: 1.4 }, planets: { gas: 0.65, ice: 1, ember: 0.55 } },
    violet: { glow: 0x2a1445, aurora: [0xc09aff, 0x8a5cff, 0x4a2a9a], tint: 0.55, auroraStrength: 0.85, pattern: { rays: 110, sway: 1.3, falloff: 1.4, stars: 1.3, band: 1.6 }, planets: { gas: 0.7, ice: 1, ember: 0.6 } },
    amber: { glow: 0x40240a, aurora: [0xffd88a, 0xffa63c, 0xc96a1a], tint: 0.5, auroraStrength: 0.7, pattern: { rays: 80, sway: 1.2, falloff: 1.3, stars: 1.1, band: 0.8 }, planets: { gas: 0.85, ice: 0.6, ember: 1 } },
    ember: { glow: 0x3d1408, aurora: [0xffb066, 0xff6a2a, 0x9a2a10], tint: 0.55, auroraStrength: 0.75, pattern: { rays: 170, sway: 0.8, falloff: 1.8, stars: 0.7, band: 0.5 }, planets: { gas: 0.6, ice: 0.55, ember: 1 } },
    teal: { glow: 0x07303d, aurora: [0x7ae8ff, 0x2ab8d9, 0x0f6a8a], tint: 0.55, auroraStrength: 0.9, pattern: { rays: 160, sway: 1.1, falloff: 1.5, stars: 1.0, band: 1.1 }, planets: { gas: 0.8, ice: 1, ember: 0.6 } },
    rose: { glow: 0x3d1226, aurora: [0xff9ac8, 0xe85c9a, 0x8a2a5c], tint: 0.5, auroraStrength: 0.75, pattern: { rays: 120, sway: 1.0, falloff: 1.6, stars: 0.9, band: 0.9 }, planets: { gas: 1, ice: 0.75, ember: 0.7 } },
    bloom: { glow: 0x2e1a2e, aurora: [0xffc8a8, 0xe88ab0, 0x5c8a4a], tint: 0.5, auroraStrength: 0.7, pattern: { rays: 100, sway: 1.4, falloff: 1.2, stars: 1.2, band: 1.0 }, planets: { gas: 1, ice: 0.8, ember: 0.75 } },
    frost: { glow: 0x14283d, aurora: [0xcfe8ff, 0x8ac8ff, 0x3a7ab8], tint: 0.5, auroraStrength: 0.95, pattern: { rays: 200, sway: 0.9, falloff: 1.7, stars: 1.2, band: 1.2 }, planets: { gas: 0.75, ice: 1, ember: 0.55 } }
  };
  // realm/area name → night theme (unknown areas fall back to emerald, the SHADDAI home glow).
  // Finish loop 4: every biome biomeAt() can return maps to its OWN family — forest (canopy),
  // darkforest (deepwood), volcano (ember) and meadow (bloom) no longer share the grid/desert/
  // suburb sky verbatim.
  var REALM_NIGHT_THEMES = {
    forest: 'canopy', swamp: 'canopy', city: 'emerald', home: 'emerald',
    grid: 'emerald', darkforest: 'deepwood',
    reef: 'teal', water: 'teal', ocean: 'teal',
    snow: 'frost', ice: 'frost', mountain: 'frost', arctic: 'frost',
    desert: 'amber', sand: 'amber', volcano: 'ember', lava: 'ember',
    void: 'violet', storm: 'violet', suburb: 'rose', meadow: 'bloom'
  };
  function nightThemeFor(realm) {
    var key = REALM_NIGHT_THEMES[String(realm || '').toLowerCase()] || 'emerald';
    return { key: key, theme: NIGHT_THEMES[key] };
  }
  // Aurora curtain visibility: fades in as night deepens, strongest in deep night, gone by dawn.
  function auroraLevel(night, strength) {
    return smoothstep(0.35, 0.85, clamp(night, 0, 1)) * clamp(strength == null ? 0.85 : strength, 0, 1);
  }
  // Cloud silver-lining (opt-in): forward-scatter rim peaking at cloud borders.
  // cov 0 or 1 (clear / solid overcast) -> 0; cov 0.5 (the edge) -> 1. Pure mirror of the FRAG term.
  function cloudEdge(cov) { var c = clamp(isFinite(cov) ? cov : 0, 0, 1); return c * (1 - c) * 4; }
  // Lamp/window ramp factor (2026-11-30 finish loop): exterior lamps and window emissive start
  // warming during the golden band and reach full just after sunset, instead of waiting for the
  // deep-night factor — the same golden-aware curve the interior cycle uses, so inside and
  // outside light up together at dusk (and fade together at dawn). e = sunElevation.
  function lampFactor(e) { return 1 - smoothstep(-0.05, 0.18, e); }
  // Smooth per-realm theme transition: one eased step of a blended theme state toward its target.
  // cur/tgt: { aurora: [[r,g,b] x3] (linear), glow: [r,g,b], tint, strength, dayZen: [r,g,b],
  // dayHor: [r,g,b], dayTintK, cloud }. k is clamped 0..1; k=1 lands exactly on the target.
  function blendThemeStep(cur, tgt, k) {
    k = clamp(k, 0, 1);
    function c3(a, b) { a[0] = lerp(a[0], b[0], k); a[1] = lerp(a[1], b[1], k); a[2] = lerp(a[2], b[2], k); }
    for (var i = 0; i < 3; i++) c3(cur.aurora[i], tgt.aurora[i]);
    c3(cur.glow, tgt.glow); c3(cur.dayZen, tgt.dayZen); c3(cur.dayHor, tgt.dayHor);
    cur.tint = lerp(cur.tint, tgt.tint, k); cur.strength = lerp(cur.strength, tgt.strength, k);
    cur.dayTintK = lerp(cur.dayTintK, tgt.dayTintK, k); cur.cloud = lerp(cur.cloud, tgt.cloud, k);
    // Sky pattern rides the same ease (loop 4): curtain shape and starfield density cross-fade
    // with the colours, so no pattern value ever jumps at a realm boundary.
    if (cur.pattern && tgt.pattern) {
      cur.pattern.rays = lerp(cur.pattern.rays, tgt.pattern.rays, k);
      cur.pattern.sway = lerp(cur.pattern.sway, tgt.pattern.sway, k);
      cur.pattern.falloff = lerp(cur.pattern.falloff, tgt.pattern.falloff, k);
      cur.pattern.stars = lerp(cur.pattern.stars, tgt.pattern.stars, k);
      cur.pattern.band = lerp(cur.pattern.band, tgt.pattern.band, k);
    }
    // Planet emphasis rides the same ease (loop 5): emphasis cross-fades at realm boundaries.
    if (cur.planets && tgt.planets) {
      cur.planets.gas = lerp(cur.planets.gas, tgt.planets.gas, k);
      cur.planets.ice = lerp(cur.planets.ice, tgt.planets.ice, k);
      cur.planets.ember = lerp(cur.planets.ember, tgt.planets.ember, k);
    }
    return cur;
  }
  var DEFAULT_PATTERN = { rays: 140, sway: 1.0, falloff: 1.6, stars: 1.0, band: 1.0 };
  var DEFAULT_PLANETS = { gas: 1, ice: 1, ember: 1 };
  function themeStateOf(theme, dayPattern) {
    var p = theme.pattern || DEFAULT_PATTERN;
    var pl = theme.planets || DEFAULT_PLANETS;
    return {
      aurora: theme.aurora.map(hexToLinear), glow: hexToLinear(theme.glow),
      tint: theme.tint, strength: theme.auroraStrength,
      dayZen: hexToLinear(dayPattern.zenTint), dayHor: hexToLinear(dayPattern.horTint),
      dayTintK: dayPattern.tintK, cloud: dayPattern.cloud,
      pattern: { rays: p.rays, sway: p.sway, falloff: p.falloff, stars: p.stars, band: p.band },
      planets: { gas: pl.gas, ice: pl.ice, ember: pl.ember }
    };
  }
  // DAY PATTERNS 2026-11-30 (Israel: "different days can feel like different planets"): each realm
  // rotates through day-sky patterns by day index — same realm, different-feeling days. A pattern
  // tints the day zenith/horizon and sets cloud cover; night stays with the realm's aurora theme.
  var DAY_PATTERNS = [
    { key: 'clear', zenTint: 0x1f5cbc, horTint: 0x80b0e4, tintK: 0.25, cloud: 0.12 },
    { key: 'gold-morning', zenTint: 0x3a5a9a, horTint: 0xe8c48a, tintK: 0.35, cloud: 0.3 },
    { key: 'cool-bright', zenTint: 0x2a7ad9, horTint: 0xbfe0f4, tintK: 0.3, cloud: 0.2 },
    { key: 'soft-haze', zenTint: 0x5a7ab0, horTint: 0xd8cdb4, tintK: 0.35, cloud: 0.45 },
    { key: 'deep-blue', zenTint: 0x143a8a, horTint: 0x6a9ad0, tintK: 0.3, cloud: 0.08 }
  ];
  function dayPatternFor(realm, dayIndex) {
    var seed = 0, s = String(realm || 'home');
    for (var i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) >>> 0;
    var idx = ((seed + (dayIndex || 0)) % DAY_PATTERNS.length + DAY_PATTERNS.length) % DAY_PATTERNS.length;
    return DAY_PATTERNS[idx];
  }

  // Sky palette keyed by sun elevation (sRGB hex authored, converted to linear once). Obsidian night,
  // an emerald sliver at deep twilight, gold/ember at the horizon, clean blue day.
  //   zen/hor: zenith / horizon (hor IS the fog colour) · glow: Mie colour around the sun · cLit/cDark: clouds
  //   hSky/hGnd: hemisphere light · warm: dusk band strength · em: emerald band · stars · fog: density multiplier
  var PALETTE_SRC = [
    { e: -1.00, zen: 0x010207, hor: 0x060b16, glow: 0x000000, cLit: 0x131b2a, cDark: 0x05070c, hSky: 0x0c1834, hGnd: 0x040509, warm: 0.00, em: 0.00, stars: 1.00, fog: 1.00 },
    { e: -0.30, zen: 0x02040b, hor: 0x08111e, glow: 0x000000, cLit: 0x151e2e, cDark: 0x05070d, hSky: 0x0e1b38, hGnd: 0x04060a, warm: 0.00, em: 0.05, stars: 1.00, fog: 1.00 },
    { e: -0.14, zen: 0x040a18, hor: 0x0c2230, glow: 0x0b2c2a, cLit: 0x1e2c3c, cDark: 0x070a12, hSky: 0x12233f, hGnd: 0x06070c, warm: 0.15, em: 0.60, stars: 0.85, fog: 1.05 },
    { e: -0.04, zen: 0x121840, hor: 0xa85a3a, glow: 0xe8c45c, cLit: 0xcc7858, cDark: 0x2a1c30, hSky: 0x3a3560, hGnd: 0x1a1210, warm: 0.90, em: 0.35, stars: 0.30, fog: 1.15 },
    { e: 0.04, zen: 0x22306a, hor: 0xe29a52, glow: 0xe8c45c, cLit: 0xf0b070, cDark: 0x5a4050, hSky: 0x6a7090, hGnd: 0x3a2a1c, warm: 1.00, em: 0.08, stars: 0.00, fog: 1.15 },
    { e: 0.14, zen: 0x2f5596, hor: 0xd8b48c, glow: 0xe8c45c, cLit: 0xfff0d6, cDark: 0x8a8090, hSky: 0x9ab4d8, hGnd: 0x4a3e2e, warm: 0.45, em: 0.00, stars: 0.00, fog: 1.05 },
    { e: 0.35, zen: 0x2a68c4, hor: 0x78a8dc, glow: 0xfff4e0, cLit: 0xffffff, cDark: 0xb0bccc, hSky: 0xbcd4f0, hGnd: 0x4a4638, warm: 0.05, em: 0.00, stars: 0.00, fog: 1.00 },
    { e: 1.00, zen: 0x1f5cbc, hor: 0x80b0e4, glow: 0xfff8ec, cLit: 0xffffff, cDark: 0xb8c4d4, hSky: 0xc4dcf4, hGnd: 0x4e4a3c, warm: 0.00, em: 0.00, stars: 0.00, fog: 1.00 }
  ];
  var COLOR_KEYS = ['zen', 'hor', 'glow', 'cLit', 'cDark', 'hSky', 'hGnd'], SCALAR_KEYS = ['warm', 'em', 'stars', 'fog'];
  var PALETTE = PALETTE_SRC.map(function (k) {
    var o = { e: k.e };
    COLOR_KEYS.forEach(function (c) { o[c] = hexToLinear(k[c]); });
    SCALAR_KEYS.forEach(function (s) { o[s] = k[s]; });
    return o;
  });
  // Continuous in e (smoothstep blend between neighbouring keys) → fog/sky never jump.
  function samplePalette(e, out) {
    out = out || {};
    if (!(e === e) || !isFinite(e)) e = 0.5;   // NaN sun elevation -> noon, never a NaN palette
    var P = PALETTE, i = 0;
    if (e <= P[0].e) i = 0; else if (e >= P[P.length - 1].e) i = P.length - 2;
    else while (i < P.length - 2 && e > P[i + 1].e) i++;
    var a = P[i], b = P[i + 1], w = smoothstep(a.e, b.e, e);
    for (var ci = 0; ci < COLOR_KEYS.length; ci++) {
      var k = COLOR_KEYS[ci], v = out[k] || (out[k] = [0, 0, 0]);
      v[0] = lerp(a[k][0], b[k][0], w); v[1] = lerp(a[k][1], b[k][1], w); v[2] = lerp(a[k][2], b[k][2], w);
    }
    for (var si = 0; si < SCALAR_KEYS.length; si++) out[SCALAR_KEYS[si]] = lerp(a[SCALAR_KEYS[si]], b[SCALAR_KEYS[si]], w);
    return out;
  }

  // Blackbody approximation (Tanner Helland), returned in LINEAR rgb 0..1.
  function kelvinToLinear(K, out) {
    var t = clamp(K, 1000, 40000) / 100, r, g, b;
    if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
    else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
    if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
    out = out || [0, 0, 0];
    out[0] = s2l(clamp(r, 0, 255) / 255); out[1] = s2l(clamp(g, 0, 255) / 255); out[2] = s2l(clamp(b, 0, 255) / 255);
    return out;
  }

  var GOLD_LIN = hexToLinear(0xe8c45c), MOON_LIN = hexToLinear(0x9db8ff);
  // The single directional light: sun while it is up (and just below — intensity → 0 at the switch), moon after.
  //   T = { sunMax, moonFrac, hemiDay, hemiNight, ambDay, ambNight, nightExposure, moonIllum(0..1) }
  function lightState(t, T, out) {
    out = out || { dir: [0, 0, 0], color: [1, 1, 1] };
    var d = sunDirection(t, out.sunDir || (out.sunDir = [0, 0, 0])), e = d[1];
    var nf = nightFactor(e), df = dayFactor(e);
    out.e = e; out.night = nf; out.day = df;
    if (e >= -0.02) {
      out.moon = false;
      out.dir[0] = d[0]; out.dir[1] = d[1]; out.dir[2] = d[2];
      out.intensity = T.sunMax * smoothstep(-0.02, 0.2, e);
      kelvinToLinear(lerp(1900, 5900, smoothstep(-0.02, 0.45, e)), out.color);
      var g = 0.35 * (1 - smoothstep(0.02, 0.25, e));   // gold accent at golden hour
      for (var i = 0; i < 3; i++) out.color[i] = lerp(out.color[i], GOLD_LIN[i], g);
    } else {
      out.moon = true;
      out.dir[0] = -d[0]; out.dir[1] = -d[1]; out.dir[2] = -d[2];
      var illum = T.moonIllum == null ? 1 : T.moonIllum;
      out.intensity = T.sunMax * T.moonFrac * (0.6 + 0.4 * illum) * smoothstep(0.02, 0.2, -e);
      out.color[0] = MOON_LIN[0]; out.color[1] = MOON_LIN[1]; out.color[2] = MOON_LIN[2];
    }
    out.hemi = lerp(T.hemiNight, T.hemiDay, df);
    out.ambient = lerp(T.ambNight, T.ambDay, df);
    out.exposureMul = lerp(1, T.nightExposure, nf);
    return out;
  }

  // Snap a world point onto the shadow map's texel grid (light-space X/Y, keep depth). The basis matches
  // Object3D.lookAt with up = +Y, i.e. the shadow camera's own axes. dir = unit vector towards the light.
  function snapShadowCenter(c, dir, texel, out) {
    out = out || [0, 0, 0];
    var zx = dir[0], zy = dir[1], zz = dir[2];
    var xx = zz, xy = 0, xz = -zx, xl = Math.hypot(xx, xz);             // x = normalize(cross(+Y, z))
    if (xl < 1e-6) { xx = 1; xz = 0; xl = 1; }
    xx /= xl; xz /= xl;
    var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;   // y = cross(z, x)
    var a = c[0] * xx + c[1] * xy + c[2] * xz, b = c[0] * yx + c[1] * yy + c[2] * yz, w = c[0] * zx + c[1] * zy + c[2] * zz;
    a = Math.round(a / texel) * texel; b = Math.round(b / texel) * texel;
    out[0] = xx * a + yx * b + zx * w; out[1] = xy * a + yy * b + zy * w; out[2] = xz * a + yz * b + zz * w;
    return out;
  }

  function parseUrlOverrides(search) {
    var r = { time: null, daylen: null, cloudRim: null };
    if (!search) return r;
    var mt = /[?&]time=([0-9.]+)/.exec(search), md = /[?&]daylen=([0-9.]+)/.exec(search);
    if (mt) { var tv = parseFloat(mt[1]); if (isFinite(tv)) r.time = ((tv % 1) + 1) % 1; }
    if (md) { var dv = parseFloat(md[1]); if (isFinite(dv) && dv > 0) r.daylen = dv; }
    var mc = /[?&]cloudrim=([0-9.]+)/.exec(search);
    if (mc) { var cv = parseFloat(mc[1]); if (isFinite(cv)) r.cloudRim = cv === 1 ? 0.35 : clamp(cv, 0, 1); }   // =1 is the on-switch (default strength); other values are the strength
    return r;
  }

  var QUALITY = {   // per host quality tier (SHADDAI-WORLD-3D.html _Q.tiers names)
    POTATO: { map: 1024, every: 3, oct: 2, stars2: 0 },
    LOW: { map: 1024, every: 2, oct: 3, stars2: 0 },
    MEDIUM: { map: 2048, every: 1, oct: 4, stars2: 1 },
    HIGH: { map: 2048, every: 1, oct: 4, stars2: 1 },
    ULTRA: { map: 2048, every: 1, oct: 5, stars2: 1 }
  };

  var PURE = {
    clamp: clamp, smoothstep: smoothstep, hexToLinear: hexToLinear, sunDirection: sunDirection, sunElevation: sunElevation,
    nightFactor: nightFactor, dayFactor: dayFactor, nightRamp: nightRamp, themeDayBlend: themeDayBlend, themeDayColor: themeDayColor, phaseFor: phaseFor, samplePalette: samplePalette, PALETTE: PALETTE,
    kelvinToLinear: kelvinToLinear, lightState: lightState, snapShadowCenter: snapShadowCenter,
    clockState: clockState, flicker: flicker, readability: readability, auroraRigLift: auroraRigLift, groundBounce: groundBounce, themeNightReadability: themeNightReadability,
    NIGHT_THEMES: NIGHT_THEMES, REALM_NIGHT_THEMES: REALM_NIGHT_THEMES, nightThemeFor: nightThemeFor, auroraLevel: auroraLevel, DEFAULT_PATTERN: DEFAULT_PATTERN, DEFAULT_PLANETS: DEFAULT_PLANETS,
    lampFactor: lampFactor, blendThemeStep: blendThemeStep, themeStateOf: themeStateOf,
    DAY_PATTERNS: DAY_PATTERNS, dayPatternFor: dayPatternFor,
    parseUrlOverrides: parseUrlOverrides, QUALITY: QUALITY, cloudEdge: cloudEdge
  };

  // ───────────────────────────── shader ──
  var VERT = [
    'varying vec3 vDir;',
    'void main(){',
    '  vDir = position;',
    '  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
    '  gl_Position = p.xyww;',   // depth = far plane → drawn after the opaque world, early-Z culls covered pixels
    '  gl_Position.z = p.w * 0.99999;',   // 2026-10-08: exactly z=w rounds past 1.0 on some GPUs (and SwiftShader) → whole dome clipped = black sky at noon
    '}'
  ].join('\n');

  var FRAG = [
    'uniform vec3 uZenith, uHorizon, uGround, uGlow, uCloudLit, uCloudDark, uEmeraldCol, uSunDir, uMoonDir, uSunColor;',
    'uniform float uTime, uWarm, uEmerald, uStars, uSunVis, uMoonVis, uMoonPhase, uCloudCover, uCloudOct, uCloudRim, uStars2, uSunSize, uMoonSize, uStarDensity, uBandStrength;',
    'uniform vec2 uWind;',
    'uniform mat3 uStarRot;',
    'varying vec3 vDir;',
    'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
    'float h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
    'float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y); }',
    'float fbm(vec2 p){ float a = 0.5, s = 0.0, n = 0.0;',
    '  for (int i = 0; i < 5; i++){ if (float(i) >= uCloudOct) break; s += a * vnoise(p); n += a; p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }',
    '  return s / max(n, 1e-3); }',
    'vec3 starLayer(vec3 d, float scale, float density, float seed){',   // one hashed cell per pixel — no texture, no extra draw
    '  vec3 p = d * scale, c = floor(p), f = fract(p);',
    '  float h = h31(c + seed);',
    '  if (h > density) return vec3(0.0);',
    '  vec3 sp = 0.3 + 0.4 * vec3(h31(c + seed + 1.7), h31(c + seed + 3.1), h31(c + seed + 5.3));',
    '  float r = length(f - sp), k = h / density;',
    '  float tw = 0.6 + 0.4 * sin(uTime * (1.3 + k * 5.0) + k * 62.8);',
    '  float b = smoothstep(0.2, 0.0, r) * (0.25 + 1.6 * k * k) * tw;',
    '  return b * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.62), step(0.8, fract(k * 7.13)));',
    '}',
    'void main(){',
    '  vec3 d = normalize(vDir);',
    '  float h = d.y, hp = max(h, 0.0);',
    // gradient: horizon (== fog colour at h = 0) → zenith; below the horizon a darker cloud-sea floor
    '  vec3 col = mix(uHorizon, uZenith, pow(hp, 0.45));',
    '  col = mix(col, uGround, smoothstep(0.0, -0.3, h));',
    '  float mu = dot(d, uSunDir), mup = max(mu, 0.0);',
    // Mie-ish forward lobes around the sun + Rayleigh-ish broad brightening on the sun side
    '  col += uGlow * (0.55 * pow(mup, 8.0) + 1.4 * pow(mup, 90.0)) * (0.35 + 0.65 * uSunVis);',
    '  col += uGlow * 0.12 * (0.75 * (1.0 + mu * mu) - 0.75) * uSunVis * (1.0 - hp);',
    // dusk/dawn warm band hugging the horizon, strongest towards the sun
    '  float sunSide = pow(mu * 0.5 + 0.5, 3.0);',
    '  col += uGlow * uWarm * exp(-abs(h) * 7.0) * sunSide * 0.9;',
    // SHADDAI accent: a thin emerald sliver above the band at deep twilight
    '  col += uEmeraldCol * uEmerald * 0.22 * exp(-abs(h - 0.07) * 26.0) * (0.35 + 0.65 * sunSide);',
    // night sky: rotating hashed stars + a faint violet/emerald galactic band
    '  if (uStars > 0.001 && h > -0.02){',
    '    vec3 sd = uStarRot * d;',
    '    vec3 st = starLayer(sd, 150.0, 0.10 * uStarDensity, 0.0);',
    '    if (uStars2 > 0.5) st += 0.55 * starLayer(sd, 330.0, 0.06 * uStarDensity, 11.0);',
    '    float band = exp(-abs(dot(sd, vec3(0.28, 0.2, 0.939))) * 7.0) * (0.35 + 0.65 * vnoise(sd.xz * 9.0 + sd.y * 5.0)) * uBandStrength;',
    '    vec3 mw = mix(vec3(0.020, 0.012, 0.045), vec3(0.004, 0.030, 0.022), vnoise(sd.zx * 3.0));',
    '    col += (st + mw * band) * uStars * smoothstep(-0.02, 0.2, h);',
    '  }',
    // moon: lit sphere with phase (0 new · PI full), earthshine, soft halo
    '  if (uMoonVis > 0.001){',
    '    float mc = dot(d, uMoonDir);',
    '    float illum = 0.5 - 0.5 * cos(uMoonPhase);',
    '    col += vec3(0.35, 0.45, 0.7) * 0.06 * pow(max(mc, 0.0), 300.0) * uMoonVis * illum;',
    '    if (mc > cos(uMoonSize * 1.2)){',
    '      vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir)), my = cross(uMoonDir, mx);',
    '      vec2 uv = vec2(dot(d, mx), dot(d, my)) / sin(uMoonSize);',
    '      float r2 = dot(uv, uv);',
    '      if (r2 < 1.0){',
    '        vec3 n = vec3(uv, sqrt(1.0 - r2));',
    '        vec3 L = vec3(sin(uMoonPhase), 0.0, -cos(uMoonPhase));',
    '        float lit = smoothstep(-0.05, 0.12, dot(n, L));',
    '        float mare = 0.78 + 0.22 * vnoise(uv * 3.3 + 7.0);',
    '        vec3 mcol = vec3(0.86, 0.9, 1.0) * (lit * mare * 2.2 + 0.025);',
    '        col = mix(col, mcol, smoothstep(1.0, 0.88, r2) * uMoonVis * smoothstep(-0.01, 0.02, h));',
    '      }',
    '    }',
    '  }',
    // sun disc (HDR so the bloom pass picks it up), clipped at the horizon
    '  float sa = acos(clamp(mu, -1.0, 1.0));',
    '  col += uSunColor * 16.0 * (1.0 - smoothstep(uSunSize, uSunSize * 1.35, sa)) * uSunVis * smoothstep(-0.015, 0.01, h);',
    // cloud band: plane-projected fbm, scrolling; thins at the horizon and towards the zenith
    '  if (h > 0.0 && uCloudCover > 0.001){',
    '    vec2 cuv = d.xz / (h + 0.09) * 0.8 + uWind * uTime;',
    '    float n = fbm(cuv);',
    '    float cov = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.3, n);',
    '    float a = cov * smoothstep(0.0, 0.1, h) * (1.0 - 0.65 * smoothstep(0.45, 0.95, h)) * 0.85;',
    '    vec3 cc = mix(uCloudDark, uCloudLit, 0.45 + 0.55 * n) + uGlow * pow(mup, 6.0) * 0.8 * (0.3 + 0.7 * uSunVis);',
    // silver-lining: uCloudRim 0 (default) adds exactly 0; rim peaks at cov=0.5, sun-side only
    '    cc += uGlow * (cov * (1.0 - cov) * 4.0) * pow(mup, 3.0) * uCloudRim * uSunVis;',
    '    col = mix(col, cc, a);',
    '  }',
    '  col += (h21(gl_FragCoord.xy) - 0.5) / 255.0;',   // dither: no banding in the dark gradients
    '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  // ───────────────────────────── builder ──
  function build(opts) {
    var THREE = opts.THREE, scene = opts.scene, renderer = opts.renderer, camera = opts.camera;
    var U = opts.unitsPerM || 7 / 1.8;
    var url = parseUrlOverrides(root && root.location ? root.location.search : '');
    var T = {
      sunMax: opts.sunIntensity != null ? opts.sunIntensity : 2.4,
      moonFrac: opts.moonFrac != null ? opts.moonFrac : 0.15,
      hemiDay: opts.hemiDay != null ? opts.hemiDay : 1.05, hemiNight: opts.hemiNight != null ? opts.hemiNight : 0.5,
      ambDay: opts.ambientDay != null ? opts.ambientDay : 0.25, ambNight: opts.ambientNight != null ? opts.ambientNight : 0.2,
      nightExposure: opts.nightExposure != null ? opts.nightExposure : 1.0, moonIllum: 1   // loop 3: night no longer exposure-dimmed (was 0.95); the aurora rig lift sets the night floor, day exposureMul stays 1
    };
    var dayLenMin = url.daylen || opts.dayLengthMin || 24;
    var time = url.time != null ? url.time : (opts.startTime != null ? opts.startTime : 0.46);
    var _q = (typeof location !== 'undefined' && location.search) || '';
    var dayIndex = 0, paused = /[?&]skyclock=0/.test(_q);   // 2026-11-30 owner: day AND night - the cycle runs by default (?skyclock=0 pins a fixed time)
    var moonDays = opts.moonCycleDays || 8, moonStart = opts.moonPhaseStart != null ? opts.moonPhaseStart : 0.5;
    var fog = opts.fog !== undefined ? opts.fog : scene.fog;
    var baseFogDensity = fog && fog.density != null ? fog.density : 0.000055;
    var baseExposure = renderer ? renderer.toneMappingExposure : 1;
    var water = opts.water || null;
    var respectTheme = opts.respectThemeLock !== false;

    // ── WAVE2 (issue #5): theme palette channel — sky-v4 is the SINGLE owner of scene.background and
    // the sun/hemi/ambient rig. A theme no longer writes those directly; the host forwards the theme's
    // palette (world-themes.js skyPalette()) here, and apply() drives background + sun + hemi + ambient
    // from that one palette, eased with the theme engine's own time constant (TAU 0.20 s), so background
    // and lighting can never disagree (the split-brain freeze this replaces). Fog DENSITY is untouched:
    // it stays 0 unless ?fog=1, exactly as before — only the fog colour follows the palette background.
    var frameDt = 1 / 60;
    var palTgt = null;   // { bg, sunC, hemiC, hemiG, ambC: THREE.Color targets, sunI, hemiI, ambI: numbers }
    var palCur = null;   // same shape, the eased current values actually written to the scene
    function _palFrom(p) {
      if (!p) return null;
      var o = { bg: new THREE.Color(p.background != null ? p.background : 0x000000),
        sunC: new THREE.Color(p.sun && p.sun.color != null ? p.sun.color : 0xffffff), sunI: p.sun && p.sun.intensity != null ? p.sun.intensity : T.sunMax,
        hemiC: new THREE.Color(p.hemi && p.hemi.color != null ? p.hemi.color : 0xffffff), hemiG: new THREE.Color(p.hemi && p.hemi.groundColor != null ? p.hemi.groundColor : 0x000000), hemiI: p.hemi && p.hemi.intensity != null ? p.hemi.intensity : T.hemiDay,
        ambC: new THREE.Color(p.ambient && p.ambient.color != null ? p.ambient.color : 0x000000), ambI: p.ambient && p.ambient.intensity != null ? p.ambient.intensity : T.ambDay };
      return o;
    }
    function _palSnap(dst, src) {
      dst.bg.copy(src.bg); dst.sunC.copy(src.sunC); dst.hemiC.copy(src.hemiC); dst.hemiG.copy(src.hemiG); dst.ambC.copy(src.ambC);
      dst.sunI = src.sunI; dst.hemiI = src.hemiI; dst.ambI = src.ambI;
    }
    function _palClose(a, b) {   // close enough that one more lerp is invisible → snap exactly (harness-verifiable equality)
      var d = 0.004;
      return Math.abs(a.bg.r - b.bg.r) < d && Math.abs(a.bg.g - b.bg.g) < d && Math.abs(a.bg.b - b.bg.b) < d
        && Math.abs(a.sunC.r - b.sunC.r) < d && Math.abs(a.sunC.g - b.sunC.g) < d && Math.abs(a.sunC.b - b.sunC.b) < d
        && Math.abs(a.hemiC.r - b.hemiC.r) < d && Math.abs(a.hemiC.g - b.hemiC.g) < d && Math.abs(a.hemiC.b - b.hemiC.b) < d
        && Math.abs(a.hemiG.r - b.hemiG.r) < d && Math.abs(a.hemiG.g - b.hemiG.g) < d && Math.abs(a.hemiG.b - b.hemiG.b) < d
        && Math.abs(a.ambC.r - b.ambC.r) < d && Math.abs(a.ambC.g - b.ambC.g) < d && Math.abs(a.ambC.b - b.ambC.b) < d
        && Math.abs(a.sunI - b.sunI) < 0.005 && Math.abs(a.hemiI - b.hemiI) < 0.005 && Math.abs(a.ambI - b.ambI) < 0.005;
    }
    var palClearing = false;   // loop 4: clearing a palette eases out instead of popping (below)
    function setThemePalette(p, o) {
      if (!p) { palTgt = null; if (palCur) palClearing = true; return; }
      palClearing = false;
      palTgt = _palFrom(p);
      if (!palCur || (o && o.snap)) { palCur = _palFrom(p); }
    }

    // lights
    var ownSun = !opts.sunLight, sunLight = opts.sunLight || new THREE.DirectionalLight(0xffffff, 1);
    if (ownSun) scene.add(sunLight);
    var ownTarget = !sunLight.target.parent; if (ownTarget) scene.add(sunLight.target);
    var ownHemi = !opts.hemiLight, hemi = opts.hemiLight || new THREE.HemisphereLight(0xffffff, 0x222222, 1);
    if (ownHemi) scene.add(hemi);
    var ambient = opts.ambientLight || null;

    // shadows: one map, frustum follows the player
    var shadowRangeM = opts.shadowRangeM || 60, shadowDistM = opts.shadowDistM || 150, shadowDepthM = opts.shadowDepthM || 120;
    var mapSize = opts.shadowMapSize || 2048, shadowEvery = 1, frameNo = 0, lastShadowC = null;
    var shadowsOn = opts.shadows !== false && !!renderer;
    if (shadowsOn) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = opts.shadowType != null ? opts.shadowType : THREE.PCFShadowMap;
      sunLight.castShadow = true;
      var sc = sunLight.shadow.camera;
      sc.left = -shadowRangeM * U; sc.right = shadowRangeM * U; sc.top = shadowRangeM * U; sc.bottom = -shadowRangeM * U;
      sc.near = 1; sc.far = (shadowDistM + shadowDepthM) * U; sc.updateProjectionMatrix();
      sunLight.shadow.mapSize.set(mapSize, mapSize);
      sunLight.shadow.bias = opts.shadowBias != null ? opts.shadowBias : -0.0004;
      sunLight.shadow.normalBias = opts.shadowNormalBias != null ? opts.shadowNormalBias : 0.12 * U;
    }

    // sky mesh
    var uniforms = {
      uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
      uEmeraldCol: { value: new THREE.Color(0x00ff9c) },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, -1, 0) }, uSunColor: { value: new THREE.Vector3(1, 1, 1) },
      uTime: { value: 0 }, uWarm: { value: 0 }, uEmerald: { value: 0 }, uStars: { value: 0 }, uSunVis: { value: 1 }, uMoonVis: { value: 0 },
      uMoonPhase: { value: Math.PI }, uCloudCover: { value: opts.cloudCover != null ? opts.cloudCover : (typeof location !== 'undefined' && /[?&]clouds=1\b/.test(location.search) ? 0.42 : 0.0) }, uCloudOct: { value: 4 },
      uStars2: { value: 1 }, uSunSize: { value: opts.sunSize || 0.022 }, uMoonSize: { value: opts.moonSize || 0.03 },
      uCloudRim: { value: opts.cloudRim != null && isFinite(opts.cloudRim) ? clamp(opts.cloudRim, 0, 1) : (url.cloudRim != null ? url.cloudRim : 0) }, uStarDensity: { value: 1 }, uBandStrength: { value: 1 },   // loop 4: per-realm sky pattern (themeCur.pattern, eased)
      uWind: { value: new THREE.Vector2(opts.windX != null ? opts.windX : 0.004, opts.windZ != null ? opts.windZ : 0.0015) },
      uStarRot: { value: new THREE.Matrix3() }
    };
    var mat = new THREE.ShaderMaterial({ uniforms: uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false });
    mat.name = 'world-sky-v4';
    var mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), mat);
    mesh.name = 'world-sky-v4'; mesh.frustumCulled = false; mesh.renderOrder = 1e6;
    mesh.visible = typeof location !== 'undefined' ? /[?&]skyfx=1\b/.test(location.search) : true;   // 2026-10-11 owner: the white film/sky stuff is gone - a flat horizon-colour sky via scene.background (?skyfx=1 = shader sky)   // last opaque → early-Z skips covered pixels
    mesh.onBeforeRender = function (r, s, cam) { mesh.position.copy(cam.position); mesh.updateMatrixWorld(); };
    scene.add(mesh);

    // PLANET NIGHT THEME + AURORA (2026-11-30): the aurora is the main night light source.
    // Finish loop: theme colours ease toward the target realm's theme (TAU 1.5 s in apply()) so
    // crossing a realm boundary cross-fades the aurora/hemi/day-tint instead of popping.
    var realmName = opts.realm || 'home';
    var nightTheme = nightThemeFor(realmName);
    var themeTgt = themeStateOf(nightTheme.theme, dayPatternFor(realmName, dayIndex));
    var themeCur = themeStateOf(nightTheme.theme, dayPatternFor(realmName, dayIndex));
    var themeAurora = themeCur.aurora, themeGlow = themeCur.glow;
    var ambBase = ambient ? [ambient.color.r, ambient.color.g, ambient.color.b] : [0.1, 0.15, 0.3];
    var auroraUniforms = {
      uTime: { value: 0 }, uLevel: { value: 0 },
      uLow: { value: new THREE.Color(themeAurora[0][0], themeAurora[0][1], themeAurora[0][2]) },
      uMid: { value: new THREE.Color(themeAurora[1][0], themeAurora[1][1], themeAurora[1][2]) },
      uHigh: { value: new THREE.Color(themeAurora[2][0], themeAurora[2][1], themeAurora[2][2]) },
      // loop 4 sky pattern: curtain shape per realm (eased with the colours in apply())
      uRays: { value: themeCur.pattern.rays }, uSway: { value: themeCur.pattern.sway }, uFalloff: { value: themeCur.pattern.falloff }
    };
    var AURORA_VERT = 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }';
    var AURORA_FRAG = [
      'uniform float uTime, uLevel, uRays, uSway, uFalloff; uniform vec3 uLow, uMid, uHigh; varying vec2 vUv; varying vec3 vW;',
      'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
      'void main(){',
      '  float x = vUv.x, y = vUv.y;',
      '  float sway = (sin(x * 9.0 + uTime * 0.22) * 0.06 + sin(x * 23.0 - uTime * 0.13) * 0.03) * uSway;',
      '  float yy = clamp(y + sway, 0.0, 1.0);',
      '  float rays = 0.55 + 0.45 * sin(x * uRays + sin(x * 31.0 + uTime * 0.4) * 3.0 + uTime * 0.6);',
      '  float curtain = smoothstep(0.0, 0.22, yy) * pow(1.0 - yy, uFalloff);',
      '  float band = 0.7 + 0.3 * sin(x * 5.0 + uTime * 0.07);',
      '  vec3 col = mix(uLow, uMid, smoothstep(0.05, 0.45, yy)); col = mix(col, uHigh, smoothstep(0.45, 0.95, yy));',
      '  float a = curtain * rays * band * uLevel;',
      '  gl_FragColor = vec4(col * a * 1.6, a);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n');
    var auroraGroup = new THREE.Group(); auroraGroup.name = 'world-aurora'; scene.add(auroraGroup);
    var auroraMat = new THREE.ShaderMaterial({ uniforms: auroraUniforms, vertexShader: AURORA_VERT, fragmentShader: AURORA_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    auroraMat.name = 'world-aurora';
    // Six curtains ring the camera (finish loop: the first three faced north only, so looking
    // south the main night light vanished). One shared material; +3 draw calls at night only.
    [[0, 2600, -5200, 0], [4200, 3000, -2600, -0.9], [-4200, 2900, -2800, 0.9],
     [0, 2700, 5200, Math.PI], [4200, 2900, 2800, Math.PI + 0.9], [-4200, 3000, 2600, Math.PI - 0.9]].forEach(function (p) {
      var rib = new THREE.Mesh(new THREE.PlaneGeometry(9000, 1500, 1, 1), auroraMat);
      rib.position.set(p[0], p[1], p[2]); rib.rotation.y = p[3]; rib.frustumCulled = false; rib.renderOrder = 9998;
      auroraGroup.add(rib);
    });
    auroraGroup.onBeforeRender = function (r, s, cam) { auroraGroup.position.copy(cam.position); auroraGroup.updateMatrixWorld(); };

    // state
    var pal = {}, ls = { dir: [0, 0, 0], color: [1, 1, 1] };
    var sunDir = new THREE.Vector3(), lightDir = new THREE.Vector3(), moonDir = new THREE.Vector3();
    var starAxis = new THREE.Vector3(0.28, 0.9, 0.33).normalize(), _m4 = new THREE.Matrix4();
    var _c = [0, 0, 0], _snap = [0, 0, 0], _pp = new THREE.Vector3(), waterAcc = 1e9, clock = 0, groundBounceCur = [0, 0, 0];
    var phase = null, listeners = [], havePP = false, ramps = [], rampNF = -1;

    function emitPhase(p, prev) { for (var i = 0; i < listeners.length; i++) { try { listeners[i](p, prev); } catch (e) { console.warn('[sky-v4] onPhase listener', e); } } }

    // WHITE-FILM FIX 2026-11-30: a direct render never tone-maps scene.background (it is a clear
    // colour), but the realm composer renders it into the HDR buffer and the final output pass DOES
    // tone-map it — ACES lifts/desaturates the flat sky into a pale film that merges with terrain
    // and objects at the horizon. Pre-compensate the background with the inverse of three's ACES
    // (output matrix -> inverse RRT fit -> input matrix -> exposure scale) so the composited sky
    // lands on the authored colour. Fog colour is untouched: fog blends inside materials and is
    // tone-mapped with the scene in both paths.
    var _ACES_OUT_INV = [0.643038, 0.311187, 0.045775, 0.059269, 0.931436, 0.009295, 0.005962, 0.063929, 0.930118];
    var _ACES_IN_INV = [1.764741, -0.675778, -0.088963, -0.147028, 1.160252, -0.013224, -0.036337, -0.162436, 1.198773];
    function _rrtInv(y) {
      if (!(y > 0)) return 0; if (y > 0.999) y = 0.999;
      var a = 0.983729 * y - 1, b = 0.4329510 * y - 0.0245786, c = 0.238081 * y + 0.000090537;
      var d = b * b - 4 * a * c; if (d < 0) d = 0;
      var x = (-b - Math.sqrt(d)) / (2 * a); if (!(x >= 0)) x = (-b + Math.sqrt(d)) / (2 * a);
      return x > 0 ? x : 0;
    }
    function setBackground(r, g, b, exposure) {
      if (!scene.background || !scene.background.isColor) return;
      if (!renderer || renderer.toneMapping !== THREE.ACESFilmicToneMapping || !(exposure > 0)) { scene.background.setRGB(r, g, b); return; }
      var y0 = _ACES_OUT_INV[0] * r + _ACES_OUT_INV[1] * g + _ACES_OUT_INV[2] * b;
      var y1 = _ACES_OUT_INV[3] * r + _ACES_OUT_INV[4] * g + _ACES_OUT_INV[5] * b;
      var y2 = _ACES_OUT_INV[6] * r + _ACES_OUT_INV[7] * g + _ACES_OUT_INV[8] * b;
      var x0 = _rrtInv(y0), x1 = _rrtInv(y1), x2 = _rrtInv(y2);
      var s = 0.6 / exposure;
      var o0 = (_ACES_IN_INV[0] * x0 + _ACES_IN_INV[1] * x1 + _ACES_IN_INV[2] * x2) * s;
      var o1 = (_ACES_IN_INV[3] * x0 + _ACES_IN_INV[4] * x1 + _ACES_IN_INV[5] * x2) * s;
      var o2 = (_ACES_IN_INV[6] * x0 + _ACES_IN_INV[7] * x1 + _ACES_IN_INV[8] * x2) * s;
      scene.background.setRGB(Math.min(4, Math.max(0, o0)), Math.min(4, Math.max(0, o1)), Math.min(4, Math.max(0, o2)));
    }

    function apply(playerPos) {
      T.moonIllum = 0.5 - 0.5 * Math.cos(uniforms.uMoonPhase.value);
      lightState(time, T, ls);
      var e = ls.e;
      samplePalette(e, pal);
      sunDir.set(ls.sunDir[0], ls.sunDir[1], ls.sunDir[2]);
      moonDir.copy(sunDir).negate();
      lightDir.set(ls.dir[0], ls.dir[1], ls.dir[2]);

      // sky uniforms
      uniforms.uZenith.value.setRGB(pal.zen[0], pal.zen[1], pal.zen[2]);
      uniforms.uHorizon.value.setRGB(pal.hor[0], pal.hor[1], pal.hor[2]);
      uniforms.uGround.value.setRGB(lerp(pal.hor[0], pal.cDark[0], 0.5) * 0.7, lerp(pal.hor[1], pal.cDark[1], 0.5) * 0.7, lerp(pal.hor[2], pal.cDark[2], 0.5) * 0.7);
      uniforms.uGlow.value.setRGB(pal.glow[0], pal.glow[1], pal.glow[2]);
      uniforms.uCloudLit.value.setRGB(pal.cLit[0], pal.cLit[1], pal.cLit[2]);
      uniforms.uCloudDark.value.setRGB(pal.cDark[0], pal.cDark[1], pal.cDark[2]);
      uniforms.uWarm.value = pal.warm; uniforms.uEmerald.value = pal.em; uniforms.uStars.value = pal.stars;
      uniforms.uSunDir.value.copy(sunDir); uniforms.uMoonDir.value.copy(moonDir);
      var sv = smoothstep(-0.03, 0.02, e), sc2 = kelvinToLinear(lerp(2200, 6000, smoothstep(-0.02, 0.4, e)), _c);
      uniforms.uSunColor.value.set(sc2[0], sc2[1], sc2[2]);
      uniforms.uSunVis.value = sv;
      uniforms.uMoonVis.value = smoothstep(-0.01, 0.08, -e);
      _m4.makeRotationAxis(starAxis, time * TWO_PI); uniforms.uStarRot.value.setFromMatrix4(_m4);

      // light
      // Ease the blended theme toward the target realm theme (day-pattern target refreshes with
      // the day index); one exponential step per apply, TAU 1.5 s — boundary crossings cross-fade.
      var _dp = dayPatternFor(realmName, dayIndex);
      themeTgt.dayZen = hexToLinear(_dp.zenTint); themeTgt.dayHor = hexToLinear(_dp.horTint);
      themeTgt.dayTintK = _dp.tintK; themeTgt.cloud = _dp.cloud;
      blendThemeStep(themeCur, themeTgt, 1 - Math.exp(-frameDt / 1.5));
      auroraUniforms.uRays.value = themeCur.pattern.rays; auroraUniforms.uSway.value = themeCur.pattern.sway; auroraUniforms.uFalloff.value = themeCur.pattern.falloff;
      uniforms.uStarDensity.value = themeCur.pattern.stars; uniforms.uBandStrength.value = themeCur.pattern.band;
      auroraUniforms.uLow.value.setRGB(themeCur.aurora[0][0], themeCur.aurora[0][1], themeCur.aurora[0][2]);
      auroraUniforms.uMid.value.setRGB(themeCur.aurora[1][0], themeCur.aurora[1][1], themeCur.aurora[1][2]);
      auroraUniforms.uHigh.value.setRGB(themeCur.aurora[2][0], themeCur.aurora[2][1], themeCur.aurora[2][2]);
      sunLight.color.setRGB(ls.color[0], ls.color[1], ls.color[2]);
      sunLight.intensity = ls.intensity;
      auroraUniforms.uLevel.value = auroraLevel(ls.night, themeCur.strength);
      auroraUniforms.uTime.value = clock;
      auroraGroup.visible = auroraUniforms.uLevel.value > 0.01;
      var themed = respectTheme && root && root._themeLocked;
      // The cycle's own background, shared by the themed and unthemed paths. A theme may tint this
      // by day, but the old palette-only write pinned Tron at its near-black fog colour even at noon.
      var dayPk = ls.day * themeCur.dayTintK;
      var dayZen = [lerp(pal.zen[0], themeCur.dayZen[0], dayPk), lerp(pal.zen[1], themeCur.dayZen[1], dayPk), lerp(pal.zen[2], themeCur.dayZen[2], dayPk)];
      var dayHor = [lerp(pal.hor[0], themeCur.dayHor[0], dayPk), lerp(pal.hor[1], themeCur.dayHor[1], dayPk), lerp(pal.hor[2], themeCur.dayHor[2], dayPk)];
      var skyBg = [lerp(dayHor[0], dayZen[0], 0.45), lerp(dayHor[1], dayZen[1], 0.45), lerp(dayHor[2], dayZen[2], 0.45)];
      if (palTgt || palClearing) {
        // WAVE2 (issue #5): ease toward the theme palette, then blend that palette with the live
        // day/night rig. Background, fog, sun, hemi and ambient still come from one coherent state;
        // the theme is exact at night and becomes a tint as daylight takes over.
        var lf = 1 - Math.exp(-frameDt / 0.20); if (lf > 1) lf = 1;
        if (palClearing) {
          // FINISH LOOP 4: palette clear used to null palCur in one frame — background and rig
          // popped from theme-exact to the sky rig. Now palCur eases toward the exact values the
          // unthemed branch below would write (aurora lift included) at the same TAU, and only
          // releases once within the snap threshold, so leaving a theme is as continuous as
          // entering one. The host never clears today; the API no longer pops when it does.
          var cal = auroraLevel(ls.night, themeCur.strength), ctk = ls.night * themeCur.tint, clift = auroraRigLift(cal);
          var _skyPal = {
            bg: new THREE.Color(skyBg[0], skyBg[1], skyBg[2]),
            sunC: ls.moon ? new THREE.Color(lerp(ls.color[0], themeAurora[0][0], 0.65 * cal), lerp(ls.color[1], themeAurora[0][1], 0.65 * cal), lerp(ls.color[2], themeAurora[0][2], 0.65 * cal)) : new THREE.Color(ls.color[0], ls.color[1], ls.color[2]),
            sunI: ls.moon ? ls.intensity * clift.dir : ls.intensity,
            hemiC: new THREE.Color(lerp(pal.hSky[0], themeAurora[1][0], ctk), lerp(pal.hSky[1], themeAurora[1][1], ctk), lerp(pal.hSky[2], themeAurora[1][2], ctk)),
            hemiG: new THREE.Color(groundBounceCur[0], groundBounceCur[1], groundBounceCur[2]),
            hemiI: ls.hemi * clift.hemi,
            ambC: new THREE.Color(lerp(ambBase[0], themeAurora[1][0], ctk * 0.85), lerp(ambBase[1], themeAurora[1][1], ctk * 0.85), lerp(ambBase[2], themeAurora[1][2], ctk * 0.85)),
            ambI: ls.ambient * clift.ambient
          };
          groundBounce(pal.hGnd, themeAurora[1], themeGlow, cal, ls.night, groundBounceCur);
          _skyPal.hemiG.setRGB(groundBounceCur[0], groundBounceCur[1], groundBounceCur[2]);
          palCur.bg.lerp(_skyPal.bg, lf); palCur.sunC.lerp(_skyPal.sunC, lf); palCur.hemiC.lerp(_skyPal.hemiC, lf); palCur.hemiG.lerp(_skyPal.hemiG, lf); palCur.ambC.lerp(_skyPal.ambC, lf);
          palCur.sunI += (_skyPal.sunI - palCur.sunI) * lf; palCur.hemiI += (_skyPal.hemiI - palCur.hemiI) * lf; palCur.ambI += (_skyPal.ambI - palCur.ambI) * lf;
          setBackground(palCur.bg.r, palCur.bg.g, palCur.bg.b, baseExposure * ls.exposureMul);
          if (fog) { fog.color.setRGB(palCur.bg.r, palCur.bg.g, palCur.bg.b); if (fog.density != null) fog.density = window.__SHD_FOG_ON ? baseFogDensity * Math.min(pal.fog, 1.5) : 0; }
          sunLight.color.copy(palCur.sunC); sunLight.intensity = palCur.sunI;
          hemi.color.copy(palCur.hemiC); hemi.groundColor.copy(palCur.hemiG); hemi.intensity = palCur.hemiI;
          if (ambient) { ambient.color.copy(palCur.ambC); ambient.intensity = palCur.ambI; }
          if (_palClose(palCur, _skyPal)) { palCur = null; palClearing = false; }
        } else {
        palCur.bg.lerp(palTgt.bg, lf); palCur.sunC.lerp(palTgt.sunC, lf); palCur.hemiC.lerp(palTgt.hemiC, lf); palCur.hemiG.lerp(palTgt.hemiG, lf); palCur.ambC.lerp(palTgt.ambC, lf);
        palCur.sunI += (palTgt.sunI - palCur.sunI) * lf; palCur.hemiI += (palTgt.hemiI - palCur.hemiI) * lf; palCur.ambI += (palTgt.ambI - palCur.ambI) * lf;
        if (_palClose(palCur, palTgt)) _palSnap(palCur, palTgt);
        var themedBg = themeDayColor(ls.day, [palCur.bg.r, palCur.bg.g, palCur.bg.b], skyBg);
        setBackground(themedBg[0], themedBg[1], themedBg[2], baseExposure * ls.exposureMul);
        if (fog) { fog.color.setRGB(themedBg[0], themedBg[1], themedBg[2]); if (fog.density != null) fog.density = window.__SHD_FOG_ON ? baseFogDensity * Math.min(pal.fog, 1.5) : 0; }
        var themedSun = themeDayColor(ls.day, [palCur.sunC.r, palCur.sunC.g, palCur.sunC.b], ls.color);
        sunLight.color.setRGB(themedSun[0], themedSun[1], themedSun[2]); sunLight.intensity = themeDayBlend(ls.day, palCur.sunI, ls.intensity);
        var themedHemi = themeDayColor(ls.day, [palCur.hemiC.r, palCur.hemiC.g, palCur.hemiC.b], pal.hSky);
        var themedGround = themeDayColor(ls.day, [palCur.hemiG.r, palCur.hemiG.g, palCur.hemiG.b], pal.hGnd);
        hemi.color.setRGB(themedHemi[0], themedHemi[1], themedHemi[2]); hemi.groundColor.setRGB(themedGround[0], themedGround[1], themedGround[2]); hemi.intensity = themeDayBlend(ls.day, palCur.hemiI, ls.hemi);
        if (ambient) { var themedAmb = themeDayColor(ls.day, [palCur.ambC.r, palCur.ambC.g, palCur.ambC.b], ambBase); ambient.color.setRGB(themedAmb[0], themedAmb[1], themedAmb[2]); ambient.intensity = themeDayBlend(ls.day, palCur.ambI, ls.ambient); }
        }
      } else if (!themed) {
        // AURORA IS THE MAIN NIGHT LIGHT (2026-11-30): the planet theme's aurora colours drive the
        // hemisphere, ambient and moon light at night, and the aurora level lifts night intensity.
        // Fire/lantern point lights stay warm accents on top of this base.
        // FINISH LOOP 2: the ground colour now catches aurora ground bounce (groundBounce) and
        // the rig lift (auroraRigLift) raises hemi/ambient/moon on the same three lights, so
        // night terrain slopes and path edges read instead of collapsing to silhouette.
        var al = auroraLevel(ls.night, themeCur.strength), tk = ls.night * themeCur.tint, lift = auroraRigLift(al);
        auroraUniforms.uLevel.value = al; auroraUniforms.uTime.value = clock;
        auroraGroup.visible = al > 0.01;
        hemi.color.setRGB(lerp(pal.hSky[0], themeAurora[1][0], tk), lerp(pal.hSky[1], themeAurora[1][1], tk), lerp(pal.hSky[2], themeAurora[1][2], tk));
        groundBounce(pal.hGnd, themeAurora[1], themeGlow, al, ls.night, groundBounceCur);
        hemi.groundColor.setRGB(groundBounceCur[0], groundBounceCur[1], groundBounceCur[2]);
        if (ls.moon) {
          sunLight.color.setRGB(lerp(ls.color[0], themeAurora[0][0], 0.65 * al), lerp(ls.color[1], themeAurora[0][1], 0.65 * al), lerp(ls.color[2], themeAurora[0][2], 0.65 * al));
          sunLight.intensity = ls.intensity * lift.dir;
        }
        if (fog) { fog.color.setRGB(pal.hor[0], pal.hor[1], pal.hor[2]); if (fog.density != null) fog.density = window.__SHD_FOG_ON ? baseFogDensity * Math.min(pal.fog, 1.5) : 0; }
        // FOG-FILM FIX 2026-11-28: the flat background was the raw horizon colour, which at day is a pale
        // blue-white that fills the whole backdrop (incl. below the horizon and terrain gaps) and reads as
        // a white film merging sky/terrain/objects. Blend the background 45% toward the zenith so the sky
        // reads as sky and the terrain edge separates; the fog colour (when ?fog=1) stays the true horizon.
        // DAY PATTERN (2026-11-30): the realm's rotating day sky tints zenith/horizon by day only.
        var pk = ls.day * themeCur.dayTintK;
        var zen = [lerp(pal.zen[0], themeCur.dayZen[0], pk), lerp(pal.zen[1], themeCur.dayZen[1], pk), lerp(pal.zen[2], themeCur.dayZen[2], pk)];
        var hor = [lerp(pal.hor[0], themeCur.dayHor[0], pk), lerp(pal.hor[1], themeCur.dayHor[1], pk), lerp(pal.hor[2], themeCur.dayHor[2], pk)];
        if (opts.cloudCover == null) uniforms.uCloudCover.value = themeCur.cloud;
        setBackground(lerp(hor[0], zen[0], 0.45), lerp(hor[1], zen[1], 0.45), lerp(hor[2], zen[2], 0.45), baseExposure * ls.exposureMul);
        hemi.intensity = ls.hemi * lift.hemi;
        if (ambient) { ambient.intensity = ls.ambient * lift.ambient; ambient.color.setRGB(lerp(ambBase[0], themeAurora[1][0], tk * 0.85), lerp(ambBase[1], themeAurora[1][1], tk * 0.85), lerp(ambBase[2], themeAurora[1][2], tk * 0.85)); }
      } else {
        // Legacy theme lock with no palette forwarded (pre-wave2 host): the theme engine owns the
        // colours/background; the intensities it does not drive keep following the sky, as before.
        hemi.intensity = ls.hemi;
        if (ambient) ambient.intensity = ls.ambient;
      }
      if (renderer) renderer.toneMappingExposure = baseExposure * ls.exposureMul;
      if (shadowsOn && sunLight.shadow && 'intensity' in sunLight.shadow) sunLight.shadow.intensity = ls.moon ? 0.55 : 1;

      // follow-the-player shadow frustum, texel-snapped
      // Finite-position guard (2026-12-05): a NaN/Infinity player/camera sample NaNed the shadow
      // centre and the sun position; keep the last finite centre (setTime() keeps it too).
      if (playerPos && isFinite(playerPos.x) && isFinite(playerPos.y) && isFinite(playerPos.z)) { _pp.copy(playerPos); havePP = true; }
      else if (!havePP && camera && isFinite(camera.position.x) && isFinite(camera.position.y) && isFinite(camera.position.z)) _pp.copy(camera.position);
      var texel = (2 * shadowRangeM * U) / mapSize;
      _c[0] = _pp.x; _c[1] = _pp.y; _c[2] = _pp.z;
      snapShadowCenter(_c, ls.dir, texel, _snap);
      sunLight.target.position.set(_snap[0], _snap[1], _snap[2]);
      sunLight.position.set(_snap[0] + ls.dir[0] * shadowDistM * U, _snap[1] + ls.dir[1] * shadowDistM * U, _snap[2] + ls.dir[2] * shadowDistM * U);
      sunLight.target.updateMatrixWorld(); sunLight.updateMatrixWorld();
      if (shadowsOn && renderer) {
        if (shadowEvery <= 1) renderer.shadowMap.autoUpdate = true;
        else {
          renderer.shadowMap.autoUpdate = false;
          var moved = !lastShadowC || Math.abs(_snap[0] - lastShadowC[0]) + Math.abs(_snap[2] - lastShadowC[2]) > shadowRangeM * U * 0.25;
          if (moved || frameNo % shadowEvery === 0) { renderer.shadowMap.needsUpdate = true; lastShadowC = [_snap[0], _snap[1], _snap[2]]; }
        }
      }

      var p = phaseFor(time);
      if (p !== phase) { var prev = phase; phase = p; if (prev !== null) emitPhase(p, prev); }

      // Lamp ramps (city roof-edge strips, lamps, windows): driven by lampFactor so they warm
      // through the golden band with the interiors instead of snapping on at deep night.
      // Only a property write — no material recompile.
      var lampF = lampFactor(e);
      if (ramps.length && Math.abs(lampF - rampNF) > 0.002) {
        rampNF = lampF;
        for (var ri = 0; ri < ramps.length; ri++) { var R = ramps[ri]; R.obj[R.key] = nightRamp(rampNF, R.day, R.night); }
      }
    }

    function syncWater(force) {
      if (!water || !water.setTimeOfDay) return;
      if (force || waterAcc >= 0.2) { waterAcc = 0; try { water.setTimeOfDay(time); } catch (e) {} }
    }

    var api = {
      mesh: mesh, uniforms: uniforms, sunLight: sunLight, hemiLight: hemi,
      sunDir: sunDir, lightDir: lightDir, moonDir: moonDir,
      update: function (dt, playerPos) {
        // Finite-dt guard (2026-12-05): a non-numeric/NaN dt read NaN through Math.max/min and
        // poisoned time + frameDt (theme easing) for the frame; bad dt reads as the frozen frame.
        dt = +dt; dt = isFinite(dt) ? Math.min(Math.max(dt, 0), 1) : 0;
        frameDt = dt > 0 ? dt : 1 / 60;   // WAVE2: drives the theme-palette easing in apply()
        if (!isFinite(time)) time = 0.35;   // 2026-10-11: a NaN clock turns the palette NaN -> flat white sky + black (unlit) characters
        if (!isFinite(clock)) clock = 0;
        clock += dt; frameNo++;
        uniforms.uTime.value = clock;
        if (!paused) {
          time += dt / (dayLenMin * 60);
          if (time >= 1) { time -= 1; dayIndex++; }
        }
        uniforms.uMoonPhase.value = TWO_PI * frac(moonStart + (dayIndex + time) / moonDays);
        apply(playerPos);
        waterAcc += dt; syncWater(false);
      },
      setTime: function (t) { t = +t; if (!isFinite(t)) return; time = ((t % 1) + 1) % 1; apply(null); syncWater(true); },
      // WAVE2 (issue #5): hand sky-v4 a theme palette (see world-themes.js skyPalette()). Pass
      // { snap: true } to apply instantly (boot), otherwise apply() eases toward it. null clears it
      // and returns background + rig to the sky's own day/night palette.
      setThemePalette: setThemePalette,
      get themePaletteActive() { return !!palTgt || palClearing; },
      getTime: function () { return time; },
      // one cycle clock every system can read (presentation only)
      clock: function () { var c = clockState(time); c.dayIndex = dayIndex; c.paused = paused; c.nightTheme = nightTheme.key; c.aurora = auroraLevel(ls.night, themeCur.strength); c.auroraMid = themeCur.aurora[1].slice(); c.groundBounce = groundBounceCur.slice(); c.lamp = lampFactor(c.sunElev); c.realm = realmName; c.dayPattern = dayPatternFor(realmName, dayIndex).key; c.skyPattern = { rays: +themeCur.pattern.rays.toFixed(1), sway: +themeCur.pattern.sway.toFixed(3), falloff: +themeCur.pattern.falloff.toFixed(3), stars: +themeCur.pattern.stars.toFixed(3), band: +themeCur.pattern.band.toFixed(3) }; return c; },
      // per-realm planet night glow: pass a realm name ('reef', 'snow', …) or a theme key.
      // Sets the transition TARGET; apply() eases the live colours toward it (no pop).
      setNightTheme: function (realm) {
        realmName = realm;
        nightTheme = NIGHT_THEMES[realm] ? { key: realm, theme: NIGHT_THEMES[realm] } : nightThemeFor(realm);
        themeTgt = themeStateOf(nightTheme.theme, dayPatternFor(realmName, dayIndex));
        apply(null);
      },
      get nightTheme() { return nightTheme.key; },
      get auroraLevel() { return auroraLevel(ls.night, themeCur.strength); },
      get lampFactor() { return lampFactor(ls.e == null ? 1 : ls.e); },
      get paused() { return paused; },
      isNight: function () { return ls.night >= 0.5; },
      setPaused: function (b) { paused = !!b; },
      setDayLength: function (min) { min = +min; if (isFinite(min) && min > 0) dayLenMin = min; },   // Infinity froze the day forever (2026-12-05)
      onPhase: function (cb) {
        listeners.push(cb);
        try { cb(phase, null); } catch (e) { console.warn('[sky-v4] onPhase listener', e); }
        return function () { var i = listeners.indexOf(cb); if (i >= 0) listeners.splice(i, 1); };
      },
      setWater: function (w) { water = w || null; syncWater(true); },
      // drive obj[key] from dayValue → nightValue by nightFactor (e.g. mat.emissiveIntensity, lamp.intensity)
      addNightRamp: function (obj, key, dayValue, nightValue) {
        // Finite-ramp guard (2026-12-05): bad endpoints wrote NaN/Infinity straight into the
        // target (e.g. emissiveIntensity); a bad endpoint reads as the target's current value.
        var cur = +obj[key]; if (!isFinite(cur)) cur = 0;
        dayValue = +dayValue; if (!isFinite(dayValue)) dayValue = cur;
        nightValue = +nightValue; if (!isFinite(nightValue)) nightValue = cur;
        var R = { obj: obj, key: key, day: dayValue, night: nightValue }; ramps.push(R); obj[key] = nightRamp(lampFactor(ls.e == null ? 1 : ls.e), dayValue, nightValue);
        return function () { var i = ramps.indexOf(R); if (i >= 0) ramps.splice(i, 1); };
      },
      // convenience for emissive materials (canon Grid-city roof-edge strips / lamp heads): base × dayMul..nightMul
      addEmissive: function (mat, o) {
        o = o || {}; var base = o.base != null ? o.base : (mat.emissiveIntensity != null ? mat.emissiveIntensity : 1);
        return api.addNightRamp(mat, 'emissiveIntensity', base * (o.dayMul != null ? o.dayMul : 0.25), base * (o.nightMul != null ? o.nightMul : 1.6));
      },
      // Opt-in cloud silver-lining strength 0..1 (0 = previous shader exactly). Bad input is ignored.
      setCloudRim: function (v) { if (isFinite(v)) uniforms.uCloudRim.value = clamp(+v, 0, 1); return uniforms.uCloudRim.value; },
      setQuality: function (name) {
        var q = QUALITY[name] || QUALITY.MEDIUM;
        uniforms.uCloudOct.value = q.oct; uniforms.uStars2.value = q.stars2; shadowEvery = q.every;
        api.setShadowMapSize(Math.min(q.map, opts.shadowMapSize || 2048));
      },
      setShadowMapSize: function (n) {
        n = +n; if (!isFinite(n) || n <= 0) return;   // a bad size NaNs the texel snap + shadow map (2026-12-05)
        if (!shadowsOn || n === mapSize) return;
        mapSize = n; sunLight.shadow.mapSize.set(n, n);
        if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
      },
      get shadowMapSize() { return mapSize; },
      // per-realm planet emphasis for world-nightsky-extras (loop 5): eased multipliers in
      // [0.55, 1] for the gas/ice/ember planets; emerald home is 1/1/1 (unchanged sky).
      planetEmphasis: function () { return { gas: themeCur.planets.gas, ice: themeCur.planets.ice, ember: themeCur.planets.ember }; },
      get nightFactor() { return ls.night; },
      get dayFactor() { return ls.day; },
      get phase() { return phase; },
      get dayLengthMin() { return dayLenMin; },
      // mark a subtree as shadow caster/receiver (instanced meshes with world-sized bounds are never culled
      // from the shadow pass — prefer receive-only for those)
      enableShadowsOn: function (obj, o) {
        o = o || {}; var cast = o.cast !== false, recv = o.receive !== false;
        obj.traverse(function (m) { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; } });
      },
      stats: function () {
        return { time: +time.toFixed(4), phase: phase, night: +ls.night.toFixed(3), sunElev: +ls.e.toFixed(3), light: ls.moon ? 'moon' : 'sun',
          intensity: +ls.intensity.toFixed(3), cloudCover: +uniforms.uCloudCover.value.toFixed(3), cloudRim: uniforms.uCloudRim.value, shadowMap: shadowsOn ? mapSize : 0, shadowEvery: shadowEvery, dayLengthMin: dayLenMin, drawCalls: 1 };
      },
      dispose: function () {
        scene.remove(auroraGroup); auroraMat.dispose();
        scene.remove(mesh); mesh.geometry.dispose(); mat.dispose();
        if (ownSun) scene.remove(sunLight);
        if (ownTarget) scene.remove(sunLight.target);
        if (ownHemi) scene.remove(hemi);
        if (renderer && baseExposure != null) renderer.toneMappingExposure = baseExposure;
        listeners = []; ramps = [];
      }
    };
    uniforms.uMoonPhase.value = TWO_PI * frac(moonStart + time / moonDays);
    api.setQuality(opts.quality || (root && root.__quality) || 'MEDIUM');
    if (opts.themePalette) setThemePalette(opts.themePalette, { snap: true });   // WAVE2: a theme applied before the sky finished loading still owns the palette from frame one
    apply(null);
    syncWater(true);
    console.info('[sky-v4] ready · t', time.toFixed(3), '· day', dayLenMin, 'min · phase', phase, '· shadow', shadowsOn ? mapSize : 'off');
    return api;
  }

  build.pure = PURE;
  if (root) root.buildWorldSkyV4 = build;
  if (typeof module !== 'undefined' && module.exports) { module.exports = PURE; module.exports.build = build; }
})(typeof window !== 'undefined' ? window : null);
