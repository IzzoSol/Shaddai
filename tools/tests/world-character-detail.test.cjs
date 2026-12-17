// node tools/tests/world-character-detail.test.cjs — character detail polish
const assert = require('assert'), fs = require('fs'), path = require('path');
const CD = require('../../public/world-character-detail.js');
const PUB = path.join(__dirname, '..', '..', 'public');
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + (e && e.stack || e)); process.exitCode = 1; } };

function gltf(file) {
  const b = fs.readFileSync(file);
  assert.strictEqual(b.toString('utf8', 0, 4), 'glTF', file + ' is a GLB');
  const len = b.readUInt32LE(12);
  return JSON.parse(b.toString('utf8', 20, 20 + len));
}

t('catalog is exactly the real 15: 7 council + 8 Forge archetypes', () => {
  assert.strictEqual(CD.CHARACTERS.length, 15);
  assert.strictEqual(CD.COUNCIL.length, 7);
  assert.strictEqual(CD.ARCHETYPES.length, 8);
  assert.deepStrictEqual(CD.COUNCIL.map(c => c.id), ['shaddai', 'zerox', 'oracle', 'nexus', 'turtle', 'quill', 'pikadon']);
  assert.deepStrictEqual(CD.ARCHETYPES.map(c => c.id), ['vanguard', 'ghost', 'artisan', 'oracle-forge', 'street-deity', 'gaia-link', 'psionic', 'harvester']);
  const ids = CD.CHARACTERS.map(c => c.id).join(' ');
  assert.ok(!/villain|leadr|lantern|chibi|mini/i.test(ids), ids);
});

t('URL mapping covers the 15 served GLBs and rejects non-characters', () => {
  for (const c of CD.CHARACTERS) {
    assert.strictEqual(CD.characterForUrl(c.glb), c.id, c.id);
    assert.strictEqual(CD.characterForUrl(c.glb + '?v=16'), c.id, c.id + ' with query');
    assert.ok(fs.existsSync(path.join(PUB, c.glb.replace(/^\//, ''))), c.id + ' glb exists');
  }
  assert.strictEqual(CD.characterForUrl('/assets/agents/VILLAIN.glb'), null);
  assert.strictEqual(CD.characterForUrl('/assets/agents/PIKADON_old_model.glb'), null);
  assert.strictEqual(CD.characterForUrl('/assets/models/chars/leadr.glb'), null);
  assert.strictEqual(CD.characterForUrl('/assets/forge-models/ghost-walk.glb'), null);
  assert.strictEqual(CD.characterForUrl('/assets/kits/shaddai_edge_skycity_v01.glb'), null);
});

t('every character GLB keeps the 24-joint / 23-clip contract', () => {
  for (const c of CD.CHARACTERS) {
    const g = gltf(path.join(PUB, c.glb.replace(/^\//, '')));
    assert.strictEqual((g.skins || []).length, 1, c.id + ' one skin');
    const joints = g.skins[0].joints.map(i => g.nodes[i].name);
    assert.deepStrictEqual(joints, CD.BONES, c.id + ' joint names/order');
    assert.strictEqual((g.animations || []).length, 23, c.id + ' 23 clips');
    assert.deepStrictEqual(g.animations.map(a => a.name), CD.CLIPS, c.id + ' clip names/order');
  }
});

t('detail plan hangs every trim piece on a contract bone', () => {
  for (const c of CD.CHARACTERS) {
    const plan = CD.detailPlan(c.id);
    assert.ok(plan.length >= 20, c.id + ' plan has deep detail: ' + plan.length);
    const seen = new Set();
    for (const piece of plan) {
      assert.ok(CD.BONES.includes(piece.bone), c.id + ' ' + piece.piece + ' bone ' + piece.bone);
      assert.ok(!seen.has(piece.piece), c.id + ' duplicate piece ' + piece.piece);
      seen.add(piece.piece);
      if (piece.from) assert.ok(CD.BONES.includes(piece.from) && CD.BONES.includes(piece.to), c.id + ' ' + piece.piece + ' segment');
    }
    assert.ok(seen.has('chest-core') && seen.has('collar-seam') && seen.has('spine-seam'), c.id + ' core/collar/spine present');
  }
});

t('profiles are sleek material values, not flat or blown out', () => {
  for (const c of CD.CHARACTERS) {
    assert.ok(/^#[0-9a-f]{6}$/i.test(c.accent) && /^#[0-9a-f]{6}$/i.test(c.secondary), c.id + ' colors');
    assert.ok(c.metal >= 0.05 && c.metal <= 0.25, c.id + ' metalness sleek: ' + c.metal);
    assert.ok(c.roughness >= 0.4 && c.roughness <= 0.58, c.id + ' roughness sleek: ' + c.roughness);
    assert.ok(c.trim >= 0.85 && c.trim <= 1.1, c.id + ' trim scale: ' + c.trim);
  }
});

t('body polish removes albedo self-emission instead of tinting it', () => {
  const src = fs.readFileSync(path.join(PUB, 'world-character-detail.js'), 'utf8');
  assert.ok(src.includes('c.emissiveMap === c.map'), 'self-emission guard present');
  assert.ok(src.includes('c.emissiveMap = null'), 'self-emission map cleared');
  assert.ok(!src.includes('c.emissiveMap = c.map'), 'albedo is never assigned as emissive');
  assert.ok(src.includes('selfEmissionRemoved'), 'removal is counted in stats');
});

t('PIKADON shin trim is armored/fitted, not generic neon rings', () => {
  const plan = CD.detailPlan('pikadon');
  const shin = plan.filter(p => p.piece.includes('shin'));
  assert.strictEqual(shin.length, 6, 'two shins x band/band/seam');
  for (const p of shin) assert.strictEqual(p.fit, 'armored', p.piece + ' armored fit');
  for (const p of shin.filter(p => p.kind === 'band')) assert.strictEqual(p.material, 'trim', p.piece + ' uses dark armor trim');
  const pik = CD.profileFor('pikadon');
  assert.strictEqual(pik.seamColor, '#ffd166', 'gold seam on red armor');
  assert.ok(pik.seamIntensity <= 0.6, 'seam glow restrained: ' + pik.seamIntensity);
});

t('host wiring loads the module and installs it on the GLB loader', () => {
  const html = fs.readFileSync(path.join(PUB, 'SHADDAI-WORLD-3D.html'), 'utf8');
  const main = fs.readFileSync(path.join(PUB, 'world-main.js'), 'utf8');
  assert.ok(html.includes('/world-character-detail.js'), 'script tag present');
  assert.ok(html.indexOf('/world-character-detail.js') < html.indexOf('/world-main.js'), 'module loads before world-main');
  assert.ok(main.includes('WorldCharacterDetail.install(THREE, GLTFLoader)'), 'loader install present');
  assert.ok((main.match(/shdCharacterDetail/g) || []).length >= 3, 'host material paths exempt trim');
});

console.log(pass + ' passed');
