// node tools/tests/world-agent-hover-exhibition.test.cjs — K40 agent-vs-agent hover exhibition (public/world-agent-hover-exhibition.js)
const assert = require('assert'), path = require('path');
const C = require(path.join(__dirname, '../../public/world-hoverleague-core.js'));
const X = require(path.join(__dirname, '../../public/world-agent-hover-exhibition.js'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
function run(seed, secs) {
  const g = X.createMatch(C, { seed }); g.step(0, {}); X.applyScenario(g);
  const ev = [], intents = new Set(); let duel = null;
  for (let i = 0; i < secs * 60; i++) {
    const tsec = i / 60;
    ev.push(...g.step(1 / 60, {}, []).map((e) => ({ t: +tsec.toFixed(2), ...e })));
    g.state.players.forEach((p) => p.intent && intents.add(p.intent.kind));
    const st = g.state, h = st.ball.holder ? st.players.find((p) => p.id === st.ball.holder) : null;
    if (h && !duel) { const nx = st.players.find((p) => p.id === 'nexus'); const d = Math.hypot(nx.x - h.x, nx.z - h.z); if (h.team === 'cyon' && d < 9) duel = { t: +tsec.toFixed(2), d: +d.toFixed(1), holder: h.id }; }
    if (ev.some((e) => e.type === 'goal') && tsec > ev.find((e) => e.type === 'goal').t + 0.4) break;
  }
  return { g, ev, intents, duel };
}

t('roster: four named council riders with league roles', () => {
  assert.deepStrictEqual(X.ROSTER.map((r) => [r.id, r.team, r.role]), [['zerox', 'cyon', 'chaser'], ['turtle', 'cyon', 'chaser'], ['oracle', 'magma', 'seeker'], ['nexus', 'magma', 'keeper']]);
  const g = X.createMatch(C, { seed: 115 });
  assert.deepStrictEqual(g.state.players.map((p) => p.id), ['zerox', 'turtle', 'oracle', 'nexus']);
});
t('layout: K40 field keeps standard goal mouths and no hoops', () => {
  assert.strictEqual(X.LAYOUT.goals.length, 2);
  X.LAYOUT.goals.forEach((g) => { assert.strictEqual(g.w, 16); assert.strictEqual(g.h, 7); assert.strictEqual(g.r, undefined); });
  assert(X.LAYOUT.A <= 48 && X.LAYOUT.B <= 40, 'fits the K40 bowl');
});
t('events map to hover actions and combat presentation only', () => {
  assert.deepStrictEqual(X.actionForEvent({ type: 'grab' }), { hoverAction: 'carry-on', combat: null });
  assert.strictEqual(X.actionForEvent({ type: 'shot' }).combat, 'strike');
  assert.strictEqual(X.actionForEvent({ type: 'save' }).combat, 'block');
  assert.strictEqual(X.actionForEvent({ type: 'hit', blocked: true }).combat, 'block');
  assert.strictEqual(X.actionForEvent({ type: 'goal' }), null);
});
t('camera: phone framing follows ball, duel pair, and goal mouth', () => {
  const { g } = run(115, 4);
  const face = X.cameraFor(g.state, 'faceoff'), chase = X.cameraFor(g.state, 'chase'), goal = X.cameraFor(g.state, 'goal');
  assert(face.pos.length === 3 && chase.look.length === 3);
  assert(face.pos[2] < 32, 'faceoff is a closer establishing frame than r2');
  assert(Math.abs(goal.look[0]) >= 20, 'goal framing stays on the scoring half');
});
t('camera r3: duel side separates keeper from ball; goal view frames scorer with held ball', () => {
  const g = X.createMatch(C, { seed: 115 }); g.step(0, {}); X.applyScenario(g);
  const st = g.state;
  const zx = st.players.find((p) => p.id === 'zerox'), nx = st.players.find((p) => p.id === 'nexus');
  zx.x = -21.57; zx.z = 0.49; nx.x = -36.22; nx.z = -0.8; nx.y = 1.65;
  st.ball.x = -33.73; st.ball.y = 3.11; st.ball.z = 0.13; st.ball.holder = 'nexus'; st.ball.last = 'nexus';
  const duel = X.cameraFor(st, 'duel');
  const ang = (p) => Math.atan2(p.z - duel.pos[2], p.x - duel.pos[0]);
  assert(Math.abs(ang(nx) - ang(st.ball)) > 0.08, 'keeper and ball separate from the duel camera');
  assert(duel.pos[2] < 0, 'duel camera takes the separating side');
  const view = { goalHold: { x: -38, y: 3.29, z: 0.02, scorer: 'zerox', scorerPos: { x: -22.87, y: 0, z: 0.92 } } };
  const goal = X.cameraFor(st, 'goal', view);
  assert(goal.look[0] < -28 && goal.look[0] > -33, 'goal look sits between scorer and held ball');
  assert(goal.pos[2] > 14, 'goal camera keeps scorer, ball, and mouth in one phone frame');
});
t('sequence: core decisions produce grab, keeper duel, and a CYON goal', () => {
  const { g, ev, intents, duel } = run(115, 16);
  const grab = ev.find((e) => e.type === 'grab'), goal = ev.find((e) => e.type === 'goal');
  assert(grab && grab.id === 'zerox', 'ZEROX grabs first');
  assert(duel && duel.holder === 'zerox', 'keeper duel forms');
  assert(ev.some((e) => e.type === 'save' && e.id === 'nexus'), 'NEXUS keeper save');
  assert(goal && goal.team === 'cyon' && goal.t >= 9 && goal.t <= 15, 'CYON goal inside the 9-15s sequence window');
  assert.strictEqual(g.state.score.cyon, 1);
  ['loose-ball', 'carry', 'keeper-stepout', 'keeper-read', 'lane'].forEach((k) => assert(intents.has(k), 'intent ' + k));
});
console.log(pass + ' passed, ' + fail + ' failed'); if (fail) process.exitCode = 1;
