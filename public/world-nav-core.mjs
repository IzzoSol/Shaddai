/* world-nav-core.mjs — navmesh build + path queries (Recast/Detour via recast-navigation-js, MIT/zlib).
 * Pure module: used by the Web Worker (world-nav-worker.mjs) in the browser and directly by tests in Node.
 * Input is 2-D: a flat ground rectangle and axis-aligned obstacle rectangles (building footprints, already
 * padded by the caller). The realm keeps terrain height separately (heightAt), so the mesh is built at y=0. */
let R = null, query = null, navMesh = null;

export async function initNav(lib) { if (!R) { R = lib; await R.init(); } return true; }

export function buildNav({ minX, maxX, minZ, maxZ, rects, cs }) {
  const P = [], I = [];
  const quad = (x0, z0, x1, z1, y) => { const b = P.length / 3; P.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1); I.push(b, b + 2, b + 1, b, b + 3, b + 2); };
  quad(minX, minZ, maxX, maxZ, 0);
  // Obstacles: closed boxes 12 u tall, so their tops are too high to step onto and their walls cut the floor.
  for (const r of rects || []) {
    const x0 = Math.max(minX, r.x0), x1 = Math.min(maxX, r.x1), z0 = Math.max(minZ, r.z0), z1 = Math.min(maxZ, r.z1);
    if (x1 <= x0 || z1 <= z0) continue;
    const b = P.length / 3, h = 12;
    P.push(x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1, x0, h, z0, x1, h, z0, x1, h, z1, x0, h, z1);
    I.push(b + 4, b + 6, b + 5, b + 4, b + 7, b + 6,              // top
      b, b + 1, b + 5, b, b + 5, b + 4, b + 1, b + 2, b + 6, b + 1, b + 6, b + 5,
      b + 2, b + 3, b + 7, b + 2, b + 7, b + 6, b + 3, b, b + 4, b + 3, b + 4, b + 7);
  }
  if (query) { try { query.destroy(); } catch (_) {} query = null; }
  if (navMesh) { try { navMesh.destroy(); } catch (_) {} navMesh = null; }
  const c = cs || Math.max(1, Math.max(maxX - minX, maxZ - minZ) / 1400);
  const res = R.generateSoloNavMesh(P, I, { cs: c, ch: 0.5, walkableSlopeAngle: 50, walkableHeight: 8, walkableClimb: 2, walkableRadius: 1, maxEdgeLen: 64, maxSimplificationError: 1.3, minRegionArea: 8, mergeRegionArea: 20, maxVertsPerPoly: 6, detailSampleDist: 6, detailSampleMaxError: 1 });
  if (!res.success) return { ok: false, error: res.error || 'navmesh build failed' };
  navMesh = res.navMesh;
  query = new R.NavMeshQuery(navMesh);
  return { ok: true, cs: c, rects: (rects || []).length };
}

export function findPath(ax, az, bx, bz) {
  if (!query) return null;
  const r = query.computePath({ x: ax, y: 0, z: az }, { x: bx, y: 0, z: bz }, { halfExtents: { x: 40, y: 20, z: 40 } });
  if (!r || !r.success || !r.path || r.path.length < 2) return [];
  const out = new Float32Array(r.path.length * 2);
  r.path.forEach((p, i) => { out[i * 2] = p.x; out[i * 2 + 1] = p.z; });
  return out;
}
