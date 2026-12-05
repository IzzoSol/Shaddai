/* world-city-builder.js — WAVE2 (issue #6): the designed Grid city finally gets BUILT.
 *
 * grid-city-v4.json (318 buildings / 199 plazas / 302 parks / 1,301 lamps, centred on origin) used to have
 * exactly one runtime consumer: WorldCityHeights, a race-track height raster. Nothing instantiated the plan
 * as geometry on a normal load, so the city footprint around the plaza was an empty grey plain.
 *
 * This module is a NEW consumer of the plan (world-grid-city-v4.js stays superseded/unwired — do not wire it;
 * it would double-build). v1 builds the SPAWN DISTRICT: every building whose centre lies within `radiusM`
 * (default 700 m) of the plan origin, phased in after spawn by the host (world-main bootCityBuilder), so boot
 * time does not regress. Farther districts are a later phase.
 *
 * Rendering: ONE unit-box InstancedMesh for all box/slab/crown tiers and ONE tapered-prism InstancedMesh for
 * taper/needle tiers (per-instance matrix carries position/rotation/scale; per-instance colour carries the
 * kind tint mixed toward the building's accent). Lamps are two more InstancedMeshes (pole + head). District
 * draw calls are O(archetypes) = 4, not O(buildings) — the naive per-tier count for the same district is 306.
 *
 * Placement math mirrors world-city-heights.js exactly (same plan, same convention):
 *   tier offset (ox, oy) rotated by rot_deg:  e = x_m + ox*c - oy*s,  nth = y_m + ox*s + oy*c
 *   world x = e * U, world z = -nth * U,  mesh rotation.y = rot_deg (local +x -> (c, -s), local +z -> (s, c))
 * Ground Y comes from the host's heightAt(x, z); tier z0 (metres) stacks on top of it.
 *
 * API:
 *   WorldCityBuilder.planDistrict(plan, { U?, radiusM? })
 *     -> { boxes: [{x, z, y0, w, d, h, rotY, type, kind, accent}], lamps: [{x, z}],
 *          plazas: [{x, z, w, d, rotY, fountainR}], parks: [{x, z, w, d, rotY}], trees: [{x, z, r}], stats }   (PURE, no THREE)
 *   WorldCityBuilder.build({ THREE, scene, plan, U?, heightAt, radiusM? })
 *     -> { group, stats: { buildings, tiers, lamps, plazas, parks, trees, meshes, drawCalls, naiveDrawCalls }, dispose() }
 *
 * INNER-REALM COMPLETENESS (2026-11-28): v1 built only buildings + lamps and silently dropped the plan's
 * plazas (with fountain ponds) and parks (with trees) — the inner rings around the council core read as
 * empty lots. planDistrict/build now instantiate them too: plaza pads + fountain pond discs/rims, park
 * pads + instanced trees, all inside the same radiusM district and the same O(archetypes) draw budget.
 * Node: require() exposes { planDistrict, build } for the structural test.
 */
(function (root) {
  'use strict';

  var KIND_TINT = { tower: 0x8a93a6, podium: 0x7a7f8c, terrace: 0x9a8f7a, hall: 0x6a7a8c, spire: 0xaab4c8 };
  var ACCENT = { gold: 0xe8c45c, emerald: 0x2eff8a, teal: 0x2ec6da };

  function planDistrict(plan, o) {
    o = o || {};
    var U = o.U || (plan && plan.units_per_m) || 7 / 1.8;
    var radiusM = o.radiusM != null ? o.radiusM : 700;
    var B = (plan && plan.buildings) || [], L = (plan && plan.lamps) || [];
    var PZ = (plan && plan.plazas) || [], PK = (plan && plan.parks) || [];
    var boxes = [], lamps = [], plazas = [], parks = [], trees = [], byKind = {}, i, k;
    // CITY ORGANIZE (2026-11-28): the plan predates the designed district layout (roads/plots/fabric
    // items in grid-fabric-districts-v1.json), so 134 plan buildings stand on its roads and 38 overlap
    // fabric items. When the host passes o.clearance {roads, plots, obstacles}, a building that
    // encroaches is re-seated by a deterministic spiral search (same ring band/sector, tangent
    // rotation recomputed) to the nearest clear spot. No building is added or removed; without
    // clearance the plan is built exactly as before.
    var CL = o.clearance || null, reseated = 0, reseatMaxM = 0, unresolved = [], placed = [], roadCells = {};
    function segDist(px, py, r) {
      var dx = r.x1 - r.x0, dy = r.y1 - r.y0, l2 = dx * dx + dy * dy || 1;
      var t = ((px - r.x0) * dx + (py - r.y0) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(px - (r.x0 + t * dx), py - (r.y0 + t * dy));
    }
    if (CL) {
      (CL.roads || []).forEach(function (r) {
        var cx0 = Math.floor(Math.min(r.x0, r.x1) / 200) - 1, cx1 = Math.floor(Math.max(r.x0, r.x1) / 200) + 1;
        var cy0 = Math.floor(Math.min(r.y0, r.y1) / 200) - 1, cy1 = Math.floor(Math.max(r.y0, r.y1) / 200) + 1;
        for (var cx = cx0; cx <= cx1; cx++) for (var cy = cy0; cy <= cy1; cy++) {
          var key = cx + ',' + cy; (roadCells[key] = roadCells[key] || []).push(r);
        }
      });
    }
    function clearAt(x, y, hd) {
      var r = Math.hypot(x, y);
      if (r < 185 || r > radiusM) return false;
      if (Math.hypot(x + 880, y) < 172 + hd) return false;
      var cell = roadCells[Math.floor(x / 200) + ',' + Math.floor(y / 200)] || [];
      for (var j = 0; j < cell.length; j++) if (segDist(x, y, cell[j]) < cell[j].w / 2 + hd * 0.6 + 2) return false;
      var pl = CL.plots || [];
      for (j = 0; j < pl.length; j++) if (Math.hypot(x - pl[j].x_m, y - pl[j].y_m) < pl[j].size_m / 2 + hd * 0.5) return false;
      var ob = CL.obstacles || [];
      for (j = 0; j < ob.length; j++) if (Math.hypot(x - ob[j].x_m, y - ob[j].y_m) < (hd + ob[j].hd) * 0.8) return false;
      for (j = 0; j < placed.length; j++) if (Math.hypot(x - placed[j].x, y - placed[j].y) < (hd + placed[j].hd) * 0.8) return false;
      return true;
    }
    for (i = 0; i < B.length; i++) {
      var b = B[i];
      if (Math.hypot(b.x_m || 0, b.y_m || 0) > radiusM) continue;
      // HOVERSKATE PARK KEEP-OUT (2026-11-28): same rule the fabric loader and canon clip already apply —
      // no building may stand inside the park deck (r 172 m at the PLAZA_SKATE marker, -880,0 m). The
      // full-plan radius (1600 m) would otherwise place b563 (78 m tower, 131 m from the marker) through
      // the deck. Half the footprint diagonal keeps the whole building clear of the rim.
      if (Math.hypot((b.x_m || 0) + 880, b.y_m || 0) < 172 + 0.5 * Math.hypot(b.w_m || 0, b.d_m || 0)) continue;
      byKind[b.kind] = (byKind[b.kind] || 0) + 1;
      var bx = b.x_m || 0, by = b.y_m || 0, rho = (b.rot_deg || 0) * Math.PI / 180;
      if (CL) {
        var hd = 0.5 * Math.hypot(b.w_m || 0, b.d_m || 0);
        if (!clearAt(bx, by, hd)) {
          var r0 = Math.hypot(bx, by), th0 = Math.atan2(by, bx), found = null;
          for (var step = 1; step <= 60 && !found; step++) {
            var cands = [[step * 4, 0], [-step * 4, 0], [0, step * 4 / Math.max(r0, 60)], [0, -step * 4 / Math.max(r0, 60)],
              [step * 3, step * 3 / Math.max(r0, 60)], [-step * 3, -step * 3 / Math.max(r0, 60)],
              [step * 3, -step * 3 / Math.max(r0, 60)], [-step * 3, step * 3 / Math.max(r0, 60)]];
            for (var ci = 0; ci < cands.length; ci++) {
              var nr = r0 + cands[ci][0], nth2 = th0 + cands[ci][1];
              var nx = nr * Math.cos(nth2), ny = nr * Math.sin(nth2);
              if (clearAt(nx, ny, hd)) { found = [nx, ny]; break; }
            }
          }
          if (!found) {   // fallback: widening sweep, azimuth kept within ±20° so the building stays in its sector
            for (var dr2 = 0; dr2 <= 240 && !found; dr2 += 12) {
              for (var da = -20; da <= 20 && !found; da += 5) {
                var nr3 = r0 + (da % 10 === 0 ? dr2 : -dr2), nth3 = th0 + da * Math.PI / 180;
                var nx3 = nr3 * Math.cos(nth3), ny3 = nr3 * Math.sin(nth3);
                if (clearAt(nx3, ny3, hd)) found = [nx3, ny3];
              }
            }
          }
          if (found) {
            var mv = Math.hypot(found[0] - bx, found[1] - by);
            bx = found[0]; by = found[1]; rho = Math.atan2(by, bx) + Math.PI / 2;
            reseated++; if (mv > reseatMaxM) reseatMaxM = mv;
          } else unresolved.push(b.id);
        }
        placed.push({ x: bx, y: by, hd: hd });
      }
      var c = Math.cos(rho), s = Math.sin(rho);
      var tiers = b.tiers && b.tiers.length ? b.tiers : [[b.w_m, b.d_m, 0, b.h_m || 0, 0, 0, 0]];
      for (k = 0; k < tiers.length; k++) {
        var t = tiers[k], ox = t[4] || 0, oy = t[5] || 0;
        var e = bx + ox * c - oy * s, nth = by + ox * s + oy * c;
        boxes.push({
          x: e * U, z: -nth * U, y0: (t[2] || 0) * U,
          w: t[0] * U, d: t[1] * U, h: t[3] * U,
          rotY: rho, type: t[6] || 0, kind: b.kind || 'tower', accent: b.accent || null, id: b.id
        });
      }
    }
    // CITY DECLUTTER (2026-11-28): the plan's 1,301 lamps line its own avenues/rings (576/992 m), not the
    // designed district roads — 482 rendered inside the district, 96 of them scattered across the open
    // ground inside 320 m where Israel's clean photos show a quiet apron and no poles at all. With
    // clearance, a lamp renders only when it reads as street furniture: centre within 15 m of a district
    // road's edge (on the road or its kerb), and never inside the 260 m centre apron. Without clearance
    // the plan is built exactly as before. stats.lamps counts rendered lamps; stats.lampsTotal the plan's.
    for (i = 0; i < L.length; i++) {
      var l = L[i], lx = l.x_m || 0, ly = l.y_m || 0;
      if (Math.hypot(lx, ly) > radiusM) continue;
      if (CL) {
        if (Math.hypot(lx, ly) < 260) continue;
        var lcell = roadCells[Math.floor(lx / 200) + ',' + Math.floor(ly / 200)] || [], lkerb = false;
        for (var lj = 0; lj < lcell.length; lj++) if (segDist(lx, ly, lcell[lj]) - lcell[lj].w / 2 <= 15) { lkerb = true; break; }
        if (!lkerb) continue;
      }
      lamps.push({ x: lx * U, z: -ly * U });
    }
    for (i = 0; i < PZ.length; i++) {
      var pz = PZ[i];
      if (Math.hypot(pz.x_m || 0, pz.y_m || 0) > radiusM) continue;
      plazas.push({ x: pz.x_m * U, z: -pz.y_m * U, w: (pz.w_m || 0) * U, d: (pz.d_m || 0) * U,
        rotY: (pz.rot_deg || 0) * Math.PI / 180, fountainR: (pz.fountain_r_m || 0) * U, id: pz.id });
    }
    for (i = 0; i < PK.length; i++) {
      var pk = PK[i];
      if (Math.hypot(pk.x_m || 0, pk.y_m || 0) > radiusM) continue;
      parks.push({ x: pk.x_m * U, z: -pk.y_m * U, w: (pk.w_m || 0) * U, d: (pk.d_m || 0) * U,
        rotY: (pk.rot_deg || 0) * Math.PI / 180, id: pk.id });
      var tr = pk.trees || [];
      for (k = 0; k < tr.length; k++) {
        if (Math.hypot(tr[k][0] + 880, tr[k][1]) < 172 + (tr[k][2] || 3)) continue;   // park keep-out: no canopy through the skate deck
        trees.push({ x: tr[k][0] * U, z: -tr[k][1] * U, r: (tr[k][2] || 3) * U });
      }
    }
    return {
      boxes: boxes, lamps: lamps, plazas: plazas, parks: parks, trees: trees,
      stats: { buildings: Object.keys(byKind).reduce(function (n, k2) { return n + byKind[k2]; }, 0), byKind: byKind,
        tiers: boxes.length, lamps: lamps.length, plazas: plazas.length, parks: parks.length, trees: trees.length,
        buildingsTotal: B.length, lampsTotal: L.length, plazasTotal: PZ.length, parksTotal: PK.length, radiusM: radiusM, U: U,
        reseated: reseated, reseatMaxM: reseatMaxM, unresolved: unresolved }
    };
  }

  function build(o) {
    var THREE = o.THREE, scene = o.scene, U = o.U || (o.plan && o.plan.units_per_m) || 7 / 1.8;
    var heightAt = typeof o.heightAt === 'function' ? o.heightAt : function () { return 0; };
    var D = planDistrict(o.plan, { U: U, radiusM: o.radiusM, clearance: o.clearance || null });
    // CLEAN-CITY (2026-11-28): plaza/park pads, fountain ponds and trees are dressing, off by
    // default — main's builder renders buildings + lamps only, and Israel's clean city photos
    // show clean plots, not scattered park pads. planDistrict still plans them (stats/tests
    // unchanged); o.dressing === true renders them.
    var dressing = o.dressing === true;
    // REAL BUILDINGS ONLY (2026-11-29, Israel: the plan tiers "don't look like buildings...
    // just like blocks... delete those"): the procedural plan-block tiers no longer render by
    // default. The city's buildings are the GLB-backed designed district items (clusters layer).
    // Plan data still plans (stats/tests unchanged); o.planBlocks === true restores the blocks.
    var planBlocks = o.planBlocks === true;
    var group = new THREE.Group(); group.name = 'grid-city-district';

    var boxTiers = D.boxes.filter(function (t) { return t.type !== 1 && t.type !== 4; });
    var taperTiers = D.boxes.filter(function (t) { return t.type === 1 || t.type === 4; });

    var dummy = new THREE.Object3D(), col = new THREE.Color(), tint = new THREE.Color(), acc = new THREE.Color();
    function fill(im, tiers) {
      for (var i = 0; i < tiers.length; i++) {
        var t = tiers[i];
        dummy.position.set(t.x, heightAt(t.x, t.z) + t.y0, t.z);
        dummy.rotation.set(0, t.rotY, 0);
        dummy.scale.set(t.w, t.h, t.d);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        tint.set(KIND_TINT[t.kind] || 0x8a93a6);
        if (t.accent && ACCENT[t.accent]) { acc.set(ACCENT[t.accent]); tint.lerp(acc, 0.25); }
        im.setColorAt(i, tint);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;            // instances span the whole district; never cull the set
      im.castShadow = false; im.receiveShadow = false;   // shadow pass is opt-in (?shadows) and priced per caster
      group.add(im);
    }

    var meshes = 0;
    if (planBlocks && boxTiers.length) {
      var boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);   // origin at the tier's base
      var boxMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
      var boxIM = new THREE.InstancedMesh(boxGeo, boxMat, boxTiers.length); boxIM.name = 'city-tiers-box';
      fill(boxIM, boxTiers); meshes++;
    }
    if (planBlocks && taperTiers.length) {
      // 4-sided prism rotated 45° so its faces align with the local axes; radii chosen so the scaled
      // footprint is w×d at the base narrowing to ~0.6·w×0.6·d at the top (taper/needle silhouette).
      var tapGeo = new THREE.CylinderGeometry(0.424, 0.707, 1, 4); tapGeo.rotateY(Math.PI / 4); tapGeo.translate(0, 0.5, 0);
      var tapMat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.15 });
      var tapIM = new THREE.InstancedMesh(tapGeo, tapMat, taperTiers.length); tapIM.name = 'city-tiers-taper';
      fill(tapIM, taperTiers); meshes++;
    }
    if (D.lamps.length) {
      var poleH = 5 * U;
      var poleGeo = new THREE.CylinderGeometry(0.09 * U, 0.12 * U, poleH, 5); poleGeo.translate(0, poleH / 2, 0);
      var poleIM = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.7, metalness: 0.4 }), D.lamps.length);
      poleIM.name = 'city-lamp-poles';
      var headGeo = new THREE.SphereGeometry(0.32 * U, 8, 6); headGeo.translate(0, poleH, 0);
      var headIM = new THREE.InstancedMesh(headGeo, new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }), D.lamps.length);
      headIM.name = 'city-lamp-heads';
      for (var li = 0; li < D.lamps.length; li++) {
        var lp = D.lamps[li];
        dummy.position.set(lp.x, heightAt(lp.x, lp.z), lp.z);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        poleIM.setMatrixAt(li, dummy.matrix); headIM.setMatrixAt(li, dummy.matrix);
      }
      poleIM.instanceMatrix.needsUpdate = true; headIM.instanceMatrix.needsUpdate = true;
      poleIM.frustumCulled = false; headIM.frustumCulled = false;
      group.add(poleIM); group.add(headIM); meshes += 2;
    }

    // ENTRYWAYS (2026-11-29, owner: "perfect entry ways and accents"): every plan building gets a
    // finished entry on its centre-facing side (the radial road direction): a stone apron slab, a
    // threshold step at the footprint edge, and a gold trim bar — three instanced meshes total,
    // visual only (buildings unmoved, no colliders, ground heights unchanged). The apron sits
    // outside the rotated footprint's support radius along the inward direction, so it never
    // clips the building and always lines up with the ring/spoke roads.
    var baseById = {}, entryList = [];
    for (var bi = 0; bi < D.boxes.length; bi++) {
      var bb = D.boxes[bi];
      if (bb.y0 === 0 && bb.id && !baseById[bb.id]) { baseById[bb.id] = bb; entryList.push(bb); }
    }
    var entriesBuilt = 0;
    if (planBlocks && entryList.length) {
      var apronGeo = new THREE.BoxGeometry(1, 1, 1); apronGeo.translate(0, 0.5, 0);
      var apronIM = new THREE.InstancedMesh(apronGeo, new THREE.MeshStandardMaterial({ color: 0x39414f, roughness: 0.92, metalness: 0.05 }), entryList.length);
      apronIM.name = 'city-entry-aprons';
      var stepGeo = new THREE.BoxGeometry(1, 1, 1); stepGeo.translate(0, 0.5, 0);
      var stepIM = new THREE.InstancedMesh(stepGeo, new THREE.MeshStandardMaterial({ color: 0x4a5263, roughness: 0.85, metalness: 0.08 }), entryList.length);
      stepIM.name = 'city-entry-steps';
      var trimGeo = new THREE.BoxGeometry(1, 1, 1); trimGeo.translate(0, 0.5, 0);
      var trimIM = new THREE.InstancedMesh(trimGeo, new THREE.MeshStandardMaterial({ color: 0x2a2205, metalness: 0.82, roughness: 0.30, emissive: 0xffcf4a, emissiveIntensity: 0.35 }), entryList.length);
      trimIM.name = 'city-entry-trim';
      for (var ei = 0; ei < entryList.length; ei++) {
        var eb = entryList[ei], er = Math.hypot(eb.x, eb.z);
        var edx = er > 1 ? -eb.x / er : 0, edz = er > 1 ? -eb.z / er : 1;
        var ec = Math.cos(eb.rotY), es = Math.sin(eb.rotY);
        var elx = edx * ec - edz * es, elz = edx * es + edz * ec;   // inward dir in building-local axes
        var support = (Math.abs(elx) * eb.w + Math.abs(elz) * eb.d) / 2;
        var ew2 = Math.min(Math.max(eb.w * 0.35, 4 * U), 10 * U);
        var eyaw = Math.atan2(edx, edz);
        var egy = heightAt(eb.x, eb.z);
        dummy.rotation.set(0, eyaw, 0);
        dummy.position.set(eb.x + edx * (support + 1.7 * U), egy + 0.05 * U, eb.z + edz * (support + 1.7 * U));
        dummy.scale.set(ew2, 0.16 * U, 3.4 * U); dummy.updateMatrix(); apronIM.setMatrixAt(ei, dummy.matrix);
        dummy.position.set(eb.x + edx * (support + 0.35 * U), egy + 0.05 * U, eb.z + edz * (support + 0.35 * U));
        dummy.scale.set(ew2, 0.30 * U, 0.7 * U); dummy.updateMatrix(); stepIM.setMatrixAt(ei, dummy.matrix);
        dummy.position.set(eb.x + edx * (support + 0.78 * U), egy + 0.05 * U, eb.z + edz * (support + 0.78 * U));
        dummy.scale.set(ew2, 0.36 * U, 0.16 * U); dummy.updateMatrix(); trimIM.setMatrixAt(ei, dummy.matrix);
        entriesBuilt++;
      }
      apronIM.instanceMatrix.needsUpdate = true; stepIM.instanceMatrix.needsUpdate = true; trimIM.instanceMatrix.needsUpdate = true;
      apronIM.frustumCulled = false; stepIM.frustumCulled = false; trimIM.frustumCulled = false;
      group.add(apronIM); group.add(stepIM); group.add(trimIM); meshes += 3;
    }

    // Plazas + parks (inner-realm dressing): pads, fountain ponds, trees — instanced like everything else.
    function padIM(items, color, name) {
      if (!items.length) return;
      var g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0);
      var im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: color, roughness: 0.95, metalness: 0 }), items.length);
      im.name = name;
      for (var i = 0; i < items.length; i++) {
        var p = items[i];
        dummy.position.set(p.x, heightAt(p.x, p.z), p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.set(p.w, 0.35 * U, p.d);
        dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true; im.frustumCulled = false;
      group.add(im); meshes++;
    }
    if (dressing) {
      padIM(D.plazas, 0x9aa3ad, 'city-plaza-pads');
      padIM(D.parks, 0x3f7a3a, 'city-park-pads');
    }
    var ponds = D.plazas.filter(function (p) { return p.fountainR > 0; });
    if (dressing && ponds.length) {
      var pondGeo = new THREE.CylinderGeometry(1, 1, 1, 24); pondGeo.translate(0, 0.5, 0);
      var pondIM = new THREE.InstancedMesh(pondGeo, new THREE.MeshStandardMaterial({ color: 0x1e7f8c, roughness: 0.15, metalness: 0, emissive: 0x0a3d46, emissiveIntensity: 0.6 }), ponds.length);
      pondIM.name = 'city-fountain-ponds';
      var rimGeo = new THREE.TorusGeometry(1, 0.07, 6, 28); rimGeo.rotateX(Math.PI / 2);
      var rimIM = new THREE.InstancedMesh(rimGeo, new THREE.MeshStandardMaterial({ color: 0xc9cfd6, roughness: 0.6, metalness: 0.1 }), ponds.length);
      rimIM.name = 'city-fountain-rims';
      for (var pi = 0; pi < ponds.length; pi++) {
        var pp = ponds[pi], gy = heightAt(pp.x, pp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(pp.x, gy + 0.2 * U, pp.z); dummy.scale.set(pp.fountainR, 0.35 * U, pp.fountainR);
        dummy.updateMatrix(); pondIM.setMatrixAt(pi, dummy.matrix);
        dummy.position.set(pp.x, gy + 0.45 * U, pp.z); dummy.scale.set(pp.fountainR, pp.fountainR, pp.fountainR);
        dummy.updateMatrix(); rimIM.setMatrixAt(pi, dummy.matrix);
      }
      pondIM.instanceMatrix.needsUpdate = true; rimIM.instanceMatrix.needsUpdate = true;
      pondIM.frustumCulled = false; rimIM.frustumCulled = false;
      group.add(pondIM); group.add(rimIM); meshes += 2;
    }
    if (dressing && D.trees.length) {
      var trunkH = 2.2 * U;
      var trunkGeo = new THREE.CylinderGeometry(0.12 * U, 0.18 * U, trunkH, 5); trunkGeo.translate(0, trunkH / 2, 0);
      var trunkIM = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3421, roughness: 1 }), D.trees.length);
      trunkIM.name = 'city-tree-trunks';
      var canGeo = new THREE.IcosahedronGeometry(1, 0);
      var canIM = new THREE.InstancedMesh(canGeo, new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.9, flatShading: true }), D.trees.length);
      canIM.name = 'city-tree-canopies';
      for (var ti = 0; ti < D.trees.length; ti++) {
        var t = D.trees[ti], ty = heightAt(t.x, t.z);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(t.x, ty, t.z); dummy.updateMatrix(); trunkIM.setMatrixAt(ti, dummy.matrix);
        dummy.position.set(t.x, ty + trunkH + t.r * 0.7, t.z); dummy.scale.set(t.r, t.r * 0.85, t.r);
        dummy.updateMatrix(); canIM.setMatrixAt(ti, dummy.matrix);
      }
      trunkIM.instanceMatrix.needsUpdate = true; canIM.instanceMatrix.needsUpdate = true;
      trunkIM.frustumCulled = false; canIM.frustumCulled = false;
      group.add(trunkIM); group.add(canIM); meshes += 2;
    }

    if (scene) scene.add(group);
    return {
      group: group,
      stats: { buildings: D.stats.buildings, buildingsRendered: planBlocks ? D.stats.buildings : 0, planBlocksRendered: planBlocks, entries: entriesBuilt, tiers: D.stats.tiers, lamps: D.stats.lamps, plazas: D.stats.plazas,
        parks: D.stats.parks, trees: D.stats.trees, byKind: D.stats.byKind,
        meshes: meshes, drawCalls: meshes,
        naiveDrawCalls: D.stats.tiers + D.stats.lamps * 2 + D.stats.plazas * 3 + D.stats.parks + D.stats.trees * 2, radiusM: D.stats.radiusM,
        reseated: D.stats.reseated, reseatMaxM: D.stats.reseatMaxM, unresolved: D.stats.unresolved },
      dispose: function () {
        group.traverse(function (m) { if (m.isInstancedMesh) { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); } });
        if (group.parent) group.parent.remove(group);
      }
    };
  }

  var api = { planDistrict: planDistrict, build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldCityBuilder = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
