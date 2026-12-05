/* world-realm-styles.test.cjs — per-realm interior aesthetic identities (2026-11-28).
 * Every realm town interior and realm home must resolve to a realm-correct style set,
 * never silently fall back to the city obsidian/emerald default. */
'use strict';
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');
const IV3 = require(path.join(ROOT, 'public/world-interiors-v3.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)); }
}

console.log('world-realm-styles');

test('STYLE_DEF carries every per-realm + home style identity', () => {
  ['sand', 'farm', 'ice', 'void', 'forest', 'ocean', 'darkforest', 'meadow', 'forge', 'earth', 'cave', 'leaf', 'pod']
    .forEach(s => assert.ok(IV3.STYLE_DEF[s], 'missing style ' + s));
});

test('every realm-home recipe style resolves in STYLE_DEF (no silent city fallback)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/world-realm-homes.js'), 'utf8');
  const styles = [...src.matchAll(/R\['[a-z-]+'\] = \{[^}]*style: '([a-z]+)'/g)].map(m => m[1]);
  assert.ok(styles.length >= 6, 'home recipes found: ' + styles.length);
  styles.forEach(s => assert.ok(IV3.STYLE_DEF[s], 'home style ' + s + ' missing from STYLE_DEF'));
});

test('layout style: building override wins, recipe style next, default null', () => {
  const over = IV3.makeLayout({ id: 't-void', recipe: 'storefront-s', w: 13, d: 11, h: 4, style: 'void' }, null);
  assert.strictEqual(over.style, 'void');
  const sand = IV3.makeLayout({ id: 't-sand', recipe: 'sand-dome', w: 14, d: 9, h: 5.5 }, null);
  assert.strictEqual(sand.style, 'sand');
  const city = IV3.makeLayout({ id: 't-city', recipe: 'storefront-s', w: 13, d: 11, h: 4 }, null);
  assert.strictEqual(city.style, null);
});

test('realm-interiors maps every non-city station realm to a real style', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/world-realm-interiors.js'), 'utf8');
  const m = src.match(/REALM_STYLE = \{([^}]*)\}/);
  assert.ok(m, 'REALM_STYLE present');
  const map = {};
  [...m[1].matchAll(/(\w+): '(\w+)'/g)].forEach(x => { map[x[1]] = x[2]; });
  ['desert', 'arctic', 'void', 'forest', 'ocean', 'volcano', 'darkforest', 'meadow'].forEach(r => {
    assert.ok(map[r], 'realm ' + r + ' unmapped');
    assert.ok(IV3.STYLE_DEF[map[r]], 'style ' + map[r] + ' missing');
  });
  assert.ok(!map.suburb && !map.grid, 'suburb/grid keep the city default on purpose');
});

console.log('world-realm-styles: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
