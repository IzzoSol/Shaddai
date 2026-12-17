'use strict';
/* world-spectate.test.cjs — dashboard spectate wiring (2026-12-06):
 * spectate mode is detected the same way everywhere, the follow camera picks
 * the nearest live player and stays finite, and "watch, nothing saved" holds:
 * saves go inert and the dashboard snapshot is never overwritten.
 * Run: node tools/tests/world-spectate.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + (e && e.message)); } }

function mkWorld(search, store) {
  const ls = {
    _m: Object.assign({}, store || {}),
    getItem(k) { return k in this._m ? this._m[k] : null; },
    setItem(k, v) { this._m[k] = String(v); },
    removeItem(k) { delete this._m[k]; }
  };
  const el = () => ({ style: {}, textContent: '', remove() {}, appendChild() {} });
  const w = {
    location: { search: search || '' },
    localStorage: ls,
    document: { body: { appendChild() {} }, createElement: el, addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' },
    addEventListener() {}, removeEventListener() {},
    requestAnimationFrame() { return 1; }, cancelAnimationFrame() {},
    setTimeout, clearTimeout, setInterval, clearInterval, console
  };
  w.window = w;
  return w;
}
function load(w, file) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public', file), 'utf8'), w, { filename: file });
}

t('presence detects spectate from ?spectate=1 and from dashboard mode', () => {
  const a = mkWorld('?spectate=1'); load(a, 'world-presence.js');
  assert.strictEqual(a.WorldPresence.spectating(), true);
  const b = mkWorld('', { 'shaddai.mode': 'spectate' }); load(b, 'world-presence.js');
  assert.strictEqual(b.WorldPresence.spectating(), true);
  const c = mkWorld(''); load(c, 'world-presence.js');
  assert.strictEqual(c.WorldPresence.spectating(), false);
  const d = mkWorld('?spectate=colosseum', { 'shaddai.mode': 'spectate' }); load(d, 'world-presence.js');
  assert.strictEqual(d.WorldPresence.spectating(), false, 'colosseum cams own the camera');
});

t('nearestLive picks nearest fresh record, skips stale and non-finite', () => {
  const w = mkWorld('?spectate=1'); load(w, 'world-presence.js');
  const P = w.WorldPresence, now = 100000;
  const recs = {
    far: { id: 'far', cur: { x: 50, z: 0 }, lastSeen: now },
    near: { id: 'near', cur: { x: 3, z: 4 }, lastSeen: now },
    stale: { id: 'stale', cur: { x: 0, z: 0 }, lastSeen: now - P.TTL_MS - 1 },
    bad: { id: 'bad', cur: { x: NaN, z: 0 }, lastSeen: now }
  };
  assert.strictEqual(P._nearestLive(recs, 0, 0, now).id, 'near');
  assert.strictEqual(P._nearestLive({}, 0, 0, now), null);
});

t('camStep stays finite on huge/NaN inputs and converges', () => {
  const w = mkWorld('?spectate=1'); load(w, 'world-presence.js');
  const step = w.WorldPresence._camStep;
  let cam = step(null, 1e308, NaN, -1e308, 0, 0, 0, NaN);
  cam.pos.concat(cam.look).forEach((v) => assert.ok(isFinite(v), 'finite: ' + v));
  cam = step({ pos: [0, 10, 0], look: [0, 0, 0] }, 100, 10, 0, 100, 2, 0, 100);
  assert.ok(cam.pos[0] > 0 && cam.pos[0] < 100, 'moves toward target without snapping');
});

t('saves go inert in spectate (nothing saved)', () => {
  const w = mkWorld('?spectate=1'); load(w, 'world-saves.js');
  assert.strictEqual(w.ShdSaves.enabled, false);
  assert.strictEqual(w.ShdSaves.spectating, true);
  const w2 = mkWorld('', { 'shaddai.mode': 'spectate' }); load(w2, 'world-saves.js');
  assert.strictEqual(w2.ShdSaves.enabled, false);
});

t('dashboard-link publish never writes the snapshot while spectating', () => {
  const w = mkWorld('?spectate=1'); load(w, 'world-dashboard-link.js');
  assert.strictEqual(w.WorldLink.spectating(), true);
  assert.strictEqual(w.WorldLink.publish(true), null);
  assert.strictEqual(w.localStorage.getItem('shd_world_snapshot_v1'), null);
  const w2 = mkWorld(''); load(w2, 'world-dashboard-link.js');
  assert.strictEqual(w2.WorldLink.spectating(), false);
  w2.WorldLink.publish(true);
  assert.ok(w2.localStorage.getItem('shd_world_snapshot_v1'), 'normal play still publishes');
});

t('navi-chat flags spectate on sync', () => {
  const w = mkWorld('?spectate=1'); load(w, 'world-navi-chat.js');
  assert.strictEqual(w.WorldNaviChat._spectating(), true);
  const w2 = mkWorld(''); load(w2, 'world-navi-chat.js');
  assert.strictEqual(w2.WorldNaviChat._spectating(), false);
});

console.log('\nworld-spectate: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
