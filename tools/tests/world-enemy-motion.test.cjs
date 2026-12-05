// world-enemy-motion — creature rig/motion regression (2026-11-28 lane).
// Covers: the 19 roster enemies' motion rig in combat.js (grounding, hover,
// attack lunge, death fall) and BoneRig bone matching vs dragon-rigged.glb.
const fs = require('fs');
const path = require('path');
let ok = 0, bad = 0;
function t(n, c) { c ? ok++ : (bad++, console.log('FAIL', n)); }

// ---- combat.js under a stub window/Image -----------------------------------
global.window = {};
global.Image = class { constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; } };
require('../../public/combat.js');
const C = global.window.Combat;
const ROSTER = ['boar', 'bonehound', 'coyote', 'crab', 'cultist', 'direwolf', 'drone', 'gate_guardian', 'gull', 'lavahound', 'magmagolem', 'mugger', 'scorpion', 'shade', 'shadow_wraith', 'wolf', 'wraith', 'tower_knight', 'basement_guard'];

t('all 19 roster enemies have TYPES', ROSTER.every(k => !!C.TYPES[k]));
t('all 19 roster enemies have motion profiles', ROSTER.every(k => !!C.MOTION[k]));
t('roster covers every combat kind (19)', Object.keys(C.TYPES).length === 19 && Object.keys(C.TYPES).every(k => ROSTER.includes(k)));
t('every roster sprite file exists', ROSTER.every(k => fs.existsSync(path.join(__dirname, '../../public/assets/world/enemy-' + k + '.png'))));
t('hover kinds lift off the ground', ['gull', 'drone', 'wraith', 'shade', 'shadow_wraith'].every(k => C.MOTION[k].lift > 0));
t('ground kinds plant (lift 0)', ['boar', 'wolf', 'crab', 'magmagolem', 'gate_guardian'].every(k => C.MOTION[k].lift === 0));
t('measured sprite pads recorded', C.MOTION.crab.pad === 0.12 && C.MOTION.drone.pad === 0.19 && C.MOTION.lavahound.pad === 0.07);

// spawn one enemy of a kind on an open field
function spawn(kind) {
  const list = C.spawnFor('forest', false, () => true, 52, 52);
  const e = list[0];
  e.kind = kind; e.col = 20; e.row = 20; e.tc = 20; e.tr = 20;
  const tp = C.TYPES[kind]; e.hp = tp.hp; e.maxhp = tp.hp; e.speed = tp.speed; e.dmg = tp.dmg; e.r = tp.r;
  return e;
}
const player = { col: 20.5, row: 20 };

// attack sets the lunge
{
  const e = spawn('wolf'); e.atkCd = 0;
  const dmg = C.update([e], player, 0.016, () => true);
  t('attack lands damage and sets lunge', dmg > 0 && e.atkT > 0 && Math.abs(e.lx) > 0.9);
  const before = e.atkT;
  C.update([e], { col: 40, row: 40 }, 0.05, () => true);
  t('lunge decays', e.atkT < before);
}

// movement drives the moving flag + bob rate
{
  const e = spawn('boar'); e.tc = 30; e.tr = 20;
  C.update([e], { col: 45, row: 45 }, 0.05, () => true);
  t('moving flag set while translating', e.moving === 1);
}

// death fall: kill -> dying (not dead, no AI damage), then dead after 0.45 s
{
  const e = spawn('crab'); e.hp = 1;
  const res = C.playerAttack([e], { col: 20.5, row: 20 }, 10);
  t('kill reports dead + loot immediately', res.dead.length === 1 && res.dead[0].loot && res.dead[0].loot.xp > 0);
  t('corpse plays death fall before dead=true', e.dying > 0 && e.dead === false);
  const dmg = C.update([e], player, 0.016, () => true);
  t('dying enemy deals no damage', dmg === 0);
  for (let i = 0; i < 40 && !e.dead; i++) C.update([e], player, 0.016, () => true);
  t('dead=true after the fall', e.dead === true);
  const res2 = C.playerAttack([e], { col: 20.5, row: 20 }, 10);
  t('corpse cannot be re-hit', res2.hits.length === 0);
}

// ---- BoneRig matching vs the real GLB --------------------------------------
const D = require('../../public/world-dragons.js');
const glb = fs.readFileSync(path.join(__dirname, '../../public/assets/creatures/dragon-rigged.glb'));
const jl = glb.readUInt32LE(12);
const j = JSON.parse(glb.toString('utf8', 20, 20 + jl));
const boneNames = j.skins[0].joints.map(i => j.nodes[i].name);
function firstMatch(rx) { return boneNames.find(n => rx.test(n)) || null; }
t('jaw matches the Bone jaw bone', firstMatch(D.BONE_RX.jaw) === 'Bone');
t('wing roots match w_C_L/R', firstMatch(D.BONE_RX.wingL) === 'w_C_L' && firstMatch(D.BONE_RX.wingR) === 'w_C_R');
t('wingtips match w4_L/R (not the Hand feet)', firstMatch(D.BONE_RX.tipL) === 'w4_L' && firstMatch(D.BONE_RX.tipR) === 'w4_R');
t('head matches head', firstMatch(D.BONE_RX.head) === 'head');
t('neck chain matched (4 ACT_neck bones)', boneNames.filter(n => D.BONE_RX.neck.test(n) && /^ACT_neck_\d$/.test(n)).length === 4);
t('tail chain matched', boneNames.filter(n => D.BONE_RX.tail.test(n)).length >= 3);
t('fly/idle/walk/run clips present', ['fly', 'idle', 'walk', 'run'].every(c => j.animations.some(a => a.name.toLowerCase() === c)));

// ---- castle-ward spawn completeness (2026-11-28 pass2, gaps G2/G4) ---------
// Regression: dark-realm.js used to hand-roll gate_guardian / tower_knight /
// basement spawns without atkT/lx/ly/dying/moving. They must now come from
// Combat.makeEnemy, complete, with castle stats/flags preserved, and PASS
// aggro / attack / death through the real combat update path.
{
  const FIELDS = ['id', 'kind', 'col', 'row', 'tc', 'tr', 'hp', 'maxhp', 'speed', 'dmg', 'r', 'atkCd', 'dead', 'hitFlash', 'aggro', 'bob', 'atkT', 'lx', 'ly', 'dying', 'moving'];
  t('Combat.makeEnemy is exported', typeof C.makeEnemy === 'function');
  t('castle ward kinds are first-class TYPES', !!C.TYPES.tower_knight && !!C.TYPES.basement_guard);
  t('castle ward kinds have motion profiles', !!C.MOTION.tower_knight && !!C.MOTION.basement_guard && C.MOTION.tower_knight.lift === 0 && C.MOTION.basement_guard.lift === 0);
  t('makeEnemy complete for all 19 combat kinds', Object.keys(C.TYPES).every(k => { const e = C.makeEnemy(k, 10, 10); return FIELDS.every(f => e[f] !== undefined); }));

  // run the real dark-realm.js spawn paths under stubs
  const vm = require('vm');
  const drSrc = fs.readFileSync(path.join(__dirname, '../../public/dark-realm.js'), 'utf8');
  const enemies = [];
  const sandbox = {
    console, Date, Math, JSON,
    window: { Combat: C, enemies, GW: 52, GH: 52 },
    document: { getElementById: () => null, createElement: () => ({ classList: { add() {}, contains: () => true }, style: {} }), body: { appendChild() {} } },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  sandbox.window.window = sandbox.window;
  vm.createContext(sandbox);
  const anchor = '  // ── Public API';
  t('dark-realm test anchor present', drSrc.includes(anchor));
  const hooked = drSrc.replace(anchor, '  window.__dr = { _spawnGateGuardian, _castleKnights, _basementAmbush };\n' + anchor);
  vm.runInContext(hooked, sandbox);
  sandbox.window.__dr._spawnGateGuardian();
  sandbox.window.__dr._castleKnights();
  sandbox.window.__dr._basementAmbush();

  const gg = enemies.find(e => e.kind === 'gate_guardian');
  const tks = enemies.filter(e => e.kind === 'tower_knight');
  const bg = enemies.find(e => e.kind === 'basement_guard');
  const bw = enemies.filter(e => e.kind === 'wolf' && e.basementMob);
  t('gate guardian spawned once', !!gg && enemies.filter(e => e.kind === 'gate_guardian').length === 1);
  t('gate guardian makeEnemy-complete', !!gg && FIELDS.every(f => gg[f] !== undefined));
  t('gate guardian stats preserved (160/1.4/28/1.2, aggro 10)', gg.hp === 160 && gg.maxhp === 160 && gg.speed === 1.4 && gg.dmg === 28 && gg.r === 1.2 && gg.aggro === 10);
  t('4 tower knights spawned complete', tks.length === 4 && tks.every(e => FIELDS.every(f => e[f] !== undefined) && e.towerKnight === true));
  t('tower knight stats preserved (240/1.5/26/1.2, aggro 9)', tks.every(e => e.hp === 240 && e.speed === 1.5 && e.dmg === 26 && e.r === 1.2 && e.aggro === 9));
  t('basement guard + 2 wolves spawned complete', !!bg && bw.length === 2 && [bg, ...bw].every(e => FIELDS.every(f => e[f] !== undefined) && e.basementMob === true));
  t('basement stats preserved (guard 140/20, wolves 55/12)', bg.hp === 140 && bg.dmg === 20 && bw.every(e => e.hp === 55 && e.dmg === 12));

  // behavior PASS on the real spawned objects: aggro closes, attack lunges, death falls + loot
  function behavior(e, wantDmg, label) {
    e.col = 20; e.row = 20; e.tc = 20; e.tr = 20; e.atkCd = 0;
    const p4 = { col: 24, row: 20 };
    const d0 = Math.abs(p4.col - e.col);
    let dmg = 0;
    for (let i = 0; i < 10; i++) dmg += C.update([e], p4, 0.05, () => true);
    t(label + ' aggro: closes distance, no damage yet', Math.abs(p4.col - e.col) < d0 && dmg === 0 && e.moving === 1);
    e.col = 23.5; e.atkCd = 0;
    const hit = C.update([e], p4, 0.016, () => true);
    t(label + ' attack: exact dmg + lunge', hit === wantDmg && e.atkT > 0 && e.lx > 0.9);
    e.hp = 1; e.col = 20.5;
    const res = C.playerAttack([e], { col: 20, row: 20 }, 10);
    t(label + ' death: fall + loot, no damage while dying', res.dead.length === 1 && e.dying > 0 && e.dead === false && C.update([e], p4, 0.016, () => true) === 0);
    for (let i = 0; i < 40 && !e.dead; i++) C.update([e], p4, 0.016, () => true);
    t(label + ' death: dead=true after fall', e.dead === true);
  }
  behavior(gg, 28, 'gate_guardian');
  behavior(tks[0], 26, 'tower_knight');
  behavior(bg, 20, 'basement_guard');
}

// ---- slice-stack sprite presentation (2026-11-29) ---------------------------
{
  t('slice profile exported (10 slices)', C.SLICE_N === 10 && typeof C.sliceOffsets === 'function');
  const ground = C.sliceOffsets('wolf', 1.1, 1, 1);
  t('slice profile: 10 slices, bottom slice planted (dx 0)', ground.length === 10 && ground[0].dx === 0 && ground[0].dy === 0);
  t('slice profile: sway grows toward the head', Math.abs(ground[9].dx) > Math.abs(ground[2].dx) && ground[9].dy < 0);
  const hover = C.sliceOffsets('wraith', 1.1, 1, 1);
  t('slice profile: hover kinds sway wider than ground kinds', Math.abs(hover[9].dx) > Math.abs(ground[9].dx));
  const idle = C.sliceOffsets('wolf', 1.1, 0, 1);
  t('slice profile: idle sway is calmer than moving sway', Math.abs(idle[9].dx) < Math.abs(ground[9].dx));

  // draw() with a loaded sprite stub: slice-stack issues >= SLICE_N drawImage calls + silhouette pass
  global.Image = class { constructor() { this.complete = true; this.naturalWidth = 200; this.naturalHeight = 200; } };
  const calls = [];
  const grad = { addColorStop() {} };
  const ctxStub = {
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, beginPath() {}, arc() {}, fill() {}, stroke() {},
    fillRect() {}, strokeRect() {}, fillText() {}, moveTo() {}, lineTo() {}, ellipse() {},
    createRadialGradient: () => grad,
    drawImage: (...a) => calls.push(a),
    set fillStyle(v) {}, set strokeStyle(v) {}, set globalAlpha(v) {}, set lineWidth(v) {}, set font(v) {}, set textAlign(v) {}, set filter(v) { this._f = v; }, get filter() { return this._f || 'none'; }
  };
  const e = C.makeEnemy('boar', 20, 20); e.hp = e.maxhp - 3; e.bob = 1.1; e.moving = 1;
  C.draw(ctxStub, e, 100, 200, 0);
  t('draw: sprite renders as slice stack (>=10 slice draws + silhouette)', calls.length >= 11);
  const slices = calls.filter(a => a.length === 9);
  t('draw: slices use source sub-rects (9-arg drawImage)', slices.length >= 10);
  t('draw: bottom slice is planted at the ground anchor', Math.abs(slices[0][5] - (-11 * (C.TYPES.boar.size || 1))) < 0.01);
}

console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
