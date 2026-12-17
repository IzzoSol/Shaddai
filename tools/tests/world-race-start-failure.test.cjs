'use strict';
/* tools/tests/world-race-start-failure.test.cjs — regression suite pinning lane 14R3's
   race start async-failure propagation and lane 14R5's Navi-fallback + city-heights
   failure behaviour (public/world-main.js start path, loadCH, buildCircuit).
   Run: node tools/tests/world-race-start-failure.test.cjs

   Pinned contract (14R3): every __raceStart attempt reports its outcome exactly once —
   synchronously via the return value when it can, otherwise via o.onResult(ok, reason)
   plus a 'shaddai:race-start' CustomEvent {cid, ok, reason} when the lazy build settles.
   Reasons: 'builder-unavailable' | 'build-failed' | 'start-failed' | null (success).
   Readiness is proven by the track existing in __raceTracks (lobe aliases applied),
   never assumed. A failed core start leaves no race state (flags cleared, run stopped,
   mount/hover dismounted, board-path teleport undone, decks restored); a build failure
   touches no race state at all. One build + one start per pending circuit; every queued
   caller still receives the single outcome. The pending flag is always cleared, so a
   retry re-enters and rebuilds. Fee/refund handling stays with the caller — this suite
   pins the host contract the 03R10 refund packet's select wiring will consume, and pins
   select's CURRENT (pre-packet) fee contract so the packet landing flips it deliberately.

   Pinned contract (14R5, lane 14R6 extension): the Navi no-select fallback starts
   through __raceStart (never a direct run.start), so a deckless start on an unbuilt
   circuit is impossible — lazy builds, deck raising, failure cleanup, the pending
   queue and exactly-once outcome reporting all apply, with vehicle:'board' preserving
   the fallback's hoverboard ride (S2 ruling-pending: the lane 14R6 S-spec packet flips
   those ride assertions if Israel rules the fallback must rent a kart). A failed
   city-heights load is not memoised: loadCH clears its memo on rejection and on a
   falsy build result, so the next call retries script/fetch/raster; success stays
   memoised and concurrent callers share the in-flight promise. A city circuit without
   usable heights (topAt not a function) is not built at all, so readiness stays
   unproven and the start path reports build-failed instead of starting a
   clearance-less race (S1 ruling-pending: the packet flips the guard pins if Israel
   rules degraded decks must run). Non-city circuits never needed heights. The S4
   current behaviour (select present but open throws: the exception propagates, no
   fallback start) is pinned as ruling-pending so an S4 ruling flips it deliberately.

   Method: vm over REAL slices extracted from world-main.js (start path, loadCH,
   buildCircuit, Navi fallback; markers asserted) with host-contract stubs. If the
   markers move, this suite fails loudly instead of silently testing nothing. */
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'public', 'world-main.js'), 'utf8').split('\n');
const i0 = src.findIndex(l => l.includes('// RACE START with a chosen ride'));
const i1 = src.findIndex((l, i) => i > i0 && l.includes("addEventListener('keydown', function(e){ if(e.code === 'KeyR'"));
assert.ok(i0 >= 0 && i1 > i0, 'start-path slice markers found in world-main.js (update this suite if the start path moved)');
const slice = src.slice(i0, i1).join('\n');
console.log('slice: world-main.js lines ' + (i0 + 1) + '..' + i1 + ' (' + (i1 - i0) + ' lines)');
/* Lane 14R6: the 14R5 seams live outside the start-path slice (loadCH + buildCircuit in
   bootRaceTrack, the Navi fallback just above the start path), so extract them too —
   same markers as the 14R5 harness. */
const findFrom = (needle, from) => src.findIndex((l, i) => i >= (from || 0) && l.includes(needle));
const a0 = findFrom('let _chP = null;'), a1 = findFrom('return _chP; };', a0);
assert.ok(a0 >= 0 && a1 > a0, 'loadCH slice markers found in world-main.js (update this suite if loadCH moved)');
const b0 = findFrom('const buildCircuit = function(cid, CHx)'), b1 = findFrom('window.__raceBuild = { build: buildCircuit', b0);
assert.ok(b0 >= 0 && b1 > b0, 'buildCircuit slice markers found in world-main.js (update this suite if buildCircuit moved)');
const c0 = findFrom('window.NaviHooks.onRaceEnter = function'), c1 = findFrom("addEventListener('keydown', function(e){ if(e.code === 'KeyR'", c0);
assert.ok(c0 >= 0 && c1 > c0, 'Navi fallback slice markers found in world-main.js (update this suite if onRaceEnter moved)');
const slice5 = [
  src.slice(a0, a1 + 1).join('\n'),
  src.slice(b0, b1).join('\n'),
  src.slice(c0, c1).join('\n'),
  ';window.__t = { loadCH: loadCH, buildCircuit: buildCircuit };',
].join('\n');
console.log('14R5 slices: loadCH ' + (a0 + 1) + '..' + (a1 + 1) + ', buildCircuit ' + (b0 + 1) + '..' + b1 + ', navi+start ' + (c0 + 1) + '..' + c1);

class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }
const trackStub = () => ({ group: { visible: true, position: { y: 0 } }, surfaceAt: () => null, edgeAt: () => null });
function makeCtx(cfg) {
  cfg = cfg || {};
  const rec = { toasts: [], starts: [], stops: 0, events: [], builds: [], loadCHCalls: 0, rents: 0, wireEdges: 0, vehicles: [] };
  const playerPos = { x: 1, z: 2 };
  const run = {
    shipId: null, onCrate: null,
    startPose: () => ({ x: 100, z: 200, yaw: 0 }),
    setVehicle(v) { rec.vehicles.push(v); }, crates: () => [],
    start(cid, o) { rec.starts.push([cid, o]); if (cfg.runStart === 'throw') throw new Error('run.start boom'); return cfg.runStart === 'null' ? null : run; },
    stop() { rec.stops++; },
  };
  const hover = { _r: false, isRiding() { return this._r; }, dismount() { this._r = false; }, hide() {}, toggle() { this._r = true; }, mount() { this._r = true; }, setStyle() {} };
  const M = {
    raceAdapter: {}, _r: false,
    rentRace(id, x, z) { rec.rents++; if (cfg.rent === 'fail') return false; this._r = true; playerPos.x = x; playerPos.z = z; return true; },
    isRiding() { return this._r; }, dismount() { this._r = false; }, setRaceMode() {}, stow() {},
  };
  const builder = {
    loadCH: () => { rec.loadCHCalls++; return cfg.loadCH === 'reject' ? Promise.reject(new Error('heights boom')) : Promise.resolve({ topAt: () => 0 }); },
    build(cid) { rec.builds.push(cid); if (cfg.build === 'ok') ctx.__raceTracks[cid] = trackStub(); /* 'fail': buildCircuit swallowed the error, T stays empty */ },
  };
  const ctx = {
    console, CustomEvent, Promise, Math,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 1,
    setTimeout: (f) => { rec._t = f; return 1; },
    setInterval: () => 1,
    clearInterval: () => {}, clearTimeout: () => {},
    addEventListener: () => {},
    document: { getElementById: () => null, createElement: () => ({ style: {}, addEventListener() {} }), body: { appendChild() {} }, activeElement: null },
    THREE: {}, scene: {}, V4_U: 7 / 1.8,
    run, hover, playerPos, playerAvatar: {},
    Navi: { toast: m => rec.toasts.push(m) },
    dispatchEvent: e => { rec.events.push(e); return true; },
    __mountRide: cfg.noMount ? undefined : M,
    WorldHoverCars: cfg.noCars ? undefined : { TYPES: [{ id: 'pod' }] },
    __raceTracks: cfg.tracks || {},
    __cityHeights: null,
    __w3dDebug: {},
    __wireEdges: () => { rec.wireEdges++; },
    __prize: null,
    __raceBuild: cfg.noBuilder ? undefined : builder,
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(slice, ctx, { filename: 'world-main.start-slice.js' });
  return { ctx, rec, playerPos, M, hover, cfg, builder };
}
/* Lane 14R6: context over the REAL loadCH + buildCircuit + Navi-fallback/start slices
   (slice5), with the real builder wired the way bootRaceTrack wires it. Heights
   failure modes are cfg-driven: scriptFailOnce / fetchFail(+fetchOk recovery) /
   buildAsyncFailOnce / buildAsyncSeq (per-call outcomes: 'reject'|'null'|'malformed'|'ok'). */
function makeCtx5(cfg) {
  cfg = cfg || {};
  const rec = { toasts: [], starts: [], stops: 0, events: [], builds: [], trackCalls: [], fetchCalls: 0, loadScriptCalls: 0, buildAsyncCalls: 0, rents: 0, opens: [], warns: [] };
  const playerPos = { x: 1, z: 2 };
  const run = {
    shipId: null, onCrate: null,
    startPose: () => ({ x: 100, z: 200, yaw: 0 }),
    setVehicle() {}, crates: () => [],
    start(cid, o) { rec.starts.push([cid, o]); if (cfg.runStart === 'throw') throw new Error('run.start boom'); return cfg.runStart === 'null' ? null : run; },
    stop() { rec.stops++; },
  };
  const hover = { _r: false, isRiding() { return this._r; }, dismount() { this._r = false; }, hide() {}, toggle() { this._r = true; }, mount() { this._r = true; }, setStyle() {} };
  const M = {
    raceAdapter: {}, _r: false,
    rentRace(id, x, z) { rec.rents++; this._r = true; playerPos.x = x; playerPos.z = z; return true; },
    isRiding() { return this._r; }, dismount() { this._r = false; }, setRaceMode() {}, stow() {},
  };
  const CH = { topAt: () => 0 };
  const CIRCUITS = {}; ['meridian-8', 'meridian-8b', 'meridian-tri', 'quarter-loop', 'grid-ring', 'grand-course', 'plaza-cup', 'dragon-gate'].forEach(id => { CIRCUITS[id] = {}; });
  const ctx = {
    console: { log() {}, info() {}, warn: (...a) => rec.warns.push(a.join(' ')) },
    CustomEvent, Promise, Math,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 1,
    setTimeout: () => 1, setInterval: () => 1, clearInterval: () => {}, clearTimeout: () => {},
    addEventListener: () => {},
    document: { getElementById: () => null, createElement: () => ({ style: {}, addEventListener() {} }), body: { appendChild() {} }, activeElement: null },
    location: { search: '' },
    THREE: {}, scene: {}, V4_U: 7 / 1.8,
    run, hover, playerPos, playerAvatar: {},
    Navi: { toast: m => rec.toasts.push(m) },
    NaviHooks: {},
    dispatchEvent: e => { rec.events.push(e); return true; },
    __mountRide: M,
    WorldHoverCars: { TYPES: [{ id: 'pod' }] },
    WorldRace: { CIRCUITS },
    WorldRaceSelect: cfg.selectThrows ? { init() {}, open: o => { rec.opens.push(o); throw new Error('select open boom'); } } : (cfg.select ? { init() {}, open: o => rec.opens.push(o) } : undefined),
    __raceTracks: cfg.tracks || {},
    __cityHeights: cfg.cityHeights || null,
    __w3dDebug: {},
    __wireEdges: () => {},
    __prize: null,
    H: { groundAt: () => 0, addRideExtra() {} },
    _v4Water: null, GLTFLoader: function () {}, // globals buildCircuit closes over in world-main.js (let _v4Water at boot; GLTFLoader window global)
    BGU: { mergeGeometries: () => {} },
    _bootT: (n, f) => f(),
    _loadScript: () => { rec.loadScriptCalls++; return cfg.scriptFailOnce && rec.loadScriptCalls === 1 ? Promise.reject(new Error('script 404')) : Promise.resolve(); },
    fetch: () => { rec.fetchCalls++; return cfg.fetchFail && !cfg.fetchOk ? Promise.reject(new Error('net down')) : Promise.resolve({ json: () => Promise.resolve({ buildings: [] }) }); },
    WorldCityHeights: {
      buildAsync: () => {
        rec.buildAsyncCalls++;
        if (cfg.buildAsyncSeq && cfg.buildAsyncSeq.length) { const s = cfg.buildAsyncSeq.shift(); if (s === 'reject') return Promise.reject(new Error('raster boom')); if (s === 'null') return Promise.resolve(null); if (s === 'malformed') return Promise.resolve({}); return Promise.resolve(CH); }
        return cfg.buildAsyncFailOnce && rec.buildAsyncCalls === 1 ? Promise.reject(new Error('raster boom')) : Promise.resolve(CH);
      },
      build: () => CH,
    },
    buildRaceTrack: o => { rec.trackCalls.push(o); rec.builds.push(o.circuit); return cfg.trackBuild === 'null' ? null : trackStub(); },
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(slice5, ctx, { filename: 'world-main.14r5-slices.js' });
  ctx.__raceBuild = cfg.noBuilder ? undefined : { build: ctx.__t.buildCircuit, loadCH: ctx.__t.loadCH, BGU: ctx.BGU };
  return { ctx, rec, playerPos, M, hover, cfg, CH };
}
const flush = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)); };
const collect = () => { const r = []; return { r, fn: (ok, why) => r.push([ok, why]) }; };
let pass = 0, fail = 0;
const t = async (n, f) => { try { await f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e)); } };

(async () => {
  /* ---- synchronous (already-built / park) circuits ---- */

  await t('sync success: return true, onResult(true,null) exactly once, one shaddai:race-start event with {cid,ok,reason}', async () => {
    const { ctx, rec } = makeCtx({}); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod', onResult: c.fn });
    assert.strictEqual(r, true); assert.strictEqual(rec.starts.length, 1);
    assert.strictEqual(ctx.__raceActive, true); assert.strictEqual(ctx.__raceKart, true);
    assert.deepStrictEqual(c.r, [[true, null]]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].type, 'shaddai:race-start');
    assert.strictEqual(rec.events[0].detail.cid, 'plaza-cup'); assert.strictEqual(rec.events[0].detail.ok, true); assert.strictEqual(rec.events[0].detail.reason, null);
    await flush(); assert.deepStrictEqual(c.r, [[true, null]], 'outcome fired more than once');
  });

  await t('sync rent failure: return false, start-failed, no race state left (flags cleared, run stopped, player unmoved, mount not riding)', async () => {
    const { ctx, rec, playerPos, M } = makeCtx({ rent: 'fail' }); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod', onResult: c.fn });
    assert.strictEqual(r, false);
    assert.strictEqual(ctx.__raceActive, false, '__raceActive leaked true');
    assert.strictEqual(ctx.__raceKart, false, '__raceKart leaked true');
    assert.strictEqual(ctx.__freeRide, null);
    assert.ok(rec.stops >= 1, 'run.stop not called on failure');
    assert.strictEqual(M.isRiding(), false);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.reason, 'start-failed');
  });

  await t('sync kart start with no mount system: start-failed, clean state', async () => {
    const { ctx, rec } = makeCtx({ noMount: true }); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod', onResult: c.fn });
    assert.strictEqual(r, false); assert.strictEqual(rec.starts.length, 0);
    assert.strictEqual(ctx.__raceActive, false); assert.strictEqual(ctx.__raceKart, false);
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
  });

  await t('sync run.start null (board path): start-failed, board teleport undone, flags cleared', async () => {
    const { ctx, rec, playerPos } = makeCtx({ noCars: true, runStart: 'null' }); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { onResult: c.fn });
    assert.strictEqual(r, false);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2], 'board-path teleport not undone');
    assert.strictEqual(ctx.__raceActive, false);
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
  });

  await t('sync run.start throws: caught, start-failed, teleport undone, clean state', async () => {
    const { ctx, playerPos } = makeCtx({ noCars: true, runStart: 'throw' }); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { onResult: c.fn });
    assert.strictEqual(r, false);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.strictEqual(ctx.__raceActive, false);
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
  });

  await t('free ride: success without run.start, __freeRide set, onResult(true)', async () => {
    const { ctx, rec } = makeCtx({}); const c = collect();
    const r = ctx.__raceStart('plaza-cup', { free: true, onResult: c.fn });
    assert.strictEqual(r, true); assert.strictEqual(rec.starts.length, 0, 'free ride must not start a race run');
    assert.ok(ctx.__freeRide && ctx.__freeRide.cid === 'plaza-cup');
    assert.deepStrictEqual(c.r, [[true, null]]);
  });

  await t('failed re-start during an active race ends the previous race cleanly', async () => {
    const h = makeCtx({}); const { ctx, rec } = h;
    assert.strictEqual(ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod' }), true);
    assert.strictEqual(ctx.__raceActive, true);
    const stopsBefore = rec.stops;
    h.cfg.rent = 'fail';
    assert.strictEqual(ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod' }), false);
    assert.strictEqual(ctx.__raceActive, false, 'previous race left active after failed re-start');
    assert.ok(rec.stops > stopsBefore, 'previous run not stopped');
  });

  await t('caller without onResult (existing fee-free callers): no throw, event still dispatched', async () => {
    const { ctx, rec } = makeCtx({});
    assert.strictEqual(ctx.__raceStart('plaza-cup', { ais: 5 }), true);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.ok, true);
  });

  await t('throwing onResult does not break the start or the return value', async () => {
    const { ctx, rec } = makeCtx({});
    const r = ctx.__raceStart('plaza-cup', { vehicle: 'kart-pod', onResult: () => { throw new Error('caller boom'); } });
    assert.strictEqual(r, true); assert.strictEqual(ctx.__raceActive, true); assert.strictEqual(rec.starts.length, 1);
  });

  /* ---- lazy build path ---- */

  await t('builder unavailable: synchronous false + builder-unavailable + toast, no pending entry, no start', async () => {
    const { ctx, rec } = makeCtx({ noBuilder: true }); const c = collect();
    const r = ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn });
    assert.strictEqual(r, false, 'builder-unavailable must surface synchronously so existing caller failure branches fire');
    assert.strictEqual(rec.starts.length, 0);
    assert.deepStrictEqual(c.r, [[false, 'builder-unavailable']]);
    assert.ok(rec.toasts.some(m => /builder still loading/i.test(m)), 'no builder toast: ' + JSON.stringify(rec.toasts));
    assert.ok(!ctx.__raceStartPending['meridian-8'], 'pending entry leaked');
  });

  await t('lazy build success: immediate true, no start before settle, then one start + onResult(true), pending cleared', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' }); const c = collect();
    const r = ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn });
    assert.strictEqual(r, true); assert.strictEqual(rec.starts.length, 0, 'started before build settled');
    assert.deepStrictEqual(c.r, [], 'outcome reported before build settled');
    await flush();
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(ctx.__raceActive, true);
    assert.deepStrictEqual(c.r, [[true, null]]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.ok, true);
    assert.ok(!ctx.__raceStartPending['meridian-8'], 'pending entry leaked');
    await flush(); assert.deepStrictEqual(c.r, [[true, null]], 'outcome fired more than once');
  });

  await t('build failure (build swallows error, track absent): NO deckless start, build-failed + toast, player unmoved, pending cleared', async () => {
    const { ctx, rec, playerPos } = makeCtx({ build: 'fail' }); const c = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn }), true);
    await flush();
    assert.strictEqual(rec.starts.length, 0, 'race started without a track deck');
    assert.ok(!ctx.__raceActive, 'race active after failed build');
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.ok(rec.toasts.includes('Track failed to build'), 'no failure toast: ' + JSON.stringify(rec.toasts));
    assert.deepStrictEqual(c.r, [[false, 'build-failed']]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.reason, 'build-failed');
    assert.ok(!ctx.__raceStartPending['meridian-8'], 'pending entry leaked');
  });

  await t('build failure preserves prior race state (core never ran)', async () => {
    const { ctx, rec } = makeCtx({ build: 'fail' });
    ctx.__raceActive = true; ctx.__raceKart = true; // sentinel: a race already in progress elsewhere
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' });
    await flush();
    assert.strictEqual(rec.starts.length, 0);
    assert.strictEqual(ctx.__raceActive, true, 'build failure must not clear prior race state');
    assert.strictEqual(ctx.__raceKart, true);
  });

  await t('build failure via loadCH rejection: build-failed, no start', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok', loadCH: 'reject' }); const c = collect();
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 0); assert.deepStrictEqual(rec.builds, []);
    assert.deepStrictEqual(c.r, [[false, 'build-failed']]);
  });

  await t('lazy build ok but rent fails: start-failed + toast, flags cleared, no start', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok', rent: 'fail' }); const c = collect();
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 0);
    assert.strictEqual(ctx.__raceActive, false, '__raceActive leaked true');
    assert.ok(rec.toasts.includes('Could not start the race'), 'no start-failure toast: ' + JSON.stringify(rec.toasts));
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
  });

  await t('lazy build ok but run.start null: start-failed, clean state', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok', noCars: true, runStart: 'null' }); const c = collect();
    ctx.__raceStart('meridian-8', { onResult: c.fn });
    await flush();
    assert.strictEqual(ctx.__raceActive, false);
    assert.deepStrictEqual(c.r, [[false, 'start-failed']]);
  });

  await t('GO after build settled: sync path, no rebuild', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' });
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }); await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8']);
    const c = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn }), true);
    assert.deepStrictEqual(c.r, [[true, null]], 'settled circuit must report synchronously');
    assert.deepStrictEqual(rec.builds, ['meridian-8'], 'settled circuit rebuilt');
  });

  /* ---- double GO / concurrency ---- */

  await t('double GO while build pending: one build, one start, both callers notified exactly once, first caller options win', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' }); const a = collect(), b = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', ais: 3, onResult: a.fn }), true);
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', ais: 7, onResult: b.fn }), true);
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8'], 'circuit built more than once');
    assert.strictEqual(rec.starts.length, 1, 'run.start called ' + rec.starts.length + ' times');
    assert.strictEqual(rec.starts[0][1].ais, 3, 'queued caller options must not replace the first caller');
    assert.deepStrictEqual(a.r, [[true, null]]); assert.deepStrictEqual(b.r, [[true, null]]);
    assert.strictEqual(rec.events.length, 2, 'one outcome event per caller');
  });

  await t('double GO with build failure: both callers get build-failed, zero starts, pending cleared', async () => {
    const { ctx, rec } = makeCtx({ build: 'fail' }); const a = collect(), b = collect();
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: a.fn });
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: b.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 0);
    assert.deepStrictEqual(a.r, [[false, 'build-failed']]); assert.deepStrictEqual(b.r, [[false, 'build-failed']]);
    assert.ok(!ctx.__raceStartPending['meridian-8']);
  });

  await t('concurrent GO on different circuits: each builds and starts independently', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' }); const a = collect(), b = collect();
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: a.fn });
    ctx.__raceStart('quarter-loop', { vehicle: 'kart-pod', onResult: b.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 2);
    assert.deepStrictEqual(rec.builds.slice().sort(), ['meridian-8', 'quarter-loop']);
    assert.deepStrictEqual(a.r, [[true, null]]); assert.deepStrictEqual(b.r, [[true, null]]);
  });

  await t('throwing onResult on first queued caller does not starve the second', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' }); const b = collect();
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: () => { throw new Error('caller boom'); } });
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: b.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 1);
    assert.deepStrictEqual(b.r, [[true, null]]);
  });

  /* ---- lobe aliases ---- */

  await t('lobe alias, base already built: alias wired without a rebuild, race starts under the lobe cid', async () => {
    const base = trackStub();
    const { ctx, rec } = makeCtx({ tracks: { 'meridian-8': base } });
    ctx.__raceStart('meridian-8-lobe-n', { vehicle: 'kart-pod' });
    await flush();
    assert.strictEqual(ctx.__raceTracks['meridian-8-lobe-n'], base, 'lobe alias missing');
    assert.deepStrictEqual(rec.builds, [], 'base rebuilt for a lobe request');
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(rec.starts[0][0], 'meridian-8-lobe-n');
  });

  await t('lobe alias, base missing: base built once, both lobes aliased, race starts', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' });
    ctx.__raceStart('meridian-8-lobe-s', { vehicle: 'kart-pod' });
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8']);
    assert.strictEqual(ctx.__raceTracks['meridian-8-lobe-s'], ctx.__raceTracks['meridian-8']);
    assert.strictEqual(ctx.__raceTracks['meridian-8-lobe-n'], ctx.__raceTracks['meridian-8']);
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(rec.starts[0][0], 'meridian-8-lobe-s');
  });

  await t('lobe alias, base build fails: lobe request gets build-failed, no start', async () => {
    const { ctx, rec } = makeCtx({ build: 'fail' }); const c = collect();
    ctx.__raceStart('meridian-8-lobe-n', { vehicle: 'kart-pod', onResult: c.fn });
    await flush();
    assert.strictEqual(rec.starts.length, 0);
    assert.deepStrictEqual(c.r, [[false, 'build-failed']]);
  });

  await t('meridian-8b without meridian-8: meridian-8 built first, then 8b, race starts', async () => {
    const { ctx, rec } = makeCtx({ build: 'ok' });
    ctx.__raceStart('meridian-8b', { vehicle: 'kart-pod' });
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8', 'meridian-8b']);
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(rec.starts[0][0], 'meridian-8b');
  });

  /* ---- retry ---- */

  await t('retry after build failure rebuilds and starts', async () => {
    const h = makeCtx({ build: 'fail' }); const { ctx, rec } = h;
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }); await flush();
    assert.strictEqual(rec.starts.length, 0);
    h.cfg.build = 'ok';
    const c = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod', onResult: c.fn }), true);
    await flush();
    assert.strictEqual(rec.starts.length, 1, 'retry after failed build did not start');
    assert.deepStrictEqual(c.r, [[true, null]]);
    assert.deepStrictEqual(rec.builds, ['meridian-8', 'meridian-8'], 'retry must re-enter the lazy branch and rebuild');
  });

  await t('retry after lazy start failure starts once the blocker clears', async () => {
    const h = makeCtx({ build: 'ok', rent: 'fail' }); const { ctx, rec } = h;
    ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }); await flush();
    assert.strictEqual(rec.starts.length, 0); assert.strictEqual(ctx.__raceActive, false);
    h.cfg.rent = 'ok';
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }), true);
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(ctx.__raceActive, true);
  });

  await t('retry after builder-unavailable starts once the builder loads', async () => {
    const h = makeCtx({ noBuilder: true, build: 'ok' }); const { ctx, rec } = h;
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }), false);
    ctx.__raceBuild = h.builder;
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'kart-pod' }), true);
    await flush();
    assert.strictEqual(rec.starts.length, 1);
  });

  /* ---- __ensureRaceTracks readiness proof ---- */

  await t('__ensureRaceTracks: false without builder, false when build yields no track, true when track exists', async () => {
    const noB = makeCtx({ noBuilder: true });
    assert.strictEqual(await noB.ctx.__ensureRaceTracks(['meridian-8']), false);
    const bad = makeCtx({ build: 'fail' });
    assert.strictEqual(await bad.ctx.__ensureRaceTracks(['meridian-8']), false, 'readiness assumed instead of proven');
    const good = makeCtx({ build: 'ok' });
    assert.strictEqual(await good.ctx.__ensureRaceTracks(['meridian-8']), true);
    assert.strictEqual(await good.ctx.__ensureRaceTracks(['meridian-8-lobe-n']), true, 'lobe readiness must apply aliases');
  });

  /* ---- select fee contract (pre-03R10-packet pin) ---- */

  await t('select contract pin: sync false fires the existing refund add; sync true does not; select passes no onResult yet (03R10 packet flips this deliberately)', async () => {
    const adds = [], spends = [], seen = [];
    const stubEl = () => ({ style: {}, innerHTML: '', appendChild(c) { return c; }, remove() {}, addEventListener() {}, querySelector() { return stubEl(); }, set onclick(f) {} });
    const win = { addEventListener() {}, Navi: { toast() {} }, ShdSparks: { get: () => 1000, spend: (n, k, w) => { spends.push([n, k, w]); return true; }, add: (n, k, w) => adds.push([n, k, w]) }, __raceStart: (cid, o) => { seen.push(o); return false; } };
    win.document = { createElement: stubEl, body: stubEl() };
    const c2 = { window: win, document: win.document, Math, console, setTimeout: f => { f(); return 0; } };
    vm.createContext(c2);
    for (const f of ['world-race.js', 'world-race-select.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), c2);
    win.WorldRaceSelect._test.go({ cid: 'plaza-cup', ride: 'kart-pod' });
    assert.deepStrictEqual(spends, [[25, 'race-entry', 'plaza-cup']]);
    assert.deepStrictEqual(adds, [[25, 'race-refund', 'start failed']], 'sync-fail refund branch changed');
    assert.strictEqual(seen[0].onResult, undefined, 'select now passes onResult — update this pin with the 03R10 wiring');
    adds.length = 0; win.__raceStart = () => true;
    win.WorldRaceSelect._test.go({ cid: 'plaza-cup', ride: 'kart-pod' });
    assert.deepStrictEqual(adds, [], 'refund fired on accepted start');
    // prepaid pin: fee 0 => no spend, and a failed start attempts no refund today (03R10 packet fixes this via prepaidKey)
    spends.length = 0; adds.length = 0; win.__raceStart = () => false;
    win.WorldRaceSelect._test.go({ cid: 'plaza-cup', ride: 'kart-pod', prepaid: true });
    assert.deepStrictEqual(spends, []); assert.deepStrictEqual(adds, [], 'prepaid refund behaviour changed — update this pin with the 03R10 wiring');
  });

  /* ---- lane 14R5 pins (14R6 extension): Navi no-select fallback ---- */

  await t('[14R5] fallback lazy city: builds first, then starts on hoverboard (no kart rent), race state set, one outcome event', async () => {
    const { ctx, rec, playerPos, hover } = makeCtx5({});
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    assert.strictEqual(rec.starts.length, 0, 'race started before the track was built (deckless start)');
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8']);
    assert.strictEqual(rec.starts.length, 1);
    assert.strictEqual(rec.starts[0][1].ais, 5); assert.strictEqual(rec.starts[0][1].ranked, false);
    assert.strictEqual(ctx.__raceActive, true, '__raceActive not set by fallback start');
    assert.strictEqual(ctx.__raceKart, false, 'fallback must keep its hoverboard ride (S2 pin)');
    assert.strictEqual(rec.rents, 0, 'fallback rented a kart');
    assert.strictEqual(hover.isRiding(), true);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [100, 200]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.cid, 'meridian-8'); assert.strictEqual(rec.events[0].detail.ok, true);
  });

  await t('[14R5] fallback grand-course: deck raised via __raceDeck before start, overlapping meridian deck hidden', async () => {
    const G = trackStub(); G.group.visible = false;
    const { ctx, rec } = makeCtx5({ tracks: { 'grand-course': G, 'meridian-8': trackStub() } });
    ctx.NaviHooks.onRaceEnter('grand-course', true);
    await flush();
    assert.strictEqual(G.group.visible, true, 'grand-course deck left hidden (no surface) at start');
    assert.strictEqual(ctx.__raceTracks['meridian-8'].group.visible, false, 'overlapping meridian deck not hidden');
    assert.strictEqual(rec.starts.length, 1); assert.strictEqual(rec.starts[0][1].ranked, true);
  });

  await t('[14R5] fallback sync start failure: teleport undone, hover dismounted, exactly one failure toast, no race state', async () => {
    const { ctx, rec, playerPos, hover } = makeCtx5({ runStart: 'null' });
    ctx.NaviHooks.onRaceEnter('plaza-cup', false);
    await flush();
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2], 'player left teleported after failed start');
    assert.strictEqual(hover.isRiding(), false, 'hover left mounted after failed start');
    assert.strictEqual(ctx.__raceActive, false);
    assert.deepStrictEqual(rec.toasts, ['Could not start the race'], 'sync start-failed must toast exactly once: ' + JSON.stringify(rec.toasts));
  });

  await t('[14R5] fallback lazy start failure: build ok + run.start null = one host toast, clean state, pending cleared', async () => {
    const { ctx, rec, playerPos, hover } = makeCtx5({ runStart: 'null' });
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    assert.strictEqual(rec.starts.length, 0, 'started before build settled');
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8']);
    assert.strictEqual(rec.starts.length, 1, 'run.start must be attempted exactly once after the build');
    assert.ok(ctx.__raceTracks['meridian-8'], 'built track missing');
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2], 'board-path teleport not undone');
    assert.strictEqual(hover.isRiding(), false);
    assert.strictEqual(ctx.__raceActive, false);
    assert.strictEqual(rec.toasts.filter(m => m === 'Could not start the race').length, 1, 'lazy start-failed must toast exactly once (host), not twice: ' + JSON.stringify(rec.toasts));
    assert.ok(!rec.toasts.includes('Track failed to build'));
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.reason, 'start-failed');
    assert.ok(!ctx.__raceStartPending['meridian-8'], 'pending entry leaked');
  });

  await t('[14R5] fallback builder unavailable: no teleport, no start, builder toast only (no duplicate failure toast)', async () => {
    const { ctx, rec, playerPos } = makeCtx5({ noBuilder: true });
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    await flush();
    assert.strictEqual(rec.starts.length, 0, 'started without a builder/deck');
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.ok(rec.toasts.some(m => /builder still loading/i.test(m)), 'no builder toast: ' + JSON.stringify(rec.toasts));
    assert.ok(!rec.toasts.includes('Could not start the race'), 'duplicate failure toast: ' + JSON.stringify(rec.toasts));
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.reason, 'builder-unavailable');
  });

  await t('[14R5] fallback with __raceStart missing: runtime toast, no teleport, no start, no outcome event', async () => {
    const { ctx, rec, playerPos } = makeCtx5({});
    ctx.__raceStart = undefined;
    ctx.NaviHooks.onRaceEnter('plaza-cup', false);
    await flush();
    assert.strictEqual(rec.starts.length, 0);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.ok(rec.toasts.some(m => /still loading/i.test(m)), 'no runtime toast: ' + JSON.stringify(rec.toasts));
    assert.strictEqual(rec.events.length, 0);
  });

  await t('[14R5] fallback double enter while build pending: one build, one start, two outcome events', async () => {
    const { ctx, rec } = makeCtx5({});
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    await flush();
    assert.deepStrictEqual(rec.builds, ['meridian-8']);
    assert.strictEqual(rec.starts.length, 1, 'run.start called ' + rec.starts.length + ' times');
    assert.strictEqual(rec.events.length, 2, 'each fallback enter must receive its outcome event');
    assert.ok(rec.events.every(e => e.detail.ok === true));
  });

  await t('[14R5] fallback deckless-start impossibility sweep: every unbuilt city circuit with heights down = zero starts, zero decks, player unmoved', async () => {
    for (const cid of ['quarter-loop', 'grid-ring', 'meridian-8', 'meridian-8b', 'meridian-tri', 'grand-course']) {
      const { ctx, rec, playerPos } = makeCtx5({ fetchFail: true });
      ctx.NaviHooks.onRaceEnter(cid, false);
      assert.strictEqual(rec.starts.length, 0, cid + ': race started before any build (deckless start)');
      await flush();
      assert.strictEqual(rec.starts.length, 0, cid + ': race started on a clearance-less deck');
      assert.strictEqual(rec.trackCalls.length, 0, cid + ': clearance-less deck built');
      assert.ok(!ctx.__raceTracks[cid], cid + ': clearance-less track registered');
      assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2], cid + ': player moved on failed start');
      assert.ok(rec.toasts.includes('Track failed to build'), cid + ': no build-failed toast: ' + JSON.stringify(rec.toasts));
      assert.ok(!ctx.__raceActive, cid + ': race active after failed build');
    }
  });

  await t('[14R5] fallback park-circuit success: starts on hoverboard synchronously, race state set, no kart rent', async () => {
    const { ctx, rec, playerPos, hover } = makeCtx5({});
    ctx.NaviHooks.onRaceEnter('plaza-cup', false);
    await flush();
    assert.strictEqual(rec.starts.length, 1);
    assert.strictEqual(ctx.__raceActive, true);
    assert.strictEqual(ctx.__raceKart, false);
    assert.strictEqual(rec.rents, 0);
    assert.strictEqual(hover.isRiding(), true);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [100, 200]);
    assert.strictEqual(rec.events.length, 1); assert.strictEqual(rec.events[0].detail.ok, true);
  });

  await t('[14R5 control] select present: opens prepaid select, no direct start, player unmoved', async () => {
    const { ctx, rec, playerPos } = makeCtx5({ select: true });
    ctx.NaviHooks.onRaceEnter('meridian-8', true);
    await flush();
    assert.strictEqual(rec.opens.length, 1); assert.strictEqual(rec.opens[0].prepaid, true); assert.strictEqual(rec.opens[0].cid, 'meridian-8');
    assert.strictEqual(rec.starts.length, 0);
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
  });

  await t('[S4 current, ruling-pending] select present but open throws: exception propagates, no fallback start, player unmoved (S4 ruling flips this pin)', async () => {
    const { ctx, rec, playerPos } = makeCtx5({ selectThrows: true });
    assert.throws(() => ctx.NaviHooks.onRaceEnter('meridian-8', false), /select open boom/);
    await flush();
    assert.strictEqual(rec.opens.length, 1);
    assert.strictEqual(rec.starts.length, 0, 'fallback start bypassed ride choice after a select crash');
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.strictEqual(rec.events.length, 0);
  });

  /* ---- lane 14R5 pins: loadCH heights retry ---- */

  await t('[14R5] loadCH fetch failure is not memoised: retry re-fetches and succeeds, then success stays memoised', async () => {
    const h = makeCtx5({ fetchFail: true }); const { ctx, rec } = h;
    assert.strictEqual(await ctx.__t.loadCH(), null);
    assert.strictEqual(rec.fetchCalls, 1);
    h.cfg.fetchOk = true;
    const ch = await ctx.__t.loadCH();
    assert.strictEqual(rec.fetchCalls, 2, 'second loadCH reused the memoised failure instead of retrying');
    assert.strictEqual(ch, h.CH);
    assert.strictEqual(ctx.__cityHeights, h.CH);
    assert.strictEqual(await ctx.__t.loadCH(), h.CH);
    assert.strictEqual(rec.fetchCalls, 2, 'recovered success must stay memoised');
  });

  await t('[14R5] loadCH script failure is not memoised: retry reloads the script and succeeds', async () => {
    const { ctx, rec } = makeCtx5({ scriptFailOnce: true });
    assert.strictEqual(await ctx.__t.loadCH(), null);
    assert.strictEqual(rec.loadScriptCalls, 1); assert.strictEqual(rec.fetchCalls, 0);
    const ch = await ctx.__t.loadCH();
    assert.strictEqual(rec.loadScriptCalls, 2, 'script failure memoised');
    assert.strictEqual(rec.fetchCalls, 1);
    assert.ok(ch && typeof ch.topAt === 'function');
  });

  await t('[14R5] loadCH raster failure is not memoised: retry rebuilds and succeeds', async () => {
    const { ctx, rec } = makeCtx5({ buildAsyncFailOnce: true });
    assert.strictEqual(await ctx.__t.loadCH(), null);
    const ch = await ctx.__t.loadCH();
    assert.strictEqual(rec.buildAsyncCalls, 2, 'raster failure memoised');
    assert.ok(ch && typeof ch.topAt === 'function');
  });

  await t('[14R5] loadCH falsy heights build result is not memoised: retry rebuilds and succeeds', async () => {
    const h = makeCtx5({ buildAsyncSeq: ['null', 'ok'] }); const { ctx, rec } = h;
    assert.strictEqual(await ctx.__t.loadCH(), null);
    assert.strictEqual(ctx.__cityHeights, null, 'falsy heights result must not be published');
    const ch = await ctx.__t.loadCH();
    assert.strictEqual(rec.buildAsyncCalls, 2, 'falsy build result memoised');
    assert.strictEqual(ch, h.CH); assert.strictEqual(ctx.__cityHeights, h.CH);
  });

  await t('[14R5 control] loadCH success stays memoised and concurrent callers share the in-flight promise', async () => {
    const { ctx, rec } = makeCtx5({});
    const p1 = ctx.__t.loadCH(), p2 = ctx.__t.loadCH();
    assert.strictEqual(p1, p2, 'concurrent loadCH callers must share one in-flight build');
    const a = await p1, b = await p2;
    assert.strictEqual(a, b); assert.strictEqual(rec.fetchCalls, 1);
    assert.strictEqual(await ctx.__t.loadCH(), a);
    assert.strictEqual(rec.fetchCalls, 1, 'success must stay memoised (one build shared by boot/prebuild/start)');
  });

  /* ---- lane 14R5 pins: buildCircuit clearance + build-failed readiness ---- */

  await t('[14R5] buildCircuit city sweep without heights: every city circuit refuses to build (no clearance-less deck)', async () => {
    const { ctx, rec } = makeCtx5({});
    for (const cid of ['quarter-loop', 'grid-ring', 'meridian-8', 'meridian-8b', 'meridian-tri', 'grand-course']) ctx.__t.buildCircuit(cid, null);
    assert.strictEqual(rec.trackCalls.length, 0, 'city deck built without obstacle clearance');
    for (const cid of ['quarter-loop', 'grid-ring', 'meridian-8', 'meridian-8b', 'meridian-tri', 'grand-course']) assert.ok(!ctx.__raceTracks[cid], cid + ': clearance-less track registered');
    assert.strictEqual(rec.warns.filter(w => /city heights/i.test(w)).length, 6, 'each refused city build must warn: ' + JSON.stringify(rec.warns));
  });

  await t('[14R5] buildCircuit city circuit with malformed heights (topAt not a function): refuses to build', async () => {
    const { ctx, rec } = makeCtx5({});
    for (const bad of [{}, { topAt: 'x' }, { topAt: undefined }, { topAt: null }]) ctx.__t.buildCircuit('quarter-loop', bad);
    assert.strictEqual(rec.trackCalls.length, 0, 'city deck built with unusable heights object');
    assert.ok(!ctx.__raceTracks['quarter-loop']);
  });

  await t('[14R5 control] buildCircuit park circuit without heights: still builds, obstacleAt undefined', async () => {
    const { ctx, rec } = makeCtx5({});
    ctx.__t.buildCircuit('dragon-gate', null);
    assert.strictEqual(rec.trackCalls.length, 1);
    assert.strictEqual(rec.trackCalls[0].obstacleAt, undefined);
    assert.ok(ctx.__raceTracks['dragon-gate']);
  });

  await t('[14R5 control] buildCircuit city circuit with heights: obstacleAt wired from topAt', async () => {
    const { ctx, rec, CH } = makeCtx5({});
    ctx.__t.buildCircuit('meridian-8', CH);
    assert.strictEqual(rec.trackCalls.length, 1);
    assert.strictEqual(rec.trackCalls[0].obstacleAt, CH.topAt);
    assert.ok(ctx.__raceTracks['meridian-8']);
  });

  await t('[14R5] __ensureRaceTracks with the real builder: heights down = readiness false + no deck; heights recover = readiness true + deck with clearance', async () => {
    const h = makeCtx5({ fetchFail: true }); const { ctx, rec } = h;
    assert.strictEqual(await ctx.__ensureRaceTracks(['meridian-8']), false, 'readiness certified a clearance-less deck');
    assert.ok(!ctx.__raceTracks['meridian-8']);
    assert.strictEqual(rec.trackCalls.length, 0);
    h.cfg.fetchOk = true;
    assert.strictEqual(await ctx.__ensureRaceTracks(['meridian-8']), true, 'readiness still false after heights recovery');
    assert.ok(ctx.__raceTracks['meridian-8']);
    assert.strictEqual(rec.trackCalls.length, 1);
    assert.strictEqual(rec.trackCalls[0].obstacleAt, h.CH.topAt, 'recovered deck built without obstacle clearance');
  });

  await t('[14R5] __ensureRaceTracks with malformed preset heights: readiness false, no clearance-less deck', async () => {
    const { ctx, rec } = makeCtx5({ cityHeights: {} });
    assert.strictEqual(await ctx.__ensureRaceTracks(['meridian-8']), false, 'readiness certified a deck built from malformed heights');
    assert.ok(!ctx.__raceTracks['meridian-8']);
    assert.strictEqual(rec.trackCalls.length, 0);
  });

  await t('[14R5] integration (__raceStart): heights down = build-failed (no start, pending cleared); heights recover = retry builds with clearance and starts', async () => {
    const h = makeCtx5({ fetchFail: true }); const { ctx, rec, playerPos } = h;
    const a = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'board', onResult: a.fn }), true);
    await flush();
    assert.strictEqual(rec.starts.length, 0, 'race started on a clearance-less deck');
    assert.ok(!ctx.__raceTracks['meridian-8'], 'clearance-less track registered');
    assert.deepStrictEqual(a.r, [[false, 'build-failed']]);
    assert.ok(rec.toasts.includes('Track failed to build'), 'no build-failed toast: ' + JSON.stringify(rec.toasts));
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    assert.ok(!ctx.__raceStartPending['meridian-8'], 'pending entry leaked');
    h.cfg.fetchOk = true;
    const b = collect();
    assert.strictEqual(ctx.__raceStart('meridian-8', { vehicle: 'board', onResult: b.fn }), true);
    await flush();
    assert.strictEqual(rec.starts.length, 1, 'retry after heights recovery did not start');
    assert.deepStrictEqual(b.r, [[true, null]]);
    assert.strictEqual(rec.trackCalls.length, 1);
    assert.strictEqual(rec.trackCalls[0].obstacleAt, h.CH.topAt, 'retry deck built without obstacle clearance');
    assert.strictEqual(ctx.__raceActive, true);
  });

  await t('[14R5] integration (Navi fallback): heights down = build-failed (no start); heights recover = retry builds with clearance and starts on hoverboard', async () => {
    const h = makeCtx5({ fetchFail: true }); const { ctx, rec, playerPos } = h;
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    await flush();
    assert.strictEqual(rec.starts.length, 0, 'race started on a clearance-less deck');
    assert.ok(!ctx.__raceTracks['meridian-8'], 'clearance-less track registered');
    assert.ok(rec.toasts.includes('Track failed to build'), 'no build-failed toast: ' + JSON.stringify(rec.toasts));
    assert.deepStrictEqual([playerPos.x, playerPos.z], [1, 2]);
    h.cfg.fetchOk = true;
    ctx.NaviHooks.onRaceEnter('meridian-8', false);
    await flush();
    assert.strictEqual(rec.starts.length, 1, 'retry after heights recovery did not start');
    assert.strictEqual(rec.trackCalls.length, 1);
    assert.strictEqual(rec.trackCalls[0].obstacleAt, h.CH.topAt, 'retry deck built without obstacle clearance');
    assert.strictEqual(ctx.__raceActive, true);
    assert.strictEqual(ctx.__raceKart, false, 'fallback retry must keep its hoverboard ride (S2 pin)');
    assert.strictEqual(rec.rents, 0);
  });

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
