/* world-wearables.test.cjs — clothing + accessories expansion guard (2026-12-01). */
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', '..', 'public');
const _inv = {};
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
globalThis.ShdInv = { get: id => _inv[id] || 0, add: (id, n) => { _inv[id] = (_inv[id] || 0) + n; } };
eval(fs.readFileSync(path.join(PUB, 'world-clothing-fit.js'), 'utf8'));
eval(fs.readFileSync(path.join(PUB, 'world-wearables.js'), 'utf8'));
const F = globalThis.WorldClothingFit, W = globalThis.WorldWearables;
let pass = 0, fail = 0;
function t(name, cond) { if (cond) { pass++; } else { fail++; console.log('FAIL', name); } }

t('catalog has 15 pieces', W.CATALOG.length === 15);
t('redo pass recorded', W.REDO && W.REDO.pass === '2026-12-01-redo');
t('boot seat uses exact seatBoot scale', W.REDO.bootSeatScale === 'seatBoot-exact');
t('no prices anywhere', W.CATALOG.every(c => !('price' in c) && !('sparks' in c)));
t('every piece has a fit spec', W.CATALOG.every(c => !!F.fitSpec(c.id)));
t('proposal numbers labelled', W.CATALOG.filter(c => c.proposal).length === 3);
['sand', 'storm', 'trail'].forEach(k => {
  const cov = F.coverage(F.bootEnvelope(k));
  t(k + ' boot envelope covers foot', cov.ok);
  const seat = F.seatBoot({ x: 0, y: 0.168, z: 0 }, { x: 0, y: 0.06, z: 0.13 }, { x: 0, y: 0.5, z: -0.02 }, k);
  t(k + ' seat margins hug', ['toe', 'width', 'sole', 'top'].every(m => seat.margins[m] >= 0 && seat.margins[m] <= 0.03) && seat.margins.heel >= 0 && seat.margins.heel <= 0.06);
  t(k + ' seat shaft covers', seat.margins.shaft >= 0);
});
Object.keys(W.BOUNDS).forEach(id => {
  const cov = F.wearableCoverage(id, W.BOUNDS[id]);
  t(id + ' covers station', cov && cov.ok);
  if (id === 'straw-hat') t(id + ' brim reach + seated crown', cov.margins.sideX > 0.06 && cov.margins.top <= 0.06 && cov.margins.bottom <= 0.06);
  else t(id + ' hugs station (<=0.06)', cov && cov.hug);
});
W._reset();
t('equip unowned refused', W.equip('sun-hood').ok === false);
t('grant works', W.grant('sun-hood').ok === true);
t('equip owned works', W.equip('sun-hood').ok === true);
t('equipped state', W.equipped().head === 'sun-hood');
t('unequip works', W.unequip('head').ok === true);
t('unknown refused', W.equip('nope').ok === false);
console.log('world-wearables: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
