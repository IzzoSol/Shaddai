/* world-agent-hover-exhibition.js — AGENT-VS-AGENT HOVER EXHIBITION (2026-11-30).
 * Named council agents ride real hoverboards in the K40 arena while HoverLeagueCore
 * owns every decision: loose-ball challenge, striker carry/pass/shoot, keeper reads
 * and step-outs, chaser lanes, seeker intercepts, goals and score. This module is
 * the host/presentation layer only — it drives the real hoverboard pose/action and
 * hover-combat systems from core state/events. No league balance, timing, damage,
 * or scoring numbers are changed here.
 *
 *   var ex = WorldAgentHoverExhibition.create({ THREE, scene, makeRider, toWorld, U })
 *   await ex.start({ seed: 7 })       // roster + K40 layout + face-off scenario
 *   ex.update(dt)                      // host frame: core step + rider/ball sync
 *   ex.game() / ex.state() / ex.stop()
 */
(function (root) {
  'use strict';

  var TEAM = { cyon: 0x27E0FF, magma: 0xFF3FA4 };
  var ROSTER = [
    { id: 'zerox', name: 'ZEROX', displayRole: 'MARKETS · STRIKER', team: 'cyon', role: 'chaser', file: '/assets/agents/ZEROX.glb', style: 'bluejet' },
    { id: 'turtle', name: 'TURTLE', displayRole: 'DESIGN · CHASER', team: 'cyon', role: 'chaser', file: '/assets/agents/TURTLE.glb', style: 'sunburst' },
    { id: 'oracle', name: 'ORACLE', displayRole: 'PREDICTION · SEEKER', team: 'magma', role: 'seeker', file: '/assets/agents/ORACLE.glb', style: 'batwing' },
    { id: 'nexus', name: 'NEXUS', displayRole: 'BUILDER · KEEPER', team: 'magma', role: 'keeper', file: '/assets/agents/NEXUS.glb', style: 'redline', shield: 'tower' }
  ];

  // K40-fitted field geometry only: the standard 16 m x 7 m goal mouths and every
  // HoverLeagueCore tuning value stay untouched. The bowl floor is flat to r=34 m
  // and banks to 8 m at r=48 m, so the league ellipse sits inside that bowl.
  var LAYOUT = {
    A: 44, B: 36, QP_W: 10, QP_H: 8, BAR_H: 6, tunnelHalf: 0,
    goals: [
      { team: 'magma', x: -38, z: 0, w: 16, h: 7 },
      { team: 'cyon', x: 38, z: 0, w: 16, h: 7 }
    ],
    ball: { x: 0, y: 3, z: 0, r: 1.3 },
    dais: { x: 0, z: 0, r: 5 },
    boostBig: [[26, 18], [26, -18], [-26, 18], [-26, -18], [0, 24], [0, -24]],
    boostSmall: [[20, 8], [12, 16], [-12, 16], [-20, 8], [-20, -8], [-12, -16], [12, -16], [20, -8]],
    wallBoost: [],
    powerups: [[24, 16], [-24, -16], [24, -16], [-24, 16]],
    rings: [],
    paint: { cell: 2 }
  };

  // Face-off setup only. After this, every chase/carry/pass/shot/keeper read is a
  // HoverLeagueCore bot decision; the host never steers a rider to a waypoint.
  var SCENARIO = {
    boost: 55,
    ball: { x: 0, y: 1.3, z: 0 },
    players: {
      zerox: { x: 14, z: 0, psi: -Math.PI / 2 },
      turtle: { x: 22, z: -13, psi: -Math.PI / 2 },
      oracle: { x: -14, z: 12, psi: Math.PI / 2 },
      nexus: { x: -28, z: 0, psi: Math.PI / 2 }
    }
  };

  function cloneLayout(L) { return JSON.parse(JSON.stringify(L || LAYOUT)); }
  function createMatch(Core, opts) {
    opts = opts || {};
    if (!Core || !Core.create) throw new Error('WorldAgentHoverExhibition needs HoverLeagueCore');
    return Core.create(cloneLayout(opts.layout), {
      mode: 'league',
      ball: opts.ball || 'shaddai',
      seed: opts.seed || 7,
      roster: (opts.roster || ROSTER).map(function (r) { return { id: r.id, team: r.team, role: r.role }; })
    });
  }
  function applyScenario(game, scenario) {
    var sc = scenario || SCENARIO, st = game.state;
    st.players.forEach(function (p) {
      var s = sc.players && sc.players[p.id];
      if (s) { p.x = s.x; p.z = s.z; p.psi = s.psi || 0; }
      p.y = game.heightAt(p.x, p.z); p.vx = p.vy = p.vz = 0; p.air = false;
      p.boost = sc.boost != null ? sc.boost : p.boost;
      p.atkCD = 0; p.grabCD = 0; p.passCD = 0; p.stun = 0; p.out = 0;
      p.intent = { kind: 'faceoff', tx: p.x, tz: p.z, boosting: false };
    });
    if (sc.ball) { st.ball.x = sc.ball.x; st.ball.y = sc.ball.y; st.ball.z = sc.ball.z; }
    st.ball.vx = st.ball.vy = st.ball.vz = 0; st.ball.holder = null; st.ball.last = null;
    return game;
  }
  function actionForEvent(e) {
    if (!e) return null;
    if (e.type === 'grab') return { hoverAction: 'carry-on', combat: null };
    if (e.type === 'shot' || e.type === 'pass') return { hoverAction: 'shoot', combat: 'strike', carryOff: true };
    if (e.type === 'bolt') return { hoverAction: 'bolt', combat: null };
    if (e.type === 'drop') return { hoverAction: 'stun', combat: null, carryOff: true, dur: e.why === 'bolt' ? 0.8 : 0.6 };
    if (e.type === 'hit') return e.blocked ? { hoverAction: null, combat: 'block' } : { hoverAction: 'stun', combat: null, dur: 0.5 };
    if (e.type === 'save') return { hoverAction: null, combat: 'block' };
    if (e.type === 'demo') return { hoverAction: 'stun', combat: null, carryOff: true, dur: 1 };
    return null;
  }
  function intentText(p) {
    if (!p) return '';
    var k = p.intent && p.intent.kind ? p.intent.kind : 'move';
    return k.replace(/-/g, ' ');
  }
  function playerById(st, id) { for (var i = 0; i < st.players.length; i++) if (st.players[i].id === id) return st.players[i]; return null; }
  function nearestOpponent(st, p) {
    var best = null, bd = 1e9;
    st.players.forEach(function (q) { if (q.team === p.team || q.out > 0) return; var d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; best = q; } });
    return { player: best, dist: bd };
  }
  // Phone framing in core metres: stay on the action, keep ball + duel pair + goal
  // mouth in one readable frame. Hosts convert with their own toWorld(). The optional
  // view carries presentation-only goal-hold data so the scorer stays framed with the
  // held ball after the core kickoff reset.
  function cameraFor(st, kind, view) {
    var b = st.ball, holder = b.holder ? playerById(st, b.holder) : null;
    var focus = holder || b;
    if (kind === 'faceoff') {
      var cx = 0, cz = 0; st.players.forEach(function (p) { cx += p.x; cz += p.z; }); cx /= st.players.length; cz /= st.players.length;
      return { pos: [cx, 7.2, cz + 30], look: [cx, 0.8, cz + 3] };
    }
    if (kind === 'goal') {
      var hold = view && view.goalHold ? view.goalHold : null;
      var scorer = hold && hold.scorerPos ? hold.scorerPos : null;
      var bp = hold || b;
      var gx = hold ? (bp.x < 0 ? -38 : 38) : (st.score.cyon > st.score.magma ? -38 : 38);
      if (!scorer) return { pos: [gx + (gx < 0 ? 20 : -20), 6.5, 18], look: [gx, 2.2, 0] };
      var mx2 = (scorer.x + bp.x) / 2, mz2 = (scorer.z + bp.z) / 2, side = Math.sign(gx) || 1;
      return { pos: [mx2 - side * 1.2, 5.2, mz2 + 16.5], look: [mx2 + side * 0.3, 1.8, mz2] };
    }
    if (kind === 'duel' && holder) {
      var opp = nearestOpponent(st, holder).player || holder;
      var mx = (holder.x + opp.x) / 2, mz = (holder.z + opp.z) / 2;
      var ax = opp.x - holder.x, az = opp.z - holder.z, al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
      var best = null, bestScore = -1;
      [1, -1].forEach(function (sgn) {
        var px = -az * sgn, pz = ax * sgn;
        var cx2 = mx + px * 13 - ax * 2.5, cz2 = mz + pz * 13 - az * 2.5;
        var v1x = holder.x - cx2, v1z = holder.z - cz2, v2x = b.x - cx2, v2z = b.z - cz2;
        var sep = Math.abs(Math.atan2(v1x * v2z - v1z * v2x, v1x * v2x + v1z * v2z));
        if (sep > bestScore) { bestScore = sep; best = { pos: [cx2, 4.0, cz2], look: [mx, 1.5, mz] }; }
      });
      return best;
    }
    return { pos: [focus.x + 4, 4.2, focus.z + 16], look: [focus.x, 1.5, focus.z] };
  }

  function create(o) {
    o = o || {};
    var THREE = o.THREE, scene = o.scene, Core = o.Core || root.HoverLeagueCore, Combat = o.Combat || root.WorldHoverCombat;
    var U = o.U || 7 / 1.8;
    var toWorld = o.toWorld || function (x, y, z) { return { x: x * U, y: (0.4 + y) * U, z: z * U }; };
    var game = null, active = false, t = 0, acc = 0;
    var group = null, riders = {}, ballView = null, goalViews = [], boltViews = [], trailHist = [];
    var eventsSeen = [], intentsSeen = {}, duel = { active: false, t: -9, holder: null, opponent: null, dist: null };
    var peakSwing = 0, blockPeak = 0, footShiftMax = 0, goalHold = null;

    function plateSprite(spec) {
      var cv = document.createElement('canvas'); cv.width = 640; cv.height = 200;
      var c = cv.getContext('2d');
      c.fillStyle = 'rgba(5,8,13,.9)'; c.beginPath(); c.roundRect(8, 8, 624, 184, 30); c.fill();
      c.strokeStyle = '#' + TEAM[spec.team].toString(16).padStart(6, '0'); c.lineWidth = 10; c.stroke();
      c.fillStyle = '#fff'; c.font = '900 72px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(spec.name, 320, 90);
      c.fillStyle = '#d9f4ff'; c.font = '800 46px system-ui, sans-serif'; c.fillText(spec.displayRole, 320, 158);
      var tex = new THREE.CanvasTexture(cv); if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.scale.set(4.2 * U, 1.32 * U, 1); sp.renderOrder = 60; sp.name = 'agent-plate-' + spec.id;
      return sp;
    }
    function buildBall() {
      var r = game.state.ball.r, g = new THREE.Group(); g.name = 'agent-hover-ball';
      var core = new THREE.Mesh(new THREE.SphereGeometry(r * U, 36, 22), new THREE.MeshStandardMaterial({ color: 0x06261A, emissive: 0x00FF9C, emissiveIntensity: 0.55, metalness: 0.35, roughness: 0.25 }));
      g.add(core);
      var shell = new THREE.Mesh(new THREE.SphereGeometry(r * 1.12 * U, 28, 18), new THREE.MeshBasicMaterial({ color: 0x00FF9C, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      g.add(shell);
      [0, 1].forEach(function (i) {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.28 * U, 0.055 * U, 6, 56), new THREE.MeshBasicMaterial({ color: 0xE8C45C, toneMapped: false }));
        ring.rotation.x = i ? Math.PI / 2 : Math.PI / 3; ring.rotation.y = i ? 0.7 : 0; g.add(ring);
      });
      var light = new THREE.PointLight(0x00FF9C, 2.4, 20 * U, 2); g.add(light);
      var groundRing = new THREE.Mesh(new THREE.RingGeometry(r * 1.15 * U, r * 1.55 * U, 40), new THREE.MeshBasicMaterial({ color: 0xE8C45C, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      groundRing.rotation.x = -Math.PI / 2; groundRing.name = 'ball-ground-ring'; group.add(groundRing);
      var beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * U, 0.09 * U, 7 * U, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xFFF6D8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      beacon.name = 'ball-beacon'; group.add(beacon);
      var trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(36 * 2 * 3), 3)); trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(36 * 2 * 3), 3));
      var idx = []; for (var i = 0; i < 35; i++) { var k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } trailGeo.setIndex(idx);
      var trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      trail.frustumCulled = false; trail.visible = false; group.add(trail);
      group.add(g);
      return { g: g, core: core, shell: shell, groundRing: groundRing, beacon: beacon, trail: trail };
    }
    function buildGoals() {
      goalViews = [];
      LAYOUT.goals.forEach(function (gd) {
        var tc = TEAM[gd.team], g = new THREE.Group(); g.name = 'agent-goal-' + gd.team;
        var postM = new THREE.MeshBasicMaterial({ color: tc, toneMapped: false });
        [-gd.w / 2, gd.w / 2].forEach(function (pz) {
          var post = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * U, 0.32 * U, gd.h * U, 12), postM);
          post.position.set(0, gd.h * U / 2, pz * U); g.add(post);
        });
        var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.32 * U, 0.32 * U, (gd.w + 0.6) * U, 12), postM);
        bar.rotation.x = Math.PI / 2; bar.position.y = gd.h * U; g.add(bar);
        var net = new THREE.Mesh(new THREE.PlaneGeometry(gd.w * U, gd.h * U), new THREE.MeshBasicMaterial({ color: tc, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        net.rotation.y = Math.PI / 2; net.position.set((gd.x > 0 ? 2.8 : -2.8) * U, gd.h * U / 2, 0); g.add(net);
        var glow = new THREE.Mesh(new THREE.PlaneGeometry(5 * U, gd.w * U), new THREE.MeshBasicMaterial({ color: tc, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        glow.rotation.x = -Math.PI / 2; glow.rotation.z = Math.PI / 2; glow.position.set((gd.x > 0 ? -1.2 : 1.2) * U, 0.08 * U, 0); g.add(glow);
        var w = toWorld(gd.x, 0, gd.z); g.position.set(w.x, w.y, w.z);
        var wx = toWorld(gd.x + 1, 0, gd.z); g.rotation.y = Math.atan2(wx.x - w.x, wx.z - w.z) - Math.PI / 2;
        group.add(g); goalViews.push({ g: g, gd: gd, pulse: 0, glow: glow });
      });
    }
    function buildBolts() {
      boltViews = [];
      for (var i = 0; i < 10; i++) {
        var m = new THREE.Mesh(new THREE.SphereGeometry(0.42 * U, 16, 10), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xE04BFF : 0x27E0FF, toneMapped: false }));
        m.visible = false; m.name = 'agent-bolt-' + i; group.add(m); boltViews.push(m);
      }
    }
    function angleDiff(a, b) { var d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
    function applyEvent(e) {
      eventsSeen.push(e);
      var act = actionForEvent(e);
      var targetId = e.type === 'demo' ? e.victim : e.id;
      var rd = targetId ? riders[targetId] : null;
      if (rd && act) {
        if (act.carryOff) rd.hover.setAction('carry-off');
        if (act.hoverAction) rd.hover.setAction(act.hoverAction, act.dur);
        if (act.combat === 'strike') rd.combat.startStrike({ hitDelay: 0.18, comboStep: 0, airborne: !!rd.core.air, speedMS: Math.hypot(rd.core.vx, rd.core.vz), yawRate: rd.yawRate || 0, boosting: !!rd.core.boosting, side: 'R' });
        if (act.combat === 'block') rd.combat.startBlock();
      }
      if (e.type === 'drop' && e.by && riders[e.by]) riders[e.by].hover.setAction('ram');
      if (e.type === 'demo' && e.by && riders[e.by]) riders[e.by].hover.setAction('ram');
      if (e.type === 'goal') goalViews.forEach(function (vg) { if (vg.gd.team !== e.team) vg.pulse = 1; });
      if (o.onEvent) o.onEvent(e);
    }
    function syncRider(rd, dt) {
      var p = rd.core, hs = rd.hover.state();
      var vp = goalHold && goalHold.scorer === p.id && goalHold.scorerPos ? goalHold.scorerPos : p;   // goal celebration: scorer visual holds the scoring spot while the core kickoff resets
      var w = toWorld(vp.x, vp.y, vp.z);
      var dx = p.x - rd.lastX, dz = p.z - rd.lastZ; rd.moved += Math.hypot(dx, dz); rd.lastX = p.x; rd.lastZ = p.z;
      rd.yawRate = dt > 0 ? Math.max(-3.2, Math.min(3.2, angleDiff(vp.psi, rd.lastPsi) / dt)) : 0; rd.lastPsi = vp.psi;
      hs.x = w.x; hs.z = w.z; hs.y = w.y + 0.35 * U; hs.psi = vp.psi; hs.yawRate = rd.yawRate;
      hs.v = Math.hypot(vp.vx || 0, vp.vz || 0); hs.air = !!vp.air; hs.vy = (vp.vy || 0) * U; hs.t += dt;
      if (hs.thr != null) hs.thr = vp.boosting ? 1 : Math.min(1, hs.v / 14);
      rd.hover.board.visible = p.out <= 0; if (rd.avatar) rd.avatar.visible = p.out <= 0;
      var pose = rd.combat.step(dt, { riding: p.out <= 0, airborne: !!p.air, speedMS: hs.v, yawRate: rd.yawRate, boosting: !!p.boosting });
      peakSwing = Math.max(peakSwing, pose.swing || 0); blockPeak = Math.max(blockPeak, pose.block || 0); footShiftMax = Math.max(footShiftMax, Math.abs(pose.footShift || 0));
      rd.lastPose = pose;
      rd.hover.setCombatPose(pose);
      rd.hover.pose(dt, { showRider: p.out <= 0 });
      if (rd.weapon && rd.weapon.update) rd.weapon.update(dt, pose.active ? 'attack' : 'idle');
      if (rd.shield && rd.shield.update) rd.shield.update(dt, pose.block > 0.5 ? 'block' : 'idle');
      if (rd.plate) {
        var bp = rd.hover.board.position;
        var holder = game.state.ball.holder === p.id;
        rd.plate.position.set(bp.x, bp.y + (holder ? 3.35 : 2.95) * U, bp.z);
        rd.plate.visible = p.out <= 0;
        rd.plate.scale.set((holder ? 4.5 : 4.2) * U, (holder ? 1.42 : 1.32) * U, 1);
      }
      if (p.intent && p.intent.kind) intentsSeen[p.intent.kind] = true;
    }
    function syncBall(dt) {
      var st = game.state, b = st.ball;
      if (goalHold) { goalHold.t -= dt; if (goalHold.t <= 0) goalHold = null; }
      var bp = goalHold || b, w = toWorld(bp.x, bp.y, bp.z);
      ballView.g.position.set(w.x, w.y, w.z);
      ballView.g.rotation.y += dt * 1.4; ballView.g.rotation.x += dt * 0.5;
      var holder = b.holder ? playerById(st, b.holder) : null;
      var teamC = holder ? TEAM[holder.team] : 0xE8C45C;
      ballView.groundRing.position.set(w.x, toWorld(bp.x, 0, bp.z).y + 0.09 * U, w.z);
      ballView.groundRing.material.color.setHex(teamC);
      ballView.groundRing.scale.setScalar(holder ? 1.25 : 1);
      ballView.beacon.position.set(w.x, w.y + 3.2 * U, w.z);
      ballView.beacon.material.opacity = holder ? 0.5 : 0.28;
      ballView.shell.material.color.setHex(holder ? teamC : 0x00FF9C);
      trailHist.unshift({ x: w.x, y: w.y, z: w.z }); if (trailHist.length > 36) trailHist.pop();
      var spd = Math.hypot(b.vx, b.vy, b.vz), show = trailHist.length > 2 && (spd > 3 || !!holder);
      ballView.trail.visible = show;
      if (show) {
        var pa = ballView.trail.geometry.attributes.position.array, ca = ballView.trail.geometry.attributes.color.array, col = new THREE.Color(teamC), N = trailHist.length;
        for (var i = 0; i < 36; i++) {
          var hp = trailHist[Math.min(i, N - 1)], hn = trailHist[Math.min(i + 1, N - 1)];
          var dx = hp.x - hn.x, dz = hp.z - hn.z, dl = Math.hypot(dx, dz) || 1;
          var wid = 0.5 * U * (1 - i / 36), fade = Math.pow(1 - i / 36, 1.4);
          pa[i * 6] = hp.x - dz / dl * wid; pa[i * 6 + 1] = hp.y; pa[i * 6 + 2] = hp.z + dx / dl * wid;
          pa[i * 6 + 3] = hp.x + dz / dl * wid; pa[i * 6 + 4] = hp.y; pa[i * 6 + 5] = hp.z - dx / dl * wid;
          ca[i * 6] = col.r * fade; ca[i * 6 + 1] = col.g * fade; ca[i * 6 + 2] = col.b * fade;
          ca[i * 6 + 3] = col.r * fade; ca[i * 6 + 4] = col.g * fade; ca[i * 6 + 5] = col.b * fade;
        }
        ballView.trail.geometry.attributes.position.needsUpdate = true; ballView.trail.geometry.attributes.color.needsUpdate = true;
      }
      goalViews.forEach(function (vg) {
        vg.pulse = Math.max(0, vg.pulse - dt * 0.7);
        var threat = 0;
        if (!b.holder && b.vx * Math.sign(vg.gd.x) > 4) { var d = Math.hypot(b.x - vg.gd.x, b.z - vg.gd.z); if (d < 30) threat = (1 - d / 30) * (0.5 + 0.5 * Math.sin(t * 10)); }
        var s = 1 + threat * 0.04 + vg.pulse * 0.1; vg.g.scale.set(s, s, s); vg.glow.material.opacity = 0.32 + threat * 0.25 + vg.pulse * 0.3;
      });
      boltViews.forEach(function (m) { m.visible = false; });
      st.bolts.forEach(function (bo, i) { var m = boltViews[i]; if (!m) return; var bw = toWorld(bo.x, bo.y, bo.z); m.position.set(bw.x, bw.y, bw.z); m.visible = true; });
    }
    function duelPresentation() {
      var st = game.state, holder = st.ball.holder ? playerById(st, st.ball.holder) : null;
      if (!holder) { duel.active = false; return; }
      var near = nearestOpponent(st, holder);
      duel = { active: near.dist < 12, t: t, holder: holder.id, opponent: near.player ? near.player.id : null, dist: near.dist };
      if (!duel.active || t - duelPresentation.last < 0.9) return;
      duelPresentation.last = t;
      var hr = riders[holder.id], orr = near.player ? riders[near.player.id] : null;
      if (hr) hr.combat.startStrike({ hitDelay: 0.18, comboStep: 0, airborne: !!holder.air, speedMS: Math.hypot(holder.vx, holder.vz), yawRate: hr.yawRate || 0, boosting: !!holder.boosting, side: 'R' });
      if (orr) orr.combat.startBlock();
    }
    duelPresentation.last = -9;

    function start(opts) {
      opts = opts || {}; stop();
      game = createMatch(Core, opts); game.step(0, {}); applyScenario(game, opts.scenario);
      group = new THREE.Group(); group.name = 'agent-hover-exhibition'; scene.add(group);
      buildGoals(); ballView = buildBall(); buildBolts();
      riders = {}; eventsSeen = []; intentsSeen = {}; trailHist = []; peakSwing = 0; blockPeak = 0; footShiftMax = 0; goalHold = null; t = 0; acc = 0;
      var roster = opts.roster || ROSTER;
      return Promise.all(roster.map(function (spec) {
        return Promise.resolve(o.makeRider(spec)).then(function (r) {
          var p = playerById(game.state, spec.id);
          var rd = { spec: spec, core: p, hover: r.hover, avatar: r.avatar, weapon: r.weapon || null, shield: r.shield || null, combat: Combat.create(), plate: plateSprite(spec), lastPsi: p.psi, lastX: p.x, lastZ: p.z, moved: 0, yawRate: 0, lastPose: null };
          try { if (rd.hover.setStyle) rd.hover.setStyle(spec.style, { glow: TEAM[spec.team], trim: TEAM[spec.team], accent: TEAM[spec.team] }); } catch (_) { }
          group.add(rd.plate);
          rd.hover.mount(rd.avatar, { yaw: p.psi, speedMS: 0 });
          riders[spec.id] = rd;
          syncRider(rd, 0);
        });
      })).then(function () { active = true; syncBall(0); return true; });
    }
    function update(dt) {
      if (!active || !game) return [];
      dt = Math.max(0, Math.min(0.05, dt || 0)); acc += dt; var out = [];
      while (acc >= 1 / 60) {
        acc -= 1 / 60; t += 1 / 60;
        var preBall = { x: game.state.ball.x, y: game.state.ball.y, z: game.state.ball.z, last: game.state.ball.last, holder: game.state.ball.holder };
        var prePlayers = {}; game.state.players.forEach(function (p) { prePlayers[p.id] = { x: p.x, y: p.y, z: p.z, psi: p.psi, vx: p.vx, vy: p.vy, vz: p.vz, air: p.air, boosting: p.boosting }; });
        var ev = game.step(1 / 60, {}, []);
        ev.forEach(function (e) {
          out.push(e); applyEvent(e);
          if (e.type === 'goal') {   // presentation hold: core kickoff is instant, so keep ball + scorer readable in the mouth for the celebration beat
            var gd = LAYOUT.goals.filter(function (g) { return g.team !== e.team; })[0];
            var scorerId = e.by || preBall.last || preBall.holder || null;
            if (gd) goalHold = { x: gd.x, y: Math.max(1.3, Math.min(gd.h - 0.8, preBall.y)), z: Math.max(-gd.w / 2 + 1, Math.min(gd.w / 2 - 1, preBall.z)), t: 0.75, team: e.team, scorer: scorerId, scorerPos: scorerId && prePlayers[scorerId] ? prePlayers[scorerId] : null };
          }
        });
        duelPresentation();
      }
      Object.keys(riders).forEach(function (id) { syncRider(riders[id], dt); });
      syncBall(dt);
      return out;
    }
    function stop() {
      active = false;
      Object.keys(riders).forEach(function (id) {
        var rd = riders[id];
        try { rd.hover.dismount(); rd.hover.dispose(); } catch (_) { }
        if (rd.avatar && rd.avatar.parent) rd.avatar.parent.remove(rd.avatar);
      });
      riders = {};
      if (group && group.parent) group.parent.remove(group);
      if (group) group.traverse(function (c) { if (c.geometry) c.geometry.dispose(); if (c.material && c.material.map) c.material.map.dispose(); if (c.material) c.material.dispose(); });
      group = null; ballView = null; goalViews = []; boltViews = [];
    }
    function state() {
      return {
        active: active, t: t, game: game ? game.state : null,
        riders: Object.keys(riders).map(function (id) { var rd = riders[id]; return { id: id, moved: rd.moved, intent: rd.core.intent, pose: rd.lastPose, riding: rd.hover.isRiding() }; }),
        events: eventsSeen.slice(), intents: Object.keys(intentsSeen), duel: duel, goalHold: goalHold ? { x: goalHold.x, y: goalHold.y, z: goalHold.z, t: goalHold.t, team: goalHold.team, scorer: goalHold.scorer, scorerPos: goalHold.scorerPos } : null,
        peakSwing: peakSwing, blockPeak: blockPeak, footShiftMax: footShiftMax
      };
    }
    return { start: start, update: update, stop: stop, active: function () { return active; }, game: function () { return game; }, state: state, _riders: function () { return riders; } };
  }

  var API = { create: create, createMatch: createMatch, applyScenario: applyScenario, actionForEvent: actionForEvent, intentText: intentText, cameraFor: cameraFor, ROSTER: ROSTER, LAYOUT: LAYOUT, SCENARIO: SCENARIO, TEAM: TEAM };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.WorldAgentHoverExhibition = API;
})(typeof window !== 'undefined' ? window : globalThis);
