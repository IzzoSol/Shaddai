/* world-auto-merge.js — STATIC MESH MERGE for draw calls (owner 2026-10-16: "fix draw calls ... SPEED ... no lag").
 * The draw profile showed ~2,000 draw calls at spawn, most of them loose meshes one-per-draw inside decor groups (council towers, plazas,
 * stations, entrances, sky dock...). The old batcher only merges meshes already flagged frozen, which almost none are.
 *
 *   WorldAutoMerge.run({ THREE, scene, mergeGeometries, log }) -> Promise<{ before, after, groups, byOwner }>
 *   1. CANDIDATES: plain visible single-material meshes (no Skinned/Instanced/morph, not transparent/additive, no custom render hooks)
 *      under top-level groups whose name is not on the DYNAMIC list (interiors, agents, player, boards, mobs, dragons, water, sky...).
 *      VENUE tops (2026-11-29 lane 16: race-track:*, race-hq, colosseum-exterior, hoverpark, hover-park-k40, dragon-gate-landmarks)
 *      are admitted past the DYNAMIC name test — their static architecture (grandstand trim, HQ furniture, track dressing) was the
 *      largest unmerged draw pool — but every mesh under them must also pass SUBTREE_DENY (dynamic subtrees by name: screens, portals,
 *      balls, FX, riders...) and the ancestor userData marks (noMerge / interactive / live), so rebuilt gate groups and live
 *      screens are never baked. The arena interior (interior_COLOSSEUM) stays excluded: its floors toggle per field.
 *   2. STABILITY: world matrices are sampled twice, 3 s apart - anything that moved (trains, spinners, doors) is left alone.
 *   3. MERGE: per top-level group x material x 300 m cell x shadow flags x renderOrder, geometry baked into the group's local space,
 *      one Mesh added to the SAME group (so the group's visibility toggles + frustum culling still work). Materials are shared, so
 *      glow/colour animation keeps working. Shadow flags are part of the key (2026-11-29: OR-ing them let non-casters start casting).
 *      Buckets are chunked at 200k verts so one merge cannot spike memory on the 6 GB cell.
 *   One group per idle slice (no frame stall). Originals are detached (kept for undo()). ?smerge=0 = off.
 */
(function (root) {
  function _f32(g, THREE) { Object.keys(g.attributes).forEach(function (k) { var a = g.attributes[k]; if (k === 'skinIndex' || k === 'skinWeight' || (a.array instanceof Float32Array && !a.normalized && !a.isInterleavedBufferAttribute)) return; var s = a.itemSize, out = new Float32Array(a.count * s); for (var i = 0; i < a.count; i++) for (var j = 0; j < s; j++) out[i * s + j] = a.getComponent ? a.getComponent(i, j) : [a.getX(i), a.getY(i), a.getZ(i), a.getW(i)][j]; g.setAttribute(k, new THREE.BufferAttribute(out, s)); }); return g; }   /* 2026-10-24: packed GLBs (KHR_mesh_quantization) store int16 normalized vertices; copying them into world space clamped them into spikes - convert the merge copy to float first */

  'use strict';
  var DYNAMIC = /interior|agent|avatar|player|hover|board|rider|mob|dragon|wildlife|npc|bot|water|sky|ocean|reef|race|kart|car|ship|traffic|train|ferry|sub|particle|fx|vfx|portal|cursor|waypoint|marker|label|sign|hud|preview|ghost|league|colosseum-arena|ball/i;
  var VENUE_OK = /^(race-track:|race-hq$|colosseum-exterior$|hoverpark$|hover-park-k40$|dragon-gate-landmarks$)/;
  var SUBTREE_DENY = /rider|kart|prizebox|ball(?!board)|fx|screen|portal|challenge|traffic|hovercar|hoverboard|velarium|holo-crown|soccer|party|tactics|entry-door|lift-cabin|agent-|npc/i;
  var CELL_U = 300 * 7 / 1.8, MAXV = 200000, undo = [];
  function subtreeDenied(o, top) {   // dynamic subtrees stay unbaked even inside an admitted venue top
    for (var a = o; a && a !== top; a = a.parent) {
      if (a.name && SUBTREE_DENY.test(a.name)) return true;
      if (a.userData && (a.userData.noMerge || a.userData.interactive || a.userData.live)) return true;
    }
    return false;
  }
  function eligible(o, THREE) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !o.visible) return false;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
    var m = o.material; if (!m || Array.isArray(m) || m.wireframe) return false;
    if (m.transparent && m.blending !== THREE.AdditiveBlending) return false;   // 2026-11-29 lane 18: additive transparents are order-independent (commutative accumulation), so merging them cannot change the image — same rule world-batch.js took in lane 16. Normal-blended transparents stay out (per-mesh alpha sort order). This admits the rooftop-crown glow bands/lamps and other additive glow dressing that were previously unmergeable.
    if (m.blending !== THREE.NormalBlending && m.blending !== THREE.AdditiveBlending) return false;
    if (m.depthWrite === false && m.blending !== THREE.AdditiveBlending) return false;
    if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || m.isShaderMaterial) return false;
    var g = o.geometry; if (!g || !g.attributes || !g.attributes.position || !g.attributes.normal || (g.morphAttributes && Object.keys(g.morphAttributes).length)) return false;
    if (o.userData && (o.userData.interactive || o.userData.noMerge)) return false;
    return true;
  }
  function chainVisible(o, top) { for (var p = o; p && p !== top; p = p.parent) if (!p.visible) return false; return true; }
  function idle(fn) { if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 500 }); else setTimeout(fn, 30); }
  function count(scene) { var n = 0; scene.traverse(function (x) { if ((x.isMesh || x.isPoints || x.isLine) && x.visible) n++; }); return n; }

  function mergeGroup(THREE, merge, top, snap, maxV) {
    top.updateMatrixWorld(true);
    var inv = new THREE.Matrix4().copy(top.matrixWorld).invert(), buckets = {}, tmp = new THREE.Vector3(), merged = 0, removed = 0;
    top.traverse(function (o) {
      if (o === top || !snap.has(o) || !eligible(o, THREE) || !chainVisible(o, top) || subtreeDenied(o, top)) return;
      if (!o.matrixWorld.equals(snap.get(o))) return;   // moved during the watch window -> dynamic, leave it
      tmp.setFromMatrixPosition(o.matrixWorld);
      var key = o.material.uuid + '|' + Math.floor(tmp.x / CELL_U) + ',' + Math.floor(tmp.z / CELL_U) + '|' + (o.geometry.attributes.uv ? 'uv' : 'no') + '|' + (o.geometry.attributes.color ? 'c' : '') + '|' + (o.castShadow ? 1 : 0) + (o.receiveShadow ? 1 : 0) + '|' + o.renderOrder;
      (buckets[key] = buckets[key] || []).push(o);
    });
    Object.keys(buckets).forEach(function (key) {
      var list = buckets[key]; if (list.length < 3) return;
      var chunks = [], chunk = [], verts = 0;   // bound one merge's memory: split big buckets at maxV verts (same look, one extra draw per split)
      list.forEach(function (o) { var c = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; if (verts + c > maxV && chunk.length) { chunks.push(chunk); chunk = []; verts = 0; } chunk.push(o); verts += c; });
      if (chunk.length) chunks.push(chunk);
      chunks.forEach(function (items) {
        if (items.length < 2) return;
        var geos = [], m4 = new THREE.Matrix4();
        items.forEach(function (o) {
          var g = _f32(o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), THREE);
          Object.keys(g.attributes).forEach(function (a) { if (a !== 'position' && a !== 'normal' && a !== 'uv' && a !== 'color') g.deleteAttribute(a); });
          g.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld)); g.morphAttributes = {}; geos.push(g);
        });
        var mg = null; try { mg = merge(geos, false); } catch (e) { mg = null; }
        geos.forEach(function (g) { g.dispose(); });
        if (!mg) return;
        mg.computeBoundingSphere();
        var mesh = new THREE.Mesh(mg, items[0].material); mesh.name = 'auto-merge'; mesh.castShadow = items[0].castShadow; mesh.receiveShadow = items[0].receiveShadow; mesh.renderOrder = items[0].renderOrder;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix(); top.add(mesh); merged++;
        items.forEach(function (o) { undo.push({ o: o, parent: o.parent }); o.parent.remove(o); removed++; });
      });
    });
    return { merged: merged, removed: removed };
  }

  function run(o) {
    var THREE = o.THREE, scene = o.scene, merge = o.mergeGeometries, log = o.log || function () {};
    if (!THREE || !scene || !merge || (typeof location !== 'undefined' && /[?&]smerge=0\b/.test(location.search))) return Promise.resolve(null);
    var tops = scene.children.filter(function (c) { return !c.isMesh && c.visible && (!DYNAMIC.test(c.name || '') || VENUE_OK.test(c.name || '')); }), snap = new Map();
    scene.updateMatrixWorld(true);
    tops.forEach(function (t) { t.traverse(function (x) { if (x.isMesh && eligible(x, THREE) && !subtreeDenied(x, t)) snap.set(x, x.matrixWorld.clone()); }); });
    // FPS lane 2026-12-02: meshes parented DIRECTLY to the scene were never candidates
    // (tops excludes meshes), yet builders add most centre statics that way — 1,131 of
    // 1,428 centre meshes in the lane11 profile. Snapshot eligible scene-root meshes
    // (dynamic-named ones excluded) and merge them as one extra bucket keyed the same
    // way; the stability re-check in mergeGroup still leaves anything that moved alone.
    var rootSnap = new Map();
    scene.children.forEach(function (c) { if (c.isMesh && c.visible && !DYNAMIC.test(c.name || '') && eligible(c, THREE) && !subtreeDenied(c, scene)) rootSnap.set(c, c.matrixWorld.clone()); });
    var before = count(scene), maxV = o.maxVerts || MAXV;
    return new Promise(function (res) {
      setTimeout(function () {
        scene.updateMatrixWorld(true);
        var i = 0, stats = { groups: 0, merged: 0, removed: 0, byOwner: {} };
        (function step() {
          if (i >= tops.length) { try { var rs = mergeGroup(THREE, merge, scene, rootSnap, maxV); if (rs.removed) { stats.groups++; stats.merged += rs.merged; stats.removed += rs.removed; stats.byOwner['(scene-root)'] = { removed: rs.removed, merged: rs.merged, saved: rs.removed - rs.merged }; } } catch (e) { log('[auto-merge] skipped scene-root: ' + (e && e.message)); } var r = { before: before, after: count(scene), groups: stats.groups, merged: stats.merged, removed: stats.removed, byOwner: stats.byOwner }; log('[auto-merge] meshes ' + r.before + ' -> ' + r.after + ' (' + r.removed + ' merged into ' + r.merged + ' across ' + r.groups + ' groups)'); res(r); return; }
          var t = tops[i++]; try { var s = mergeGroup(THREE, merge, t, snap, maxV); if (s.removed) { stats.groups++; stats.merged += s.merged; stats.removed += s.removed; stats.byOwner[t.name || '(unnamed)'] = { removed: s.removed, merged: s.merged, saved: s.removed - s.merged }; } } catch (e) { log('[auto-merge] skipped ' + (t.name || 'group') + ': ' + (e && e.message)); }
          idle(step);
        })();
      }, o.watchMs || 3000);
    });
  }
  function undoAll() { undo.forEach(function (u) { if (u.parent) u.parent.add(u.o); }); undo.length = 0; }
  root.WorldAutoMerge = { run: run, undo: undoAll, DYNAMIC: DYNAMIC, VENUE_OK: VENUE_OK, SUBTREE_DENY: SUBTREE_DENY, MAXV: MAXV };
})(typeof window !== 'undefined' ? window : globalThis);
