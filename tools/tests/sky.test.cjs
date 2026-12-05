'use strict';
/**
 * tools/tests/sky.test.cjs — pure-function tests for public/world-sky-v4.js (no THREE, no browser).
 * Run: node tools/tests/sky.test.cjs   (exits non-zero on failure)
 */
const path = require('path');
const assert = require('assert');
const S = require(path.join(__dirname, '..', '..', 'public', 'world-sky-v4.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
const N = 4000;

test('sun elevation rises monotonically midnight→noon, falls noon→midnight', () => {
  let prev = S.sunElevation(0);
  for (let i = 1; i <= N / 2; i++) { const e = S.sunElevation(i / N); assert.ok(e > prev, 'not rising at t=' + i / N); prev = e; }
  for (let i = N / 2 + 1; i <= N; i++) { const e = S.sunElevation(i / N); assert.ok(e < prev, 'not falling at t=' + i / N); prev = e; }
  assert.ok(Math.abs(S.sunElevation(0.25)) < 1e-9 && Math.abs(S.sunElevation(0.75)) < 1e-9, 'horizon at 0.25 / 0.75');
  assert.ok(S.sunElevation(0.5) > 0.9, 'noon high');
});

test('sunDirection is unit length and matches sunElevation (same path as world-water.js)', () => {
  for (let i = 0; i < 50; i++) {
    const t = i / 50, d = S.sunDirection(t);
    assert.ok(Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-9);
    assert.ok(Math.abs(d[1] - S.sunElevation(t)) < 1e-12);
  }
});

test('night factor: 1 at midnight, 0 at noon, within [0,1]', () => {
  assert.strictEqual(S.nightFactor(S.sunElevation(0)), 1);
  assert.strictEqual(S.nightFactor(S.sunElevation(0.5)), 0);
  for (let i = 0; i <= N; i++) { const n = S.nightFactor(S.sunElevation(i / N)); assert.ok(n >= 0 && n <= 1); }
});

test('phases run night → dawn → day → dusk → night', () => {
  const seq = [];
  for (let i = 0; i <= N; i++) { const p = S.phaseFor(i / N); if (seq[seq.length - 1] !== p) seq.push(p); }
  assert.deepStrictEqual(seq, ['night', 'dawn', 'day', 'dusk', 'night']);
  assert.strictEqual(S.phaseFor(0), 'night'); assert.strictEqual(S.phaseFor(0.5), 'day');
});

test('fog (= horizon) colour is continuous across the whole day incl. the midnight wrap', () => {
  // max per-step change, including the t=1 → t=0 wrap; a true jump would NOT shrink when the step halves
  function worstStep(n) {
    let prev = S.samplePalette(S.sunElevation(0)).hor.slice(), worst = 0;
    for (let i = 1; i <= n; i++) {
      const h = S.samplePalette(S.sunElevation((i % n) / n)).hor;
      for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(h[k] - prev[k]));
      prev = h.slice();
    }
    return worst;
  }
  const w1 = worstStep(20000), w2 = worstStep(40000);
  console.log('       max fog step Δ (linear): ' + w1.toFixed(5) + ' @1/20000 day (0.07 s real @24 min), ' + w2.toFixed(5) + ' @1/40000');
  assert.ok(w1 < 0.004, 'fog step too large ' + w1);
  assert.ok(w1 / w2 > 1.8, 'fog change does not scale with the step → discontinuity');
});

test('all palette channels are continuous (no key discontinuity)', () => {
  const keys = ['zen', 'hor', 'glow', 'cLit', 'cDark', 'hSky', 'hGnd'];
  let prev = JSON.parse(JSON.stringify(S.samplePalette(-1)));
  for (let i = 1; i <= 20000; i++) {
    const e = -1 + 2 * i / 20000, p = S.samplePalette(e);
    keys.forEach(k => { for (let c = 0; c < 3; c++) assert.ok(Math.abs(p[k][c] - prev[k][c]) < 0.01, k + ' jump at e=' + e); });
    ['warm', 'em', 'stars', 'fog'].forEach(k => assert.ok(Math.abs(p[k] - prev[k]) < 0.01, k + ' jump at e=' + e));
    prev = JSON.parse(JSON.stringify(p));
  }
});

const T = { sunMax: 2.4, moonFrac: 0.15, hemiDay: 1.05, hemiNight: 0.35, ambDay: 0.25, ambNight: 0.12, nightExposure: 0.8, moonIllum: 1 };
test('light: white-ish sun at noon, warm at dusk, blue moon ~15% at midnight, intensity continuous', () => {
  const noon = S.lightState(0.5, T), dusk = S.lightState(0.745, T), night = S.lightState(0, T);
  assert.ok(!noon.moon && Math.abs(noon.intensity - 2.4) < 1e-9);
  assert.ok(noon.color[2] / noon.color[0] > 0.8, 'noon near-white');
  assert.ok(!dusk.moon && dusk.color[0] > dusk.color[2] * 1.5, 'dusk warm');
  assert.ok(night.moon && night.color[2] > night.color[0], 'moon blue');
  assert.ok(Math.abs(night.intensity / 2.4 - 0.15) < 1e-9, 'moon 15%');
  assert.ok(night.dir[1] > 0 && noon.dir[1] > 0, 'light always from above');
  assert.ok(night.exposureMul < noon.exposureMul);
  let prev = S.lightState(0, T).intensity, worst = 0;
  for (let i = 1; i <= N; i++) { const I = S.lightState(i / N, T).intensity; worst = Math.max(worst, Math.abs(I - prev)); prev = I; }
  assert.ok(worst < 0.05, 'intensity jump ' + worst);
});

test('shadow frustum snapping is deterministic, on-grid and depth-preserving', () => {
  const texel = (2 * 60 * 7 / 1.8) / 2048;
  const dirs = [S.sunDirection(0.3), S.sunDirection(0.5), S.sunDirection(0.7), [0, 1, 0]];
  dirs.forEach(dir => {
    const c = [1234.567, 88.9, -4321.123];
    const a = S.snapShadowCenter(c, dir, texel), b = S.snapShadowCenter(c.slice(), dir, texel);
    assert.deepStrictEqual(a, b, 'deterministic');
    // light-space axes (same as the builder)
    let xx = dir[2], xz = -dir[0], xl = Math.hypot(xx, xz); if (xl < 1e-6) { xx = 1; xz = 0; xl = 1; } xx /= xl; xz /= xl;
    const x = [xx, 0, xz], y = [dir[1] * xz, dir[2] * xx - dir[0] * xz, -dir[1] * xx];
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const ga = dot(a, x) / texel, gb = dot(a, y) / texel;
    assert.ok(Math.abs(ga - Math.round(ga)) < 1e-6 && Math.abs(gb - Math.round(gb)) < 1e-6, 'on texel grid');
    assert.ok(Math.abs(dot(a, dir) - dot(c, dir)) < 1e-6, 'depth kept');
    assert.ok(Math.abs(dot(a, x) - dot(c, x)) <= texel / 2 + 1e-9 && Math.abs(dot(a, y) - dot(c, y)) <= texel / 2 + 1e-9, 'within half a texel');
    // sub-texel wobble of the player never moves the snapped frustum sideways
    const c2 = [c[0] + x[0] * texel * 0.01, c[1], c[2] + x[2] * texel * 0.01];
    const a2 = S.snapShadowCenter(c2, dir, texel);
    assert.ok(Math.abs(dot(a2, x) - dot(a, x)) < 1e-6 || Math.abs(Math.abs(dot(a2, x) - dot(a, x)) - texel) < 1e-6, 'whole-texel steps only');
  });
});

test('URL overrides ?time= / ?daylen=', () => {
  assert.deepStrictEqual(S.parseUrlOverrides('?map=v4&time=0.8&daylen=6'), { time: 0.8, daylen: 6 });
  assert.deepStrictEqual(S.parseUrlOverrides('?map=v4'), { time: null, daylen: null });
  assert.strictEqual(S.parseUrlOverrides('?time=1.25').time, 0.25);
  assert.strictEqual(S.parseUrlOverrides('?daylen=0').daylen, null);
});

test('night ramp (city emissive strips / lamps): day value at noon, night value at midnight, clamped', () => {
  assert.strictEqual(S.nightRamp(S.nightFactor(S.sunElevation(0.5)), 0.3, 1.6), 0.3);
  assert.strictEqual(S.nightRamp(S.nightFactor(S.sunElevation(0)), 0.3, 1.6), 1.6);
  assert.strictEqual(S.nightRamp(2, 0, 1), 1); assert.strictEqual(S.nightRamp(-1, 0, 1), 0);
});

test('theme palette tints daylight instead of pinning the noon sky black', () => {
  const themeBg = S.hexToLinear(0x03080f), noon = S.samplePalette(S.sunElevation(0.5));
  const skyBg = [0, 1, 2].map(i => noon.hor[i] + (noon.zen[i] - noon.hor[i]) * 0.45);
  const blended = S.themeDayColor(1, themeBg, skyBg);
  assert.ok(blended[2] > 0.25 && blended[2] > themeBg[2] * 20, 'noon background should read as daylight, got ' + blended);
  assert.deepStrictEqual(S.themeDayColor(0, themeBg, skyBg), themeBg, 'theme stays exact at night');
  assert.ok(Math.abs(S.themeDayBlend(1, 0.65, 2.4) - 2.19) < 1e-9, 'noon sun intensity follows the sky rig');
  assert.strictEqual(S.themeDayBlend(0, 0.65, 2.4), 0.65, 'night sun intensity keeps the theme value');
});

test('kelvin: 1900K warm, 6500K ~neutral', () => {
  const w = S.kelvinToLinear(1900), n = S.kelvinToLinear(6500);
  assert.ok(w[0] === 1 && w[2] < 0.1);
  assert.ok(n[0] > 0.95 && n[2] > 0.9);
});

test('clockState: one snapshot per phase, golden peaks at the horizon band only', () => {
  assert.strictEqual(S.clockState(0).phase, 'night');
  assert.strictEqual(S.clockState(0.5).phase, 'day');
  assert.ok(S.clockState(0.26).golden > 0.5, 'golden at dawn');
  assert.ok(S.clockState(0.74).golden > 0.5, 'golden at dusk');
  assert.ok(S.clockState(0.5).golden < 0.05 && S.clockState(0).golden < 0.05, 'no golden at noon/midnight');
  assert.strictEqual(S.clockState(0.5).hour, 12);
});

test('flicker: bounded by depth, steady at depth 0', () => {
  for (let i = 0; i < 200; i++) { const f = S.flicker(i * 0.37, 7, 0.12); assert.ok(f > 0.86 && f < 1.14, 'flicker out of bounds ' + f); }
  assert.strictEqual(S.flicker(3, 7, 0), 1);
});

test('readability: night floor never collapses to black; noon far brighter', () => {
  const T2 = { sunMax: 2.4, moonFrac: 0.15, hemiDay: 1.05, hemiNight: 0.5, ambDay: 0.25, ambNight: 0.2, nightExposure: 0.95, moonIllum: 1 };
  const mid = S.readability(0, T2), noon = S.readability(0.5, T2);
  assert.ok(mid > 0.02, 'midnight too dark ' + mid);
  assert.ok(noon > mid * 4, 'noon not clearly brighter');
  const aur = S.readability(0, T2, S.NIGHT_THEMES.emerald);
  assert.ok(aur > mid, 'aurora main light should lift the night, not darken it');
});

test('ground bounce + rig lift: night slopes read, day untouched, lift bounded (finish loop 2)', () => {
  const T2 = { sunMax: 2.4, moonFrac: 0.15, hemiDay: 1.05, hemiNight: 0.5, ambDay: 0.25, ambNight: 0.2, nightExposure: 0.95, moonIllum: 1 };
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const pal = S.samplePalette(-1), mid = S.hexToLinear(S.NIGHT_THEMES.emerald.aurora[1]), glow = S.hexToLinear(S.NIGHT_THEMES.emerald.glow);
  const gb = S.groundBounce(pal.hGnd, mid, glow, S.auroraLevel(1, 0.9), 1);
  assert.ok(lum(gb) > lum(pal.hGnd) * 20, 'midnight ground bounce should lift slope luminance far above the near-black palette ground, got ' + lum(gb));
  assert.ok(lum(gb) < lum(mid), 'bounce stays dimmer than the aurora sky it came from');
  assert.deepStrictEqual(S.groundBounce(pal.hGnd, mid, glow, 0, 0), pal.hGnd, 'day ground colour untouched (k=0)');
  const lift = S.auroraRigLift(0.9);
  // finish loop 3 raised the bounds (hemi 1+1.25al, ambient 1+0.8al, dir 0.85+0.95al) after the
  // loop-2 ground-level frame still read as silhouette in context; the mood bound below moved
  // 3× → 2.5× for the same reason (noon render irradiance is still ~5× the lifted night).
  assert.ok(lift.hemi > 2.0 && lift.hemi < 2.2 && lift.ambient > 1.6 && lift.dir > 1.6, 'bounded rig lift at emerald aurora level');
  assert.deepStrictEqual(S.auroraRigLift(0), { hemi: 1, ambient: 1, dir: 0.85 }, 'no aurora → no lift');
  assert.ok(S.auroraRigLift(5).hemi <= 2.25, 'lift clamps');
  const aur = S.readability(0, T2, S.NIGHT_THEMES.emerald), plain = S.readability(0, T2);
  assert.ok(aur > plain * 3, 'aurora night readability (incl. ground bounce) well above the plain night floor: ' + aur + ' vs ' + plain);
  assert.ok(S.readability(0.5, T2) > aur * 2.5, 'noon still clearly brighter than the lifted night (mood kept)');
  assert.ok(lum(gb) > 0.28, 'loop-3 ground bounce slope luminance raised, got ' + lum(gb));
  ['emerald', 'teal', 'amber', 'frost', 'rose', 'violet', 'canopy', 'deepwood', 'ember', 'bloom'].forEach(k => {
    assert.ok(S.readability(0, T2, S.NIGHT_THEMES[k]) > plain, k + ' night floor above plain');
  });
});

test('planet night themes: realms map to distinct glow families, unknown falls back to emerald', () => {
  assert.strictEqual(S.nightThemeFor('reef').key, 'teal');
  assert.strictEqual(S.nightThemeFor('snow').key, 'frost');
  assert.strictEqual(S.nightThemeFor('desert').key, 'amber');
  assert.strictEqual(S.nightThemeFor('city').key, 'emerald');
  assert.strictEqual(S.nightThemeFor('nowhere').key, 'emerald');
  // every shipped biome id maps explicitly (finish loop: arctic used to fall back to emerald)
  assert.strictEqual(S.nightThemeFor('grid').key, 'emerald');
  assert.strictEqual(S.nightThemeFor('arctic').key, 'frost');
  assert.strictEqual(S.nightThemeFor('ocean').key, 'teal');
  assert.strictEqual(S.nightThemeFor('void').key, 'violet');
  assert.strictEqual(S.nightThemeFor('suburb').key, 'rose');
  // finish loop 4: forest/darkforest/volcano/meadow no longer share the grid/desert/suburb sky
  assert.strictEqual(S.nightThemeFor('forest').key, 'canopy');
  assert.strictEqual(S.nightThemeFor('darkforest').key, 'deepwood');
  assert.strictEqual(S.nightThemeFor('volcano').key, 'ember');
  assert.strictEqual(S.nightThemeFor('meadow').key, 'bloom');
  const keys = Object.keys(S.NIGHT_THEMES);
  assert.ok(keys.length >= 5);
  keys.forEach(k => { const th = S.NIGHT_THEMES[k]; assert.strictEqual(th.aurora.length, 3); assert.ok(th.tint > 0 && th.auroraStrength > 0); });
  // every biome biomeAt() can return resolves to a DISTINCT family (loop 4 distinctness floor)
  const biomes = ['grid', 'void', 'desert', 'volcano', 'forest', 'suburb', 'meadow', 'ocean', 'darkforest', 'arctic'];
  const fams = biomes.map(b => S.nightThemeFor(b).key);
  assert.strictEqual(new Set(fams).size, biomes.length, 'realm night families must be distinct: ' + fams.join(','));
  // inner city stays emerald (the aurora-lit home glow is a ruling, not a variable)
  assert.strictEqual(S.nightThemeFor('grid').key, 'emerald');
});

test('auroraLevel: gone by day, full in deep night', () => {
  assert.strictEqual(S.auroraLevel(0, 0.9), 0);
  assert.ok(S.auroraLevel(1, 0.9) > 0.85);
  assert.ok(S.auroraLevel(0.5, 0.9) < S.auroraLevel(1, 0.9));
});

test('day patterns rotate by realm + day index and cover every pattern', () => {
  const seen = new Set();
  for (let d = 0; d < 5; d++) seen.add(S.dayPatternFor('reef', d).key);
  assert.strictEqual(seen.size, 5);
  assert.strictEqual(S.dayPatternFor('reef', 0).key, S.dayPatternFor('reef', 5).key);
  S.DAY_PATTERNS.forEach(p => assert.ok(p.cloud >= 0 && p.cloud <= 1 && p.tintK > 0));
});

test('lampFactor: lamps warm through the golden band, full after sunset, off at noon', () => {
  assert.strictEqual(S.lampFactor(S.sunElevation(0.5)), 0, 'noon lamps off');
  assert.strictEqual(S.lampFactor(S.sunElevation(0)), 1, 'midnight lamps full');
  const duskE = S.sunElevation(0.742);
  assert.ok(S.lampFactor(duskE) > 0.3, 'dusk lamps already warming, got ' + S.lampFactor(duskE));
  assert.ok(S.lampFactor(duskE) > S.nightFactor(duskE), 'lamp curve leads the deep-night factor at dusk');
  const dawnE = S.sunElevation(0.258);
  assert.ok(Math.abs(S.lampFactor(dawnE) - S.lampFactor(duskE)) < 0.05, 'dawn/dusk symmetric');
  let prev = 1;
  for (let i = 0; i <= 200; i++) { const e = -0.3 + i * 0.005; const f = S.lampFactor(e); assert.ok(f <= prev + 1e-12, 'monotonic in elevation'); prev = f; }
});

test('blendThemeStep: realm theme cross-fades instead of popping', () => {
  const em = S.themeStateOf(S.NIGHT_THEMES.emerald, S.dayPatternFor('grid', 0));
  const fr = S.themeStateOf(S.NIGHT_THEMES.frost, S.dayPatternFor('arctic', 0));
  const cur = JSON.parse(JSON.stringify(em));
  S.blendThemeStep(cur, fr, 0);
  assert.deepStrictEqual(cur, em, 'k=0 is identity');
  S.blendThemeStep(cur, fr, 0.5);
  assert.ok(Math.abs(cur.strength - (em.strength + fr.strength) / 2) < 1e-12, 'midpoint strength');
  assert.ok(cur.aurora[0][2] > em.aurora[0][2] && cur.aurora[0][2] < fr.aurora[0][2], 'midpoint colour between themes');
  for (let i = 0; i < 200; i++) S.blendThemeStep(cur, fr, 1 - Math.exp(-(1 / 60) / 1.5));
  assert.ok(Math.abs(cur.strength - fr.strength) < 0.01, 'easing converges to the target theme');
  S.blendThemeStep(cur, fr, 1);
  assert.ok(Math.abs(cur.tint - fr.tint) < 1e-12 && Math.abs(cur.cloud - fr.cloud) < 1e-12, 'k=1 lands on target');
  const over = JSON.parse(JSON.stringify(em)); S.blendThemeStep(over, fr, 5);
  assert.ok(Math.abs(over.strength - fr.strength) < 1e-12, 'k clamps at 1');
});

test('theme-locked nights: every shipped WAVE2 palette clears the night floor (finish loop 3)', () => {
  // Theme nights are theme-exact (no aurora lift on top), so the floor lives in the authored
  // palette. Parse the real palettes out of world-themes.js so this test tracks the shipped data.
  const fs = require('fs');
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-themes.js'), 'utf8');
  const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const keys = ['tron', 'snow', 'desert', 'ocean', 'void', 'neon', 'meadow'];
  keys.forEach(k => {
    const block = new RegExp('THEMES\\.' + k + ' = \\{[\\s\\S]*?lights: \\{([\\s\\S]*?)\\},\\n    ground:').exec(src);
    assert.ok(block, k + ' theme block found');
    const grab = (name, extra) => {
      const m = new RegExp(name + ':\\s*\\{ color: (0x[0-9a-fA-F]+)' + (extra ? ', groundColor: (0x[0-9a-fA-F]+)' : '') + ', intensity: ([0-9.]+)').exec(block[1]);
      assert.ok(m, k + ' ' + name + ' parsed');
      return extra ? { color: parseInt(m[1], 16), groundColor: parseInt(m[2], 16), intensity: parseFloat(m[3]) }
        : { color: parseInt(m[1], 16), intensity: parseFloat(m[2]) };
    };
    const pal = { sun: grab('sun'), hemi: grab('hemi', true), ambient: grab('ambient') };
    const r = S.themeNightReadability(pal);
    assert.ok(r >= 0.055, k + ' theme night readability ' + r.toFixed(4) + ' below the 0.055 floor');
    assert.ok(lum(S.hexToLinear(pal.hemi.groundColor)) >= 0.005, k + ' ground colour too black for slope read');
  });
  // the pre-loop-3 void palette (near-black) must fail the floor — the helper has teeth
  const oldVoid = { sun: { color: 0x4a48b0, intensity: 0.35 }, hemi: { color: 0x241048, groundColor: 0x020004, intensity: 0.85 }, ambient: { color: 0x0a0418, intensity: 0.5 } };
  assert.ok(S.themeNightReadability(oldVoid) < 0.055, 'old void palette should fail the floor');
  assert.strictEqual(S.themeNightReadability(null), 0, 'missing palette → 0');
  // theme-exact contract unchanged: at day 0 the palette value is returned verbatim
  assert.strictEqual(S.themeDayBlend(0, 0.5, 2.4), 0.5, 'theme night stays exact (no aurora lift on top)');
});

test('sky patterns: every family distinct + bounded, pattern rides the theme ease (finish loop 4)', () => {
  const sigs = new Set();
  Object.keys(S.NIGHT_THEMES).forEach(k => {
    const p = S.NIGHT_THEMES[k].pattern;
    assert.ok(p, k + ' carries a sky pattern');
    assert.ok(p.rays >= 60 && p.rays <= 240, k + ' rays bounded');
    assert.ok(p.sway >= 0.3 && p.sway <= 1.6, k + ' sway bounded');
    assert.ok(p.falloff >= 1.0 && p.falloff <= 2.6, k + ' falloff bounded');
    assert.ok(p.stars >= 0.5 && p.stars <= 1.8, k + ' star density bounded');
    assert.ok(p.band >= 0.3 && p.band <= 1.8, k + ' band bounded');
    sigs.add([p.rays, p.sway, p.falloff, p.stars, p.band].join('/'));
  });
  assert.strictEqual(sigs.size, Object.keys(S.NIGHT_THEMES).length, 'no two families share a sky pattern');
  // pattern cross-fades with the colours: midpoint between, converges, k=1 lands exactly
  const em = S.themeStateOf(S.NIGHT_THEMES.emerald, S.dayPatternFor('grid', 0));
  const dw = S.themeStateOf(S.NIGHT_THEMES.deepwood, S.dayPatternFor('darkforest', 0));
  const cur = JSON.parse(JSON.stringify(em));
  S.blendThemeStep(cur, dw, 0.5);
  assert.ok(Math.abs(cur.pattern.stars - (em.pattern.stars + dw.pattern.stars) / 2) < 1e-12, 'midpoint star density');
  assert.ok(cur.pattern.rays < em.pattern.rays && cur.pattern.rays > dw.pattern.rays, 'midpoint rays between themes');
  S.blendThemeStep(cur, dw, 1);
  assert.strictEqual(cur.pattern.rays, dw.pattern.rays, 'k=1 lands on target pattern');
  // a theme without an authored pattern falls back to the default, never undefined
  const bare = S.themeStateOf({ aurora: [0xffffff, 0xffffff, 0xffffff], glow: 0x000000, tint: 0.5, auroraStrength: 0.5 }, S.dayPatternFor('grid', 0));
  assert.deepStrictEqual(bare.pattern, S.DEFAULT_PATTERN);
});

test('planet emphasis: every family bounded, home unchanged, emphasis rides the theme ease (finish loop 5)', () => {
  const sigs = new Set();
  Object.keys(S.NIGHT_THEMES).forEach(k => {
    const pl = S.NIGHT_THEMES[k].planets;
    assert.ok(pl, k + ' carries planet emphasis');
    ['gas', 'ice', 'ember'].forEach(n => assert.ok(pl[n] >= 0.55 && pl[n] <= 1, k + ' ' + n + ' emphasis bounded (no planet vanishes)'));
    sigs.add([pl.gas, pl.ice, pl.ember].join('/'));
  });
  // the matching planet is fully emphasised in its home families; the inner city is untouched
  assert.deepStrictEqual(S.NIGHT_THEMES.emerald.planets, { gas: 1, ice: 1, ember: 1 }, 'emerald home sky unchanged');
  assert.strictEqual(S.NIGHT_THEMES.ember.planets.ember, 1, 'ember world leads the volcano sky');
  assert.strictEqual(S.NIGHT_THEMES.frost.planets.ice, 1, 'ice world leads the arctic sky');
  assert.strictEqual(S.NIGHT_THEMES.deepwood.planets.ice, 1, 'ice world leads the deepwood sky');
  assert.ok(sigs.size >= 8, 'families emphasise differently (' + sigs.size + ' distinct signatures)');
  // emphasis cross-fades with the colours: midpoint between, k=1 lands exactly
  const em = S.themeStateOf(S.NIGHT_THEMES.emerald, S.dayPatternFor('grid', 0));
  const fr = S.themeStateOf(S.NIGHT_THEMES.frost, S.dayPatternFor('arctic', 0));
  const cur = JSON.parse(JSON.stringify(em));
  S.blendThemeStep(cur, fr, 0.5);
  assert.ok(Math.abs(cur.planets.ember - (em.planets.ember + fr.planets.ember) / 2) < 1e-12, 'midpoint ember emphasis');
  assert.ok(cur.planets.gas < em.planets.gas && cur.planets.gas > fr.planets.gas, 'midpoint gas emphasis between themes');
  S.blendThemeStep(cur, fr, 1);
  assert.deepStrictEqual(cur.planets, fr.planets, 'k=1 lands on target emphasis');
  // a theme without authored emphasis falls back to the default, never undefined
  const bare = S.themeStateOf({ aurora: [0xffffff, 0xffffff, 0xffffff], glow: 0x000000, tint: 0.5, auroraStrength: 0.5 }, S.dayPatternFor('grid', 0));
  assert.deepStrictEqual(bare.planets, S.DEFAULT_PLANETS);
});

test('transition continuity: dawn/dusk sampled probes show no pops (finish loop 4)', () => {
  const T2 = { sunMax: 2.4, moonFrac: 0.15, hemiDay: 1.05, hemiNight: 0.5, ambDay: 0.25, ambNight: 0.2, nightExposure: 1.0, moonIllum: 1 };
  // sweep the full cycle at 1/2000-day steps (~0.7 s real at a 24 min day): lamp, directional
  // intensity, exposure and aurora level must all move in small steps — a pop would not shrink
  function worst(n) {
    let prev = null, w = { lamp: 0, inten: 0, expo: 0, aur: 0 };
    for (let i = 0; i <= n; i++) {
      const t = i / n, ls = S.lightState(t, T2);
      const cur = { lamp: S.lampFactor(ls.e), inten: ls.intensity, expo: ls.exposureMul, aur: S.auroraLevel(ls.night, 0.9) };
      if (prev) Object.keys(w).forEach(k => { w[k] = Math.max(w[k], Math.abs(cur[k] - prev[k])); });
      prev = cur;
    }
    return w;
  }
  const w1 = worst(2000), w2 = worst(4000);
  console.log('       worst steps @1/2000 day: lamp ' + w1.lamp.toFixed(4) + ' intensity ' + w1.inten.toFixed(4) + ' exposure ' + w1.expo.toFixed(4) + ' aurora ' + w1.aur.toFixed(4));
  // bounds are the measured continuous-curve steps at this sampling (steepest at the horizon
  // band); the scaling assertion below is the teeth — a true pop would NOT shrink when the
  // sampling step halves.
  assert.ok(w1.lamp < 0.03 && w1.inten < 0.08 && w1.expo < 0.01 && w1.aur < 0.09, 'a dawn/dusk step is pop-sized: ' + JSON.stringify(w1));
  assert.ok(w1.lamp / w2.lamp > 1.7 && w1.inten / w2.inten > 1.7 && w1.aur / w2.aur > 1.7, 'steps scale with sampling → continuous curves, not jumps');
  // sun→moon handover: intensity is ~0 at the switch, so the direction flip is invisible
  let flipI = null;
  for (let i = 1400; i <= 1600; i++) { const ls = S.lightState(i / 2000, T2); if (ls.moon) { flipI = ls.intensity; break; } }
  assert.ok(flipI !== null && flipI < 0.01, 'handover happens at zero intensity, got ' + flipI);
  // realm cross-fade per-frame bound at 60 fps (TAU 1.5 s): one step moves any pattern/colour
  // channel by at most the ease fraction of the remaining gap — no single-frame jump
  const a = S.themeStateOf(S.NIGHT_THEMES.emerald, S.dayPatternFor('grid', 0));
  const b = S.themeStateOf(S.NIGHT_THEMES.frost, S.dayPatternFor('arctic', 0));
  const cur = JSON.parse(JSON.stringify(a));
  const k = 1 - Math.exp(-(1 / 60) / 1.5);
  S.blendThemeStep(cur, b, k);
  assert.ok(Math.abs(cur.pattern.rays - a.pattern.rays) <= Math.abs(b.pattern.rays - a.pattern.rays) * k + 1e-9, 'pattern step bounded by the ease');
  assert.ok(Math.abs(cur.aurora[1][1] - a.aurora[1][1]) <= Math.abs(b.aurora[1][1] - a.aurora[1][1]) * k + 1e-9, 'colour step bounded by the ease');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
