'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)); } }

console.log('world-animations-polish');

test('interaction actions resolve to existing library clips', () => {
  const meta = JSON.parse(read('public/assets/anim/agent-clips.json'));
  const names = new Set(meta.clips.map((c) => c.name));
  const want = { pickup: 'Farm_Harvest', harvest: 'Farm_Harvest', storageOpen: 'Chest_Open', forgeWork: 'TreeChopping_Loop', plant: 'Farm_PlantSeed', water: 'Farm_Watering', carry: 'Walk_Carry_Loop', consume: 'Consume' };
  for (const [k, clip] of Object.entries(want)) {
    assert.strictEqual(meta.actions[k], clip, k);
    assert.ok(names.has(clip), clip + ' exists in clip library');
  }
});

test('animator exposes intent-based interaction playback without gameplay timing hooks', () => {
  const src = read('public/world-anim.js');
  assert.ok(src.includes('playInteraction'), 'playInteraction API');
  assert.ok(src.includes('interactionClip'), 'interactionClip API');
  assert.ok(src.includes("pickup: ['Farm_Harvest']"), 'pickup mapping');
  assert.ok(src.includes("storageOpen: ['Chest_Open']"), 'storage mapping');
  assert.ok(src.includes("forgeWork: ['TreeChopping_Loop']"), 'forge mapping');
  assert.ok(!/grantPickup|Sparks|meleeHit|onHitPlayer/.test(src.slice(src.indexOf('Interaction poses'), src.indexOf('var api ='))), 'interaction helper stays visual-only');
});

test('player interaction clips preload and pickup bend is slow-approach only', () => {
  const src = read('public/world-main.js');
  for (const clip of ['Farm_Harvest', 'Chest_Open', 'TreeChopping_Loop', 'Farm_PlantSeed', 'Farm_Watering', 'Walk_Carry_Loop', 'Consume']) assert.ok(src.includes("'" + clip + "'"), clip + ' preloaded');
  assert.ok(src.includes('window.__playPlayerInteraction'), 'host interaction entry point');
  assert.ok(src.includes("on('pickupStart'"), 'pickupStart listener');
  assert.ok(src.includes('requireSlow: true'), 'sprint-through pickups do not steal the gait');
});

test('mob pickup emits pickupStart at collect start and grant timing is unchanged', () => {
  const src = read('public/world-mobs.js');
  const start = src.indexOf("emit('pickupStart'");
  const grant = src.indexOf('if (grantPickup(p))');
  assert.ok(start > 0 && grant > start, 'pickupStart precedes grant');
  assert.ok(src.includes('p.ct += dt / 0.35'), 'collect flight duration unchanged');
  assert.ok(src.includes("emit('pickup', { item: p.item"), 'grant pickup event retained');
});

test('bot gait rate follows actual follow speed', () => {
  const src = read('public/world-bots.js');
  assert.ok(src.includes('speedMps'), 'actual speed tracked');
  assert.ok(src.includes('s.v = (s.v || 0) + (speedMps'), 'speed smoothed');
  assert.ok(src.includes('0.65 + s.v / 3.2'), 'mixer gait scaled by speed');
  assert.ok(src.includes('6.5 + Math.min(5, s.v * 0.9)'), 'procedural gait scaled by speed');
  assert.ok(src.includes('sp * dt'), 'follow movement speed unchanged');
});

test('interior work motion stays bounded and doors ease without changing travel time', () => {
  const P = require(path.join(ROOT, 'public/world-interiors-v3.js'));
  for (const role of ['smith', 'crafter', 'farmer', 'merchant', 'teacher', 'student', 'bartender']) {
    for (let i = 0; i < 240; i++) {
      const m = P.motionFor(role, i / 30, 1.7);
      assert.ok(m.armL >= -1.45 && m.armL <= -0.05, role + ' armL bound ' + m.armL);
      assert.ok(m.armR >= -1.45 && m.armR <= -0.05, role + ' armR bound ' + m.armR);
      assert.ok(Math.abs(m.headY) <= 0.15, role + ' head bound');
    }
  }
  const smithA = P.motionFor('smith', 0, 0).armR;
  const smithB = P.motionFor('smith', 1.0, 0).armR;
  assert.ok(smithB < smithA, 'smith lift/strike cycle moves through distinct poses');
  const src = read('public/world-interiors-v3.js');
  assert.ok(src.includes('doorEase = r.door * r.door * (3 - 2 * r.door)'), 'door smoothstep');
  assert.ok(src.includes('dt * 3'), 'door travel rate unchanged');
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
