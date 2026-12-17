'use strict';
/* world-attack-fx tests: pure envelope/element/pose math. Visual layer only — asserts the module
 * carries no damage/balance fields and that telegraphs build before the strike frame. */
const assert = require('assert');
const fx = require('../../public/world-attack-fx.js');
let pass = 0, fail = 0;
function ok(name, fn) { try { fn(); pass++; console.log('ok -', name); } catch (e) { fail++; console.log('FAIL -', name, '-', e.message); } }

ok('elements cover the nine spell-bar elements', () => {
  ['fire', 'ice', 'wind', 'nature', 'sun', 'void', 'water', 'blade', 'storm'].forEach(e => {
    assert(fx.ELEMENTS[e], e + ' missing');
    assert(Number.isInteger(fx.ELEMENTS[e].color) && Number.isInteger(fx.ELEMENTS[e].glow), e + ' colors');
  });
});
ok('all 7 agents + 8 archetypes map to elements', () => {
  ['zerox', 'nexus', 'pikadon', 'oracle', 'turtle', 'quill', 'shaddai',
   'vanguard', 'ghost', 'artisan', 'oracle-arch', 'street-deity', 'gaia-link', 'psionic', 'harvester']
    .forEach(id => assert(fx.ELEMENTS[fx.elementFor(id)], id));
  assert.strictEqual(fx.elementFor('pikadon'), 'fire');
  assert.strictEqual(fx.elementFor('oracle'), 'void');
  assert.strictEqual(fx.elementFor('shaddai'), 'sun');
  assert.strictEqual(fx.elementFor('unknown-thing'), 'blade');
  assert.strictEqual(fx.elementFor('ice'), 'ice');
});
ok('archetype host codes resolve to their own element (FORGE-* + oracle-forge)', () => {
  const want = {
    'forge-vanguard': 'blade', 'forge-ghost': 'void', 'forge-artisan': 'fire',
    'forge-oracle': 'void', 'forge-street-deity': 'blade', 'forge-gaia-link': 'nature',
    'forge-psionic': 'void', 'forge-harvester': 'nature', 'oracle-forge': 'void'
  };
  Object.keys(want).forEach(code => {
    assert.strictEqual(fx.elementFor(code), want[code], code + ' element');
    assert.strictEqual(fx.patternForElement(code), fx.ELEMENTS[want[code]].pattern, code + ' pattern');
  });
  assert.strictEqual(fx.elementFor('forge-nobody'), 'blade', 'unknown forge code still falls back');
  assert.strictEqual(fx.elementFor('oracle'), 'void', 'council oracle unchanged');
});
ok('telegraph builds through windup and is full at the strike frame', () => {
  const a = fx.fxPhase(0.32, 0.16, 0.5, 0.0);
  const b = fx.fxPhase(0.32, 0.16, 0.5, 0.16);
  const c = fx.fxPhase(0.32, 0.16, 0.5, 0.319);
  assert.strictEqual(a.phase, 'windup'); assert.strictEqual(a.telegraph, 0); assert.strictEqual(a.slash, 0);
  assert(b.telegraph > a.telegraph && c.telegraph > b.telegraph, 'monotonic build');
  assert(c.telegraph > 0.99, 'full telegraph before contact');
});
ok('slash sweeps only inside the strike window', () => {
  const mid = fx.fxPhase(0.32, 0.16, 0.5, 0.40);
  assert.strictEqual(mid.phase, 'strike');
  assert(mid.slash > 0 && mid.slash < 1 && mid.flash > 0.5);
  const rec = fx.fxPhase(0.32, 0.16, 0.5, 0.60);
  assert.strictEqual(rec.phase, 'recover'); assert.strictEqual(rec.slash, 1);
  assert(rec.flash < mid.flash, 'flash decays in recover');
});
ok('envelope ends clean and tolerates junk input', () => {
  assert.strictEqual(fx.fxPhase(0.32, 0.16, 0.5, 5).done, true);
  assert.strictEqual(fx.fxPhase(0, 0, 0, -1).phase, 'windup');
  assert.strictEqual(fx.fxPhase(null, null, null, null).phase, 'windup');
});
ok('cast pose: windup raises, strike thrusts, recover settles', () => {
  const w0 = fx.castPose('windup', 0), w1 = fx.castPose('windup', 1);
  assert.strictEqual(w0.raise, 0); assert(w1.raise > 0.99 && w1.thrust === 0);
  const s1 = fx.castPose('strike', 1);
  assert(s1.thrust > 0.99 && s1.raise < w1.raise);
  const r1 = fx.castPose('recover', 1);
  assert.deepStrictEqual(r1, { raise: 0, twist: 0, dip: 0, thrust: 0 });
  assert.deepStrictEqual(fx.castPose('idle', 0.5), { raise: 0, twist: 0, dip: 0, thrust: 0 });
});
ok('module carries no damage or balance fields', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../public/world-attack-fx.js'), 'utf8');
  assert(!/\bdmg\b|\bdamage\b|\bstamina\b|\bhp\b/i.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'balance tokens found in code');
});
ok('sacred patterns vary by element and stay inside the telegraph radius', () => {
  assert.strictEqual(fx.patternForElement('nature'), 'seed-of-life');
  assert.strictEqual(fx.patternForElement('sun'), 'hexagram-golden');
  assert.strictEqual(fx.patternForElement('void'), 'torus-ring-stack');
  assert.strictEqual(fx.patternForElement('ice'), 'metatron-lattice');
  assert.strictEqual(fx.patternForElement('oracle'), 'torus-ring-stack');
  ['fire', 'ice', 'wind', 'nature', 'sun', 'void', 'water', 'blade', 'storm'].forEach(e => {
    const spec = fx.sacredPatternSpec(e);
    assert.strictEqual(spec.element, e);
    assert(spec.circles.length >= 4, e + ' circles');
    spec.circles.forEach(c => {
      let reach = 0;
      for (let i = 0; i <= 24; i++) {
        const a = c.start + (i / 24) * c.length;
        reach = Math.max(reach, Math.hypot(c.x + Math.sin(a) * c.r, c.z + Math.cos(a) * c.r));
      }
      assert(reach <= 1.001, e + ' drawn circle reach ' + reach);
      assert(c.r > 0 && c.length > 0, e + ' circle shape');
    });
    spec.segments.forEach(s => {
      assert(Math.hypot(s.x1, s.z1) <= 1.001 && Math.hypot(s.x2, s.z2) <= 1.001, e + ' segment bounds');
    });
  });
  assert(fx.sacredPatternSpec('nature').circles.length >= 7, 'seed of life circles');
  assert(fx.sacredPatternSpec('ice').segments.length >= 24, 'metatron lattice segments');
  assert(fx.sacredPatternSpec('void').circles.some(c => c.y > 0.09), 'torus stack height');
});
ok('attack fx source uses sacred geometry builders, not glyph-circle builders', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../public/world-attack-fx.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert(!/rune|sigil|pentagram|summoning|magicCircle|tickGeo|spokeGeo/i.test(src), 'old glyph-circle builder tokens found');
  assert(/sacredPatternSpec/.test(src) && /seed-of-life/.test(src) && /torus-ring-stack/.test(src), 'sacred builders missing');
});
ok('arc band geometry is well-formed with soft edge falloff', () => {
  const fakeT = {
    BufferGeometry: function () { this.attrs = {}; },
    Float32BufferAttribute: function (arr, n) { this.array = arr; this.itemSize = n; }
  };
  fakeT.BufferGeometry.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
  fakeT.BufferGeometry.prototype.setIndex = function (i) { this.index = i; };
  const g = fx.arcBandGeometry(fakeT, 1, 0.34, 2.4, 28);
  assert.strictEqual(g.attrs.position.array.length, 29 * 3 * 3);
  assert.strictEqual(g.attrs.color.array.length, 29 * 3 * 3);
  assert.strictEqual(g.index.length, 28 * 12);
  const mid = 14 * 3 * 3;
  assert.strictEqual(g.attrs.color.array[mid], 0, 'inner edge falls off');
  assert(g.attrs.color.array[mid + 3] > 0.99, 'center row carries the light');
  assert.strictEqual(g.attrs.color.array[mid + 6], 0, 'outer edge falls off');
});

ok('combat r3: spell bar has nine unique sacred slots and one selection', () => {
  const bar = fx.spellBarSpec('storm');
  assert.strictEqual(bar.length, 9);
  assert.strictEqual(new Set(bar.map(s => s.key)).size, 9);
  assert.strictEqual(bar.filter(s => s.selected).length, 1);
  assert.strictEqual(bar.find(s => s.selected).key, 'storm');
  assert.strictEqual(fx.patternForElement('storm'), 'vesica-spiral');
});
ok('combat r3: hit/kill fx specs layer beyond cast and stay visual-only', () => {
  const hit = fx.elementFxSpec('fire', 'hit'), kill = fx.elementFxSpec('fire', 'kill'), cast = fx.elementFxSpec('fire', 'cast');
  assert(hit.layerCount >= 7 && kill.layerCount >= 7 && cast.layerCount >= 7);
  assert(kill.scale > hit.scale && kill.moteCount > hit.moteCount);
  assert.strictEqual(kill.shockRing, true);
  assert(!('dmg' in hit) && !('damage' in kill) && !('hp' in cast));
});
ok('combat r4: spell bar carries window standard, labels, and key selection', () => {
  const bar = fx.spellBarSpec('storm');
  assert(bar.every(s => s.window === 'shd-window' && s.keyLabel === String(s.index + 1) && s.label && s.pattern));
  assert.strictEqual(fx.spellKeyIndex('1'), 0);
  assert.strictEqual(fx.spellKeyIndex('9'), 8);
  assert.strictEqual(fx.spellKeyIndex('0'), -1);
  assert.strictEqual(fx.spellKeyIndex('x'), -1);
});
ok('combat r4: cast/hit/kill specs add orbit, node bloom, and shock layers', () => {
  ['cast', 'hit', 'kill', 'cleave'].forEach(kind => {
    const spec = fx.elementFxSpec('storm', kind);
    assert(spec.layers.includes('orbit-ring'), kind + ' orbit');
    assert(spec.layers.includes('node-bloom'), kind + ' bloom');
    assert(spec.layers.includes('shock-ring'), kind + ' shock');
    assert.strictEqual(spec.layerCount, spec.layers.length);
    assert.strictEqual(spec.nodeBloom, true);
  });
  assert(fx.elementFxSpec('storm', 'kill').orbitCount > fx.elementFxSpec('storm', 'hit').orbitCount);
});

ok('attacks-improve: outcome feedback is distinct per outcome and visual-only', () => {
  const shapes = ['hit', 'block', 'parry', 'dodge', 'kill'].map(o => fx.outcomeFxSpec(o, 'zerox').shape);
  assert.strictEqual(new Set(shapes).size, 5, 'each outcome reads differently');
  const block = fx.outcomeFxSpec('block', 'pikadon'), parry = fx.outcomeFxSpec('parry', 'pikadon'), dodge = fx.outcomeFxSpec('dodge', 'pikadon');
  assert(block.hold === 1 && block.spin < parry.spin, 'block holds steady, parry snaps');
  assert(parry.counterSpin < 0 && dodge.spin > parry.spin, 'parry counter-rotates, dodge sweeps fastest');
  assert.strictEqual(fx.outcomeFxSpec('nonsense', 'zerox').outcome, 'hit', 'unknown outcome falls back to hit');
  ['hit', 'block', 'parry', 'dodge', 'kill'].forEach(o => {
    const s = fx.outcomeFxSpec(o, 'oracle');
    assert.strictEqual(s.visualOnly, true);
    assert(!('dmg' in s) && !('damage' in s) && !('hp' in s) && !('stamina' in s), o + ' carries no balance fields');
    assert.strictEqual(s.pattern, 'torus-ring-stack', o + ' keeps sacred pattern');
  });
});

ok('parry-wire: combat-core parried event drives the parry outcome, host wired', () => {
  const CC = require('../../public/world-combat-core.js');
  const f = CC.create({});
  let parried = null;
  f.on('hit', h => { if (h && h.parried) parried = h; });
  f.input('block');
  const r = f.hit({ dmg: 10, kind: 'melee' });
  assert.strictEqual(r.parried, true, 'fresh block raise parries');
  assert(parried && parried.dmg === 0, 'parried event emitted');
  f.step(1); // past the parry window
  const r2 = f.hit({ dmg: 10, kind: 'melee' });
  assert.strictEqual(r2.blocked, true, 'late hit is a block, not a parry');
  assert.strictEqual(fx.outcomeFxSpec('parry', 'zerox').outcome, 'parry');
  const host = require('fs').readFileSync(require('path').join(__dirname, '../../public/world-main.js'), 'utf8');
  assert(host.includes("_parryFighter.on('hit'"), 'host subscribes to the combat-core hit event');
  assert(host.includes("spawnOutcome({ outcome: 'parry'"), 'host spawns parry outcome FX');
  assert(host.includes('_parryFighter.step(dt)'), 'host steps the parry timer per frame');
  const page = require('fs').readFileSync(require('path').join(__dirname, '../../public/SHADDAI-WORLD-3D.html'), 'utf8');
  assert(page.includes('world-combat-core.js'), 'host page loads combat-core');
});

ok('PIKADON hammer smash: ground waves, cracks and dust are visual-only', () => {
  const spec = fx.hammerSmashSpec('pikadon');
  assert.strictEqual(spec.kind, 'hammer-smash'); assert.strictEqual(spec.element, 'fire'); assert.strictEqual(spec.waves, 3);
  assert.strictEqual(spec.crackReads, true); assert.strictEqual(spec.dust, true); assert.strictEqual(spec.visualOnly, true);
  assert(!('dmg' in spec) && !('damage' in spec) && !('hp' in spec) && !('stamina' in spec), 'smash spec carries no balance fields');
  const THREE = require('./_three.cjs');
  const scene = new THREE.Scene();
  const layer = fx.create({ THREE, scene });
  const smash = layer.spawnHammerSmash({ x: 0, y: 0, z: 0, agent: 'pikadon', windup: 0.05, strike: 0.18, recover: 0.55, scale: 1.5 });
  assert(smash.smash && smash.smash.rings.length === 3 && smash.smash.cracks && smash.smash.dust && smash.smash.flash, 'smash layers built');
  layer.update(0.06);
  const s0 = smash.smash.rings[0].scale.x;
  assert(smash.smash.rings[0].material.opacity > 0, 'first wave visible at strike');
  layer.update(0.08);
  assert(smash.smash.rings[0].scale.x > s0, 'ground wave expands from impact');
  assert(smash.smash.cracks.material.opacity > 0 && smash.smash.dust.material.opacity > 0, 'crack reads and dust read at impact');
  const host = require('fs').readFileSync(require('path').join(__dirname, '../../public/world-main.js'), 'utf8');
  assert(host.includes('fx.spawnHammerSmash'), 'agent host spawns hammer smash');
  assert(host.includes("which === 'heavy' && fx.spawnHammerSmash"), 'player heavy spawns hammer smash');
});

ok('attacks/movesets 2026-12-04: attack FX fails closed on non-finite numbers; valid envelopes unchanged', () => {
  assert(Object.values(fx.castPose('windup', NaN)).every(Number.isFinite), 'NaN pose finite');
  assert.strictEqual(fx.castPose('windup', NaN).raise, 0, 'NaN reads as pose start');
  assert.strictEqual(fx.fxPhase(Infinity, 0.16, 0.3, 10).done, true, 'Infinity windup completes');
  assert.strictEqual(fx.fxPhase(0.3, Infinity, 0.3, 10).done, true, 'Infinity strike completes');
  assert.strictEqual(fx.fxPhase(0.3, 0.16, Infinity, 10).done, true, 'Infinity recover completes');
  assert.strictEqual(fx.fxPhase(0.32, 0.16, 0.5, 0.16).phase, 'windup', 'valid envelope unchanged');
  const THREE = require('./_three.cjs');
  const layer = fx.create({ THREE, scene: new THREE.Scene() });
  const bad = layer.spawnCleave({ x: Infinity, y: 0, z: NaN, yaw: Infinity, scale: Infinity, radius: -3, windup: Infinity, strike: 0.16, recover: 0.3 });
  assert([bad.group.position.x, bad.group.position.y, bad.group.position.z, bad.group.rotation.y].every(Number.isFinite), 'spawn transform finite');
  assert(bad.scale > 0 && bad.radius > 0 && Number.isFinite(bad.radius), 'spawn scale/radius standard');
  for (let i = 0; i < 40; i++) layer.update(0.5);
  assert.strictEqual(layer.stats().active, 0, 'bad-duration effect disposes, never leaks');
  const good = layer.spawnHit({ x: 1, y: 0, z: 1 });
  layer.update(NaN); layer.update(Infinity); layer.update(-1);
  assert(Number.isFinite(good.spin) && Number.isFinite(good.t), 'bad dt freezes, never NaNs');
  layer.update(0.05);
  assert(good.t > 0, 'valid dt still advances after bad dt');
});

ok('attacks bounded durations 2026-12-06: huge finite durations/scales stay bounded; valid envelopes unchanged', () => {
  assert.strictEqual(fx.fxPhase(1e308, 0.16, 0.3, 31).done, true, 'huge windup completes');
  assert.strictEqual(fx.fxPhase(0.3, 1e308, 0.3, 31).done, true, 'huge strike completes');
  assert.strictEqual(fx.fxPhase(0.3, 0.16, 1e308, 31).done, true, 'huge recover completes');
  const capped = fx.fxPhase(1e308, 0.16, 0.3, 5);
  assert(capped.phase === 'windup' && capped.phaseT01 > 0.4 && capped.telegraph > 0, 'huge windup reads the capped envelope, not frozen at zero');
  assert.strictEqual(fx.fxPhase(0.32, 0.16, 0.5, 0.16).phase, 'windup', 'valid envelope unchanged');
  const THREE = require('./_three.cjs');
  const layer = fx.create({ THREE, scene: new THREE.Scene() });
  const huge = layer.spawnCleave({ x: 0, y: 0, z: 0, scale: 1e308, radius: 1e308, windup: 1e308, strike: 1e308, recover: 1e308 });
  assert(Number.isFinite(huge.scale) && huge.scale <= 10, 'huge scale capped');
  assert(Number.isFinite(huge.radius) && huge.radius <= 250, 'huge radius capped, never Infinity');
  for (let i = 0; i < 70; i++) layer.update(0.5);
  assert.strictEqual(layer.stats().active, 0, 'huge-duration effect disposes, never leaks');
});

ok('attack fluidity 2026-12-06: flash rises smoothly, no 0→1 snap at strike start', () => {
  const at0 = fx.fxPhase(0.3, 0.16, 0.3, 0.3);
  assert.strictEqual(at0.phase, 'strike');
  assert(at0.flash < 0.05, 'flash starts near 0, not snapped to 1: ' + at0.flash);
  let prev = 0, maxStep = 0;
  for (let i = 0; i <= 60; i++) { const f = fx.fxPhase(0.3, 0.16, 0.3, 0.3 + 0.16 * i / 60).flash; maxStep = Math.max(maxStep, Math.abs(f - prev)); prev = f; }
  assert(maxStep < 0.25, 'no per-frame flash jump > 0.25: ' + maxStep);
  const peak = fx.fxPhase(0.3, 0.16, 0.3, 0.3 + 0.16 * 0.15).flash;
  assert(peak > 0.9, 'flash still peaks on contact read: ' + peak);
  const endStrike = fx.fxPhase(0.3, 0.16, 0.3, 0.46).flash, startRecover = fx.fxPhase(0.3, 0.16, 0.3, 0.4601).flash;
  assert(Math.abs(endStrike - startRecover) < 0.02, 'strike→recover flash continuous');
});
ok('attack fluidity 2026-12-06: hit-stop dips and returns smoothly, bounded, fail-open', () => {
  assert.strictEqual(fx.hitStopScaleAt('hit', 0), 1, 'starts at full speed');
  assert(fx.hitStopScaleAt('hit', 0.03) < 0.2, 'dips near floor at midpoint');
  assert.strictEqual(fx.hitStopScaleAt('hit', 0.06), 1, 'back to full speed at window end');
  assert.strictEqual(fx.hitStopScaleAt('hit', 5), 1, 'outside window is normal speed');
  assert.strictEqual(fx.hitStopScaleAt('hit', NaN), 1, 'NaN elapsed fails open');
  assert.strictEqual(fx.hitStopScaleAt('dodge', 0.01), 1, 'dodge has no hit-stop');
  let prev = 1, maxStep = 0;
  for (let i = 0; i <= 120; i++) { const s = fx.hitStopScaleAt('kill', 0.11 * i / 120); maxStep = Math.max(maxStep, Math.abs(s - prev)); prev = s; }
  assert(maxStep < 0.1, 'time-scale never snaps: ' + maxStep);
  assert(fx.hitStopFor('kill').seconds <= 0.14 && fx.hitStopFor('bogus').seconds === fx.hitStopFor('hit').seconds, 'bounded, unknown outcome falls back to hit');
});

console.log(`world-attack-fx: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
