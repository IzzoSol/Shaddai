/* world-level-authoring.js — original level/world authoring validators.
 * Techniques: separated level systems (data, visuals, collision, navigation,
 * zones), readable play (visible threats/exits before commitment), landmark
 * guidance, deterministic validation, and performance guardrails
 * (repeatable scene, diagnose CPU vs GPU, low-risk fixes first).
 */
(function (root) {
  'use strict';
  function dist2(a, b) { var dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; }
  // Validate a level doc: stable ids, zone containment, route clearance, no soft locks.
  function validateLevel(doc) {
    doc = doc || {};
    var faults = [], ids = {};
    function reg(kind, list) {
      (list || []).forEach(function (e) {
        if (!e.id) faults.push(kind + '-missing-id');
        else if (ids[e.id]) faults.push('duplicate-id:' + e.id);
        ids[e.id] = kind;
      });
    }
    reg('zone', doc.zones); reg('anchor', doc.anchors); reg('gate', doc.gates); reg('pickup', doc.pickups);
    var zones = {};
    (doc.zones || []).forEach(function (z) { zones[z.id] = z; });
    (doc.anchors || []).forEach(function (a) {
      var z = zones[a.zone];
      if (!z) { faults.push('anchor-' + a.id + '-unknown-zone'); return; }
      if (Math.abs(a.x - z.x) > z.w / 2 || Math.abs(a.z - z.z) > z.d / 2) faults.push('anchor-' + a.id + '-outside-zone');
    });
    (doc.gates || []).forEach(function (g) {
      if (!zones[g.from] || !zones[g.to]) faults.push('gate-' + g.id + '-dangling');
      if (g.from === g.to) faults.push('gate-' + g.id + '-self-loop');
    });
    // Route clearance: no anchor may sit inside a hazard radius.
    (doc.hazards || []).forEach(function (h) {
      (doc.anchors || []).forEach(function (a) {
        if (a.kind === 'spawn' && dist2(a, h) < (h.r || 2) * (h.r || 2)) faults.push('spawn-' + a.id + '-inside-hazard-' + h.id);
      });
    });
    // Reachability: every zone reachable from spawn zone through gates.
    var spawn = (doc.anchors || []).filter(function (a) { return a.kind === 'spawn'; })[0];
    if (spawn && zones[spawn.zone]) {
      var seen = {}, queue = [spawn.zone]; seen[spawn.zone] = true;
      while (queue.length) {
        var cur = queue.shift();
        (doc.gates || []).forEach(function (g) {
          var nxt = g.from === cur ? g.to : (g.to === cur ? g.from : null);
          if (nxt && !seen[nxt]) { seen[nxt] = true; queue.push(nxt); }
        });
      }
      Object.keys(zones).forEach(function (zid) { if (!seen[zid]) faults.push('zone-' + zid + '-unreachable'); });
    } else faults.push('no-spawn-anchor');
    return { ok: faults.length === 0, faults: faults };
  }
  // Performance guardrail: classify the limiting side from frame stats.
  function diagnosePerf(stats) {
    stats = stats || {};
    var cpu = (stats.simMs || 0) + (stats.allocMs || 0) + (stats.pathMs || 0);
    var gpu = (stats.drawMs || 0) + (stats.postMs || 0);
    var side = cpu > gpu * 1.3 ? 'cpu' : (gpu > cpu * 1.3 ? 'gpu' : 'balanced');
    var fixes = side === 'cpu' ? ['pool-per-frame-allocations', 'spatial-partition-actor-scans', 'stagger-pathfinding']
      : side === 'gpu' ? ['instance-repeated-meshes', 'cap-shadow-map-by-distance', 'reduce-transparent-overdraw']
      : ['hold-quality', 'watch-frame-time'];
    return { side: side, cpuMs: cpu, gpuMs: gpu, fixes: fixes, frameMs: stats.frameMs || (cpu + gpu) };
  }
  // Landmark guidance score: exits/objectives should have a visible landmark nearby.
  function guidance(doc) {
    var landmarks = (doc && doc.landmarks) || [], targets = ((doc && doc.anchors) || []).filter(function (a) { return a.kind === 'exit' || a.kind === 'objective'; });
    var guided = targets.filter(function (t) { return landmarks.some(function (l) { return dist2(t, l) < 60 * 60; }); });
    return { targets: targets.length, guided: guided.length, ok: targets.length === guided.length };
  }
  root.WorldLevelAuthoring = { validateLevel: validateLevel, diagnosePerf: diagnosePerf, guidance: guidance };
})(typeof window !== 'undefined' ? window : globalThis);
