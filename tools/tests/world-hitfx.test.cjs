const vm = require('vm'), fs = require('fs'), assert = require('assert');
function el() { const e = { style: {}, children: [], textContent: '', parentNode: null, appendChild(c) { c.parentNode = e; e.children.push(c); return c; } }; return e; }
const body = el(), doc = { body, createElement: () => el() };
const ctx = { console, setTimeout: () => 0, document: doc }; ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync('public/world-hitfx.js', 'utf8'), ctx);
const H = ctx.WorldHitFX; let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
t('number style grows with damage; kills are gold and say KILL; heavy hits are orange', () => {
  const a = H.numberStyle(5, false), b = H.numberStyle(60, false), k = H.numberStyle(20, true); assert(b.size > a.size && a.color === '#ffffff' && b.color === '#ff8a3a' && k.color === '#ffd24a' && /KILL/.test(k.text));
});
t('hurt arc: a hit from ahead is 0, from your right +90 deg, from behind 180, and it turns with you', () => {
  const ang = (dx, dz, yaw) => H.arcAngle(dx, dz, yaw) * 180 / Math.PI;
  assert(Math.abs(ang(0, 10, 0)) < 1e-6, 'ahead (+z) when facing +z'); assert(Math.abs(ang(-10, 0, 0) - 90) < 1e-6, 'west is your right when facing south'); assert(Math.abs(Math.abs(ang(0, -10, 0)) - 180) < 1e-6);
  assert(Math.abs(ang(10, 0, Math.PI / 2)) < 1e-6, 'facing east, a hit from the east is ahead');
});
t('damage numbers: pooled (max 20), rise and fade, removed when off screen or after 0.7 s, elements are reused', () => {
  const fx = H.create({ document: doc, audio: false, project: (x, y, z) => ({ x: 400 + x, y: 300, on: z >= 0 }), getYaw: () => 0 });
  for (let i = 0; i < 30; i++) fx.hit({ dmg: 10 + i, x: i, y: 0, z: 1 }); assert.strictEqual(fx._live(), 20, 'capped at 20'); fx.update(0.1); assert(fx._live() === 20);
  fx.update(0.7); assert.strictEqual(fx._live(), 0); const pooled = fx._pool(); assert(pooled >= 20); fx.hit({ dmg: 5, x: 0, y: 0, z: 1 }); assert.strictEqual(fx._pool(), pooled - 1, 'reused from the pool');
  fx.hit({ dmg: 5, x: 0, y: 0, z: -5 }); fx.update(0.05); assert.strictEqual(fx._live(), 1, 'behind the camera is dropped');
});
t('hit marker lasts 0.2 s; kill marker is bigger; hurt vignette scales with damage and decays', () => {
  const fx = H.create({ document: doc, audio: false, project: () => ({ x: 1, y: 1, on: true }), getYaw: () => 0 }); const ov = body.children[body.children.length - 1], mk = ov.children[0], vig = ov.children[1];
  fx.hit({ dmg: 8, x: 0, y: 0, z: 1, killed: false }); fx.update(0.05); const hitScale = parseFloat(/scale\(([^)]+)\)/.exec(mk.style.transform)[1]); assert(+mk.style.opacity > 0.5 && hitScale > 1 && hitScale < 1.25, 'hit marker pops then settles'); fx.update(0.2); assert.strictEqual(+mk.style.opacity, 0);
  fx.hit({ dmg: 30, x: 0, y: 0, z: 1, killed: true }); fx.update(0.02); const killScale = parseFloat(/scale\(([^)]+)\)/.exec(mk.style.transform)[1]); assert(killScale > 1.7 && fx._marker().life > 0.2, 'kill confirm pops bigger and holds longer'); fx.update(0.34); assert.strictEqual(+mk.style.opacity, 0);
  fx.hurt(40, { dx: 0, dz: -5 }); fx.update(0.05); const v1 = +vig.style.opacity; assert(v1 > 0.5); fx.update(0.5); assert.strictEqual(+vig.style.opacity, 0); fx.hurt(5); fx.update(0.01); assert(+vig.style.opacity < v1, 'small hits flash less');
});
t('combat feel: hit/block/parry/dodge/kill feedback reads are distinct and use reported damage only', () => {
  const hit = H.feedbackStyle({ dmg: 12 }), block = H.feedbackStyle({ dmg: 4, blocked: true }), parry = H.feedbackStyle({ dmg: 0, parried: true }), dodge = H.feedbackStyle({ dmg: 0, dodged: true }), kill = H.feedbackStyle({ dmg: 30, killed: true });
  assert.strictEqual(hit.text, '12'); assert.strictEqual(block.text, 'BLOCK -4'); assert.strictEqual(parry.text, 'PARRY'); assert.strictEqual(dodge.text, 'DODGE'); assert.strictEqual(kill.text, 'KILL 30');
  assert(block.markerColor !== hit.markerColor && parry.markerScale > hit.markerScale && dodge.markerScale < hit.markerScale && kill.markerScale === 1.7);
  assert(kill.markerPop > hit.markerPop && kill.markerLife > hit.markerLife && kill.numberY > hit.numberY && kill.numberDur > hit.numberDur, 'kill confirm is distinct from a normal hit');
  const fx = H.create({ document: doc, audio: false, project: () => ({ x: 10, y: 10, on: true }), getYaw: () => 0 });
  fx.text('DODGE', { x: 0, y: 0, z: 1 }); assert.strictEqual(fx._marker().outcome, 'dodge'); assert.strictEqual(fx._live(), 1);
  fx.hit({ dmg: 0, parried: true, x: 0, y: 0, z: 1 }); assert.strictEqual(fx._marker().outcome, 'parry');
});
t('attacks/movesets 2026-12-04: hit feedback fails closed on non-finite numbers; valid feedback unchanged', () => {
  assert(!/Infinity|NaN/.test(H.numberStyle(Infinity, false).text) && Number.isFinite(H.numberStyle(Infinity, false).size), 'Infinity dmg reads finite');
  assert(!/Infinity|NaN/.test(H.numberStyle(NaN, true).text), 'NaN kill text finite');
  assert.strictEqual(H.feedbackStyle({ dmg: 12 }).text, '12', 'valid dmg unchanged');
  assert(!/Infinity|NaN/.test(H.feedbackStyle({ dmg: Infinity }).text), 'Infinity feedback finite');
  assert(Number.isFinite(H.arcAngle(NaN, 1, 0)) && Number.isFinite(H.arcAngle(1, 1, Infinity)), 'bad arc inputs read ahead');
  const fx = H.create({ document: doc, audio: false, project: () => ({ x: 10, y: 10, on: true }), getYaw: () => 0 });
  fx.hit({ dmg: 12, x: 0, y: 0, z: 1 }); fx.update(NaN); fx.update(Infinity); fx.update(-1);
  fx.update(0.8); assert.strictEqual(fx._live(), 0, 'damage number still expires after bad dt');
  fx.hurt(NaN, { dx: NaN, dz: 1 }); fx.update(0.05);
  const ov2 = body.children[body.children.length - 1], vig2 = ov2.children[1], arc2 = ov2.children[2];
  assert(Number.isFinite(+vig2.style.opacity), 'NaN hurt vignette finite');
  assert(!/NaN|Infinity/.test(String(arc2.style.transform || '')), 'bad arc transform finite');
});
console.log(pass + ' passed');
