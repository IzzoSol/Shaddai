// world-accessories.test.cjs — accessories audit assertions (2026-11-29).
// Static checks over forge-core ASSETS + world-bot-bodies setBody coverage/fit.
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..', '..');
const forge = require(path.join(root, 'backend/forge/forge-core.js'));
const bodies = fs.readFileSync(path.join(root, 'public/world-bot-bodies.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }

// 1. Slot inventory: 9 slots, 4 options each.
ok(forge.SLOTS.length === 9, 'nine accessory slots');
for (const s of forge.SLOTS) ok(Object.keys(forge.ASSETS[s]).length === 4, `slot ${s} has 4 options`);

// 2. Every ASSETS option is handled or explicitly colour/data-only in setBody.
const rendered = {
  headwear: ['neural-crown', 'mage-hood', 'antlers', 'oni-mask'],
  handheld: ['cyber-katana', 'mage-staff', 'wooden-scythe', 'coffee-cup'],
  outfit: ['hoodie', 'plate-armor', 'leaf-woven-mantle', 'tech-kimono'],
};
for (const [slot, opts] of Object.entries(rendered)) for (const o of opts) ok(bodies.includes(`'${o}'`), `${slot}:${o} handled in setBody`);
ok(bodies.includes("slots.eyes === 'third-eye'"), 'third-eye renders a forehead mesh');
ok(bodies.includes('outfitMesh'), 'outfit renders an overlay mesh, not colour only');
ok(bodies.includes('backdrop'), 'background returns backdrop data (documented data-only slot)');

// 3. Per-kind head fit table covers all five kinds.
for (const k of ['scrap', 'lanky', 'unicycle', 'analyst', 'casino']) ok(new RegExp(`${k}: \\{ top:`).test(bodies), `fit table covers ${k}`);

// 4. Six founder bots renamed + tiered, stable ids kept.
const want = { salvage: ['RIVET', 'walking', 'scrap'], courier: ['STRIDE', 'walking', 'lanky'], 'nebula-prime': ['ORBIT', 'wheeled', 'analyst'], 'nebula-wheel': ['GLIDE', 'wheeled', 'unicycle'], auditor: ['LEDGER', 'wheeled', 'analyst'], 'high-roller': ['VAULT', 'endgame', 'casino'] };
for (const [id, [name, tier, rig]] of Object.entries(want)) {
  const a = forge.ARCHETYPES[id];
  ok(a && a.name === name && a.progression && a.progression.tier === tier && a.progression.rig === rig && a.progression.startOwned === false, `${id} = ${name}/${tier}/${rig}, start unowned`);
}
ok(bodies.includes("'high-roller': 'casino'"), 'VAULT archetype override maps to casino rig');

// 5. Round-2 polish: aura particle shell, backdrop preview mesh, character attach helper.
ok(bodies.includes('makeAuraShell') && bodies.includes('THREE.Points') && bodies.includes('aura-shell-'), 'aura renders a particle shell');
ok(bodies.includes('updateAura') && bodies.includes('auraParticleCount'), 'aura shell exposes update + particle count');
ok(bodies.includes('makeBackdrop') && bodies.includes('backdropMesh'), 'background exposes a preview backdrop mesh');
for (const bg of ['void', 'neon-city', 'crystal-cavern', 'matrix-rain']) ok(bodies.includes(`'${bg}'`) || bodies.includes(`"${bg}"`) || bodies.includes(`${bg}`), `backdrop helper covers ${bg}`);
ok(bodies.includes('attachCharacterAccessories') && bodies.includes('righthand') && bodies.includes('headwearMount') && bodies.includes('handheldMount'), 'character accessory attach helper mounts headwear + handheld');
ok(bodies.includes('makeHeadwear') && bodies.includes('makeHandheld'), 'headwear/handheld builders are shared by bots + characters');

// 6. Forge preview backgrounds: every UI background key maps to a visible sprite.
for (const bg of ['void', 'industrial-core', 'neon-cityscape', 'matrix-rain', 'ancient-grove', 'astral-plane']) ok(indexHtml.includes(`'${bg}'`) || indexHtml.includes(`${bg}:`) || indexHtml.includes(`'${bg}':`), `Forge background key present: ${bg}`);
for (const sprite of ['bg-void', 'bg-city', 'bg-cavern', 'bg-matrix', 'bg-industrial', 'bg-grove', 'bg-astral']) ok(indexHtml.includes(`'${sprite}'`), `Forge background sprite present: ${sprite}`);
ok(indexHtml.includes("'industrial-core':'bg-industrial'") && indexHtml.includes("'ancient-grove':'bg-grove'") && indexHtml.includes("'astral-plane':'bg-astral'") && indexHtml.includes("'neon-cityscape':'bg-city'"), 'Forge SMAP maps UI background keys to sprites');
ok(indexHtml.includes("slot==='background'") && indexHtml.includes('renderComposite(build)'), 'Forge background slot opens composite preview');

// 6b. Round-3 visual upgrade: layered aura + per-particle motion, sculpted oni,
// seated crown, mask-seated third-eye.
ok(bodies.includes('aura-halo-') && bodies.includes('haloCount'), 'aura renders a halo glow layer over the core');
ok(bodies.includes('basePos') && bodies.includes('animate: function'), 'aura carries per-particle motion data + animate step');
ok(bodies.includes('shell.userData.animate'), 'updateAura drives per-particle motion');
ok(bodies.includes('SphereGeometry(fit.r * 1.12') && bodies.includes('forehead crest'), 'oni-mask is a sculpted shell with a forehead crest');
ok(bodies.includes("slots.headwear === 'oni-mask'") && bodies.includes('teRing'), 'third-eye seats on the oni crest with a ring');
ok(bodies.includes('Seated crown'), 'crown is a seated band, not a halo ring');

// 6c. Motion-follow polish (2026-11-30): bounded secondary motion + glow pulse on bots and characters.
ok(bodies.includes('function accessoryMotion') && bodies.includes('accessoryMotion: accessoryMotion'), 'accessoryMotion helper exported');
ok(bodies.includes('out.updateAccessories') && bodies.includes('pulseAccessoryGlow'), 'setBody exposes updateAccessories with glow pulse');
ok(bodies.includes('thirdEyeMount') && bodies.includes("slots.eyes === 'third-eye'"), 'character attach mounts third-eye');
ok(bodies.includes('baseGlow') && bodies.includes('return out.updateAccessories(t, motion)'), 'updateGlow drives accessory motion-follow');

// 7. No invented prices in the accessories surface.
ok(!/price|sparks/i.test(JSON.stringify(forge.ASSETS)), 'ASSETS carry weights only, no prices');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
