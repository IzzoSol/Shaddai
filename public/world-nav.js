/* world-nav.js — lazy navmesh service for realm NPCs (Recast/Detour in a module Worker).
 *   WorldNav.build({ minX, maxX, minZ, maxZ, rects:[{x0,x1,z0,z1}] })  (re)build; the worker + WASM load on first call
 *   WorldNav.route(ax, az, bx, bz, cb)   cb(Float32Array [x0,z0,x1,z1,...] | [] when unreachable | null when nav is off/not ready)
 *   WorldNav.ready()  true once a navmesh exists.   ?nav=0 turns the whole thing off (NPCs walk straight lines as before). */
(function (root) {
  'use strict';
  var off = typeof location !== 'undefined' && /[?&]nav=0\b/.test(location.search);
  var w = null, gen = 0, built = 0, seq = 0, cbs = {}, pending = 0, MAX_PENDING = 24, dead = false;
  function worker() {
    if (w || dead || off) return w;
    try { w = new Worker('/world-nav-worker.mjs?v=20261203a', { type: 'module' }); }
    catch (e) { dead = true; console.warn('[nav] worker unavailable, NPCs keep straight-line walking'); return null; }
    w.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === 'built') { if (m.ok) { built = m.gen; console.info('[nav] navmesh ready', m.rects, 'obstacles, cell', (+m.cs).toFixed(2)); } else console.warn('[nav] build failed:', m.error); }
      else if (m.type === 'path') { var cb = cbs[m.id]; delete cbs[m.id]; pending--; if (cb) cb(m.path); }
    };
    w.onerror = function (e) { dead = true; console.warn('[nav] worker error, disabled:', e && e.message); for (var k in cbs) { try { cbs[k](null); } catch (_) {} } cbs = {}; };
    return w;
  }
  root.WorldNav = {
    build: function (o) { var x = worker(); if (!x) return false; x.postMessage({ type: 'build', gen: ++gen, minX: o.minX, maxX: o.maxX, minZ: o.minZ, maxZ: o.maxZ, rects: o.rects, cs: o.cs }); return true; },
    ready: function () { return !!w && !dead && built > 0; },
    route: function (ax, az, bx, bz, cb) {
      if (!this.ready() || pending >= MAX_PENDING) { cb(null); return; }
      var id = ++seq; cbs[id] = cb; pending++; w.postMessage({ type: 'path', id: id, ax: ax, az: az, bx: bx, bz: bz });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
