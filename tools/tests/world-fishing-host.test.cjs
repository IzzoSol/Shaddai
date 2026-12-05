// node tools/tests/world-fishing-host.test.cjs — Reef fishing host: anchor mirror, cast/reel/catch notes Reef Catch, far water refused
const vm = require('vm'), fs = require('fs'), assert = require('assert');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function memStore() { const s = {}; return { getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; }
function invStub() { const items = {}, perks = {}; return { get: k => items[k] || 0, add: (k, n) => { items[k] = (items[k] || 0) + (n || 1); }, take: (k, n) => { n = n || 1; if ((items[k] || 0) < n) return false; items[k] -= n; if (!items[k]) delete items[k]; return true; }, all: () => Object.assign({}, items), perk: k => perks[k], setPerk: (k, v) => { perks[k] = v; } }; }
const seeded = s => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const LAYOUT = { landmarks: [{ id: 'bazaar', pos: [-100, 100] }], biomes: [{ id: 'ocean', center: [1000, 1000], dock: [900, 900] }, { id: 'void', center: [0, -5000] }] };
function hostCtx() {
  const ctx = { console, Date, setInterval: () => 0, clearInterval: () => {}, localStorage: memStore(), ShdSparks: { spend: () => true, add: () => { } }, ShdInv: invStub(), __playerHP: 50, WORLD_LAYOUT: LAYOUT };
  ctx.window = ctx; vm.createContext(ctx);
  ['world-gadgets.js', 'world-quests.js', 'world-fishing.js', 'world-fishing-host.js'].forEach(f => vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx));
  return { ctx, G: ctx.WorldGadgets, Q: ctx.WorldQuests, H: ctx.WorldFishingHost };
}
t('reef anchor mirrors the mission visit anchor (ocean dock)', () => {
  const { H } = hostCtx();
  const a = H.reefAnchor(LAYOUT); assert.strictEqual(a.pos[0], 900); assert.strictEqual(a.pos[1], 900); assert.strictEqual(a.r, 600);
});
t('cast is refused away from Reef water and a no-bite cast stays idle', () => {
  const { H } = hostCtx();
  const far = H.create({ getPlayer: () => ({ pos: { x: 0, z: 0 } }), getHour: () => 12, rng: seeded(1), autoTick: false });
  assert(!far.cast().ok && far.state().phase === 'idle');
  const shy = H.create({ getPlayer: () => ({ pos: { x: 900, z: 900 } }), getHour: () => 12, rng: () => 0.999, autoTick: false });
  const r = shy.cast(); assert(!r.ok && r.msg === 'No bite' && shy.state().phase === 'idle');
});
t('a landed Reef catch notes the mission, grants raw-fish, and the claim pays out', () => {
  const { ctx, G, Q, H } = hostCtx();
  Q.acceptMission('reef-catch'); Q.tickMissions({ x: 900, z: 900 });
  const host = H.create({ getPlayer: () => ({ pos: { x: 900, z: 900 } }), getHour: () => 12, rng: seeded(42), autoTick: false });
  let hooked = false;
  for (let i = 0; i < 40 && !hooked; i++) hooked = host.cast().ok && host.state().phase === 'fighting';
  assert(hooked, 'a cast hooks a fish');
  assert.strictEqual(host.state().fightPhase, 'bite', 'host exposes the bite beat');
  const cue = host.state().cue;
  assert(cue && ['Gentle', 'Steady', 'Strong', 'Fierce'].includes(cue.fight) && cue.rarity && !('name' in cue), 'bite cue reads fight + rarity, name hidden until landed: ' + JSON.stringify(cue));
  assert.strictEqual(host.state().rodName, 'Hand Line', 'panel rod name comes from the rod table');
  let s = host.state();
  for (let i = 0; i < 60 * 90 && s.phase === 'fighting'; i++) { host.setReel(s.tension < 0.5 ? true : (s.tension > 0.66 ? false : true)); s = host.tick(1 / 60); }
  assert.strictEqual(s.lastOutcome, 'caught', 'smart reeling lands it: ' + s.lastOutcome);
  assert(s.lastCatch && s.lastCatch.species && s.lastCatch.kg > 0 && s.lastCatch.rarity && s.lastCatch.fight, JSON.stringify(s.lastCatch));
  assert(ctx.ShdInv.get('raw-fish') >= 1, 'raw-fish lure granted');
  assert(Q.missions().find(m => m.id === 'reef-catch').done, 'fish objective noted by the host');
  assert(Q.claimMission('reef-catch').ok && G.count('dressing-spray') === 1, 'claim pays dressing spray');
  const card = s.catchCard;
  assert(card && card.name === s.lastCatch.name && card.text.includes('kg') && card.text.includes('cm'), 'catch card reveals the landed fish read: ' + JSON.stringify(card));
  assert(card.itemsText.includes('raw-fish +') && card.itemsText.includes('(bag x'), 'catch card item read carries the real bag count: ' + card.itemsText);
  assert(card.species === s.lastCatch.species && card.look && card.look.species === card.species && Number.isInteger(card.look.body), 'catch card carries the actual fish look: ' + JSON.stringify(card.look));
  const hostSrc = fs.readFileSync('public/world-fishing-host.js', 'utf8');
  assert(hostSrc.includes('fishSvg(card.look)'), 'catch read renders the fish silhouette');
  assert(hostSrc.includes('look.mark') && hostSrc.includes('mk.stripes') && hostSrc.includes('mk.spots'), 'catch read mirrors the 3D mark descriptor');
  for (let i = 0; i < 30; i++) host.tick(0.25);
  assert.strictEqual(host.state().catchCard, null, 'catch card clears after its presentation window');
});
t('world-main consumes onRodPose with an FP rod viewmodel', () => {
  const src = require('fs').readFileSync('public/world-main.js', 'utf8');
  assert(src.includes('onRodPose: function(p){ _rodPose = p; }'), 'bootFishing passes the pose consumer');
  assert(src.includes('_updateFpRod(dt)') && src.includes('__rodDebug'), 'FP rod renderer is wired into the frame loop');
});
console.log(pass + ' passed');
