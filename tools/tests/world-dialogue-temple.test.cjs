'use strict';
/**
 * tools/tests/world-dialogue-temple.test.cjs — SHADDAI dialogue talk-target
 * (2026-11-28 R2 wiring bundle): getSectorMap must point SHADDAI at the
 * sky-temple anchor (SHADDAI_SKY.templeX/Z, fallback 0,-250), never the stale
 * pre-move deck spot [95,0], and the altitude gate stays y > 100.
 * Run: node tools/tests/world-dialogue-temple.test.cjs (exits non-zero on failure)
 */
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

// Minimal DOM stub: buildWorldDialogue builds its panel at construction.
function el() {
  return {
    style: { setProperty() {} }, classList: { add() {}, remove() {} },
    addEventListener() {}, appendChild() {}, focus() {}, children: [],
    textContent: '', className: '', innerHTML: '', value: '', disabled: false,
  };
}
const byId = {};
const ctx = {
  console, setTimeout, clearTimeout,
  document: {
    createElement: () => el(),
    head: el(), body: el(),
    getElementById: (id) => byId[id] || (byId[id] = el()),
    addEventListener() {},
  },
  WORLD_LAYOUT: { sectors: [{ code: 'SHADDAI', pos: [0, 0] }, { code: 'ZEROX', pos: [100, 50] }] },
  SHADDAI_SKY: { templeX: 0, templeZ: -250, templeY: 216 },
};
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-dialogue.js'), 'utf8'), ctx);
const dlg = ctx.buildWorldDialogue({
  agents: [{ code: 'SHADDAI' }, { code: 'ZEROX' }],
  getPlayer: () => ({ x: 0, z: 0 }),
});

test('talk target fires at the sky temple (0,-250) at temple altitude', () => {
  const a = dlg.nearestAgent(0, -250, 216);
  assert.ok(a && a.code === 'SHADDAI', 'no SHADDAI at the temple');
  assert.ok(dlg.nearestAgent(0, -242, 216), 'no SHADDAI within talk radius of the temple');
});

test('stale deck spot [95,0] no longer offers SHADDAI', () => {
  assert.strictEqual(dlg.nearestAgent(95, 0, 216), null);
});

test('altitude gate unchanged: y > 100 required', () => {
  assert.strictEqual(dlg.nearestAgent(0, -250, 0), null, 'ground below temple must not offer SHADDAI');
  assert.strictEqual(dlg.nearestAgent(0, -250, 100), null, 'y=100 is not > 100');
  assert.ok(dlg.nearestAgent(0, -250, 101), 'y=101 must offer SHADDAI');
  assert.strictEqual(dlg.nearestAgent(0, -250), null, 'omitted y counts as ground');
});

test('anchor follows SHADDAI_SKY when elevators publish it', () => {
  ctx.SHADDAI_SKY = { templeX: 10, templeZ: -260, templeY: 216 };
  assert.ok(dlg.nearestAgent(10, -260, 216), 'target did not follow SHADDAI_SKY');
  assert.strictEqual(dlg.nearestAgent(0, -250, 216), null, 'old anchor still active after SHADDAI_SKY moved');
});

test('fallback anchor (0,-250) before SHADDAI_SKY exists', () => {
  delete ctx.SHADDAI_SKY;
  assert.ok(dlg.nearestAgent(0, -250, 216), 'fallback temple anchor missing');
});

test('other agents keep their sector targets at ground level', () => {
  const a = dlg.nearestAgent(100, 50, 0);
  assert.ok(a && a.code === 'ZEROX', 'ZEROX sector target broken');
});

test('source carries no stale [95,0] assignment', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-dialogue.js'), 'utf8');
  assert.ok(!/map\.SHADDAI\.x = 95/.test(src), 'stale x=95 assignment is back');
  assert.ok(/sky\.templeX/.test(src) && /sky\.templeZ/.test(src), 'SHADDAI_SKY anchor read missing');
  assert.ok(/: -250/.test(src), 'temple Z fallback (-250) missing');
  assert.ok(/ag\.code === 'SHADDAI' && !\(y > 100\)/.test(src), 'y > 100 gate changed');
});

console.log('world-dialogue-temple: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
