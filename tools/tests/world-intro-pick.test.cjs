// node tools/tests/world-intro-pick.test.cjs — intro character + realm pick
const assert = require('assert'), fs = require('fs'), path = require('path');
const IP = require('../../public/world-intro-pick.js');
const SP = require('../../public/world-spawn-points.js');
const PUB = path.join(__dirname, '..', '..', 'public');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

const layout = {
  spawn: [0, 2, 70],
  biomes: [
    { id: 'grid', name: 'The Grid', center: [0, 0] },
    { id: 'desert', name: 'Sand Sea', center: [900, -700] },
    { id: 'forest', name: 'Quill Forest', center: [1080, 60] },
    { id: 'arctic', name: 'Arctic Vault', center: [-900, -1200] }
  ],
  stations: [
    { id: 'central', name: 'Central Station', realm: 'grid', pos: [0, 700] },
    { id: 'desert', name: 'Desert Terminal', realm: 'desert', pos: [800, -600] },
    { id: 'arctic', name: 'Arctic Outpost Station', realm: 'arctic', pos: [-800, -1100] }
  ]
};
const env = () => ({ spawnPoints: SP, layout, spawnOpts: { heightAt: () => 5, camps: [] } });

t('roster is exactly the real 15: 7 council + 8 Forge archetypes', () => {
  assert.strictEqual(IP.CHARACTERS.length, 15);
  assert.strictEqual(IP.COUNCIL.length, 7);
  assert.strictEqual(IP.ARCHETYPES.length, 8);
  assert.deepStrictEqual(IP.COUNCIL.map(c => c.id), ['shaddai', 'zerox', 'oracle', 'nexus', 'turtle', 'quill', 'pikadon']);
  assert.deepStrictEqual(IP.ARCHETYPES.map(c => c.id), ['vanguard', 'ghost', 'artisan', 'oracle-forge', 'street-deity', 'gaia-link', 'psionic', 'harvester']);
});

t('VILLAIN, Leadr and small bodies are never selectable', () => {
  const ids = IP.CHARACTERS.map(c => c.id).join(' ');
  assert.ok(!/villain|leadr|lantern|chibi|mini/i.test(ids), ids);
  const s = IP.createState(); IP.start(s);
  assert.strictEqual(IP.pickCharacter(s, 'villain').ok, false);
  assert.strictEqual(IP.pickCharacter(s, 'leadr').ok, false);
});

t('every intro image is OUR OWN render under /assets/intro-art/ and exists', () => {
  for (const c of IP.CHARACTERS) {
    for (const key of ['portrait', 'hero']) {
      assert.ok(c[key].startsWith('/assets/intro-art/'), c.id + ' ' + key + ' must be an own render: ' + c[key]);
      const p = path.join(PUB, c[key].replace(/^\//, '').split('?')[0]);
      assert.ok(fs.existsSync(p) && fs.statSync(p).size > 10000, c.id + ' ' + key + ' missing/small: ' + c[key]);
    }
    const g = path.join(PUB, c.glb.replace(/^\//, '').split('?')[0]);
    assert.ok(fs.existsSync(g), c.id + ' glb missing: ' + c.glb);
    assert.ok(c.role && c.role.length > 3, c.id + ' has a plain-words role');
  }
  for (const r of IP.REALMS) {
    assert.ok(r.art && r.art.startsWith('/assets/intro-art/realm-'), r.id + ' art must be an own render: ' + r.art);
    const p = path.join(PUB, r.art.replace(/^\//, ''));
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 10000, r.id + ' realm art missing/small: ' + r.art);
  }
  const src = fs.readFileSync(path.join(PUB, 'world-intro-pick.js'), 'utf8');
  assert.ok(!/-action\.png|-art\.jpg|artKey|user\/files/.test(src), 'no shipped/reference art paths remain');
});

t('all 15 heroes are big cinematic own renders with the name in the image', () => {
  const man = JSON.parse(fs.readFileSync(path.join(PUB, 'assets', 'intro-art', 'manifest.json'), 'utf8'));
  assert.strictEqual(man.heroes.length, 15, 'manifest covers 15 heroes');
  for (const c of IP.CHARACTERS) {
    const h = man.heroes.find(x => x.id === c.id);
    assert.ok(h, c.id + ' hero in manifest');
    assert.strictEqual(h.name, c.name, c.id + ' hero carries its name');
    assert.strictEqual(h.nameInImage, true, c.id + ' name baked into image');
    assert.strictEqual('/assets/intro-art/' + h.file, c.hero, c.id + ' hero path matches manifest');
    assert.ok(fs.statSync(path.join(PUB, 'assets', 'intro-art', h.file)).size > 40000, c.id + ' hero is a full render');
  }
});

t('flow runs title -> character -> realm and back', () => {
  const s = IP.createState();
  assert.strictEqual(s.screen, 'title');
  IP.start(s); assert.strictEqual(s.screen, 'character');
  assert.strictEqual(IP.pickCharacter(s, 'zerox').ok, true);
  assert.strictEqual(s.screen, 'realm');
  IP.back(s); assert.strictEqual(s.screen, 'character');
  IP.back(s); assert.strictEqual(s.screen, 'title');
});

t('enter is blocked until both picks exist', () => {
  const s = IP.createState(); IP.start(s);
  assert.strictEqual(IP.enter(s, env()).error, 'pick-a-character-first');
  IP.pickCharacter(s, 'turtle');
  assert.strictEqual(IP.enter(s, env()).error, 'pick-a-realm-first');
  assert.strictEqual(IP.pickRealm(s, 'nowhere').ok, false);
});

t('realm pick routes through the safe-spawn resolver and lands the player', () => {
  const s = IP.createState(); IP.start(s);
  IP.pickCharacter(s, 'pikadon'); IP.pickRealm(s, 'desert');
  const player = { x: 0, y: 0, z: 0 };
  const out = IP.enter(s, Object.assign(env(), { player }));
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.spawn.ok, true, 'spawn passed the safety checks');
  assert.strictEqual(player.x, out.spawn.x); assert.strictEqual(player.z, out.spawn.z);
  assert.strictEqual(player.y, 5.1, 'grounded by the resolver');
  assert.strictEqual(s.screen, 'done');
});

t('a realm without a transit station still resolves a safe spawn', () => {
  const s = IP.createState(); IP.start(s);
  IP.pickCharacter(s, 'quill'); IP.pickRealm(s, 'forest');
  const out = IP.enter(s, env());
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.spawn.realm, 'forest');
  assert.strictEqual(out.spawn.ok, true);
});

t('the choice persists and reloads into a fresh state', () => {
  const store = {};
  const storage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
  const s = IP.createState(); IP.start(s);
  IP.pickCharacter(s, 'gaia-link'); IP.pickRealm(s, 'arctic');
  const out = IP.enter(s, Object.assign(env(), { storage, now: '2026-11-30T18:40:00-05:00' }));
  assert.strictEqual(out.ok, true);
  const saved = IP.loadSaved(storage);
  assert.strictEqual(saved.characterId, 'gaia-link');
  assert.strictEqual(saved.realmId, 'arctic');
  const s2 = IP.createState(saved);
  assert.strictEqual(s2.characterId, 'gaia-link');
  assert.strictEqual(s2.realmId, 'arctic');
});

t('realms mirror the layout realm ids', () => {
  assert.deepStrictEqual(IP.REALMS.map(r => r.id),
    ['grid', 'desert', 'arctic', 'void', 'volcano', 'forest', 'meadow', 'ocean', 'suburb', 'darkforest']);
});

console.log(pass + ' passed');
