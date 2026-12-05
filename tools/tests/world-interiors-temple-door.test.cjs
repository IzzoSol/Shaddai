'use strict';
/**
 * tools/tests/world-interiors-temple-door.test.cjs — static invariants for the
 * SHADDAI sky-temple door in public/world-interiors.js (2026-11-28 throne-room
 * entry lane): the throne room must stay reachable from the temple island —
 * door anchored to the temple (not the ground forum), Y-gated to deck altitude
 * like SHADDAI dialogue, threshold at the temple steps.
 * Run: node tools/tests/world-interiors-temple-door.test.cjs   (exits non-zero on failure)
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-interiors.js'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

test('SHADDAI is no longer skipped in the door table', () => {
  assert.ok(!/SHADDAI'\) continue/.test(src), 'SHADDAI door skip is back — throne room unreachable again');
  assert.ok(/var _isSkyTemple = String\(_ds\.code\)\.toUpperCase\(\) === 'SHADDAI'/.test(src), 'sky-temple door branch missing');
});

test('temple door anchors to the sky temple, not the ground forum [0,0]', () => {
  assert.ok(/_sky\.templeX/.test(src) && /_sky\.templeZ/.test(src), 'door does not read SHADDAI_SKY temple position');
  assert.ok(/: -250\)/.test(src), 'temple Z fallback (-250) missing for pre-elevators bake');
  assert.ok(/skySnapped/.test(src), 'lazy SHADDAI_SKY snap missing (interiors build before elevators)');
});

test('temple door is Y-gated to deck altitude, mirroring SHADDAI dialogue (y > 100)', () => {
  assert.ok(/var TEMPLE_DOOR_MIN_Y = 100;/.test(src), 'TEMPLE_DOOR_MIN_Y must stay 100 (dialogue gate)');
  assert.ok(/minY:\s+_isSkyTemple \? TEMPLE_DOOR_MIN_Y : null/.test(src), 'minY not wired to the temple door only');
  assert.ok(/if \(d\.minY != null && !\(py > d\.minY\)\) continue;/.test(src), 'Y-gate check missing in nearestDoor');
});

test('threshold fires at the temple steps (colonnade face + DOOR_EXTRA)', () => {
  assert.ok(/var TEMPLE_DOOR_R\s+= 46;/.test(src), 'TEMPLE_DOOR_R changed — re-derive from colonnade R 23 x scale 1.9');
  assert.ok(/_isSkyTemple \? TEMPLE_DOOR_R \+ DOOR_EXTRA/.test(src), 'temple threshold not colonnade + DOOR_EXTRA');
});

test('nearestDoor keeps the 2-arg contract (y falls back to playerPos.y)', () => {
  assert.ok(/function nearestDoor\(x, z, y\)/.test(src), 'nearestDoor lost its y parameter');
  assert.ok(/playerPos\.y/.test(src), 'playerPos.y fallback missing — existing 2-arg host calls would break');
});

console.log('world-interiors-temple-door: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
