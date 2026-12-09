'use strict';
/**
 * tools/tests/world-glass-transmission.test.cjs — cheap-glass default for the
 * one instantiated transmission material on main (public/world-transit.js).
 * Default: MeshPhysicalMaterial transmission 0, opacity 0.35,
 * envMapIntensity 1.2, roughness 0.08. ?glass=hq restores transmission 0.6.
 * Run: node tools/tests/world-glass-transmission.test.cjs
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'public', 'world-transit.js'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

// Extract the glass material params object literal and evaluate it for a
// given GLASS_HQ value, so the exact params handed to MeshPhysicalMaterial
// are asserted, not just substrings.
function glassParams(glassHq) {
  const m = src.match(/glass: new THREE\.MeshPhysicalMaterial\((\{[^}]*\})\)/);
  assert.ok(m, 'glass MeshPhysicalMaterial literal not found');
  const THREE = { DoubleSide: 2 };
  return new Function('GLASS_HQ', 'THREE', 'return (' + m[1] + ');')(glassHq, THREE);
}

test('flag: GLASS_HQ is exactly ?glass=hq in location.search', () => {
  assert.ok(src.includes('var GLASS_HQ = /[?&]glass=hq\\b/.test(location.search);'),
    'GLASS_HQ flag line missing or changed');
  const re = /[?&]glass=hq\b/;
  assert.strictEqual(re.test('?time=0.5'), false);
  assert.strictEqual(re.test('?glass=hq'), true);
  assert.strictEqual(re.test('?time=0.5&glass=hq'), true);
  assert.strictEqual(re.test('?glass=hqx'), false);
  assert.strictEqual(re.test('?glass=cheap'), false);
});

test('default (no ?glass=hq): cheap glass params exact', () => {
  assert.deepStrictEqual(glassParams(false), {
    color: 0xbfe8ff, roughness: 0.08, metalness: 0, transmission: 0,
    transparent: true, opacity: 0.35, envMapIntensity: 1.2, side: 2,
  });
});

test('?glass=hq: transmission restored to 0.6, other params unchanged', () => {
  assert.deepStrictEqual(glassParams(true), {
    color: 0xbfe8ff, roughness: 0.08, metalness: 0, transmission: 0.6,
    transparent: true, opacity: 0.35, envMapIntensity: 1.2, side: 2,
  });
});

test('no other transit material changed (exact lines from main)', () => {
  const unchanged = [
    'concrete: new THREE.MeshStandardMaterial({ color: 0x1a1f27, roughness: 0.55, metalness: 0.35 }),',
    'white: new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.22, metalness: 0.25 }),',
    'gold: new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.3, metalness: 0.8, emissive: 0x3a2a08, emissiveIntensity: 0.4 }),',
    'rail: new THREE.MeshStandardMaterial({ color: 0x5fe0ff, emissive: 0x5fe0ff, emissiveIntensity: 1.6, roughness: 0.2 }),',
    'window: new THREE.MeshStandardMaterial({ color: 0x0b1a26, emissive: 0x5fe0ff, emissiveIntensity: 0.9, roughness: 0.1 }),',
  ];
  for (const line of unchanged) assert.ok(src.includes(line), 'changed or missing: ' + line);
});

test('audit: no other transmission material in public/*.js (vendor/dist/min excluded)', () => {
  const offenders = [];
  for (const name of fs.readdirSync(path.join(ROOT, 'public'))) {
    if (!name.endsWith('.js') || name.endsWith('.min.js')) continue;
    const text = fs.readFileSync(path.join(ROOT, 'public', name), 'utf8');
    text.split('\n').forEach((line, i) => {
      if (!/transmission\s*[:=]/.test(line)) return;
      if (name === 'world-transit.js' && line.includes('transmission: GLASS_HQ ? 0.6 : 0')) return;
      offenders.push(name + ':' + (i + 1) + ': ' + line.trim().slice(0, 120));
    });
  }
  assert.deepStrictEqual(offenders, [], 'unaudited transmission sites: ' + offenders.join(' | '));
});

console.log('\nworld-glass-transmission: ' + pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
