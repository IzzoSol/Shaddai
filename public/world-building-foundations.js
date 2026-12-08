/* world-building-foundations.js — BUILDING FOUNDATIONS / UNDERSIDE CLOSURE (2026-12-08).
 *
 * Audit that produced this slice (agent-city + regular-city, code-read 2026-12-08):
 *   • Regular city: 239 designed district GLBs (grid-fabric-districts-v1.json minus the
 *     3 district-hero + 3 district-podium marks, which become landmarks) already carry a
 *     model-space foundation part (world-clusters-v4 foundationPlan, skirt 0.28–0.7 model
 *     units) and seat at minGround() — the minimum of the centre + 8 ring samples at
 *     0.35× footprint width. The footprint CORNERS (0.71× half-diagonal) are never sampled,
 *     so ground falling away past the sample ring can expose the building underside.
 *   • Agent city: 6 procedural towers (world-buildings.js) seat their monument socle at
 *     gy(centre) only — a single centre sample — with the skirt buried 2.8u below it.
 *     Ground more than 2.8u below centre anywhere under the footprint floats the base.
 *   • The 3 district landmarks seat at minGround over a 50 m ring and have no separate
 *     foundation part; their plaza disc underside is the closure risk there (not touched
 *     here — plaza is walk-on, a plinth ring would change its approach).
 *
 * This module is the closure pass, polish-in-place: one instanced stone plinth + cap per
 * building, seated from NINE ground samples (centre, 4 corners, 4 edge midpoints of the
 * real footprint, rotated by the building yaw). Plinth bottom = lowest sample − bury,
 * plinth top = highest sample + lip (agent towers cap the top below their door landing),
 * so no sampled ground point can show a gap under the building. Buildings, colliders,
 * plot/deed state and ground heights are untouched. Two InstancedMeshes total (+2 draw
 * calls) however many buildings. ?foundations2=0 disables (host wiring).
 *
 * API:
 *   WorldBuildingFoundations.districtItems(plan, U)  -> items[]  (PURE)
 *   WorldBuildingFoundations.agentItems(sectors)     -> items[]  (PURE)
 *   WorldBuildingFoundations.seatPlan(item, heightAt, o?) -> seated plan (PURE)
 *   WorldBuildingFoundations.audit(items, heightAt, o?)   -> counts/spans (PURE)
 *   WorldBuildingFoundations.build({ THREE, scene, heightAt, items, U? })
 *     -> { group, stats: { checked, fixed, meshes, drawCalls, maxSpanU }, dispose() }
 * Node: require() exposes the same API for the structural test.
 */
(function (root) {
  'use strict';

  var U0 = 7 / 1.8;
  // Footprint aspect per district model: sx/sz extents of the shipped GLBs, normalised so
  // the widest side = 1 (len_m scales the widest side in world-clusters-v4). Measured
  // from public/assets/models/shaddai-city/sc-*.glb position accessor extents 2026-12-08.
  var ASPECT = {
    'sc-civic-tower': [0.976, 1], 'sc-garden': [1, 0.804], 'sc-market': [1, 0.724],
    'sc-office': [1, 0.986], 'sc-office-mid': [1, 0.806], 'sc-storefront-l': [1, 0.696],
    'sc-storefront-s': [1, 0.836], 'sc-techlab': [1, 0.706], 'sc-tower-setback': [1, 0.747],
    'sc-tower-slab': [1, 1], 'sc-tower-spire': [1, 1]
  };
  // Agent tower footprints (world units), mirroring the world-buildings.js build queue:
  // nexus-hub 140, library 258, aegis 145, museum 140, markets-exchange 145, oracle 138.
  // SHADDAI centre is the bazaar marketplace (no tower socle) and is not plinthed here.
  var AGENT_FP = { NEXUS: 140, QUILL: 258, PIKADON: 145, TURTLE: 140, ZEROX: 145, ORACLE: 138 };
  var BURY_M = 1.4, LIP_M = 0.12, MARGIN_M = 0.4, CAP_M = 0.18;

  function districtItems(plan, U) {
    U = U || U0;
    var items = (plan && plan.items) || [], out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || it.role === 'district-hero' || it.role === 'district-podium') continue;
      var a = ASPECT[it.key] || [1, 1], len = (it.len_m || 0) * U;
      if (!(len > 0) || !isFinite(it.x_m) || !isFinite(it.y_m)) continue;
      out.push({
        id: it.key + '@' + it.x_m + ',' + it.y_m, kind: 'district', key: it.key,
        x: it.x_m * U, z: -it.y_m * U, w: len * a[0], d: len * a[1],
        rotY: -(it.yaw || 0) * Math.PI / 180
      });
    }
    return out;
  }

  function agentItems(sectors) {
    var out = [];
    (sectors || []).forEach(function (s) {
      if (!s || !AGENT_FP[s.code] || !s.pos) return;
      // Socle plinth radius is fp*0.458 (world-buildings addMonumentBase); plinth square
      // at fp*0.94 sits just proud of it. Top capped 0.30u over centre ground so it never
      // buries the door landing at centre + SOCLE_RISE (0.35u).
      out.push({
        id: 'agent:' + s.code, kind: 'agent', key: s.code,
        x: s.pos[0], z: s.pos[1], w: AGENT_FP[s.code] * 0.94, d: AGENT_FP[s.code] * 0.94,
        rotY: 0, topCapRel: 0.30
      });
    });
    return out;
  }

  // Nine samples: centre + corners + edge midpoints of the rotated footprint.
  function seatPlan(item, heightAt, o) {
    o = o || {};
    var U = o.U || U0;
    var bury = (o.buryM != null ? o.buryM : BURY_M) * U;
    var lip = (o.lipM != null ? o.lipM : LIP_M) * U;
    var margin = (o.marginM != null ? o.marginM : MARGIN_M) * U;
    var hw = item.w / 2, hd = item.d / 2;
    var c = Math.cos(item.rotY || 0), s = Math.sin(item.rotY || 0);
    var pts = [[0, 0], [-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd],
               [0, -hd], [0, hd], [-hw, 0], [hw, 0]];
    var min = Infinity, max = -Infinity, centre = 0;
    for (var i = 0; i < pts.length; i++) {
      // local +x -> (c, -s), local +z -> (s, c) under rotation.y (three convention)
      var wx = item.x + pts[i][0] * c + pts[i][1] * s;
      var wz = item.z - pts[i][0] * s + pts[i][1] * c;
      var g = heightAt(wx, wz);
      if (!isFinite(g)) g = 0;
      if (i === 0) centre = g;
      if (g < min) min = g;
      if (g > max) max = g;
    }
    var bottomY = min - bury;
    var topY = max + lip;
    if (item.topCapRel != null) topY = Math.min(topY, centre + item.topCapRel);
    if (topY < bottomY + 0.05 * U) topY = bottomY + 0.05 * U;
    return {
      id: item.id, kind: item.kind, key: item.key, x: item.x, z: item.z,
      w: item.w + margin * 2, d: item.d + margin * 2, rotY: item.rotY || 0,
      bottomY: bottomY, topY: topY, height: topY - bottomY,
      minGround: min, maxGround: max, centreGround: centre, span: max - min, samples: pts.length
    };
  }

  function audit(items, heightAt, o) {
    var plans = (items || []).map(function (it) { return seatPlan(it, heightAt, o); });
    var byKind = {}, maxSpan = 0, sloped = 0;
    plans.forEach(function (p) {
      byKind[p.kind] = (byKind[p.kind] || 0) + 1;
      if (p.span > maxSpan) maxSpan = p.span;
      if (p.span > 0.01) sloped++;
    });
    return { checked: plans.length, byKind: byKind, maxSpanU: maxSpan, sloped: sloped, plans: plans };
  }

  function build(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene, U = o.U || U0;
    var heightAt = typeof o.heightAt === 'function' ? o.heightAt : function () { return 0; };
    var items = (o.items || []).filter(function (it) {
      return it && isFinite(it.x) && isFinite(it.z) && it.w > 0 && it.d > 0;
    });
    var group = new THREE.Group(); group.name = 'building-foundations';
    var A = audit(items, heightAt, { U: U });
    var meshes = 0;
    if (A.plans.length) {
      var capH = CAP_M * U;
      var geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);   // origin at plinth base
      var plinthIM = new THREE.InstancedMesh(geo,
        new THREE.MeshStandardMaterial({ color: 0x5d5546, roughness: 0.92, metalness: 0.05 }), A.plans.length);
      plinthIM.name = 'building-foundation-plinths';
      var capIM = new THREE.InstancedMesh(geo.clone(),
        new THREE.MeshStandardMaterial({ color: 0xa79b83, roughness: 0.82, metalness: 0.08 }), A.plans.length);
      capIM.name = 'building-foundation-caps';
      var dummy = new THREE.Object3D();
      A.plans.forEach(function (p, i) {
        dummy.rotation.set(0, p.rotY, 0);
        dummy.position.set(p.x, p.bottomY, p.z);
        dummy.scale.set(p.w, p.height, p.d); dummy.updateMatrix();
        plinthIM.setMatrixAt(i, dummy.matrix);
        // Cap: top slice of the plinth, a touch wider — the finished base-course lip.
        dummy.position.set(p.x, p.topY - capH, p.z);
        dummy.scale.set(p.w + 0.3 * U, capH, p.d + 0.3 * U); dummy.updateMatrix();
        capIM.setMatrixAt(i, dummy.matrix);
      });
      [plinthIM, capIM].forEach(function (im) {
        im.instanceMatrix.needsUpdate = true;
        im.frustumCulled = false;   // instances span the whole city; never cull the set
        im.castShadow = false; im.receiveShadow = true;
        group.add(im); meshes++;
      });
    }
    if (scene) scene.add(group);
    return {
      group: group,
      stats: { checked: A.checked, fixed: A.checked, byKind: A.byKind, sloped: A.sloped,
               maxSpanU: A.maxSpanU, meshes: meshes, drawCalls: meshes },
      dispose: function () {
        group.traverse(function (m) { if (m.isInstancedMesh) { m.geometry.dispose(); m.material.dispose(); } });
        if (group.parent) group.parent.remove(group);
      }
    };
  }

  var api = { ASPECT: ASPECT, AGENT_FP: AGENT_FP, BURY_M: BURY_M, LIP_M: LIP_M,
              MARGIN_M: MARGIN_M, CAP_M: CAP_M,
              districtItems: districtItems, agentItems: agentItems,
              seatPlan: seatPlan, audit: audit, build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldBuildingFoundations = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
