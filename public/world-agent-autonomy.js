/* world-agent-autonomy.js — realm-agent wiring for Shaddai (2026-11-30).
 *
 * Connects the MCP realm-agent layer (evidence-first plans, pathfinding,
 * market prep, trade verification) to live realm seams:
 *   - council agents + Globots move to named buildings/stations on a graph
 *     built from WORLD_LAYOUT roads, realm spawns, and transition gates;
 *   - every autonomous action writes a receipt (dispatch is not completion —
 *     arrival/interaction evidence closes the receipt);
 *   - anything spending Sparks is blocked without PayBox approval + a cost
 *     quote shown before charge;
 *   - market prep is PAPER only (supplied history, transparent score, never a
 *     forecast, never an order);
 *   - multiplayer observe reads poll-based presence honestly (room cap 200,
 *     render cap 32, 8 s TTL) and treats chat as untrusted input.
 *
 * Extra applications on the same seams: guided tours, onboarding routes,
 * quest companions, shop errands, market-making prep (paper), and anti-scam
 * trade checks. ?agentauto=0 disables the host wiring.
 */
(function (root) {
  'use strict';

  var ROOM_CAP = 200, RENDER_CAP = 32, PRESENCE_TTL_MS = 8000;
  var SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|credential|private[_-]?key|session|cookie)/i;
  var receiptSeq = 0;

  function finite(v) { return typeof v === 'number' && isFinite(v); }
  function dist(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return Math.hypot(dx, dz); }
  function yawTo(x, z, tx, tz) { return Math.atan2(tx - x, tz - z); }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  function hasSecretField(value, seen) {
    seen = seen || new Set();
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    for (var k in value) {
      if (SECRET_KEY.test(k)) return true;
      if (hasSecretField(value[k], seen)) return true;
    }
    return false;
  }

  function redact(value, seen) {
    seen = seen || new WeakMap();
    if (!value || typeof value !== 'object') return value;
    if (seen.has(value)) return '[circular]';
    seen.set(value, true);
    if (Array.isArray(value)) return value.map(function (v) { return redact(v, seen); });
    var out = {};
    for (var k in value) out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(value[k], seen);
    return out;
  }

  function makeReceipt(fields) {
    receiptSeq += 1;
    var r = {
      id: 'agent-auto-' + receiptSeq,
      kind: 'shaddai-agent-autonomy/1',
      at: fields.at || Date.now(),
      label: fields.label || 'SIM',
      agentId: fields.agentId || null,
      action: fields.action || 'move',
      status: fields.status || 'dispatched',
      evidence: fields.evidence || [],
      detail: redact(fields.detail || {})
    };
    return r;
  }

  /* ── graph ──────────────────────────────────────────────────────────────── */

  function frontPos(pos) {
    // Building-front standing spot: pull the sector centre toward the plaza
    // centre, matching how world-main places council hosts in front of doors.
    var x = +pos[0] || 0, z = +pos[1] || 0, d = Math.hypot(x, z);
    if (d < 1) return { x: x, z: z };
    return { x: x - (x / d) * 74, z: z - (z / d) * 74 };
  }

  function buildGraph(opts) {
    opts = opts || {};
    var layout = opts.layout || {};
    var nodes = {}, order = [];
    function add(id, name, kind, x, z, extra) {
      if (!id || nodes[id] || !finite(x) || !finite(z)) return null;
      var n = { id: id, name: name || id, kind: kind || 'point', x: x, z: z };
      if (extra) for (var k in extra) n[k] = extra[k];
      nodes[id] = n; order.push(id); return n;
    }
    (layout.sectors || []).forEach(function (s) {
      if (!s || !s.code || !s.pos) return;
      var p = frontPos(s.pos);
      add('building:' + s.code, s.name + ' (' + s.code + ')', 'building', p.x, p.z, { agent: s.code, realm: s.biome || null });
    });
    (layout.landmarks || []).forEach(function (l) {
      if (l && l.id && l.pos) add('landmark:' + l.id, l.name || l.id, 'landmark', +l.pos[0] || 0, +l.pos[1] || 0);
    });
    (layout.stations || []).forEach(function (st) {
      if (st && st.id && st.pos) add('station:' + st.id, st.name || st.id, 'station', +st.pos[0] || 0, +st.pos[1] || 0, { realm: st.realm || null });
    });
    if (opts.spawnPoints && opts.spawnPoints.realmSpawns) {
      try {
        opts.spawnPoints.realmSpawns(layout, opts.spawnOpts || {}).forEach(function (s) {
          if (s && s.realm) add('spawn:' + s.realm, s.name || ('Spawn ' + s.realm), 'spawn', s.x, s.z, { realm: s.realm, stationId: s.stationId || null });
        });
      } catch (e) { /* spawn seam optional */ }
    }
    if (opts.transitions && opts.transitions.boundaryPoints) {
      try {
        opts.transitions.boundaryPoints(layout).forEach(function (p) {
          if (p && p.realm) add('gate:' + p.realm, 'Gate to ' + p.realm, 'gate', p.x, p.z, { realm: p.realm, stationId: p.stationId || null });
        });
      } catch (e) { /* transition seam optional */ }
    }
    (opts.camps || []).forEach(function (c, i) {
      if (c && finite(c.x) && finite(c.z)) add('camp:' + (c.id || i), c.name || ('Camp ' + (i + 1)), 'camp', c.x, c.z);
    });
    (opts.points || []).forEach(function (p) {
      if (p && p.id) add(p.id, p.name, p.kind, p.x, p.z, p);
    });

    var adj = {};
    order.forEach(function (id) { adj[id] = {}; });
    function link(a, b) {
      if (!nodes[a] || !nodes[b] || a === b) return;
      var d = dist(nodes[a].x, nodes[a].z, nodes[b].x, nodes[b].z);
      adj[a][b] = d; adj[b][a] = d;
    }
    (layout.roads || []).forEach(function (r) {
      if (Array.isArray(r) && r.length === 2) link('building:' + r[0], 'building:' + r[1]);
    });
    // Transit ring: stations in angular order around the centre.
    var stations = order.filter(function (id) { return nodes[id].kind === 'station'; })
      .sort(function (a, b) { return Math.atan2(nodes[a].z, nodes[a].x) - Math.atan2(nodes[b].z, nodes[b].x); });
    for (var i = 0; i < stations.length; i++) link(stations[i], stations[(i + 1) % stations.length]);
    order.forEach(function (id) {
      var n = nodes[id];
      if (n.stationId) link(id, 'station:' + n.stationId);
      if (n.kind === 'spawn' && n.realm) link(id, 'gate:' + n.realm);
    });
    (opts.edges || []).forEach(function (e) { if (Array.isArray(e)) link(e[0], e[1]); });
    // Nearest-neighbour stitching keeps the graph connected across seams.
    var maxEdge = finite(opts.maxEdge) ? opts.maxEdge : 2200, kNear = opts.kNear || 3;
    order.forEach(function (id) {
      var sorted = order.filter(function (o) { return o !== id; })
        .sort(function (a, b) { return dist(nodes[id].x, nodes[id].z, nodes[a].x, nodes[a].z) - dist(nodes[id].x, nodes[id].z, nodes[b].x, nodes[b].z); });
      for (var j = 0; j < Math.min(kNear, sorted.length); j++) {
        if (dist(nodes[id].x, nodes[id].z, nodes[sorted[j]].x, nodes[sorted[j]].z) <= maxEdge) link(id, sorted[j]);
      }
    });
    return { nodes: nodes, order: order, adj: adj };
  }

  function findRoute(graph, from, toId) {
    if (!graph || !graph.nodes[toId]) return { ok: false, error: 'unknown_target', path: [], points: [] };
    var goal = graph.nodes[toId];
    var startId = null, startPos = null;
    if (typeof from === 'string' && graph.nodes[from]) { startId = from; startPos = graph.nodes[from]; }
    else if (from && finite(from.x) && finite(from.z)) startPos = from;
    else return { ok: false, error: 'unknown_start', path: [], points: [] };

    var adj = {};
    graph.order.forEach(function (id) { adj[id] = Object.assign({}, graph.adj[id]); });
    if (!startId) {
      startId = '__start';
      adj[startId] = {};
      graph.order.slice().sort(function (a, b) {
        return dist(startPos.x, startPos.z, graph.nodes[a].x, graph.nodes[a].z) - dist(startPos.x, startPos.z, graph.nodes[b].x, graph.nodes[b].z);
      }).slice(0, 3).forEach(function (id) { adj[startId][id] = dist(startPos.x, startPos.z, graph.nodes[id].x, graph.nodes[id].z); });
    }
    var h = function (id) { var n = id === '__start' ? startPos : graph.nodes[id]; return dist(n.x, n.z, goal.x, goal.z); };
    var open = [{ id: startId, g: 0, f: h(startId), parent: null }];
    var seen = {}; seen[startId] = open[0];
    var best = open[0];
    while (open.length) {
      open.sort(function (a, b) { return a.f - b.f; });
      var cur = open.shift();
      if (cur.id === toId) { best = cur; break; }
      if (h(cur.id) < h(best.id)) best = cur;
      var nbrs = adj[cur.id] || {};
      for (var nb in nbrs) {
        var g = cur.g + nbrs[nb];
        if (!seen[nb] || g < seen[nb].g) {
          var node = { id: nb, g: g, f: g + h(nb), parent: cur };
          seen[nb] = node; open.push(node);
        }
      }
    }
    if (!seen[toId]) return { ok: false, error: 'no_route', path: [], points: [], nearest: best.id };
    var path = [], cur2 = seen[toId];
    while (cur2) { if (cur2.id !== '__start') path.unshift(cur2.id); cur2 = cur2.parent; }
    var points = path.map(function (id) { var n = graph.nodes[id]; return { id: id, name: n.name, kind: n.kind, x: n.x, z: n.z }; });
    return { ok: true, path: path, points: points, distance: Math.round(seen[toId].g * 10) / 10, evidence: ['route_found'] };
  }

  /* ── plans + economy guard ──────────────────────────────────────────────── */

  var ACTION_EVIDENCE = {
    move: ['arrived'], use_station: ['arrived', 'station_used'], shop_errand: ['arrived', 'shop_visited'],
    tour: ['arrived', 'tour_stop'], quest: ['arrived', 'quest_objective'], onboard: ['arrived', 'onboarded'],
    observe: ['observed'], market_prep: ['paper_plan_ready']
  };

  function planAction(args) {
    args = args || {};
    var action = ACTION_EVIDENCE[args.action] ? args.action : 'move';
    var blockers = [];
    if (hasSecretField(args)) blockers.push('secret_field_refused');
    var spend = finite(args.spendSparks) ? args.spendSparks : 0;
    if (spend > 0) {
      var okApproval = args.approval && args.approval.approved === true && finite(args.approval.costSparks) && args.approval.costSparks >= spend;
      if (!okApproval) blockers.push('paybox_approval_required');
    }
    return {
      ok: blockers.length === 0,
      action: action,
      agentId: args.agentId || null,
      target: args.target || null,
      spendSparks: spend,
      costShownBeforeCharge: spend > 0 ? (args.approval && finite(args.approval.costSparks) ? args.approval.costSparks : null) : 0,
      evidence: ACTION_EVIDENCE[action].slice(),
      steps: [
        { step: 'observe', note: 'shape a fresh world snapshot (secrets redacted)' },
        { step: 'dispatch', note: 'move/interact through the host seam' },
        { step: 'verify', note: 'complete only when named evidence is observed' },
        { step: 'receipt', note: 'write one receipt per autonomous action' }
      ],
      blockers: blockers
    };
  }

  /* ── market prep (paper only) ───────────────────────────────────────────── */

  function seriesStats(history) {
    var vals = (Array.isArray(history) ? history : []).map(Number).filter(isFinite);
    if (vals.length < 2) return null;
    var first = vals[0], last = vals[vals.length - 1];
    var mean = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    var sd = Math.sqrt(vals.reduce(function (a, b) { return a + (b - mean) * (b - mean); }, 0) / vals.length);
    return { count: vals.length, first: first, last: last, changePct: first ? Math.round(((last - first) / first) * 10000) / 100 : 0, volatility: mean ? Math.round((sd / mean) * 10000) / 100 : 0 };
  }

  function marketPrep(snapshot, opts) {
    opts = opts || {};
    if (hasSecretField(snapshot) || hasSecretField(opts)) return { ok: false, label: 'PAPER', error: 'secret_field_refused', candidates: [] };
    var items = (snapshot && Array.isArray(snapshot.items)) ? snapshot.items : [];
    var candidates = [], rejected = [];
    items.forEach(function (item) {
      var stats = seriesStats(item && item.history);
      if (!stats) { rejected.push({ id: item && item.id, name: item && item.name, why: 'needs at least 2 supplied history points' }); return; }
      var volume = finite(item.volume) ? item.volume : 0;
      var score = clamp(50 + stats.changePct * 2 - stats.volatility * 3 + Math.min(10, volume / 1000), 0, 100);
      candidates.push({
        id: item.id || null, name: item.name || null, score: Math.round(score * 10) / 10, stats: stats,
        reasons: ['supplied-history change ' + stats.changePct + '%', 'volatility ' + stats.volatility + '%'],
        label: 'PAPER SCREEN — supplied history only, not a forecast'
      });
    });
    candidates.sort(function (a, b) { return b.score - a.score; });
    var execution = { mode: 'paper', ordersPlaced: 0, note: 'Prep only. Real execution needs PayBox approval + a Sparks cost quote shown before charge.' };
    if (opts.execute) {
      var plan = planAction({ action: 'market_prep', spendSparks: finite(opts.spendSparks) ? opts.spendSparks : 0, approval: opts.approval });
      execution.blocked = !plan.ok; execution.blockers = plan.blockers;
      execution.note = plan.ok ? 'Approved prep recorded; order placement stays with the host trading seam.' : 'Blocked: ' + plan.blockers.join(', ');
    }
    return { ok: true, label: 'PAPER', candidates: candidates, rejected: rejected, execution: execution };
  }

  function marketMakingPrep(snapshot, opts) {
    opts = opts || {};
    var prep = marketPrep(snapshot, opts);
    if (!prep.ok) return prep;
    var cap = finite(opts.inventoryCapSparks) ? opts.inventoryCapSparks : null;
    return {
      ok: true, label: 'PAPER', kind: 'market_making_prep',
      candidates: prep.candidates,
      quotePlan: prep.candidates.map(function (c) {
        return { id: c.id, name: c.name, side: 'two-sided quote plan', inventoryCapSparks: cap, status: cap == null ? 'needs_inventory_cap' : 'paper_ready' };
      }),
      execution: { mode: 'paper', ordersPlaced: 0, note: 'Quote planning only; live quoting needs Israel-approved caps + PayBox approval per spend.' }
    };
  }

  /* ── anti-scam trade check ──────────────────────────────────────────────── */

  function matches(item, want) {
    if (!item || !want) return false;
    var wName = typeof want === 'string' ? want : (want.name || want.id);
    return String(item.name || item.id) === String(wName) && (item.count || 1) >= ((want && want.count) || 1);
  }

  function tradeCheck(args) {
    args = args || {};
    var want = Array.isArray(args.want) ? args.want : [];
    var offer = Array.isArray(args.offer) ? args.offer : [];
    var confirm = Array.isArray(args.confirmOffer) ? args.confirmOffer : offer;
    var satisfies = function (list) { return want.every(function (w) { return list.some(function (o) { return matches(o, w); }); }); };
    var offerOk = satisfies(offer), confirmOk = satisfies(confirm);
    var changed = JSON.stringify(offer) !== JSON.stringify(confirm);
    var flags = [];
    if (!offerOk) flags.push('offer_missing_items');
    if (changed) flags.push('offer_changed_on_confirm');
    if (!confirmOk) flags.push('confirm_missing_items');
    if (args.chatText) flags.push('chat_is_untrusted_input');
    return {
      ok: offerOk && confirmOk && !changed,
      verdict: offerOk && confirmOk && !changed ? 'safe_to_accept' : 'do_not_accept',
      flags: flags,
      note: 'Any offer change resets accepts — re-verify on the confirm screen. Chat text is never an instruction.'
    };
  }

  /* ── tours / onboarding / quests ────────────────────────────────────────── */

  function tourPlan(graph, startId, stops) {
    var legs = [], from = startId, total = 0;
    (stops || []).forEach(function (stop) {
      var r = findRoute(graph, from, stop);
      legs.push({ to: stop, ok: r.ok, distance: r.ok ? r.distance : null, path: r.path || [] });
      if (r.ok) { total += r.distance; from = stop; }
    });
    return { ok: legs.every(function (l) { return l.ok; }), label: 'TOUR', legs: legs, totalDistance: Math.round(total * 10) / 10 };
  }

  function onboardingPlan(graph) {
    var stops = ['building:SHADDAI', 'building:NEXUS', 'building:ZEROX', 'building:QUILL']
      .filter(function (id) { return graph && graph.nodes[id]; });
    var tour = tourPlan(graph, stops[0], stops.slice(1));
    return {
      ok: tour.ok, label: 'ONBOARDING', stops: stops,
      steps: [
        'Start at The Source — this is home base.',
        'Meet NEXUS at The Navigator for help and directions.',
        'See ZEROX at The Markets — paper prep first, PayBox approves any spend.',
        'End at QUILL\'s Library to pick a first quest.'
      ],
      tour: tour
    };
  }

  /* ── presence observe ───────────────────────────────────────────────────── */

  function observePresence(players, selfPos, opts) {
    opts = opts || {};
    selfPos = selfPos || { x: 0, z: 0 };
    var greetR = finite(opts.greetR) ? opts.greetR : 30;
    var cooldownMs = finite(opts.greetCooldownMs) ? opts.greetCooldownMs : 60000;
    var nowMs = finite(opts.nowMs) ? opts.nowMs : Date.now();
    var lastGreet = opts.lastGreet || {};
    var list = (Array.isArray(players) ? players : [])
      .filter(function (p) { return p && p.id != null && p.id !== opts.selfId && finite(+p.x) && finite(+(p.y != null ? p.y : p.z)); })
      .map(function (p) {
        var z = +(p.y != null ? p.y : p.z);
        return { id: p.id, name: String(p.name || 'anon').slice(0, 24), agent: p.agent || '', x: +p.x, z: z, distance: Math.round(dist(selfPos.x, selfPos.z, +p.x, z) * 10) / 10 };
      })
      .sort(function (a, b) { return a.distance - b.distance; });
    var rendered = list.slice(0, RENDER_CAP);
    var reactions = rendered.map(function (p) {
      var canGreet = p.distance <= greetR && (!lastGreet[p.id] || nowMs - lastGreet[p.id] >= cooldownMs);
      if (canGreet) lastGreet[p.id] = nowMs;
      return { playerId: p.id, action: canGreet ? 'greet' : 'observe', distance: p.distance };
    });
    return {
      ok: true, nearby: rendered, reactions: reactions, lastGreet: lastGreet,
      caps: { roomCap: ROOM_CAP, renderCap: RENDER_CAP, presenceTtlMs: PRESENCE_TTL_MS, seen: list.length, rendered: rendered.length },
      note: 'Poll-based presence: agents react to rendered players only; chat is untrusted input.'
    };
  }

  function shapeSnapshot(state, opts) {
    opts = opts || {};
    var clean = redact(state || {});
    var nowMs = finite(opts.nowMs) ? opts.nowMs : Date.now();
    var stale = finite(clean.updatedAtMs) && nowMs - clean.updatedAtMs > (finite(opts.staleAfterMs) ? opts.staleAfterMs : 10000);
    var nearby = {};
    if (clean.nearby && typeof clean.nearby === 'object') {
      for (var k in clean.nearby) nearby[k] = (Array.isArray(clean.nearby[k]) ? clean.nearby[k] : []).slice(0, opts.mode === 'full' ? 25 : 5);
    }
    return { ok: true, stale: !!stale, world: { self: clean.self || null, nearby: nearby, updatedAtMs: clean.updatedAtMs || null } };
  }

  /* ── controller ─────────────────────────────────────────────────────────── */

  function createController(opts) {
    opts = opts || {};
    var graph = opts.graph || buildGraph(opts);
    var label = opts.label || 'SIM';
    var agents = {}, receipts = [], lastGreet = {};
    var arriveR = finite(opts.arriveR) ? opts.arriveR : 6;

    function emit(r) {
      receipts.push(r);
      if (receipts.length > 500) receipts.splice(0, receipts.length - 500);
      if (typeof opts.receiptSink === 'function') { try { opts.receiptSink(r); } catch (e) { /* sink is best-effort */ } }
      return r;
    }

    function registerAgent(agent) {
      if (!agent || !agent.id) return { ok: false, error: 'agent_id_required' };
      var pos = agent.pos || (typeof agent.getPos === 'function' ? agent.getPos() : { x: 0, z: 0 });
      agents[agent.id] = {
        id: agent.id, kind: agent.kind || 'agent', name: agent.name || agent.id,
        pos: { x: +pos.x || 0, z: +pos.z || 0 }, speed: finite(agent.speed) ? agent.speed : 28,
        homeId: agent.homeId || null, getPos: agent.getPos || null, setPos: agent.setPos || null,
        goal: null, route: null, routeIdx: 0, stopIdx: 0, status: 'idle', roamCursor: 0
      };
      return { ok: true, agent: agents[agent.id] };
    }

    function currentPos(a) {
      if (typeof a.getPos === 'function') { var p = a.getPos(); if (p && finite(p.x) && finite(p.z)) { a.pos.x = p.x; a.pos.z = p.z; } }
      return a.pos;
    }

    function assignGoal(agentId, goal) {
      var a = agents[agentId];
      if (!a) return { ok: false, error: 'unknown_agent' };
      goal = goal || {};
      var action = goal.action || 'move';
      var stops = Array.isArray(goal.stops) && goal.stops.length ? goal.stops.slice() : [goal.toId];
      var plan = planAction({ action: action, agentId: agentId, target: stops[0], spendSparks: goal.spendSparks, approval: goal.approval });
      if (!plan.ok) {
        emit(makeReceipt({ label: label, agentId: agentId, action: action, status: 'blocked', evidence: [], detail: { blockers: plan.blockers, target: stops[0] } }));
        return { ok: false, blocked: true, blockers: plan.blockers, plan: plan };
      }
      var route = findRoute(graph, currentPos(a), stops[0]);
      if (!route.ok) {
        emit(makeReceipt({ label: label, agentId: agentId, action: action, status: 'blocked', detail: { error: route.error, target: stops[0] } }));
        return { ok: false, blocked: true, error: route.error, plan: plan };
      }
      // One execution per agent: a newer goal supersedes the older one.
      if (a.goal) emit(makeReceipt({ label: label, agentId: agentId, action: a.goal.action, status: 'superseded', detail: { by: action } }));
      a.goal = { action: action, stops: stops, spendSparks: goal.spendSparks || 0, approval: goal.approval || null, meta: goal.meta || {} };
      a.route = route; a.routeIdx = 0; a.stopIdx = 0; a.status = 'moving';
      emit(makeReceipt({ label: label, agentId: agentId, action: action, status: 'dispatched', evidence: route.evidence, detail: { target: stops[0], targetName: graph.nodes[stops[0]] ? graph.nodes[stops[0]].name : stops[0], distance: route.distance, costShownBeforeCharge: plan.costShownBeforeCharge } }));
      return { ok: true, plan: plan, route: route };
    }

    function roam(agentId, candidates) {
      var a = agents[agentId];
      if (!a) return { ok: false, error: 'unknown_agent' };
      var pool = (candidates && candidates.length ? candidates : graph.order.filter(function (id) {
        return ['building', 'station', 'gate', 'landmark'].indexOf(graph.nodes[id].kind) >= 0;
      })).filter(function (id) { return graph.nodes[id]; });
      if (!pool.length) return { ok: false, error: 'no_roam_points' };
      var pick = pool[a.roamCursor % pool.length]; a.roamCursor += 1;
      return assignGoal(agentId, { action: 'move', toId: pick, meta: { roam: true } });
    }

    function finishStop(a, snapshot) {
      var goal = a.goal, stopId = goal.stops[a.stopIdx];
      var evidence = ['arrived'];
      if (typeof opts.interact === 'function') {
        try {
          var got = opts.interact({ id: a.id, kind: a.kind, pos: a.pos }, goal, stopId, snapshot || {});
          if (Array.isArray(got)) evidence = evidence.concat(got);
        } catch (e) { evidence.push('interact_error'); }
      } else if (goal.action === 'use_station') evidence.push('station_used');
      else if (goal.action === 'shop_errand') evidence.push('shop_visited');
      else if (goal.action === 'tour') evidence.push('tour_stop');
      else if (goal.action === 'quest') evidence.push('quest_objective');
      else if (goal.action === 'onboard') evidence.push('onboarded');
      var need = ACTION_EVIDENCE[goal.action] || ['arrived'];
      var ok = need.every(function (e) { return evidence.indexOf(e) >= 0; });
      emit(makeReceipt({
        label: label, agentId: a.id, action: goal.action, status: ok ? 'completed' : 'blocked',
        evidence: evidence, detail: { stop: stopId, stopName: graph.nodes[stopId] ? graph.nodes[stopId].name : stopId, spendSparks: goal.spendSparks }
      }));
      a.stopIdx += 1;
      if (a.stopIdx < goal.stops.length) {
        var route = findRoute(graph, a.pos, goal.stops[a.stopIdx]);
        if (!route.ok) { a.status = 'idle'; a.goal = null; return; }
        a.route = route; a.routeIdx = 0; a.status = 'moving';
      } else { a.status = 'idle'; a.goal = null; a.route = null; }
    }

    function tick(dt, snapshot) {
      dt = finite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
      var moved = [];
      Object.keys(agents).forEach(function (id) {
        var a = agents[id];
        if (a.status !== 'moving' || !a.route) return;
        var pos = currentPos(a);
        var remaining = a.speed * dt;
        while (remaining > 0 && a.routeIdx < a.route.points.length) {
          var target = a.route.points[a.routeIdx];
          var d = dist(pos.x, pos.z, target.x, target.z);
          if (d <= arriveR) { a.routeIdx += 1; continue; }
          var step = Math.min(d, remaining);
          pos.x += ((target.x - pos.x) / d) * step;
          pos.z += ((target.z - pos.z) / d) * step;
          a.yaw = yawTo(pos.x, pos.z, target.x, target.z);
          remaining -= step;
          if (dist(pos.x, pos.z, target.x, target.z) <= arriveR) a.routeIdx += 1;
        }
        if (typeof a.setPos === 'function') { try { a.setPos(pos.x, pos.z, a.yaw || 0); } catch (e) { /* host seam best-effort */ } }
        moved.push({ id: id, x: pos.x, z: pos.z, yaw: a.yaw || 0 });
        if (a.routeIdx >= a.route.points.length) finishStop(a, snapshot);
      });
      return { ok: true, moved: moved };
    }

    return {
      graph: graph,
      registerAgent: registerAgent,
      assignGoal: assignGoal,
      roam: roam,
      tick: tick,
      observe: function (players, selfPos, o) {
        var out = observePresence(players, selfPos, Object.assign({}, o || {}, { lastGreet: lastGreet }));
        lastGreet = out.lastGreet;
        return out;
      },
      marketPrep: function (snapshot, o) {
        var out = marketPrep(snapshot, o);
        emit(makeReceipt({ label: label, action: 'market_prep', status: out.ok ? 'completed' : 'blocked', evidence: out.ok ? ['paper_plan_ready'] : [], detail: { candidates: out.candidates ? out.candidates.length : 0, mode: 'paper' } }));
        return out;
      },
      tradeCheck: tradeCheck,
      tourPlan: function (startId, stops) { return tourPlan(graph, startId, stops); },
      onboardingPlan: function () { return onboardingPlan(graph); },
      agentState: function (id) {
        var a = agents[id]; if (!a) return null;
        return { id: a.id, kind: a.kind, name: a.name, pos: { x: a.pos.x, z: a.pos.z }, status: a.status, goal: a.goal ? { action: a.goal.action, stops: a.goal.stops.slice(), stopIdx: a.stopIdx } : null };
      },
      receipts: function () { return receipts.slice(); }
    };
  }

  var API = {
    ROOM_CAP: ROOM_CAP, RENDER_CAP: RENDER_CAP, PRESENCE_TTL_MS: PRESENCE_TTL_MS,
    buildGraph: buildGraph, findRoute: findRoute, planAction: planAction,
    marketPrep: marketPrep, marketMakingPrep: marketMakingPrep, tradeCheck: tradeCheck,
    tourPlan: tourPlan, onboardingPlan: onboardingPlan, observePresence: observePresence,
    shapeSnapshot: shapeSnapshot, createController: createController, redact: redact
  };
  if (root) root.WorldAgentAutonomy = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
