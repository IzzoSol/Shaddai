/* world-nav-worker.mjs — runs Recast/Detour off the main thread (lazy: only started by world-nav.js). */
import * as Recast from '/vendor/recast-navigation-0.44.0/recast.mjs';
import { initNav, buildNav, findPath } from '/world-nav-core.mjs?v=20261203a';
let ready = initNav(Recast);
self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    await ready;
    if (m.type === 'build') self.postMessage({ type: 'built', gen: m.gen, ...buildNav(m) });
    else if (m.type === 'path') { const p = findPath(m.ax, m.az, m.bx, m.bz); self.postMessage({ type: 'path', id: m.id, path: p }, p && p.buffer ? [p.buffer] : []); }
  } catch (err) { self.postMessage({ type: m.type === 'path' ? 'path' : 'built', id: m.id, gen: m.gen, ok: false, path: null, error: String(err && err.message || err) }); }
};
