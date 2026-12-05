// node tools/tests/world-realm-homes.test.cjs — realm home kits incl. the new FORGE HOME: types, instanced draw calls, interior recipe + style registered
const assert = require('assert'), path = require('path'); global.window = global;
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs')); global.THREE = T;
require('../../public/world-realm-homes.js'); const mkpure = () => ({ STYLE_DEF: {}, FALLBACK: {}, RECIPES: {} }); let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
global.buildWorldInteriorsV3 = { pure: mkpure() };
const scene = new T.Scene(), rh = global.buildWorldRealmHomes({ THREE: T, scene, heightAt: () => 0 });
t('six home types including forge-home, each with a label, a size and an interior style', () => { const k = Object.keys(rh.types); ['earth-burrow', 'cave-home', 'leaf-tree-home', 'pod-home', 'arctic-dome', 'forge-home'].forEach(x => assert(k.includes(x), x)); const f = rh.types['forge-home']; assert(f.label && f.size.length === 3 && f.style === 'forge'); });
t('forge-home builds as a few instanced meshes (obsidian, lava glow, glass, stone) — constant draw calls however many homes exist', () => { const f = rh.types['forge-home']; assert(f.meshes.length >= 3 && f.meshes.length <= 6, 'materials: ' + f.meshes.length); assert(f.meshes.every(m => m.isInstancedMesh)); const names = f.meshes.map(m => m.name).join(','); assert(/obsidian/.test(names) && /lava/.test(names)); });
t('placing a village of forge homes grounds them and fills instance buffers near the player (update), not far away', () => { const homes = rh.village('forge-home', 0, 0, 5, { radius: 20, seed: 3 }); assert.strictEqual(homes.length, 5); assert(homes.every(h => h.type === 'forge-home')); rh.update(0, 0); const near = rh.types['forge-home'].meshes.reduce((n, m) => n + m.count, 0); assert(near > 0, 'visible near'); rh.update(1e6, 1e6); assert.strictEqual(rh.types['forge-home'].meshes.reduce((n, m) => n + m.count, 0), 0, 'culled far away'); });
t('the forge interior style and recipe are registered with the interiors module: dark obsidian walls, lava-orange seam light, enterable with bed/stash/craft', () => { const P = global.buildWorldInteriorsV3.pure; assert(P.STYLE_DEF.forge && P.STYLE_DEF.forge.seam === 0xff7a24 && P.STYLE_DEF.forge.wall < 0x303030); assert(P.RECIPES['forge-home'] && P.RECIPES['forge-home'].style === 'forge' && /craft/.test(P.RECIPES['forge-home'].label) && typeof P.RECIPES['forge-home'].build === 'function'); });
t('home rest points register at the door-side spawn, not the home centre', () => { const seen = []; global.WorldSurvival = { registerRestPoint: r => seen.push(r) }; const h = rh.place('pod-home', 1000, 1000, { yaw: 0 }); assert.strictEqual(seen.length, 1); const r = seen[0]; assert.strictEqual(r.id, h.id); assert.ok(Math.hypot(r.x - h.x, r.z - h.z) > (h.T.size[1] / 2) * (7 / 1.8), 'outside the home footprint'); assert.deepStrictEqual([r.spawn.x, r.spawn.z], [r.x, r.z]); assert.deepStrictEqual([r.spawn.face.x, r.spawn.face.z], [h.x, h.z]); assert.ok(r.r > 10, 'radius is in world units'); delete global.WorldSurvival; });
t('E6/E7 exterior r2: pod/leaf/cave/arctic doors + aprons merged inside existing draw families (no new materials, colliders untouched)', () => {
  const fams = k => rh.types[k].meshes.map(m => m.name).sort();
  assert.deepStrictEqual(fams('pod-home'), ['rh-pod-home-glass', 'rh-pod-home-gold', 'rh-pod-home-silver', 'rh-pod-home-wood', 'rh-pod-home-woodDk'].sort());
  assert.deepStrictEqual(fams('cave-home'), ['rh-cave-home-glass', 'rh-cave-home-grass', 'rh-cave-home-grassDk', 'rh-cave-home-rock', 'rh-cave-home-stone', 'rh-cave-home-water', 'rh-cave-home-woodDk'].sort());
  assert.deepStrictEqual(fams('leaf-tree-home'), ['rh-leaf-tree-home-blue', 'rh-leaf-tree-home-dark', 'rh-leaf-tree-home-glass', 'rh-leaf-tree-home-gold', 'rh-leaf-tree-home-leaf', 'rh-leaf-tree-home-leafDk', 'rh-leaf-tree-home-orb', 'rh-leaf-tree-home-stone', 'rh-leaf-tree-home-white', 'rh-leaf-tree-home-woodDk'].sort());
  assert.deepStrictEqual(fams('arctic-dome'), ['rh-arctic-dome-cyan', 'rh-arctic-dome-glass', 'rh-arctic-dome-ice', 'rh-arctic-dome-stone'].sort());
  const verts = (k, suffix) => { const m = rh.types[k].meshes.find(x => x.name.endsWith(suffix)); assert(m, k + ' ' + suffix); return m.geometry.attributes.position.count; };
  // floors are the pre-r2 merged counts; door leaf/frame/pull/threshold + apron parts push each past them
  assert(verts('pod-home', 'woodDk') > 420 && verts('pod-home', 'gold') > 36, 'pod door parts');
  assert(verts('leaf-tree-home', 'white') > 816 && verts('leaf-tree-home', 'woodDk') > 108 && verts('leaf-tree-home', 'gold') > 720 && verts('leaf-tree-home', 'stone') > 288, 'leaf door + apron parts');
  assert(verts('cave-home', 'woodDk') > 960 && verts('cave-home', 'stone') > 468, 'cave door + apron parts');
  assert(verts('arctic-dome', 'ice') > 2352 && verts('arctic-dome', 'cyan') > 2592 && verts('arctic-dome', 'stone') > 384, 'arctic door + apron parts');
});
t('homes-detail 2026-11-30: every kit gains door/window trim inside its existing draw families', () => {
  const fams = k => rh.types[k].meshes.map(m => m.name).sort();
  assert.deepStrictEqual(fams('earth-burrow'), ['rh-earth-burrow-glass', 'rh-earth-burrow-gold', 'rh-earth-burrow-grass', 'rh-earth-burrow-grassDk', 'rh-earth-burrow-stone', 'rh-earth-burrow-wood', 'rh-earth-burrow-woodDk'].sort());
  assert.deepStrictEqual(fams('forge-home'), ['rh-forge-home-glass', 'rh-forge-home-lava', 'rh-forge-home-obsidian', 'rh-forge-home-stone'].sort());
  const verts = (k, suffix) => { const m = rh.types[k].meshes.find(x => x.name.endsWith(suffix)); assert(m, k + ' ' + suffix); return m.geometry.attributes.position.count; };
  assert(verts('earth-burrow', 'woodDk') > 1440 && verts('earth-burrow', 'gold') > 36 && verts('earth-burrow', 'stone') > 576, 'earth door frame/lanterns/threshold');
  assert(verts('cave-home', 'woodDk') > 1068 && verts('cave-home', 'glass') > 948 && verts('cave-home', 'stone') > 864, 'cave window mullions/sills/lanterns');
  assert(verts('leaf-tree-home', 'glass') > 312 && verts('leaf-tree-home', 'woodDk') > 492 && verts('leaf-tree-home', 'gold') > 756, 'leaf tower windows/header/lanterns');
  assert(verts('pod-home', 'woodDk') > 888, 'pod glass mullions/deck rail');
  assert(verts('forge-home', 'stone') > 96 && verts('forge-home', 'obsidian') > 570 && verts('forge-home', 'lava') > 708 && verts('forge-home', 'glass') > 324, 'forge door leaf/jambs/windows');
  assert(verts('arctic-dome', 'ice') > 3072 && verts('arctic-dome', 'glass') > 324 && verts('arctic-dome', 'cyan') > 2628, 'arctic portholes/lanterns');
});
t('homes-detail 2026-11-30: every realm interior has a themed anchor and seating facing it', () => {
  const P = require('../../public/world-interiors-v3.js');
  global.__realmHomesDefineStyles(P);
  const sizes = { 'earth-burrow': [12, 8, 4.2], 'cave-home': [14, 9, 6.4], 'leaf-tree-home': [12, 9, 13], 'pod-home': [11, 7, 5.4], 'forge-home': [12, 9, 7.4], 'arctic-dome': [12, 9, 6.6] };
  const anchors = { 'earth-burrow': 'grow-rack', 'cave-home': 'shelf', 'leaf-tree-home': 'shelf', 'pod-home': 'holo-shelf', 'forge-home': 'anvil-station', 'arctic-dome': 'shelf' };
  Object.keys(sizes).forEach(r => {
    const s = sizes[r], L = P.makeLayout({ id: 'detail:' + r, recipe: r, w: s[0], d: s[1], h: s[2], doorX: 0, solids: [] }, null);
    assert(L.items.some(i => i.kind === anchors[r]), r + ' anchor ' + anchors[r] + ' in ' + L.items.map(i => i.kind).join(','));
    const sofa = L.items.find(i => i.kind === 'sofa'), bench = L.items.find(i => i.kind === 'bench');
    assert(sofa && sofa.q === 2, r + ' sofa faces the back-wall anchor');
    assert(bench && bench.q === 2, r + ' bench faces the anchor');
    assert(L.seats.length >= 5 && L.uses.length >= 8, r + ' seats/uses preserved: ' + L.seats.length + '/' + L.uses.length);
  });
});
t('homes-detail Loop 2 2026-12-01: night glass read, leaf band seated, earth leaf planks, arctic door seam', () => {
  assert(rh.mats.glass.emissiveIntensity >= 0.5, 'glass emissive raised for the night read: ' + rh.mats.glass.emissiveIntensity);
  const verts = (k, suffix) => { const m = rh.types[k].meshes.find(x => x.name.endsWith(suffix)); assert(m, k + ' ' + suffix); return m.geometry.attributes.position; };
  const blue = verts('leaf-tree-home', 'blue'); let mn = 1e9; for (let i = 0; i < blue.count; i++) mn = Math.min(mn, blue.getY(i));
  assert(mn > 3.5, 'leaf ribbed band seated under the canopy, minY=' + mn.toFixed(2));
  assert(verts('earth-burrow', '-wood').count > 144, 'earth door plank strips landed');
  assert(verts('arctic-dome', 'cyan').count > 2700, 'arctic lit door seam landed');
});
t('homes-detail Loop 4 2026-12-01: forge yard anvil foot/waist/face stack inside existing families', () => {
  const verts = (k, suffix) => { const m = rh.types[k].meshes.find(x => x.name.endsWith(suffix)); assert(m, k + ' ' + suffix); return m.geometry.attributes.position.count; };
  assert.deepStrictEqual(rh.types['forge-home'].meshes.map(m => m.name).sort(), ['rh-forge-home-glass', 'rh-forge-home-lava', 'rh-forge-home-obsidian', 'rh-forge-home-stone'].sort(), 'forge draw families unchanged');
  assert(verts('forge-home', 'stone') > 360, 'yard anvil waist stack landed in the stone family (Loop 3 box+horn was 321): ' + verts('forge-home', 'stone'));
  assert(verts('forge-home', 'obsidian') < 1902 && verts('forge-home', 'obsidian') > 570, 'obsidian body intact, anvil no longer obsidian-on-obsidian: ' + verts('forge-home', 'obsidian'));
});
console.log(pass + ' passed');
