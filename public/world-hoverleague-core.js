/* world-hoverleague-core.js — HOVER LEAGUE rules (owner 2026-10-15: Rocket-League-style hover game as a Colosseum field mode, like
 * the naval battle; "change the ball to different energy balls and regular you can select, not soccer").
 * Pure (no THREE). Units: METRES in arena-local space (x east, z south, y up; field ellipse A x B). Tested in
 * tools/tests/world-hoverleague-core.test.cjs.
 *
 *   var g = HoverLeagueCore.create(layout, { mode:'league'|'paint', ball:'regular'|'plasma'|'inferno'|'void'|'solar', bots:{cyon:1,magma:2}, seed })
 *   Agent exhibitions may pass roster:[{id,team,role}] instead of bot counts; bot intent ({kind,tx,tz,boosting}) is presentation-only.
 *   g.setHuman({ team:'cyon' })                               -> the host-driven player (id 'you'); legacy single-human seam
 *   g.addHuman(id, team)                                       -> an input-driven player (authority seam, 2026-11-30 Loop 4); any number, either team
 *   g.step(dt, inputsById)                                     -> events [{type, ...}]   (bots + ball are simulated here)
 *      inputsById maps human id -> { x,y,z, vx,vz, psi, boosting, air, attack }. FIXED-STEP CONTRACT: the core simulates only in
 *      fixed 1/60 s substeps (g.fixedDt); step() accumulates dt (clamped to 0.05 s) and runs whole substeps, carrying the remainder,
 *      so the same total time always produces the same state regardless of the caller's frame pattern. Human poses are validated at
 *      this seam: per-substep displacement is clamped to boost top speed x1.5 slack, velocity to the player's top speed, and the pose
 *      to the field ellipse (0.97, mirroring the bot clamp); non-finite fields are ignored. Core repositioning (kickoff, demo respawn,
 *      restore) re-baselines the displacement clamp for the next input.
 *   g.snapshot() / g.restore(snap)                             -> full resumable state copy incl. paint grid + RNG state (authority resync seam)
 *   g.heightAt(x,z)   rim quarter-pipe floor height (m)       g.walls()  wall-ride face segments along the rim (m)
 *   g.state           { mode, clock, score{cyon,magma}, paint{cyon,magma,total}, ball{x,y,z,vx,vy,vz,r}, players[], pads[], ups[], over, winner }
 * Events: kickoff | grab | shot | drop | bolt | hit | goal | demo | boost | pickup | power | respawn | overtime | end.
 *   BALL POSSESSION (owner 2026-10-15): touch the loose ball = you HOLD it (carried in front of the board); ATTACK = shoot it along your
 *   heading. Rammed by a rival (>= 8 m/s closing) or hit by a rival's attack bolt = you DROP it (+ short stun). ATTACK without the ball
 *   fires an energy bolt (1.1 s cooldown). Input: you:{ x,y,z, vx,vz, psi (heading, rad: 0 = +z), air, boosting, attack (edge) }.
 *   Boost meter 0..100 per player: small pad +12 (4 s respawn), big orb fills (10 s), rim strips +25. Boosting drains 30/s.
 *   Power-ups (15 s respawn): speed (x1.35, 5 s) | shield (8 s, no demos) | strong (next touch x1.8) | pulse (blast: shoves ball + rivals; paint bomb in paint mode).
 *   GOALS (owner 2026-11-30: "No hoops a goal" — Rocket League scoring): a goal MOUTH at each end (layout goals carry w/h in metres).
 *   The ball scores when it crosses the goal plane inside the mouth (under the crossbar, between the posts), thrown or carried.
 *   GOLDEN BALL (owner 2026-11-30: Rocket League x Quidditch — the Quidditch side is the golden bonus ball only): a small golden
 *   flyer spawns during league play, darts around evading riders, and catching it scores +3 match points (match points only — any
 *   Sparks/rewards stay PROPOSAL). In overtime a catch wins the match. Roles: each team's bots are seeker (chases the golden
 *   ball), keeper (guards the mouth), chaser; the human can catch it too.
 *   Demo: hit a rival at >= 15 m/s (or boosting >= 12) -> rival out 3 s, respawns at own goal (shield blocks).
 *   Paint: every player on the floor paints the 2 m cell under them; paint mode = most cells when the clock ends.
 */
(function (root) {
  'use strict';
  var BALLS = {
    shaddai: { name: 'SHADDAI Ball', grav: 8.2, bounce: 0.7, hit: 1.1, drag: 0.1, color: '#00FF9C', glow: '#E8C45C' },
    regular: { name: 'Regular', grav: 9.0, bounce: 0.62, hit: 1.0, drag: 0.12, color: '#EEF3F7', glow: '#9FD8FF' },
    plasma: { name: 'Plasma Orb', grav: 9.0, bounce: 0.82, hit: 1.0, drag: 0.10, color: '#27E0FF', glow: '#7DF4FF' },
    inferno: { name: 'Inferno Core', grav: 11.5, bounce: 0.5, hit: 1.25, drag: 0.14, color: '#FF6A1A', glow: '#FFB15A' },
    void: { name: 'Void Sphere', grav: 5.2, bounce: 0.66, hit: 0.95, drag: 0.08, color: '#8A4BFF', glow: '#C79BFF' },
    solar: { name: 'Solar Flare', grav: 9.0, bounce: 0.6, hit: 1.15, drag: 0.11, color: '#FFC53D', glow: '#FFE89A' }
  };
  var TUNE = { holdFwd: 1.9, holdUp: 1.5, shotV: 30, shotLift: 5, shotCD: 0.6, regrab: 0.5, ramV: 8, ramStun: 0.6, boltV: 42, boltLife: 1.1, boltR: 1.7, boltCD: 1.1, boltStun: 0.8, botShootRange: 24,
    boardR: 1.1, maxV: 17, boostV: 24, boostDrain: 30, demoV: 15, demoBoostV: 12, demoOut: 3, kickoffWait: 2.5,
    leagueTime: 300, paintTime: 180, padR: 1.6, bigR: 2.4, upR: 2.2, padRespawn: 4, bigRespawn: 10, upRespawn: 15, ceiling: 26,
    snitchFirst: 40, snitchEvery: 45, snitchLife: 25, snitchPts: 3, snitchR: 0.5, snitchCatchR: 2.6, snitchV: 13, snitchWarn: 3 };
  var POWERS = ['speed', 'shield', 'strong', 'pulse'];

  var FIXED_DT = 1 / 60;   // the core's only simulation step (Loop 4 fixed-step guard): step() subdivides caller dt into whole FIXED_DT substeps

  function create(L, opts) {
    opts = opts || {};
    var A = L.A, B = L.B, QW = L.QP_W, QH = L.QP_H, BAR = L.BAR_H;
    var randState = ((opts.seed || 7) >>> 0) || 1;   // xorshift state is exportable via snapshot()/restore() (same sequence as the old closure RNG)
    function rand() { randState ^= randState << 13; randState ^= randState >>> 17; randState ^= randState << 5; return ((randState >>> 0) % 100000) / 100000; }
    function finite(v) { return typeof v === 'number' && isFinite(v); }
    var mode = opts.mode === 'paint' ? 'paint' : 'league';
    var BK = BALLS[opts.ball] ? opts.ball : 'shaddai', BP = BALLS[BK];
    var cell = (L.paint && L.paint.cell) || 2, GX = Math.ceil(2 * A / cell), GZ = Math.ceil(2 * B / cell);
    var grid = new Int8Array(GX * GZ), floorCells = 0;   // 0 none · 1 cyon · -1 magma · 99 off-field
    for (var gi = 0; gi < GX; gi++) for (var gj = 0; gj < GZ; gj++) { var cx = -A + (gi + 0.5) * cell, cz = -B + (gj + 0.5) * cell; if (innerOffset(cx, cz) >= QW) floorCells++; else grid[gj * GX + gi] = 99; }

    function innerOffset(x, z) {   // metres inward from the ellipse edge (0 on/outside the edge)
      if ((x * x) / (A * A) + (z * z) / (B * B) >= 1) return 0;
      var lo = 0, hi = Math.min(A, B);
      for (var i = 0; i < 26; i++) { var m = (lo + hi) / 2, q = (x * x) / ((A - m) * (A - m)) + (z * z) / ((B - m) * (B - m)); if (q < 1) lo = m; else hi = m; }
      return (lo + hi) / 2;
    }
    function rimH(d) { if (d >= QW) return 0; var u = (QW - d) / QW; return QH * (1 - Math.sqrt(Math.max(0, 1 - u * u))); }
    function inTunnel(x, z) { return L.tunnelHalf && Math.abs(x) < L.tunnelHalf && z > 0; }
    function heightAt(x, z) { return inTunnel(x, z) ? 0 : rimH(innerOffset(x, z)); }
    function walls() {   // rim faces for world-hoverboard-wallride (the steep upper half of the quarter-pipe + barrier)
      var out = [], S = 48, d = QW * 0.12, y0 = rimH(d) * 0.55;
      for (var i = 0; i < S; i++) {
        var a0 = 2 * Math.PI * i / S, a1 = 2 * Math.PI * (i + 1) / S;
        var x0 = (A - d) * Math.cos(a0), z0 = (B - d) * Math.sin(a0), x1 = (A - d) * Math.cos(a1), z1 = (B - d) * Math.sin(a1);
        if (inTunnel((x0 + x1) / 2, (z0 + z1) / 2)) continue;
        out.push({ x0: x0, z0: z0, x1: x1, z1: z1, y0: y0, y1: QH + BAR });
      }
      return out;
    }

    var st = { mode: mode, ballKind: BK, clock: mode === 'paint' ? TUNE.paintTime : TUNE.leagueTime, score: { cyon: 0, magma: 0 }, paint: { cyon: 0, magma: 0, total: floorCells },
      ball: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: (L.ball && L.ball.r) || 1.3, last: null, holder: null }, bolts: [], players: [], pads: [], ups: [], wait: 0, over: false, winner: null, t: 0,
      snitch: { active: false, x: 0, y: 5, z: 0, vx: 0, vy: 0, vz: 0, r: TUNE.snitchR, next: TUNE.snitchFirst, life: 0, aiT: 0, tx: 0, ty: 5, tz: 0, warned: false, catches: { cyon: 0, magma: 0 } }, lastPass: null };
    (L.boostSmall || []).forEach(function (p) { st.pads.push({ x: p[0], z: p[1], big: false, t: 0 }); });
    (L.boostBig || []).forEach(function (p) { st.pads.push({ x: p[0], z: p[1], big: true, t: 0 }); });
    (L.powerups || []).forEach(function (p) { st.ups.push({ x: p[0], z: p[1], t: 0, kind: POWERS[Math.floor(rand() * POWERS.length)] }); });
    var goals = L.goals || [];
    function goalOf(team) { for (var i = 0; i < goals.length; i++) if (goals[i].team === team) return goals[i]; return null; }
    function other(t) { return t === 'cyon' ? 'magma' : 'cyon'; }

    function addPlayer(id, team, bot, role) {
      var p = { id: id, team: team, bot: !!bot, role: role || 'chaser', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, psi: 0, stun: 0, atkCD: 0, grabCD: 0, passCD: 0, boost: 34, boosting: false, air: false, out: 0, power: null, powerT: 0, strong: false, aiT: 0, tx: 0, tz: 0, intent: { kind: 'idle', tx: 0, tz: 0, boosting: false }, _poseInit: false,
        stats: { goals: 0, shots: 0, saves: 0, clears: 0, demos: 0, boosts: 0, grabs: 0, snitches: 0, passes: 0, assists: 0 } };   // Rocket-League stat line (2026-11-28): feeds save/clear popups + end summary
      st.players.push(p); return p;
    }
    var bots = opts.bots || { cyon: 1, magma: 2 };
    function addHuman(id, team) {   // authority seam (Loop 4): any number of input-driven players; an existing bot id converts to human-driven
      if (id && typeof id === 'object') { team = id.team; id = id.id; }
      id = id || 'you'; team = team === 'magma' ? 'magma' : 'cyon';
      var ex = byId(id);
      if (ex) { ex.bot = false; ex.team = team; ex._poseInit = false; return ex; }
      return addPlayer(id, team, false);
    }
    function setHuman(o) { return addHuman('you', (o && o.team) || 'cyon'); }
    if (Array.isArray(opts.roster) && opts.roster.length) {   // named agent exhibitions (2026-11-30): same bot logic, explicit ids/roles
      opts.roster.forEach(function (r, i) {
        var team = r && r.team === 'magma' ? 'magma' : 'cyon';
        var role = r && (r.role === 'seeker' || r.role === 'keeper' || r.role === 'chaser') ? r.role : 'chaser';
        addPlayer((r && r.id) || (team + '-agent' + (i + 1)), team, true, role);
      });
    } else {
      ['cyon', 'magma'].forEach(function (t) { for (var i = 0; i < (bots[t] || 0); i++) { var bp = addPlayer(t + '-bot' + (i + 1), t, true); bp.role = ['seeker', 'keeper', 'chaser'][i] || 'chaser'; } });   // roles (2026-11-30): bot1 seeks the golden ball, bot2 keeps the mouth
    }

    function spawnAt(p, k) {   // kickoff spots (Rocket League shape): taker up the middle, wings back
      var g = goalOf(p.team), side = g ? Math.sign(g.x) : (p.team === 'cyon' ? 1 : -1);
      var slot = [[18, 0], [10, -12], [10, 12]][k % 3];
      p.x = side * (A - QW - slot[0]); p.z = slot[1]; p.y = 0; p.vx = p.vz = p.vy = 0; p.out = 0; p._poseInit = false;   // core repositioned this player: the next input re-baselines the displacement clamp
    }
    function kickoff() {
      var b = st.ball; b.x = (L.ball && L.ball.x) || 0; b.z = (L.ball && L.ball.z) || 0; b.y = ((L.ball && L.ball.y) || 3) + b.r; b.vx = b.vz = 0; b.vy = 0; b.last = null; b.holder = null; st.bolts.length = 0;
      var k = { cyon: 0, magma: 0 }; st.players.forEach(function (p) { spawnAt(p, k[p.team]++); p.boost = Math.max(p.boost, 34); });   // humans take kickoff slots too (Loop 4)
      st.wait = TUNE.kickoffWait; st.lastPass = null; return { type: 'kickoff', ball: BK, wait: TUNE.kickoffWait };
    }

    function byId(id) { for (var i = 0; i < st.players.length; i++) if (st.players[i].id === id) return st.players[i]; return null; }
    function holdPos(p) { return { x: p.x + Math.sin(p.psi) * TUNE.holdFwd, y: p.y + TUNE.holdUp, z: p.z + Math.cos(p.psi) * TUNE.holdFwd }; }
    function grab(p, ev) {   // loose ball within reach -> held
      var b = st.ball; if (b.holder || p.grabCD > 0 || p.stun > 0 || p.out > 0) return;
      if (Math.hypot(b.x - p.x, b.y - (p.y + 0.8), b.z - p.z) > b.r + TUNE.boardR + 0.4) return;
      var own = goalOf(p.team);   // SAVE: a loose ball travelling at your goal, gathered in the goal corridor
      var save = !!(own && b.vx * Math.sign(own.x) > 4 && Math.hypot(b.x - own.x, b.z - own.z) < 42 && Math.abs(b.z - own.z) < 18);
      b.holder = p.id; b.last = p.id; b.vx = b.vy = b.vz = 0; p.stats.grabs++; ev.push({ type: 'grab', id: p.id, team: p.team });
      if (st.lastPass && st.lastPass.to === p.id && st.t - st.lastPass.t <= 3) { p._assistFrom = st.lastPass.from; p._assistT = 6; ev.push({ type: 'pass-complete', id: p.id, from: st.lastPass.from, team: p.team }); st.lastPass = null; }
      if (save) { p.stats.saves++; ev.push({ type: 'save', id: p.id, team: p.team }); }
    }
    function release(p, vx, vy, vz) { var b = st.ball, h = holdPos(p); b.holder = null; b.last = p.id; b.x = h.x; b.y = Math.max(h.y, heightAt(h.x, h.z) + b.r); b.z = h.z; b.vx = vx; b.vy = vy; b.vz = vz; p.grabCD = TUNE.regrab; }
    function shoot(p, ev) {
      var pass = p._pass || null; p._pass = null;
      var mul = BP.hit * (p.strong ? 1.8 : 1), v = pass ? pass.speed : TUNE.shotV * mul + Math.hypot(p.vx, p.vz) * 0.4;
      var own = goalOf(p.team), clear = !pass && !!(own && Math.sign(p.x) === Math.sign(own.x) && Math.abs(p.x) > A * 0.3);   // CLEAR: played out of your own third
      release(p, Math.sin(p.psi) * v, pass ? pass.lift : TUNE.shotLift * mul + (p.air ? 2 : 0), Math.cos(p.psi) * v);
      if (p.strong) { p.strong = false; ev.push({ type: 'power', id: p.id, kind: 'strong-hit' }); }
      p.stats.shots++; p.atkCD = TUNE.shotCD; ev.push({ type: 'shot', id: p.id, team: p.team, speed: Math.round(v) });
      if (pass) { p.stats.passes++; st.lastPass = { from: p.id, to: pass.to, team: p.team, t: st.t }; ev.push({ type: 'pass', id: p.id, to: pass.to, team: p.team }); }
      if (clear) { p.stats.clears++; ev.push({ type: 'clear', id: p.id, team: p.team }); }
    }
    function drop(p, by, ev, why) {
      if (st.ball.holder !== p.id) return; var q = by ? byId(by) : null;
      release(p, (q ? q.vx * 0.7 : p.vx * 0.3) + (rand() - 0.5) * 4, 6, (q ? q.vz * 0.7 : p.vz * 0.3) + (rand() - 0.5) * 4);
      p.stun = why === 'bolt' ? TUNE.boltStun : TUNE.ramStun; ev.push({ type: 'drop', id: p.id, by: by || null, why: why });
    }
    function attack(p, ev) {
      if (p.atkCD > 0 || p.stun > 0 || p.out > 0) return;
      if (st.ball.holder === p.id) return shoot(p, ev);
      var s_ = Math.sin(p.psi), c_ = Math.cos(p.psi);
      st.bolts.push({ x: p.x + s_ * 1.4, y: p.y + 1.2, z: p.z + c_ * 1.4, vx: s_ * TUNE.boltV + p.vx * 0.5, vz: c_ * TUNE.boltV + p.vz * 0.5, team: p.team, owner: p.id, t: TUNE.boltLife });
      p.atkCD = TUNE.boltCD; ev.push({ type: 'bolt', id: p.id, team: p.team });
    }
    function boltsStep(dt, ev) {
      for (var i = st.bolts.length - 1; i >= 0; i--) {
        var bo = st.bolts[i]; bo.t -= dt; bo.x += bo.vx * dt; bo.z += bo.vz * dt;
        var hit = null;
        for (var j = 0; j < st.players.length; j++) { var q = st.players[j]; if (q.team === bo.team || q.out > 0) continue; if (Math.hypot(q.x - bo.x, q.z - bo.z, q.y + 1 - bo.y) < TUNE.boltR) { hit = q; break; } }
        if (hit) {
          if (hit.power === 'shield') ev.push({ type: 'hit', id: hit.id, by: bo.owner, blocked: true });
          else { ev.push({ type: 'hit', id: hit.id, by: bo.owner, x: hit.x, y: hit.y, z: hit.z }); if (st.ball.holder === hit.id) drop(hit, bo.owner, ev, 'bolt'); else hit.stun = Math.max(hit.stun, TUNE.boltStun * 0.6); }
          st.bolts.splice(i, 1); continue;
        }
        if (bo.t <= 0 || (bo.x * bo.x) / (A * A) + (bo.z * bo.z) / (B * B) > 1) st.bolts.splice(i, 1);
      }
    }
    function rams(ev) {
      var b = st.ball; if (!b.holder) return; var c = byId(b.holder); if (!c || c.power === 'shield') return;
      for (var j = 0; j < st.players.length; j++) {
        var q = st.players[j]; if (q.team === c.team || q.out > 0 || q.stun > 0) continue;
        var dx = c.x - q.x, dz = c.z - q.z, d = Math.hypot(dx, dz, c.y - q.y); if (d > TUNE.boardR * 2.2) continue;
        var closing = ((q.vx - c.vx) * dx + (q.vz - c.vz) * dz) / (Math.hypot(dx, dz) || 1);
        if (closing >= TUNE.ramV) { drop(c, q.id, ev, 'ram'); return; }
      }
    }
    function goalCheck(px, ev) {   // ball crossed the goal plane inside the MOUTH (thrown OR carried through) — Rocket League scoring, no hoops (owner 2026-11-30)
      var b = st.ball;
      for (var gi2 = 0; gi2 < goals.length; gi2++) {
        var g = goals[gi2], side = Math.sign(g.x);
        var inMouth = g.w ? (Math.abs(b.z - g.z) < g.w / 2 - b.r * 0.4 && b.y - b.r < g.h) : Math.hypot(b.y - g.y, b.z - g.z) < g.r - b.r * 0.4;
        if ((px - g.x) * side < 0 && (b.x - g.x) * side >= 0 && inMouth) {
          var scorer = other(g.team); st.score[scorer]++; var sp = b.last ? byId(b.last) : null; if (sp && sp.team === scorer) sp.stats.goals++;
          if (sp && sp._assistFrom && sp._assistT > 0) { var ap = byId(sp._assistFrom); if (ap && ap.team === scorer && ap.id !== sp.id) { ap.stats.assists++; ev.push({ type: 'assist', id: ap.id, scorer: sp.id, team: scorer }); } sp._assistFrom = null; sp._assistT = 0; }
          ev.push({ type: 'goal', team: scorer, by: b.last, carried: !!b.holder, ownGoal: !!(sp && sp.team !== scorer), score: { cyon: st.score.cyon, magma: st.score.magma } });   // ownGoal: last touch was a defender — presentation must not credit them as scorer
          if (st.overtime) { st.over = true; st.winner = scorer; ev.push({ type: 'end', winner: scorer, score: st.score, paint: st.paint }); return true; }   // golden goal ends it
          ev.push(kickoff()); return true;
        }
      }
      return false;
    }
    function heldStep(ev) { var b = st.ball, c = byId(b.holder); if (!c || c.out > 0) { b.holder = null; return; } var px = b.x, h = holdPos(c); b.x = h.x; b.y = h.y; b.z = h.z; b.vx = c.vx; b.vz = c.vz; b.vy = 0; goalCheck(px, ev); }

    function ballStep(dt, ev) {
      var b = st.ball, sub = 4, h = dt / sub;
      for (var s = 0; s < sub; s++) {
        b.vy -= BP.grav * h; var dr = Math.max(0, 1 - BP.drag * h); b.vx *= dr; b.vz *= dr;
        var px = b.x; b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
        if (goalCheck(px, ev)) return;
        // floor + quarter-pipe
        var d = innerOffset(b.x, b.z), gH = inTunnel(b.x, b.z) ? 0 : rimH(d);
        if (b.y - b.r < gH) {
          var e = 0.25, hx = heightAt(b.x + e, b.z) - heightAt(b.x - e, b.z), hz = heightAt(b.x, b.z + e) - heightAt(b.x, b.z - e);
          var nx = -hx / (2 * e), nz = -hz / (2 * e), ny = 1, nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
          var vn = b.vx * nx + b.vy * ny + b.vz * nz;
          if (vn < 0) { b.vx -= (1 + BP.bounce) * vn * nx; b.vy -= (1 + BP.bounce) * vn * ny; b.vz -= (1 + BP.bounce) * vn * nz; var fr = 1 - 0.5 * h; b.vx *= fr; b.vz *= fr; }
          b.y = gH + b.r;
        }
        // barrier (ellipse edge) + ceiling
        if ((b.x * b.x) / (A * A) + (b.z * b.z) / (B * B) > 1 && !inTunnel(b.x, b.z)) {
          var ex = b.x / (A * A), ez = b.z / (B * B), el = Math.hypot(ex, ez); ex /= el; ez /= el;
          var k = 1 / Math.sqrt((b.x * b.x) / (A * A) + (b.z * b.z) / (B * B)); b.x *= k * 0.999; b.z *= k * 0.999;
          var vr = b.vx * ex + b.vz * ez; if (vr > 0) { b.vx -= (1 + BP.bounce) * vr * ex; b.vz -= (1 + BP.bounce) * vr * ez; }
        }
        if (inTunnel(b.x, b.z) && b.z > B - 2) { b.z = B - 2; b.vz = -Math.abs(b.vz) * BP.bounce; }
        if (b.y + b.r > TUNE.ceiling) { b.y = TUNE.ceiling - b.r; b.vy = -Math.abs(b.vy) * BP.bounce; }
      }
    }

    function snitchStep(dt, ev) {   // GOLDEN BALL (2026-11-30): spawns, darts, evades; catch = +3 match points (overtime: catch wins)
      if (mode !== 'league' || st.over) return;   // FINAL is final: a catch in the same step as a golden goal must not overwrite the winner (Loop 2 audit)
      var sn = st.snitch;
      if (!sn.active) {
        sn.next -= dt;
        if (!sn.warned && sn.next <= TUNE.snitchWarn && sn.next > 0) { sn.warned = true; ev.push({ type: 'snitch-warning', in: Math.ceil(sn.next) }); }
        if (sn.next <= 0) {
          sn.active = true; sn.life = TUNE.snitchLife; sn.aiT = 0; sn.warned = false;
          sn.x = (rand() * 2 - 1) * (A - QW - 14); sn.z = (rand() * 2 - 1) * (B - QW - 10); sn.y = 3 + rand() * 3; sn.vx = sn.vy = sn.vz = 0;
          ev.push({ type: 'snitch-spawn', x: sn.x, y: sn.y, z: sn.z });
        }
        return;
      }
      sn.life -= dt;
      if (sn.life <= 0) { sn.active = false; sn.next = TUNE.snitchEvery; sn.warned = false; ev.push({ type: 'snitch-escape' }); return; }
      sn.aiT -= dt;
      if (sn.aiT <= 0) { sn.tx = (rand() * 2 - 1) * (A - QW - 10); sn.tz = (rand() * 2 - 1) * (B - QW - 8); sn.ty = 2.2 + rand() * 5.3; sn.aiT = 0.9 + rand() * 0.8; }
      var ax = sn.tx - sn.x, ay = sn.ty - sn.y, az = sn.tz - sn.z, al = Math.hypot(ax, ay, az) || 1;
      ax = ax / al * 26; ay = ay / al * 26; az = az / al * 26;
      var near = null, nd = 1e9;
      st.players.forEach(function (q) { if (q.out > 0) return; var d = Math.hypot(sn.x - q.x, sn.z - q.z); if (d < nd) { nd = d; near = q; } });
      if (near && nd < 9) { var ex = (sn.x - near.x) / (nd || 1), ez = (sn.z - near.z) / (nd || 1); ax += ex * 34; az += ez * 34; ay += 7; }   // dart away from the nearest rider
      sn.vx += ax * dt; sn.vy += ay * dt; sn.vz += az * dt;
      var sp = Math.hypot(sn.vx, sn.vy, sn.vz); if (sp > TUNE.snitchV) { var k = TUNE.snitchV / sp; sn.vx *= k; sn.vy *= k; sn.vz *= k; }
      sn.x += sn.vx * dt; sn.y += sn.vy * dt; sn.z += sn.vz * dt;
      if (sn.y < 1.8) { sn.y = 1.8; sn.vy = Math.abs(sn.vy) * 0.5; } if (sn.y > 9) { sn.y = 9; sn.vy = -Math.abs(sn.vy) * 0.5; }
      var q = (sn.x * sn.x) / (A * A) + (sn.z * sn.z) / (B * B);
      if (q > 0.9) { var k2 = Math.sqrt(0.9 / q); sn.x *= k2; sn.z *= k2; sn.vx *= -0.4; sn.vz *= -0.4; }
      for (var ci = 0; ci < st.players.length; ci++) {
        var p = st.players[ci]; if (p.out > 0 || p.stun > 0) continue;
        if (Math.hypot(sn.x - p.x, sn.z - p.z) < TUNE.snitchCatchR && Math.abs((p.y + 1) - sn.y) < 2.4) {
          st.score[p.team] += TUNE.snitchPts; sn.catches[p.team]++; p.stats.snitches++;
          sn.active = false; sn.next = TUNE.snitchEvery; sn.warned = false;
          ev.push({ type: 'snitch', team: p.team, id: p.id, points: TUNE.snitchPts, score: { cyon: st.score.cyon, magma: st.score.magma } });
          if (st.overtime) { st.over = true; st.winner = p.team; ev.push({ type: 'end', winner: p.team, score: st.score, paint: st.paint }); }
          return;
        }
      }
    }

    var botEv = [];
    function botStep(p, dt) {
      if (p.out > 0) { p.intent = { kind: 'out', tx: p.x, tz: p.z, boosting: false }; return; }
      if (p.stun > 0) { p.intent = { kind: 'stunned', tx: p.x, tz: p.z, boosting: false }; p.vx *= 0.9; p.vz *= 0.9; p.x += p.vx * dt; p.z += p.vz * dt; return; }
      var b = st.ball, tx, tz;
      p._intentKind = 'move';
      p.aiT -= dt;
      if (mode === 'paint') {
        if (p.aiT <= 0) { var best = null; for (var k = 0; k < 14; k++) { var a = rand() * 6.283, r = Math.sqrt(rand()) * 0.8; var cx = Math.cos(a) * (A - QW) * r, cz = Math.sin(a) * (B - QW) * r; var c = cellAt(cx, cz); var own = c >= 0 && grid[c] === (p.team === 'cyon' ? 1 : -1); if (!own) { best = [cx, cz]; break; } } best = best || [0, 0]; p.tx = best[0]; p.tz = best[1]; p.aiT = 2.5 + rand() * 2; }
        tx = p.tx; tz = p.tz; p._intentKind = 'paint';
      } else {
        var eg = goalOf(other(p.team)) || { x: 0, z: 0, y: 5.5 }, own = goalOf(p.team), holder = b.holder ? byId(b.holder) : null;
        // ROTATION (Rocket League shape): the team-mate nearest the ball challenges; everyone else
        // rotates goal-side so the team never double-commits and the goal is never naked.
        var dB = Math.hypot(b.x - p.x, b.z - p.z), closest = true;
        st.players.forEach(function (q) { if (q.team === p.team && q.id !== p.id && q.out <= 0 && Math.hypot(b.x - q.x, b.z - q.z) < dB - 0.001) closest = false; });
        if (holder === p) {                                                     // carry to the rival mouth; pass when pressured or the lane is better, shoot when in range
          tx = eg.x * 0.8; tz = eg.z; p._intentKind = 'carry';
          var goalDist = Math.hypot(eg.x - p.x, eg.z - p.z), nearOpp = 1e9, goalBlocked = false;
          st.players.forEach(function (q) { if (q.team === p.team || q.out > 0) return; nearOpp = Math.min(nearOpp, Math.hypot(q.x - p.x, q.z - p.z));
            var gx = eg.x - p.x, gz = eg.z - p.z, gl2 = gx * gx + gz * gz || 1, gt = Math.max(0, Math.min(1, ((q.x - p.x) * gx + (q.z - p.z) * gz) / gl2));
            if (Math.hypot(q.x - (p.x + gx * gt), q.z - (p.z + gz * gt)) < 4) goalBlocked = true; });
          var passMate = null, passLead = null, passScore = -1e9;
          st.players.forEach(function (q) {
            if (q.team !== p.team || q.id === p.id || q.out > 0 || q.stun > 0) return;
            var qGoal = Math.hypot(eg.x - q.x, eg.z - q.z), qDist = Math.hypot(q.x - p.x, q.z - p.z);
            if (qDist < 9 || qDist > 34 || qGoal > goalDist + 6 || goalDist - qGoal < 4) return;   // receiver must be a real forward outlet
            var lx = q.x + q.vx * 0.45, lz = q.z + q.vz * 0.45, sx = lx - p.x, sz = lz - p.z, sl2 = sx * sx + sz * sz || 1, laneOpen = true;
            st.players.forEach(function (o) { if (o.team === p.team || o.out > 0) return; var ot = Math.max(0, Math.min(1, ((o.x - p.x) * sx + (o.z - p.z) * sz) / sl2)); if (Math.hypot(o.x - (p.x + sx * ot), o.z - (p.z + sz * ot)) < 3.2) laneOpen = false; });
            if (!laneOpen) return;
            var score = (goalDist - qGoal) * 2 - qDist * 0.25 - Math.abs(q.z - p.z) * 0.1;
            if (score > passScore) { passScore = score; passMate = q; passLead = { x: lx, z: lz, dist: qDist }; }
          });
          if (passMate && goalDist > 10 && (nearOpp < 11 || goalBlocked || goalDist > TUNE.botShootRange) && p.atkCD <= 0 && p.passCD <= 0) {
            p.psi = Math.atan2(passLead.x - p.x, passLead.z - p.z); p._intentKind = 'pass';
            p._pass = { to: passMate.id, speed: Math.max(17, Math.min(28, passLead.dist * 1.15)), lift: 1.4 }; p.passCD = 2.5; attack(p, botEv);
          } else if (goalDist < TUNE.botShootRange && p.atkCD <= 0) { p.psi = Math.atan2(eg.x - p.x, eg.z - p.z); p._intentKind = 'shoot'; attack(p, botEv); }
        } else if (st.snitch.warned && !st.snitch.active && p.role === 'seeker' && !(holder && holder.team !== p.team && own && Math.hypot(holder.x - own.x, holder.z - own.z) < 30)) {   // golden ball warned: seeker pre-positions midfield for the spawn (unless our goal is under immediate threat)
          tx = 0; tz = p.z * 0.3; p._intentKind = 'seeker-ready';
        } else if (st.snitch.active && p.role === 'seeker') {                   // golden ball live: seeker flies an intercept course, not a tail chase
          var rvx = st.snitch.vx - p.vx, rvz = st.snitch.vz - p.vz, rx = st.snitch.x - p.x, rz = st.snitch.z - p.z, rden = rvx * rvx + rvz * rvz;
          var tc = rden > 0 ? -(rx * rvx + rz * rvz) / rden : 0; tc = Math.max(0, Math.min(0.8, tc));
          tx = st.snitch.x + st.snitch.vx * tc; tz = st.snitch.z + st.snitch.vz * tc; p._intentKind = 'seeker-intercept';
          p._snitchTC = tc; p._snitchD = Math.hypot(tx - (p.x + p.vx * tc), tz - (p.z + p.vz * tc)); p._snitchY = st.snitch.y + st.snitch.vy * tc;
        } else if (holder && holder.team !== p.team) {                          // enemy carrier: nearest challenges, the rest shadow goal-side
          if (own && p.role === 'keeper' && Math.hypot(holder.x - own.x, holder.z - own.z) < 46) {   // keeper steps out early into the shot lane, 8 m goal-side of the carrier, meeting the run before shooting range
            var gd = Math.hypot(own.x - holder.x, own.z - holder.z) || 1;
            tx = holder.x + (own.x - holder.x) / gd * 8; tz = holder.z + (own.z - holder.z) / gd * 8; p._intentKind = 'keeper-stepout';
            var kd = Math.hypot(holder.x - p.x, holder.z - p.z);
            if (kd < 22 && kd > 6 && p.atkCD <= 0 && rand() < 0.04) { p.psi = Math.atan2(holder.x - p.x, holder.z - p.z); p._intentKind = 'keeper-bolt'; attack(p, botEv); }
          } else if (closest) {   // first defender challenges goal-side, cutting the carrier's lane instead of tail-chasing
            tx = holder.x + holder.vx * 0.35 + (own ? (own.x - holder.x) * 0.14 : 0); tz = holder.z + holder.vz * 0.35 + (own ? (own.z - holder.z) * 0.14 : 0); p._intentKind = 'challenge';
            var hd = Math.hypot(holder.x - p.x, holder.z - p.z);
            if (hd < 22 && hd > 6 && p.atkCD <= 0 && rand() < 0.04) { p.psi = Math.atan2(holder.x - p.x, holder.z - p.z); p._intentKind = 'challenge-bolt'; attack(p, botEv); }
          } else if (own && Math.hypot(holder.x - own.x, holder.z - own.z) < 45) { tx = holder.x + holder.vx * 0.2; tz = holder.z * 0.8; p._intentKind = 'cover-pressure'; }   // carrier within range of our goal: second defender pressures the goal lane too
          else if (own) { tx = holder.x * 0.45 + own.x * 0.55; tz = holder.z * 0.5; p._intentKind = 'cover'; }
          else { tx = holder.x; tz = holder.z; p._intentKind = 'challenge'; }
          if (!closest) { var hd2 = Math.hypot(holder.x - p.x, holder.z - p.z); if (hd2 < 22 && hd2 > 6 && p.atkCD <= 0 && rand() < 0.03) { p.psi = Math.atan2(holder.x - p.x, holder.z - p.z); attack(p, botEv); } }   // covering defender still bolts the carrier in range
        } else if (holder) {   // team-mate has it: chasers take the open passing lane; keeper trails as the safety outlet
          var laneSide = holder.z > 0 ? -1 : 1, laneX = holder.x + Math.sign(eg.x - holder.x) * 14;
          tx = Math.max(-A + QW + 8, Math.min(A - QW - 8, laneX)); tz = Math.max(-(B - QW - 7), Math.min(B - QW - 7, holder.z + laneSide * 13)); p._intentKind = 'lane';
          if (own && p.role === 'keeper' && Math.sign(holder.x) !== Math.sign(eg.x)) { tx = (holder.x + own.x) / 2; tz = holder.z * 0.35; p._intentKind = 'safety-lane'; }
        }
        else if (own && p.role === 'keeper' && b.vx * Math.sign(own.x) > 4) {   // shot in flight: keeper reads time-to-plane + predicted height, meets it in front of the mouth
          var tGoal = Math.max(0, Math.min(2, (own.x - b.x) / (b.vx || 1))), mouthHalf = ((own.w || 16) / 2) - 1;
          tx = own.x - Math.sign(own.x) * Math.max(3, Math.min(9, Math.abs(b.x - own.x) * 0.18));
          tz = Math.max(-mouthHalf, Math.min(mouthHalf, b.z + b.vz * tGoal)); p._intentKind = 'keeper-read';
          p._readT = tGoal; p._readY = b.y + b.vy * tGoal - 0.5 * BP.grav * tGoal * tGoal;
        }
        else if (closest) { tx = b.x + b.vx * 0.25; tz = b.z + b.vz * 0.25; p._intentKind = 'loose-ball'; }              // loose ball: nearest goes, leading the ball
        else if (own) { tx = (b.x + own.x) / 2; tz = b.z * 0.45; p._intentKind = 'rotate'; }                          // loose ball: rotate back goal-side
        else { tx = b.x; tz = b.z; p._intentKind = 'loose-ball'; }
        if (own && p.role === 'keeper' && holder !== p && Math.sign(b.x) === Math.sign(own.x) && !(closest && dB < 26) && !(holder && holder.team !== p.team && Math.hypot(holder.x - own.x, holder.z - own.z) < 46)) {   // keeper sits on the ball-to-goal line, 6 m in front of the mouth
          var kx = own.x - Math.sign(own.x) * 6, kt = (kx - b.x) / ((own.x - b.x) || 1);
          tx = kx; tz = Math.max(-9, Math.min(9, b.z + (own.z - b.z) * kt)); p._intentKind = 'keeper-line';
        }
        if (holder !== p && p.boost < 14 && Math.hypot(tx - p.x, tz - p.z) > 22 && (!own || Math.sign(b.x) !== Math.sign(own.x) || dB > 30)) {   // low boost: detour to a pad — but never abandon a live defensive threat
          var bp = null, bd = 1e9;
          st.pads.forEach(function (pd) { if (pd.t > 0) return; var dd = Math.hypot(pd.x - p.x, pd.z - p.z) - (pd.big ? 8 : 0); if (dd < bd) { bd = dd; bp = pd; } });
          if (bp && bd < 28) { tx = bp.x; tz = bp.z; p._intentKind = 'boost-pad'; }
        }
      }
      var dx = tx - p.x, dz = tz - p.z, dl = Math.hypot(dx, dz) || 1;
      p.boosting = p.boost > 8 && (dl > 30 || (b.holder === p.id && dl > 16) || (holder && holder.team !== p.team && closest && dl > 10)); var vmax = (p.boosting ? TUNE.boostV : TUNE.maxV) * (p.power === 'speed' ? 1.35 : 1) * 0.92;
      p.intent = { kind: p._intentKind || 'move', tx: tx, tz: tz, boosting: !!p.boosting };   // presentation only: hosts read intent for carve/boost/action readability; movement below is unchanged
      var ax = dx / dl * vmax - p.vx, az = dz / dl * vmax - p.vz, al = Math.hypot(ax, az), acc = 26 * dt;
      if (al > acc) { ax = ax / al * acc; az = az / al * acc; }
      p.vx += ax; p.vz += az; p.x += p.vx * dt; p.z += p.vz * dt;
      if (b.holder === p.id) p.psi = Math.atan2(dx, dz); else if (Math.hypot(p.vx, p.vz) > 0.5) p.psi = Math.atan2(p.vx, p.vz);
      var jumpR = (own && p.role === 'keeper' && b.vx * Math.sign(own.x) > 4) ? 12 : 6;   // keeper reads the shot earlier and jumps into its lane
      var keeperReadJump = own && p.role === 'keeper' && b.vx * Math.sign(own.x) > 4 && p._readT >= 0.12 && p._readT <= 0.55 && p._readY > 2.2 && Math.hypot(b.x - p.x, b.z - p.z) < 10;
      if (mode === 'league' && !p.air && !b.holder && ((b.y > 3.2 && Math.hypot(b.x - p.x, b.z - p.z) < jumpR) || keeperReadJump)) { p.vy = 9; p.air = true; }
      if (mode === 'league' && !p.air && p.role === 'seeker' && st.snitch.active) {   // leap on the intercept window, not merely when close
        var timedLeap = p._snitchTC >= 0.12 && p._snitchTC <= 0.55 && p._snitchD < 5 && p._snitchY > 2.3 && p._snitchY < 6.2;
        var closeLeap = st.snitch.y > 2.6 && Math.hypot(st.snitch.x - p.x, st.snitch.z - p.z) < 4.5;
        if (timedLeap || closeLeap) { p.vy = 9.5; p.air = true; }
      }
      if (p.air) { p.vy -= 18 * dt; p.y += p.vy * dt; }
      var gH = heightAt(p.x, p.z); if (p.y <= gH) { p.y = gH; p.vy = 0; p.air = false; }
      if ((p.x * p.x) / (A * A) + (p.z * p.z) / (B * B) > 0.97) { var k2 = Math.sqrt(0.97 / ((p.x * p.x) / (A * A) + (p.z * p.z) / (B * B))); p.x *= k2; p.z *= k2; p.vx *= 0.5; p.vz *= 0.5; }
    }

    function cellAt(x, z) { var i = Math.floor((x + A) / cell), j = Math.floor((z + B) / cell); if (i < 0 || j < 0 || i >= GX || j >= GZ) return -1; var c = j * GX + i; return grid[c] === 99 ? -1 : c; }
    var dirty = [];
    function paintAt(x, z, team) { var c = cellAt(x, z); if (c < 0) return; var v = team === 'cyon' ? 1 : -1; if (grid[c] === v) return; if (grid[c] === -v) st.paint[other(team)]--; grid[c] = v; st.paint[team]++; dirty.push(c); }
    function paintBlast(x, z, team, r) { for (var dx = -r; dx <= r; dx += cell) for (var dz = -r; dz <= r; dz += cell) if (dx * dx + dz * dz <= r * r) paintAt(x + dx, z + dz, team); }

    function pickups(p, ev) {
      st.pads.forEach(function (pd) {
        if (pd.t > 0) return; if (Math.hypot(p.x - pd.x, p.z - pd.z) > (pd.big ? TUNE.bigR : TUNE.padR) || p.y > 3) return;
        if (!pd.big && p.boost >= 100) return;
        p.boost = pd.big ? 100 : Math.min(100, p.boost + 12); pd.t = pd.big ? TUNE.bigRespawn : TUNE.padRespawn; p.stats.boosts++; ev.push({ type: 'boost', id: p.id, big: pd.big });
      });
      (L.wallBoost || []).forEach(function (wb, i) {
        var a = wb[0] * Math.PI / 180, d = wb[1], x = (A - d) * Math.cos(a), z = (B - d) * Math.sin(a);
        if (Math.hypot(p.x - x, p.z - z) < 3 && (p.wbT = p.wbT || {})[i] === undefined) { p.boost = Math.min(100, p.boost + 25); p.wbT[i] = 3; p.stats.boosts++; ev.push({ type: 'boost', id: p.id, wall: true }); }
      });
      st.ups.forEach(function (u) {
        if (u.t > 0 || p.y > 3.5 || Math.hypot(p.x - u.x, p.z - u.z) > TUNE.upR) return;
        u.t = TUNE.upRespawn; var kind = u.kind; u.kind = POWERS[Math.floor(rand() * POWERS.length)];
        if (kind === 'strong') p.strong = true;
        else if (kind === 'pulse') pulse(p, ev);
        else { p.power = kind; p.powerT = kind === 'speed' ? 5 : 8; }
        ev.push({ type: 'pickup', id: p.id, kind: kind });
      });
    }
    function pulse(p, ev) {
      var b = st.ball, R = 12;
      if (mode === 'paint') paintBlast(p.x, p.z, p.team, 8);
      var d = Math.hypot(b.x - p.x, b.z - p.z); if (d < R) { var k = (R - d) / R * 22; b.vx += (b.x - p.x) / (d || 1) * k; b.vz += (b.z - p.z) / (d || 1) * k; b.vy += k * 0.5; }
      st.players.forEach(function (q) { if (q.team === p.team || q.out > 0) return; var dq = Math.hypot(q.x - p.x, q.z - p.z); if (dq < R) { var kq = (R - dq) / R * 18; q.vx += (q.x - p.x) / (dq || 1) * kq; q.vz += (q.z - p.z) / (dq || 1) * kq; } });
      ev.push({ type: 'power', id: p.id, kind: 'pulse', x: p.x, z: p.z });
    }
    function demos(ev) {
      for (var i = 0; i < st.players.length; i++) {
        var p = st.players[i]; if (p.out > 0) continue; var v = Math.hypot(p.vx, p.vz);
        if (v < (p.boosting ? TUNE.demoBoostV : TUNE.demoV)) continue;
        for (var j = 0; j < st.players.length; j++) {
          var q = st.players[j]; if (q.team === p.team || q.out > 0 || q.power === 'shield') continue;
          if (Math.hypot(q.x - p.x, q.z - p.z, q.y - p.y) < TUNE.boardR * 2) {
            if (st.ball.holder === q.id) drop(q, p.id, ev, 'demo');
            q.out = TUNE.demoOut; p.stats.demos++; ev.push({ type: 'demo', by: p.id, victim: q.id, x: q.x, y: q.y, z: q.z });
          }
        }
      }
    }

    function applyHumanInput(p, u) {   // pose validation at the core seam (Loop 4): the core never trusts a raw client pose
      if (!u) return;
      var nx = finite(u.x) ? u.x : p.x, nz = finite(u.z) ? u.z : p.z;
      if (p._poseInit) {   // per-substep displacement clamp: boost top speed x1.5 slack (jitter tolerance, not a balance number)
        var dx = nx - p.x, dz = nz - p.z, d = Math.hypot(dx, dz), maxD = TUNE.boostV * FIXED_DT * 1.5;
        if (d > maxD) { var k = maxD / d; nx = p.x + dx * k; nz = p.z + dz * k; }
      }
      p.x = nx; p.z = nz; p._poseInit = true;
      if (finite(u.y)) p.y = Math.max(0, Math.min(TUNE.ceiling, u.y));
      p.boosting = !!u.boosting && p.boost > 0;
      var vx = finite(u.vx) ? u.vx : 0, vz = finite(u.vz) ? u.vz : 0;
      var vmax = (p.boosting ? TUNE.boostV : TUNE.maxV) * (p.power === 'speed' ? 1.35 : 1), sp = Math.hypot(vx, vz);
      if (sp > vmax) { vx *= vmax / sp; vz *= vmax / sp; }
      p.vx = vx; p.vz = vz; p.air = !!u.air;
      if (finite(u.psi)) p.psi = u.psi;
      var q = (p.x * p.x) / (A * A) + (p.z * p.z) / (B * B);   // field-bounds clamp, mirroring the bot clamp
      if (q > 0.97) { var k2 = Math.sqrt(0.97 / q); p.x *= k2; p.z *= k2; p.vx *= 0.5; p.vz *= 0.5; }
    }

    var acc = 0, kickPending = true;   // kickoff fires on every call until sim time first advances (hosts stage scenarios after step(0); pre-Loop-4 semantics)
    function fixedStep(input, firstSub, ev) {
      var dt = FIXED_DT; st.t += dt;
      if (st.over) return;
      if (input) st.players.forEach(function (p) { if (!p.bot) applyHumanInput(p, input[p.id]); });
      st.pads.forEach(function (pd) { if (pd.t > 0) pd.t = Math.max(0, pd.t - dt); }); st.ups.forEach(function (u2) { if (u2.t > 0) u2.t = Math.max(0, u2.t - dt); });
      st.players.forEach(function (p) {
        if (p.wbT) for (var k in p.wbT) { p.wbT[k] -= dt; if (p.wbT[k] <= 0) delete p.wbT[k]; }
        if (p.atkCD > 0) p.atkCD -= dt; if (p.grabCD > 0) p.grabCD -= dt; if (p.passCD > 0) p.passCD -= dt; if (p._assistT > 0) { p._assistT -= dt; if (p._assistT <= 0) p._assistFrom = null; } if (p.stun > 0) p.stun = Math.max(0, p.stun - dt);
        if (p.powerT > 0) { p.powerT -= dt; if (p.powerT <= 0) { p.power = null; p.powerT = 0; } }
        if (p.out > 0) { p.out -= dt; if (p.out <= 0) { p.out = 0; spawnAt(p, 1); ev.push({ type: 'respawn', id: p.id }); } return; }   // demo respawn places humans too (Loop 4)
        if (p.boosting) p.boost = Math.max(0, p.boost - TUNE.boostDrain * dt);
      });
      if (st.wait > 0) { st.wait -= dt; st.players.forEach(function (p) { if (p.bot) { p.vx *= 0.8; p.vz *= 0.8; } }); }
      else {
        botEv.length = 0; st.players.forEach(function (p) { if (p.bot) botStep(p, dt); }); for (var be = 0; be < botEv.length; be++) ev.push(botEv[be]);
        if (input && firstSub) st.players.forEach(function (p) { if (!p.bot && input[p.id] && input[p.id].attack) attack(p, ev); });   // attack is an edge: first substep only
        boltsStep(dt, ev);
        if (mode === 'league') {
          rams(ev);
          if (st.ball.holder) heldStep(ev); else { ballStep(dt, ev); if (!st.ball.holder && st.wait <= 0) st.players.forEach(function (p) { if (p.out <= 0) grab(p, ev); }); }
          snitchStep(dt, ev);
        }
        if (!st.over) { st.players.forEach(function (p) { if (p.out > 0) return; pickups(p, ev); if (!p.air && p.y < 1.5) paintAt(p.x, p.z, p.team); }); demos(ev); }   // no pickups/demos after FINAL (Loop 2 audit)
        st.clock -= dt;
      }
      if (st.clock <= 0 && !st.over) {
        st.clock = 0; var a = mode === 'paint' ? st.paint.cyon : st.score.cyon, b2 = mode === 'paint' ? st.paint.magma : st.score.magma;
        if (mode === 'league' && a === b2 && !st.overtime) { st.overtime = true; st.clock = 60; ev.push({ type: 'overtime' }); }
        else { st.over = true; st.winner = a === b2 ? 'draw' : (a > b2 ? 'cyon' : 'magma'); ev.push({ type: 'end', winner: st.winner, score: st.score, paint: st.paint }); }
      }
    }

    function step(dt, input, evOut) {   // fixed-step guard (Loop 4): subdivide caller dt into whole FIXED_DT substeps; the remainder carries over
      var ev = evOut || []; dirty.length = 0;
      dt = finite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;
      if (kickPending && !st.over) ev.push(kickoff());
      if (dt > 0) kickPending = false;
      acc += dt;
      var first = true;
      while (acc + 1e-9 >= FIXED_DT) { acc -= FIXED_DT; if (acc < 0) acc = 0; fixedStep(input, first, ev); first = false; }
      return ev;
    }

    function cloneJSON(o) { return JSON.parse(JSON.stringify(o)); }
    function snapshot() {   // authority resync seam (Loop 4): everything a replica needs to resume identically, RNG stream included
      return { v: 1, state: cloneJSON(st), grid: Array.prototype.slice.call(grid), rng: randState >>> 0, acc: acc, kickPending: kickPending };
    }
    function restore(snap) {
      if (!snap || !snap.state || !Array.isArray(snap.state.players)) return false;
      var ns = cloneJSON(snap.state);
      var oldPlayers = {}; st.players.forEach(function (p) { oldPlayers[p.id] = p; });
      var keep = { ball: st.ball, snitch: st.snitch, score: st.score, paint: st.paint };
      Object.keys(st).forEach(function (k) { delete st[k]; });
      Object.keys(ns).forEach(function (k) { st[k] = ns[k]; });
      ['ball', 'snitch', 'score', 'paint'].forEach(function (k) {   // preserve object identity so hosts holding refs stay valid
        if (keep[k] && st[k]) { Object.keys(keep[k]).forEach(function (kk) { delete keep[k][kk]; }); Object.assign(keep[k], st[k]); st[k] = keep[k]; }
      });
      st.players = ns.players.map(function (np) {
        var op = oldPlayers[np.id]; if (!op) return np;
        Object.keys(op).forEach(function (kk) { delete op[kk]; }); Object.assign(op, np); return op;
      });
      if (snap.grid && snap.grid.length === grid.length) for (var gi3 = 0; gi3 < grid.length; gi3++) grid[gi3] = snap.grid[gi3];
      randState = snap.rng >>> 0; if (!randState) randState = 1;
      acc = finite(snap.acc) ? snap.acc : 0; kickPending = !!snap.kickPending;
      dirty.length = 0; botEv.length = 0;
      return true;
    }

    return {
      state: st, step: step, setHuman: setHuman, addHuman: addHuman, snapshot: snapshot, restore: restore, fixedDt: FIXED_DT, heightAt: heightAt, innerOffset: innerOffset, walls: walls, kickoff: kickoff,
      paintGrid: function () { return { grid: grid, GX: GX, GZ: GZ, cell: cell, A: A, B: B }; }, dirtyCells: function () { return dirty; },
      attack: function (id, evOut) { var p = byId(id); if (p) attack(p, evOut || []); return evOut; }, holder: function () { return st.ball.holder; },
      ballInfo: function () { return Object.assign({ id: BK }, BP); }, pulse: function (id, evOut) { var p = st.players.filter(function (q) { return q.id === id; })[0]; if (p) pulse(p, evOut || []); }
    };
  }

  var API = { create: create, BALLS: BALLS, TUNE: TUNE, POWERS: POWERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.HoverLeagueCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
