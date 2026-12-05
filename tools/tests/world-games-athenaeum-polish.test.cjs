/* world-games-athenaeum-polish.test.cjs — guards for the 2026-11-30 games + Atheneum polish lane.
   Run: node tools/tests/world-games-athenaeum-polish.test.cjs */
const assert = require('assert'), fs = require('fs'), path = require('path');
const R = path.join(__dirname, '..', '..', 'public');
const read = f => fs.readFileSync(path.join(R, f), 'utf8');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

t('athenaeum landing: no emoji glyphs, plain learning path present', () => {
  const h = read('athenaeum.html');
  assert(!/🏛|🎼/.test(h), 'emoji glyphs remain');
  assert(h.includes('Pick a skill') && h.includes('Get the receipt') && h.includes('Connect it to your agent'), 'learning path missing');
  assert(h.includes('Forge only picks and connects'), 'forge/learning split line missing');
  assert(/focus-visible/.test(h), 'focus styles missing');
});

t('atheneum reader: plain cost + next-step line, no invented numbers', () => {
  const j = read('shd-athenaeum.js');
  assert(j.includes('Free to read · no tuition price set'), 'plain cost wording missing');
  assert(!j.includes('No Sparks price shown'), 'old confusing cost wording remains');
  assert(j.includes('nextStepLine') && j.includes('Next step:'), 'next-step line missing');
  assert(!/rarity|runCount|runs:/i.test(j.split('function plainCost')[1].split('}')[0]), 'plainCost invents data');
});

t('hover league HUD: plain rules line + readable controls, goals only', () => {
  const j = read('world-colosseum-hoverleague.js');
  assert(j.includes('SCORE IN THE GOAL MOUTH'), 'rules line missing');
  assert(j.includes('GOLDEN BALL +3'), 'golden ball rule missing');
  assert(j.includes('data-k="controls"') && j.includes('WASD ride'), 'controls pill missing');
  assert(!/hoop/i.test(j.replace(/no hoops/gi, '')), 'hoop scoring crept back in');
});

t('hover league core: match points only, no Sparks minted', () => {
  const c = read('world-hoverleague-core.js');
  const code = c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert(!/sparks/i.test(code), 'core mints Sparks');
  assert(c.includes('snitchPts'), 'golden ball points missing');
});

t('arcade covers: tagline read on loaded covers + keyboard focus', () => {
  const a = read('arcade.html');
  assert(a.includes('ct-tagline'), 'tagline element missing');
  assert(/\.cover-tile:focus-visible/.test(a), 'tile focus style missing');
  assert(a.includes('esc(g.tagline)'), 'tagline not escaped');
});

console.log('\nworld-games-athenaeum-polish: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
