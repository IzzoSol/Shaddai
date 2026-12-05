// node tools/tests/world-character-unlock.test.cjs — character unlock order:
// archetypes start, council agents locked behind progression and/or code,
// trial play persists zero progress.
const assert = require('assert');
const U = require('../../public/world-character-unlock.js');
const IP = require('../../public/world-intro-pick.js');
const SP = require('../../public/world-spawn-points.js');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

const mem = () => { const s = {}; return { store: s, getItem: k => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); } }; };
const layout = {
  spawn: [0, 2, 70],
  biomes: [{ id: 'grid', name: 'The Grid', center: [0, 0] }, { id: 'desert', name: 'Sand Sea', center: [900, -700] }],
  stations: [{ id: 'central', name: 'Central Station', realm: 'grid', pos: [0, 700] }, { id: 'desert', name: 'Desert Terminal', realm: 'desert', pos: [800, -600] }]
};
const env = storage => ({ spawnPoints: SP, layout, spawnOpts: { heightAt: () => 5, camps: [] }, storage });

t('side characters are the starting picks; all 7 main agents start locked', () => {
  const store = U.create(mem());
  assert.strictEqual(U.STARTERS.length, 8);
  U.STARTERS.forEach(id => assert.strictEqual(store.isUnlocked(id), true, id));
  assert.deepStrictEqual(U.LOCKED_IDS.slice().sort(), ['nexus', 'oracle', 'pikadon', 'quill', 'shaddai', 'turtle', 'zerox']);
  U.LOCKED_IDS.forEach(id => assert.strictEqual(store.isUnlocked(id), false, id));
});

t('locked selection is blocked with the plain unlock path', () => {
  const store = U.create(mem());
  const s = IP.createState(null, store); IP.start(s);
  const out = IP.pickCharacter(s, 'zerox');
  assert.strictEqual(out.ok, false); assert.strictEqual(out.error, 'locked');
  assert.ok(/Unlock: reach 300 total exp and finish 5 missions/.test(out.unlockText), out.unlockText);
  assert.strictEqual(out.trialAvailable, true);
  assert.strictEqual(s.screen, 'character', 'stays on the roster');
  assert.strictEqual(IP.pickCharacter(s, 'vanguard').ok, true, 'starter pick works');
});

t('progression unlocks at the threshold and persists', () => {
  const storage = mem();
  const store = U.create(storage);
  assert.deepStrictEqual(store.evaluate({ totalExp: 29, missions: 1 }), [], 'below exp threshold stays locked');
  assert.deepStrictEqual(store.evaluate({ totalExp: 30, missions: 0 }), [], 'below mission threshold stays locked');
  assert.deepStrictEqual(store.evaluate({ totalExp: 30, missions: 1 }, '2026-11-30T18:40:00-05:00'), ['turtle']);
  assert.strictEqual(store.isUnlocked('turtle'), true);
  const reloaded = U.create(storage);
  assert.strictEqual(reloaded.isUnlocked('turtle'), true, 'unlock survives reload');
  assert.strictEqual(reloaded.state().unlocked.turtle.via, 'progression');
});

t('progressFrom reads the real exp families and claimed missions', () => {
  const p = U.progressFrom({
    moveUpgrades: { exp: k => ({ combat: 10, swim: 20, fishing: 5, forging: 5, cooking: 0 })[k] },
    quests: { missions: () => [{ claimed: true }, { claimed: false }, { claimed: true }] }
  });
  assert.strictEqual(p.totalExp, 40); assert.strictEqual(p.missions, 2);
});

t('trial play persists zero progress: no saved choice, no writes, no unlock progress', () => {
  const storage = mem();
  const store = U.create(storage);
  const s = IP.createState(null, store); IP.start(s);
  assert.strictEqual(IP.trialPick(s, 'zerox').ok, true);
  assert.strictEqual(s.trial, true);
  let writes = 0;
  assert.deepStrictEqual(store.recordProgress(() => { writes++; }), { ok: false, error: 'trial-no-save' });
  assert.strictEqual(writes, 0, 'progress write refused in trial');
  assert.deepStrictEqual(store.evaluate({ totalExp: 9999, missions: 99 }), [], 'trial earns no unlock progress');
  IP.pickRealm(s, 'desert');
  const out = IP.enter(s, env(storage));
  assert.strictEqual(out.ok, true); assert.strictEqual(out.trial, true);
  assert.strictEqual(storage.getItem(IP.STORAGE_KEY), null, 'trial choice never saved');
  assert.strictEqual(storage.getItem(U.STORAGE_KEY), null, 'no unlock state written by trial');
  assert.strictEqual(store.isUnlocked('zerox'), false);
  store.endTrial();
  assert.strictEqual(store.recordProgress(() => { writes++; }).ok, true, 'writes resume after trial');
  assert.strictEqual(writes, 1);
});

t('backing out of a trial ends it, so a starter entry saves normally', () => {
  const storage = mem();
  const store = U.create(storage);
  const s = IP.createState(null, store); IP.start(s);
  assert.strictEqual(IP.trialPick(s, 'zerox').ok, true);
  assert.strictEqual(store.inTrial(), true);
  IP.back(s);
  assert.strictEqual(s.screen, 'character');
  assert.strictEqual(s.trial, false);
  assert.strictEqual(store.inTrial(), false, 'trial ended on back-out');
  assert.strictEqual(IP.pickCharacter(s, 'vanguard').ok, true);
  IP.pickRealm(s, 'grid');
  const out = IP.enter(s, env(storage));
  assert.strictEqual(out.ok, true); assert.strictEqual(out.trial, false);
  assert.ok(storage.getItem(IP.STORAGE_KEY), 'starter entry persists after abandoned trial');
  let writes = 0;
  assert.strictEqual(store.recordProgress(() => { writes++; }).ok, true);
  assert.strictEqual(writes, 1, 'progress writes resume for starter');
});

t('code unlock: wrong code fails closed, right code unlocks and persists', () => {
  const storage = mem();
  const noCodes = U.create(mem());
  assert.deepStrictEqual(noCodes.tryCode('zerox', 'anything'), { ok: false, error: 'wrong-code' }, 'no codes configured fails closed');
  const store = U.create(storage, { unlockPath: 'both', codes: { zerox: 'TEST-CODE' } });
  assert.strictEqual(store.tryCode('zerox', 'nope').ok, false);
  assert.strictEqual(store.isUnlocked('zerox'), false);
  assert.strictEqual(store.tryCode('zerox', 'TEST-CODE').ok, true);
  assert.strictEqual(U.create(storage).isUnlocked('zerox'), true, 'code unlock persists');
});

t('modes are Israel\'s call: progression-only blocks codes, code-only blocks progression, trial toggles', () => {
  const prog = U.create(mem(), { unlockPath: 'progression', codes: { turtle: 'X' } });
  assert.deepStrictEqual(prog.tryCode('turtle', 'X'), { ok: false, error: 'codes-not-enabled' });
  const code = U.create(mem(), { unlockPath: 'code', codes: {} });
  assert.deepStrictEqual(code.evaluate({ totalExp: 9999, missions: 99 }), []);
  assert.ok(/enter an unlock code/.test(code.unlockText('turtle')), code.unlockText('turtle'));
  const noTrial = U.create(mem(), { trialEnabled: false });
  assert.deepStrictEqual(noTrial.beginTrial('zerox'), { ok: false, error: 'trial-disabled' });
});

t('an unlocked agent picks and enters normally; a locked one cannot enter', () => {
  const storage = mem();
  const store = U.create(storage);
  store.evaluate({ totalExp: 30, missions: 1 });
  const s = IP.createState(null, store); IP.start(s);
  assert.strictEqual(IP.pickCharacter(s, 'turtle').ok, true);
  IP.pickRealm(s, 'grid');
  assert.strictEqual(IP.enter(s, env(storage)).ok, true);
  assert.ok(storage.getItem(IP.STORAGE_KEY), 'real entry persists');
  const s2 = IP.createState(null, store); IP.start(s2);
  s2.characterId = 'shaddai'; s2.realmId = 'grid';
  assert.strictEqual(IP.enter(s2, env(storage)).error, 'locked', 'forced locked pick still blocked at entry');
});

console.log(pass + ' passed');
