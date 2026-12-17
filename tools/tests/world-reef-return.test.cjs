'use strict';
// node tools/tests/world-reef-return.test.cjs — signed Reef-side return portal to the Colosseum
// (Izzo 2026-12-16, SIM/held-local; lane G's named gap). E at the Reef City hub glass portal rides
// back via the tunnel-line water cutscene travelTo('colosseum', 'reef'), fade fallback entering the
// arena interior onto the metro pad. Return leg is ungated today (J menu reef->colosseum), so no
// lock/toll is invented; destination anchor missing/invalid = fail-closed, no move.
const path = require('path'), fs = require('fs'), assert = require('assert');
const T = require('./_three.cjs');
const PUB = path.join(__dirname, '..', '..', 'public');
const src = fs.readFileSync(path.join(PUB, 'world-reef-return.js'), 'utf8');
const html = fs.readFileSync(path.join(PUB, 'SHADDAI-WORLD-3D.html'), 'utf8');

const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} }))), set: (t, k, v) => { t[k] = v; return true; } });
global.window = global;
Object.defineProperty(global, 'location', { value: { search: '?reefreturn=0', origin: 'http://x' }, configurable: true, writable: true });
global.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), activeElement: null, body: { appendChild() {} } };
global.addEventListener = () => {};

const RR = require(path.join(PUB, 'world-reef-return.js'));
const U = RR.U, anchor = { x: -7678.5, z: 12745.25 };
const island = { x: 1000, z: 2000, U }, metro = { metroPad: [156, 100] };
const dest = RR.colosseumDest(island, metro);
const player = { x: 0, y: 0, z: 0 };
const toasts = [];
let travelCalls = [], travelOk = true, cutsceneReady = true, destOverride;
const scene = new T.Scene();
const api = RR.attach(T, {
  anchor, deckY: 30, parent: scene, listen: false, tickMs: 0,
  getPlayer: () => player, toast: m => toasts.push(m),
  dest: () => (destOverride !== undefined ? destOverride : dest),
  cutsceneReady: () => cutsceneReady,
  travel: () => { travelCalls.push(['colosseum', 'reef']); return travelOk; }
});
function standAtPad() { const p = api.padWorld(); player.x = p.x; player.z = p.z; player.y = 30; }

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

test('pure dest: metro pad world anchor; missing/invalid island/pad/scale = null', () => {
  assert.deepStrictEqual(dest, { x: 1000 + 156 * U, z: 2000 + 100 * U });
  for (const [i, m] of [[null, metro], [island, null], [island, {}], [{ x: NaN, z: 0, U }, metro],
    [{ x: 0, z: 0, U: 0 }, metro], [{ x: 0, z: 0, U: 'x' }, metro], [island, { metroPad: ['5', 2] }],
    [island, { metroPad: [Infinity, 0] }]])
    assert.strictEqual(RR.colosseumDest(i, m), null, JSON.stringify([i, m]));
});
test('pure decision: invalid dest fails closed, honest no-service text; no lock on return leg', () => {
  for (const d of [null, undefined, {}, { x: NaN, z: 1 }, { x: '5', z: 2 }, { x: Infinity, z: 0 }]) {
    const r = RR.returnDecision({ dest: d, cutscene: true });
    assert.strictEqual(r.allow, false, JSON.stringify(d)); assert.strictEqual(r.mode, 'no-dest'); assert.strictEqual(r.dest, null);
    assert.ok(/unavailable/.test(r.msg) && /No service claim/.test(r.msg));
  }
  const r1 = RR.returnDecision({ dest, cutscene: true });
  assert.deepStrictEqual([r1.allow, r1.mode, r1.dest], [true, 'cutscene', dest]);
  assert.strictEqual(RR.returnDecision({ dest, cutscene: false }).mode, 'fade');
  assert.ok(!/locked|visit 3 districts/.test(src), 'return leg must not invent the outbound lock');
});
test('portal/board/sign wired at hub plaza; pad inside the 44 m hub deck disc, clear of elevator', () => {
  const names = {}; api.group.traverse(o => { if (o.name) names[o.name] = (names[o.name] || 0) + 1; });
  for (const n of ['reef-return-portal', 'reef-colosseum-portal', 'reef-colosseum-portal-glass',
    'reef-colosseum-portal-rim', 'reef-colosseum-sign', 'reef-colosseum-board'])
    assert.strictEqual(names[n], 1, n);
  const pad = api.padWorld();
  assert.ok(Math.hypot(pad.x - anchor.x, pad.z - anchor.z) < 44 * U, 'pad on hub deck disc');
  assert.ok(Math.hypot(RR.PORTAL_OFF_M.x, RR.PORTAL_OFF_M.z) < 44, 'portal on hub deck disc');
  assert.ok(Math.hypot(RR.PORTAL_OFF_M.x - 22, RR.PORTAL_OFF_M.z) > 20, 'clear of hub elevator at +22 m');
  assert.ok(src.includes("travelTo('colosseum', 'reef')"), 'reuses tunnel-line cutscene with reef origin');
  assert.ok(html.includes('/world-reef-return.js?v='), 'script wired in world page');
});
test('board state honest across unavailable / active', () => {
  destOverride = null;
  assert.strictEqual(api.boardState().state, 'unavailable');
  assert.ok(/no service claim/.test(api.boardState().line3));
  destOverride = undefined;
  const s = api.boardState();
  assert.strictEqual(s.state, 'active'); assert.ok(/direct glass tunnel to the Colosseum/.test(s.line2));
});
test('E at portal, destination missing: consumed, honest toast, player does not move', () => {
  destOverride = null; standAtPad(); const before = { ...player }; toasts.length = 0; travelCalls = [];
  assert.strictEqual(api.useReturn(), true);
  assert.deepStrictEqual(player, before);
  assert.strictEqual(travelCalls.length, 0);
  assert.ok(toasts.some(m => /unavailable/.test(m) && /No service claim/.test(m)), toasts.join('|'));
  destOverride = undefined;
});
test('E away from portal: not consumed (other E handlers keep the key)', () => {
  player.x = anchor.x; player.z = anchor.z;   // arrival point, 14.5 m from the pad
  assert.strictEqual(api.useReturn(), false);
});
test('E at portal: rides via tunnel-line cutscene colosseum<-reef', () => {
  cutsceneReady = true; travelOk = true; travelCalls = []; standAtPad();
  assert.strictEqual(api.useReturn(), true);
  assert.deepStrictEqual(travelCalls, [['colosseum', 'reef']]);
});
test('cutscene travelTo origin: reef->colosseum resolves, unknown/same origin refused, default kept', () => {
  const els = []; const mk = () => { const e = { style: {}, innerHTML: '', children: [], parentNode: null, querySelector: () => null, addEventListener() {}, appendChild(c) { c.parentNode = e; e.children.push(c); return c; }, removeChild(c) { c.parentNode = null; } }; els.push(e); return e; };
  const savedDoc = global.document, savedSI = global.setInterval, savedST = global.setTimeout, savedRAF = global.requestAnimationFrame;
  global.document = { body: mk(), createElement: mk, addEventListener() {} };
  let ivs = []; global.setInterval = fn => { ivs.push(fn); return ivs.length; };
  const tos = []; global.setTimeout = fn => { tos.push(fn); return 1; };
  global.requestAnimationFrame = fn => fn();
  global.Navi = { toast() {} };
  delete require.cache[require.resolve(path.join(PUB, 'world-cutscene-travel.js'))];
  require(path.join(PUB, 'world-cutscene-travel.js'));
  const C = global.WorldCutsceneTravel;
  let pos = { x: anchor.x, z: anchor.z }; const tele = [], entered = [];
  C.init({ getPos: () => pos, teleport: (x, z) => { pos = { x, z }; tele.push([x, z]); },
    enter: c => entered.push(c), exit() {}, inside: () => false,
    layout: { stations: [{ id: 'central', pos: [0, 700] }] }, reef: () => anchor });
  global.COLOSSEUM_ISLAND = island; global.COLOSSEUM_METRO = metro;
  assert.strictEqual(C.travelTo('colosseum', 'nowhere'), false, 'unknown origin refused');
  assert.strictEqual(C.travelTo('colosseum', 'colosseum'), false, 'same origin/dest refused');
  try {
    assert.strictEqual(C.travelTo('colosseum', 'reef'), true, 'reef origin accepted');
    let batch = tos.splice(0); batch.forEach(f => f()); batch = tos.splice(0); batch.forEach(f => f());
    assert.deepStrictEqual(entered, ['COLOSSEUM'], 'arena interior entered');
    assert.deepStrictEqual(tele[tele.length - 1], [dest.x, dest.z], 'landed on metro pad');
    assert.strictEqual(C.travelTo('reef'), true, 'default colosseum origin kept (lane G)');
  } finally {
    global.document = savedDoc; global.setInterval = savedSI; global.setTimeout = savedST; global.requestAnimationFrame = savedRAF;
  }
});
test('no Sparks/balance/price touching in the return source', () => {
  assert.ok(!/ShdSparks|\.spend\(|sparksAdd|addSparks|TollSparks|TOLL_HOOK/i.test(src), 'realm code must not touch Sparks/balances or invent a toll');
});

(async () => {
  // fade fallback: cutscene refused -> enter arena interior, land exactly on the metro pad
  try {
    cutsceneReady = true; travelOk = false;
    let entered = null;
    const api2 = RR.attach(T, {
      anchor, deckY: 30, parent: new T.Scene(), listen: false, tickMs: 0,
      getPlayer: () => player, toast: m => toasts.push(m), dest: () => dest,
      cutsceneReady: () => true, travel: () => false,
      interiors: { isInside: () => false, enter: c => { entered = c; } }
    });
    const p = api2.padWorld(); player.x = p.x; player.z = p.z; player.y = 30;
    assert.strictEqual(api2.useReturn(), true);
    await new Promise(r => setTimeout(r, 900));
    assert.strictEqual(entered, 'COLOSSEUM', 'arena interior entered');
    assert.deepStrictEqual([player.x, player.z], [dest.x, dest.z], 'landed on metro pad');
    pass++; console.log('  ok  fade fallback enters arena and lands exactly on the metro pad');
  } catch (e) { fail++; console.log('  FAIL fade fallback\n       ' + e.message); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
