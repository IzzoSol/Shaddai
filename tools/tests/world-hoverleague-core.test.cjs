// node tools/tests/world-hoverleague-core.test.cjs — HOVER LEAGUE rules (public/world-hoverleague-core.js)
const assert = require('assert'), path = require('path'), fs = require('fs');
const C = require(path.join(__dirname, '../../public/world-hoverleague-core.js'));
const L = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/assets/world/hoverleague-layout.json'), 'utf8'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
function game(o) { const g = C.create(L, Object.assign({ bots: { cyon: 0, magma: 0 }, seed: 3 }, o)); const you = g.setHuman({ team: 'cyon' }); g.step(0.016, { you: { x: 0, z: 20 } }); g.state.wait = 0; return { g, you }; }
function run(g, secs, you) { let ev = []; for (let i = 0; i < secs * 60; i++) ev = ev.concat(g.step(1 / 60, { you: you })); return ev; }

t('layout: two goal mouths only, no hoops, no floating rings', () => { assert.strictEqual(L.goals.length, 2); assert.strictEqual((L.rings || []).length, 0); L.goals.forEach((g) => { assert(g.w > 0 && g.h > 0, 'mouth w/h'); assert.strictEqual(g.r, undefined, 'no hoop radius'); }); });
t('floor is flat in the middle, quarter-pipe rises to QP_H at the edge', () => {
  const { g } = game(); assert.strictEqual(g.heightAt(0, 0), 0); assert(g.heightAt(L.A - 0.3, 0) > L.QP_H * 0.6); assert(g.heightAt(L.A - 4, 0) > 0 && g.heightAt(L.A - 4, 0) < g.heightAt(L.A - 1, 0));
});
t('south tunnel stays walkable (no rim in the gap)', () => { const { g } = game(); assert.strictEqual(g.heightAt(0, L.B - 1), 0); });
t('wall-ride faces follow the rim and skip the tunnel', () => { const { g } = game(); const w = g.walls(); assert(w.length > 40 && w.length < 48); w.forEach((s) => assert(s.y1 > s.y0)); });
t('kickoff puts the ball on the spawn, nobody holds it', () => { const { g } = game(); assert.strictEqual(g.state.ball.holder, null); assert(Math.abs(g.state.ball.x) < 1e-6 && g.state.ball.y > 3); });
t('touching the loose ball = you hold it, it rides in front of the board', () => {
  const { g, you } = game(); const b = g.state.ball; b.y = 1.4; b.vy = 0;
  you.x = 0; you.z = 1.5;   // Loop 4: input teleports are clamped at the core seam, so setups place state directly and echo the pose
  const ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 1.5, psi: Math.PI } }); assert(ev.some((e) => e.type === 'grab'));
  you.x = 10; you.z = 0;
  g.step(1 / 60, { you: { x: 10, y: 0, z: 0, psi: Math.PI / 2 } }); assert(Math.abs(b.x - (10 + C.TUNE.holdFwd)) < 1e-6);
});
t('attack while holding shoots along the heading; shot into the magma goal mouth scores for cyon', () => {
  const { g } = game(); const b = g.state.ball; b.holder = 'you';
  g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2 } });    // facing west (-x) toward the magma goal
  let ev = g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2, attack: true } }); assert(ev.some((e) => e.type === 'shot')); assert(b.vx < -25);
  b.y = 5.5; b.vy = 4; b.z = 0; ev = run(g, 2, { x: -30, y: 0, z: 0 });
  const goal = ev.find((e) => e.type === 'goal'); assert(goal, 'goal'); assert.strictEqual(goal.team, 'cyon'); assert.strictEqual(g.state.score.cyon, 1);
});
t('carrying the ball through the goal mouth scores too', () => {
  const { g, you } = game(); g.state.ball.holder = 'you';
  you.x = -47; you.y = 4; you.z = 0;   // setup placement; the carry itself skates at legal speed (Loop 4 pose clamp)
  let ev = [];
  for (let x = -47.5; x >= -51 && !ev.some((e) => e.type === 'goal'); x -= 0.5) ev = ev.concat(g.step(1 / 60, { you: { x: x, y: 4, z: 0, psi: -Math.PI / 2 } }));
  assert(ev.some((e) => e.type === 'goal' && e.carried));
});
t('rammed by a rival = drop the ball + stun', () => {
  const g = C.create(L, { bots: { cyon: 0, magma: 1 }, seed: 5 }); const you = g.setHuman({ team: 'cyon' }); g.step(1 / 60, { you: { x: 0, z: 20 } }); g.state.wait = 0;
  const bot = g.state.players.find((p) => p.bot); g.state.ball.holder = 'you';
  bot.x = -1.5; bot.z = 20; bot.vx = 16; bot.vz = 0; bot.atkCD = 9;
  const ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20, vx: 0, vz: 0, psi: 0 } });
  assert(ev.some((e) => e.type === 'drop' && e.why === 'ram')); assert.notStrictEqual(g.state.ball.holder, 'you'); assert(you.stun > 0);
});
t('attack without the ball fires a bolt; a bolt hit makes the carrier drop', () => {
  const g = C.create(L, { bots: { cyon: 0, magma: 1 }, seed: 5 }); g.setHuman({ team: 'cyon' }); g.step(1 / 60, { you: { x: 0, z: 0 } }); g.state.wait = 0;
  const bot = g.state.players.find((p) => p.bot); g.state.ball.holder = bot.id; bot.x = 0; bot.z = 14; bot.vx = bot.vz = 0; bot.stun = 5;
  let ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 0, psi: 0, attack: true } }); assert(ev.some((e) => e.type === 'bolt'));
  ev = run(g, 0.6, { x: 0, y: 0, z: 0, psi: 0 }); assert(ev.some((e) => e.type === 'hit' && e.id === bot.id)); assert(ev.some((e) => e.type === 'drop' && e.why === 'bolt'));
});
t('shield blocks bolts (carrier keeps the ball)', () => {
  const g = C.create(L, { bots: { cyon: 0, magma: 1 }, seed: 5 }); g.setHuman({ team: 'cyon' }); g.step(1 / 60, { you: { x: 0, z: 0 } }); g.state.wait = 0;
  const bot = g.state.players.find((p) => p.bot); g.state.ball.holder = bot.id; bot.x = 0; bot.z = 14; bot.stun = 5; bot.power = 'shield'; bot.powerT = 9;
  g.step(1 / 60, { you: { x: 0, y: 0, z: 0, psi: 0, attack: true } }); const ev = run(g, 0.6, { x: 0, y: 0, z: 0, psi: 0 });
  assert(ev.some((e) => e.type === 'hit' && e.blocked)); assert.strictEqual(g.state.ball.holder, bot.id);
});
t('boost: big orb fills, small pad +12, pads respawn', () => {
  const { g, you } = game(); you.boost = 10; const big = g.state.pads.find((p) => p.big);
  you.x = big.x; you.z = big.z;   // setup placement (Loop 4: input teleports are clamped)
  g.step(1 / 60, { you: { x: big.x, y: 0, z: big.z } }); assert.strictEqual(you.boost, 100); assert(big.t > 0);
  const sm = g.state.pads.find((p) => !p.big); you.boost = 50; you.x = sm.x; you.z = sm.z; g.step(1 / 60, { you: { x: sm.x, y: 0, z: sm.z } }); assert.strictEqual(you.boost, 62);
});
t('paint mode: skating paints cells, repainting steals them', () => {
  const g = C.create(L, { mode: 'paint', bots: { cyon: 0, magma: 0 } }); const you = g.setHuman({ team: 'cyon' }); g.step(1 / 60, { you: { x: 0, z: 0 } }); g.state.wait = 0;
  you.x = -20; you.z = 0;   // setup placement, then skate at legal speed (0.5 m/step < the Loop 4 displacement cap)
  for (let x = -20; x <= 20; x += 0.5) g.step(1 / 60, { you: { x: x, y: 0, z: 0 } });
  assert(g.state.paint.cyon >= 19); assert.strictEqual(g.state.paint.magma, 0);
});
t('ball types: 5 selectable energy/regular balls with distinct physics', () => {
  assert.deepStrictEqual(Object.keys(C.BALLS), ['shaddai', 'regular', 'plasma', 'inferno', 'void', 'solar']);
  const g = C.create(L, { ball: 'void' }); assert(g.ballInfo().grav < C.BALLS.regular.grav); assert.strictEqual(C.create(L, { ball: 'nope' }).ballInfo().id, 'shaddai');
});
t('2v2 bots play a full 5-min match: touches, shots, a result, ball never escapes', () => {
  const g = C.create(L, { bots: { cyon: 2, magma: 2 }, seed: 11 }); const ev = [];
  for (let i = 0; i < 60 * 400 && !g.state.over; i++) { g.step(1 / 60, {}, ev); const b = g.state.ball; assert((b.x * b.x) / (L.A * L.A) + (b.z * b.z) / (L.B * L.B) <= 1.02 || Math.abs(b.x) < L.tunnelHalf, 'ball escaped'); assert(b.y < 30 && b.y > -0.5, 'ball y ' + b.y); }   // kickoff waits pause the clock, so sim time runs past 300 s
  assert(g.state.over, 'match ended'); assert(ev.filter((e) => e.type === 'grab').length > 10, 'grabs'); assert(ev.filter((e) => e.type === 'shot').length > 3, 'shots');
  console.log('       result', JSON.stringify(g.state.score), 'grabs', ev.filter((e) => e.type === 'grab').length, 'shots', ev.filter((e) => e.type === 'shot').length, 'drops', ev.filter((e) => e.type === 'drop').length, 'goals', ev.filter((e) => e.type === 'goal').length);
});
t('stats: gathering a ball travelling at your goal in the corridor counts a save', () => {
  const { g, you } = game(); const b = g.state.ball;   // you = cyon, own goal x=+52
  b.x = 40; b.y = 1.5; b.z = 2; b.vx = 14; b.vy = 0; b.vz = 0; b.holder = null;
  const ev = g.step(1 / 60, { you: { x: 41.5, y: 0, z: 2, psi: 0 } });
  assert(ev.some((e) => e.type === 'save' && e.id === 'you'), 'save event'); assert.strictEqual(you.stats.saves, 1); assert.strictEqual(you.stats.grabs, 1);
});
t('stats: shooting out of your own third counts a clear', () => {
  const { g, you } = game(); g.state.ball.holder = 'you';
  const ev = g.step(1 / 60, { you: { x: 30, y: 0, z: 0, psi: -Math.PI / 2, attack: true } });
  assert(ev.some((e) => e.type === 'shot')); assert(ev.some((e) => e.type === 'clear' && e.id === 'you'), 'clear event'); assert.strictEqual(you.stats.clears, 1); assert.strictEqual(you.stats.shots, 1);
});
t('stats: a goal credits the shooter', () => {
  const { g, you } = game(); g.state.ball.holder = 'you';
  g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2 } });
  let ev = g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2, attack: true } });
  g.state.ball.y = 5.5; g.state.ball.vy = 4; g.state.ball.z = 0;
  ev = ev.concat(run(g, 2, { x: -30, y: 0, z: 0 }));
  assert(ev.some((e) => e.type === 'goal' && e.by === 'you')); assert.strictEqual(you.stats.goals, 1);
});
t('overtime is golden goal: the next goal ends the match', () => {
  const { g, you } = game(); g.state.overtime = true; g.state.score.cyon = 2; g.state.score.magma = 2; g.state.ball.holder = 'you';
  g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2 } });
  let ev = g.step(1 / 60, { you: { x: -30, y: 0, z: 0, psi: -Math.PI / 2, attack: true } });
  g.state.ball.y = 5.5; g.state.ball.vy = 4; g.state.ball.z = 0;
  ev = ev.concat(run(g, 2, { x: -30, y: 0, z: 0 }));
  assert(ev.some((e) => e.type === 'goal')); assert(g.state.over, 'match over'); assert.strictEqual(g.state.winner, 'cyon'); assert(ev.some((e) => e.type === 'end'));
});
t('bots rotate: team-mates split challenge and cover instead of both chasing the ball', () => {
  const g = C.create(L, { bots: { cyon: 2, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const [b1, b2] = g.state.players; const b = g.state.ball; b.holder = null; b.x = 0; b.y = 1.5; b.z = 0; b.vx = b.vy = b.vz = 0;
  b1.x = -6; b1.z = 0; b2.x = 30; b2.z = 20;
  run(g, 0.8, {});
  assert.strictEqual(b.holder, b1.id, 'nearest bot challenged and took the ball');
  assert(Math.hypot(b.x - b2.x, b.z - b2.z) > 14, 'other bot held a covering position instead of double-committing');
});
t('bots seek boost: a low-boost bot detours to a live pad and picks it up', () => {
  const g = C.create(L, { bots: { cyon: 1, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const bot = g.state.players[0]; const b = g.state.ball; b.holder = null; b.x = -40; b.y = 1.5; b.z = -30; b.vx = b.vy = b.vz = 0;
  const big = g.state.pads.find((p) => p.big); bot.x = big.x - 16; bot.z = big.z; bot.boost = 5;
  const ev = run(g, 3, {});
  assert(ev.some((e) => e.type === 'boost' && e.id === bot.id), 'bot picked up boost'); assert(bot.stats.boosts >= 1);
});

t('goal mouth: a shot over the crossbar or wide of the posts does not score', () => {
  const { g } = game(); const b = g.state.ball; b.holder = null; b.x = -40; b.y = 12; b.z = 0; b.vx = -30; b.vy = 2; b.vz = 0; b.last = 'you';
  let ev = run(g, 1.2, { x: 0, y: 0, z: 20 }); assert(!ev.some((e) => e.type === 'goal'), 'over the bar'); assert.strictEqual(g.state.score.cyon, 0);
  b.x = -40; b.y = 2; b.z = 20; b.vx = -30; b.vy = 0; b.vz = 0; b.last = 'you';
  ev = run(g, 1.2, { x: 0, y: 0, z: 20 }); assert(!ev.some((e) => e.type === 'goal'), 'wide'); assert.strictEqual(g.state.score.cyon, 0);
});
t('golden ball: spawns on schedule, catch scores +3 match points', () => {
  const { g, you } = game(); const sn = g.state.snitch; assert.strictEqual(sn.active, false);
  sn.next = 0.01; let ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } }); assert(ev.some((e) => e.type === 'snitch-spawn'), 'spawn'); assert(sn.active);
  sn.x = 0; sn.y = 2; sn.z = 20; sn.vx = sn.vy = sn.vz = 0; sn.life = 10;
  ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } });
  const c = ev.find((e) => e.type === 'snitch'); assert(c, 'catch'); assert.strictEqual(c.points, 3); assert.strictEqual(g.state.score.cyon, 3); assert.strictEqual(you.stats.snitches, 1); assert.strictEqual(sn.active, false);
});
t('golden ball: escapes when its life runs out, then respawns later', () => {
  const { g } = game(); const sn = g.state.snitch; sn.active = true; sn.life = 0.01; sn.x = -30; sn.y = 8; sn.z = -30;
  const ev = g.step(1 / 60, { you: { x: 30, y: 0, z: 30 } });
  assert(ev.some((e) => e.type === 'snitch-escape')); assert.strictEqual(sn.active, false); assert(sn.next > 0);
});
t('golden ball: an overtime catch wins the match', () => {
  const { g } = game(); g.state.overtime = true; g.state.score.cyon = 2; g.state.score.magma = 2;
  const sn = g.state.snitch; sn.active = true; sn.life = 10; sn.x = 0; sn.y = 2; sn.z = 20; sn.vx = sn.vy = sn.vz = 0;
  const ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } });
  assert(ev.some((e) => e.type === 'snitch')); assert(g.state.over, 'match over'); assert.strictEqual(g.state.winner, 'cyon');
});
t('roles: bot1 seeks the golden ball, bot2 keeps the mouth', () => {
  const g = C.create(L, { bots: { cyon: 2, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const [b1, b2] = g.state.players; assert.strictEqual(b1.role, 'seeker'); assert.strictEqual(b2.role, 'keeper');
  const sn = g.state.snitch; sn.active = true; sn.life = 20; sn.x = 24; sn.y = 2.2; sn.z = 0; sn.vx = sn.vy = sn.vz = 0; sn.aiT = 99; sn.tx = 24; sn.ty = 2.2; sn.tz = 0;
  const b = g.state.ball; b.holder = null; b.x = -40; b.y = 1.5; b.z = -30; b.vx = b.vy = b.vz = 0;
  b1.x = 0; b1.z = 0; b1.vx = b1.vz = 0; b2.x = 40; b2.z = 18;
  run(g, 1, {});
  assert(b1.x > 5, 'seeker drove toward the golden ball, x=' + b1.x);
});
t('golden ball: warning fires once before spawn', () => {
  const { g } = game(); const sn = g.state.snitch; sn.next = 3.01;
  let ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } });
  assert(ev.some((e) => e.type === 'snitch-warning'), 'warning event'); assert.strictEqual(sn.warned, true); assert.strictEqual(sn.active, false);
  ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } }); assert(!ev.some((e) => e.type === 'snitch-warning'), 'warning is one-shot');
});
t('bots pass: a pressured carrier finds the open forward lane and the receiver completes it', () => {
  const g = C.create(L, { bots: { cyon: 3, magma: 1 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const [seeker, keeper, chaser, rival] = g.state.players;
  const b = g.state.ball; b.holder = chaser.id; b.last = chaser.id;
  chaser.x = 0; chaser.z = 0; chaser.vx = chaser.vz = 0; chaser.atkCD = 0; chaser.passCD = 0;
  seeker.x = -14; seeker.z = 13; seeker.vx = seeker.vz = 0;
  keeper.x = 35; keeper.z = -15; keeper.vx = keeper.vz = 0;
  rival.x = 4; rival.z = 0; rival.vx = rival.vz = 0; rival.atkCD = 9;
  const ev = run(g, 1.4, {});
  assert(ev.some((e) => e.type === 'pass' && e.id === chaser.id && e.to === seeker.id), 'pass event');
  assert(ev.some((e) => e.type === 'pass-complete' && e.id === seeker.id && e.from === chaser.id), 'pass completed');
  assert.strictEqual(chaser.stats.passes, 1); assert.strictEqual(b.holder, seeker.id);
});
t('keeper read: keeper moves to the predicted shot lane in front of the mouth', () => {
  const g = C.create(L, { bots: { cyon: 2, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const [seeker, keeper] = g.state.players; const b = g.state.ball;
  seeker.x = -35; seeker.z = -25; seeker.vx = seeker.vz = 0;
  keeper.x = 35; keeper.z = 9; keeper.vx = keeper.vz = 0;
  b.holder = null; b.x = 30; b.y = 1.5; b.z = -8; b.vx = 14; b.vy = 0; b.vz = 6;
  run(g, 1.2, {});
  assert(keeper.x > 40, 'keeper stepped toward the mouth, x=' + keeper.x);
  assert(keeper.z < 4, 'keeper read the lane toward z≈1.4, z=' + keeper.z);
});
t('seeker leap timing: seeker leaves the ground on the intercept window', () => {
  const g = C.create(L, { bots: { cyon: 1, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const seeker = g.state.players[0]; const sn = g.state.snitch;
  seeker.x = 0; seeker.z = 0; seeker.vx = 14; seeker.vz = 0; seeker.y = 0; seeker.air = false;
  sn.active = true; sn.life = 20; sn.x = 12; sn.y = 4.6; sn.z = 0; sn.vx = sn.vy = sn.vz = 0; sn.aiT = 99; sn.tx = 12; sn.ty = 4.6; sn.tz = 0;
  const b = g.state.ball; b.holder = null; b.x = -40; b.y = 1.5; b.z = -30; b.vx = b.vy = b.vz = 0;
  let sawAir = false; for (let i = 0; i < 30; i++) { g.step(1 / 60, {}); if (seeker.air || seeker.y > 0.4) sawAir = true; }
  assert(sawAir, 'seeker leapt during the intercept window');
});
t('roster: named agent exhibitions keep explicit ids and roles', () => {
  const g = C.create(L, { roster: [{ id: 'zerox', team: 'cyon', role: 'chaser' }, { id: 'turtle', team: 'cyon', role: 'chaser' }, { id: 'oracle', team: 'magma', role: 'seeker' }, { id: 'nexus', team: 'magma', role: 'keeper' }], seed: 9 });
  assert.deepStrictEqual(g.state.players.map((p) => [p.id, p.team, p.role, p.bot]), [['zerox', 'cyon', 'chaser', true], ['turtle', 'cyon', 'chaser', true], ['oracle', 'magma', 'seeker', true], ['nexus', 'magma', 'keeper', true]]);
});
t('intent: bot decisions expose presentation intent without changing the rules', () => {
  const g = C.create(L, { roster: [{ id: 'zerox', team: 'cyon', role: 'chaser' }, { id: 'nexus', team: 'magma', role: 'keeper' }], seed: 9 });
  g.step(1 / 60, {}); g.state.wait = 0;
  const zx = g.state.players.find((p) => p.id === 'zerox'), nx = g.state.players.find((p) => p.id === 'nexus'), b = g.state.ball;
  zx.x = 6; zx.z = 0; nx.x = -30; nx.z = 0; b.x = 0; b.y = 1.5; b.z = 0; b.vx = b.vy = b.vz = 0; b.holder = null;
  g.step(1 / 60, {});
  assert.strictEqual(zx.intent.kind, 'loose-ball'); assert(Number.isFinite(zx.intent.tx) && Number.isFinite(zx.intent.tz));
  b.holder = 'zerox'; b.last = 'zerox'; zx.x = -12; zx.z = 0; zx.vx = zx.vz = 0; nx.x = -30; nx.z = 0; nx.vx = nx.vz = 0;
  g.step(1 / 60, {});
  assert(['keeper-stepout', 'keeper-bolt', 'keeper-line'].includes(nx.intent.kind), 'keeper intent ' + nx.intent.kind);
});
t('own goal: a defender last-touch goal is flagged ownGoal and credits no scorer stat', () => {
  const { g, you } = game(); const b = g.state.ball;   // you = cyon; put the ball into your OWN mouth (x=+52) with you as last touch
  b.holder = null; b.last = 'you'; b.x = 48; b.y = 3; b.z = 0; b.vx = 20; b.vy = 0; b.vz = 0;
  const ev = run(g, 1, { x: 0, y: 0, z: 20 });
  const goal = ev.find((e) => e.type === 'goal'); assert(goal, 'goal'); assert.strictEqual(goal.team, 'magma'); assert.strictEqual(goal.ownGoal, true); assert.strictEqual(you.stats.goals, 0);
});
t('seeker-ready: on the golden-ball warning the seeker pre-positions midfield', () => {
  const g = C.create(L, { bots: { cyon: 1, magma: 0 }, seed: 4 }); g.step(1 / 60, {}); g.state.wait = 0;
  const seeker = g.state.players[0], b = g.state.ball;
  seeker.x = 30; seeker.z = 10; seeker.vx = seeker.vz = 0; b.holder = null; b.x = -40; b.y = 1.5; b.z = -20; b.vx = b.vy = b.vz = 0;
  g.state.snitch.active = false; g.state.snitch.warned = true; g.state.snitch.next = 2;
  g.step(1 / 60, {});
  assert.strictEqual(seeker.intent.kind, 'seeker-ready'); assert.strictEqual(seeker.intent.tx, 0);
});
t('finality: a golden-goal end cannot be overwritten by a same-step golden-ball catch', () => {
  const g = C.create(L, { bots: { cyon: 1, magma: 1 }, seed: 3 }); g.step(1 / 60, {}); g.state.wait = 0;
  g.state.overtime = true; g.state.score.cyon = 2; g.state.score.magma = 2;
  const b = g.state.ball; b.holder = null; b.last = 'cyon-bot1'; b.x = -51.99; b.y = 3; b.z = 0; b.vx = -30; b.vy = 0; b.vz = 0;   // crosses the magma mouth in the first substep
  const mb = g.state.players.find((p) => p.team === 'magma'); mb.x = 20; mb.z = 10; mb.y = 0;
  const sn = g.state.snitch; sn.active = true; sn.life = 20; sn.x = 20; sn.y = 2; sn.z = 10; sn.vx = sn.vy = sn.vz = 0; sn.aiT = 99; sn.tx = 20; sn.ty = 2; sn.tz = 10;   // catchable by magma in the same step
  let ev = []; for (let i = 0; i < 10; i++) ev = ev.concat(g.step(1 / 60, {}));
  assert.strictEqual(ev.filter((e) => e.type === 'end').length, 1, 'exactly one end');
  assert.strictEqual(ev.filter((e) => e.type === 'goal').length, 1, 'the golden goal counted');
  assert.strictEqual(ev.filter((e) => e.type === 'snitch').length, 0, 'no catch after FINAL');
  assert.strictEqual(g.state.winner, 'cyon'); assert.deepStrictEqual(g.state.score, { cyon: 3, magma: 2 });
});
t('boost meter: drains 30/s only while boosting and clamps at 0', () => {
  const { g, you } = game(); you.boost = 34;
  run(g, 1, { x: 0, y: 0, z: 20, psi: 0, boosting: false }); assert.strictEqual(Math.round(you.boost), 34, 'no drain without boost intent');
  run(g, 0.5, { x: 0, y: 0, z: 20, psi: 0, boosting: true }); assert(Math.abs(you.boost - 19) < 1.5, 'half a second of boost drains ~15, got ' + you.boost);
  run(g, 2, { x: 0, y: 0, z: 20, psi: 0, boosting: true }); assert.strictEqual(you.boost, 0, 'clamps at 0'); assert.strictEqual(you.boosting, false, 'empty meter cannot boost');
});
t('full-match accounting: tied at the horn enters overtime once; first score wins; scoreline identity holds', () => {
  const g = C.create(L, { bots: { cyon: 3, magma: 3 }, seed: 17 }); g.step(1 / 60, {}); g.state.wait = 0;
  g.state.score.cyon = 4; g.state.score.magma = 4; g.state.clock = 0.02;
  const b = g.state.ball; b.holder = null; b.x = 0; b.y = 9; b.z = 0; b.vx = b.vy = b.vz = 0;
  g.state.snitch.next = 999;   // isolate the overtime-goal path; golden-ball overtime is covered above
  const ev = [];
  for (let i = 0; i < 60 * 240 && !g.state.over; i++) g.step(1 / 60, {}, ev);
  assert(g.state.over, 'overtime reached FINAL');
  assert.strictEqual(ev.filter((e) => e.type === 'overtime').length, 1, 'overtime entered once');
  assert.strictEqual(ev.filter((e) => e.type === 'end').length, 1, 'exactly one end');
  const goals = { cyon: 0, magma: 0 }; ev.forEach((e) => { if (e.type === 'goal') goals[e.team]++; });
  assert.strictEqual(g.state.score.cyon, 4 + goals.cyon + 3 * g.state.snitch.catches.cyon, 'cyon identity');
  assert.strictEqual(g.state.score.magma, 4 + goals.magma + 3 * g.state.snitch.catches.magma, 'magma identity');
  if (g.state.winner === 'draw') assert.strictEqual(g.state.score.cyon, g.state.score.magma, 'draw only when still tied');
  else { const last = [...ev].reverse().find((e) => e.type === 'goal' || e.type === 'snitch'); assert(last && last.team === g.state.winner, 'overtime winner scored last'); }
  console.log('       overtime result', JSON.stringify(g.state.score), g.state.winner);
});
t('seam addHuman: multiple humans take kickoff slots and answer their own inputs', () => {
  const g = C.create(L, { bots: { cyon: 1, magma: 1 }, seed: 6 });
  const a = g.addHuman('A', 'cyon'), b = g.addHuman('B', 'magma');
  assert.strictEqual(g.addHuman('A', 'cyon'), a, 'addHuman is idempotent per id');
  const ev0 = g.step(1 / 60, {}); assert(ev0.some((e) => e.type === 'kickoff'));
  assert(a.x > 0 && b.x < 0, 'humans placed on their own sides at kickoff');
  assert(Math.hypot(a.x - b.x, a.z - b.z) > 10, 'distinct kickoff slots');
  g.state.wait = 0;
  const ax0 = a.x, bx0 = b.x;
  const ev = g.step(1 / 60, { A: { x: a.x + 0.3, y: 0, z: a.z, psi: 0, attack: true }, B: { x: b.x - 0.3, y: 0, z: b.z, psi: 0 } });
  assert(Math.abs(a.x - (ax0 + 0.3)) < 1e-9 && Math.abs(b.x - (bx0 - 0.3)) < 1e-9, 'each human follows its own input');
  assert(ev.some((e) => e.type === 'bolt' && e.id === 'A'), 'human A attack fires through inputsById');
  assert(!ev.some((e) => e.type === 'bolt' && e.id === 'B'), 'human B did not attack');
  assert.strictEqual(g.addHuman('cyon-bot1', 'cyon').bot, false, 'an existing bot id converts to human-driven');
});
t('seam snapshot/restore: a restored replica resumes the identical RNG stream and paint grid', () => {
  const mk = () => { const g = C.create(L, { bots: { cyon: 2, magma: 2 }, seed: 42 }); g.addHuman('A', 'cyon'); return g; };
  const hash = (g) => JSON.stringify({ t: +g.state.t.toFixed(6), score: g.state.score, ball: [g.state.ball.x, g.state.ball.y, g.state.ball.z, g.state.ball.holder], players: g.state.players.map((p) => [p.id, +p.x.toFixed(6), +p.z.toFixed(6), +p.boost.toFixed(6)]), paint: g.state.paint, grid: Array.from(g.paintGrid().grid) });
  const inp = { A: { x: 0, y: 0, z: 10, psi: 0 } };
  const g = mk();
  for (let i = 0; i < 600; i++) g.step(1 / 60, inp);
  const snap = g.snapshot();
  for (let i = 0; i < 600; i++) g.step(1 / 60, inp);
  const h1 = hash(g);
  assert.strictEqual(g.restore(snap), true);
  for (let i = 0; i < 600; i++) g.step(1 / 60, inp);
  assert.strictEqual(hash(g), h1, 'restore + replay reproduces the continuation exactly');
  const r = mk(); assert.strictEqual(r.restore(snap), true);
  for (let i = 0; i < 600; i++) r.step(1 / 60, inp);
  assert.strictEqual(hash(r), h1, 'a fresh replica restored from the snapshot converges identically');
  assert.strictEqual(g.restore(null), false, 'restore rejects a missing snapshot');
});
t('seam fixed-step: varied caller dt subdivides to the identical fixed-step state', () => {
  const runDts = (dts) => { const g = C.create(L, { bots: { cyon: 3, magma: 3 }, seed: 42 }); for (const dt of dts) g.step(dt, {}); return JSON.stringify({ t: +g.state.t.toFixed(6), score: g.state.score, ball: [+g.state.ball.x.toFixed(6), +g.state.ball.z.toFixed(6)], players: g.state.players.map((p) => [+p.x.toFixed(6), +p.z.toFixed(6)]) }); };
  const fixed = Array(1800).fill(1 / 60);
  const varied = []; for (let i = 0; i < 600; i++) { varied.push(1 / 30); varied.push(1 / 120); varied.push(1 / 120); }   // same 30 s, different frame pattern
  assert.strictEqual(runDts(varied), runDts(fixed), 'frame pattern cannot change the simulation');
  const g = C.create(L, { bots: { cyon: 1, magma: 1 }, seed: 1 }); g.step(5, {});
  assert(g.state.t <= 0.05 + 1e-9, 'a hitch is capped at 0.05 s of sim, t=' + g.state.t);
  assert.strictEqual(g.fixedDt, 1 / 60);
});
t('seam pose validation: teleports, excess velocity, out-of-field and NaN inputs are clamped at the core', () => {
  const { g, you } = game();
  g.step(1 / 60, { you: { x: 0, y: 0, z: 20 } });   // baseline pose
  const x0 = you.x, z0 = you.z;
  g.step(1 / 60, { you: { x: 60, y: 0, z: 40, vx: 500, vz: 500 } });
  const moved = Math.hypot(you.x - x0, you.z - z0), cap = C.TUNE.boostV * g.fixedDt * 1.5;
  assert(moved <= cap + 1e-9, 'displacement clamped: moved ' + moved + ' cap ' + cap);
  assert(Math.hypot(you.vx, you.vz) <= C.TUNE.maxV + 1e-9, 'velocity clamped to cruise top speed while not boosting');
  for (let i = 0; i < 300; i++) g.step(1 / 60, { you: { x: 200, y: 0, z: 0 } });
  const q = (you.x * you.x) / (L.A * L.A) + (you.z * you.z) / (L.B * L.B);
  assert(q <= 0.97 + 1e-9, 'pose clamped inside the field ellipse, q=' + q);
  const px = you.x, pz = you.z;
  g.step(1 / 60, { you: { x: NaN, y: NaN, z: undefined, vx: NaN, vz: Infinity, psi: NaN } });
  assert(Number.isFinite(you.x) && Number.isFinite(you.z) && Number.isFinite(you.vx), 'non-finite input cannot poison state');
  assert.strictEqual(you.x, px); assert.strictEqual(you.z, pz);
});
t('seam respawn: a demoed human respawns at its own-goal slot', () => {
  const { g, you } = game();
  you.out = 0.01; you.x = 0; you.z = 0;
  const ev = g.step(1 / 60, { you: { x: 0, y: 0, z: 0 } });
  assert(ev.some((e) => e.type === 'respawn' && e.id === 'you'), 'respawn event for the human');
  assert.strictEqual(you.out, 0);
  assert(you.x > 30, 'respawned on the cyon (own-goal) side, x=' + you.x);
});
console.log(pass + ' passed, ' + fail + ' failed'); if (fail) process.exitCode = 1;
