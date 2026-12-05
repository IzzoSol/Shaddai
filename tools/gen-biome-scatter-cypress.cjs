// Append pass (2026-11-30): plant swamp cypresses into biome-scatter-v1.json near existing
// snag/reed pool clusters so the swamp reads as swamp. Append-only: existing items untouched
// (a full regen would reshuffle the seeded sequence). Deterministic (own seed).
const fs = require('fs');
const P = __dirname + '/../public/assets/world/biome-scatter-v1.json';
const D = JSON.parse(fs.readFileSync(P, 'utf8'));
if (D.items.some(e => e[0] === 'cypress')) { console.log('cypress already present, skipping'); process.exit(0); }
let seed = 20261130; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const anchors = D.items.filter(e => e[0] === 'snag' || e[0] === 'lily');
const added = [];
anchors.forEach(a => {
  if (rnd() > 0.42) return;                       // ~42% of pool anchors gain a cypress grove
  const n = 1 + Math.floor(rnd() * 3);            // grove of 1-3
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2, dist = 6 + rnd() * 22;
    added.push(['cypress', Math.round((a[1] + Math.cos(ang) * dist) * 10) / 10, Math.round((a[2] + Math.sin(ang) * dist) * 10) / 10, Math.round((0.85 + rnd() * 0.55) * 100) / 100, Math.round(rnd() * 360)]);
  }
});
D.items = D.items.concat(added);
D.note = (D.note || '') + ' + cypress append pass 2026-11-30 (tools/gen-biome-scatter-cypress.cjs)';
fs.writeFileSync(P, JSON.stringify(D));
console.log('cypress added:', added.length, 'total items:', D.items.length);
