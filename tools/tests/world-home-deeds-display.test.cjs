/* world-home-deeds-display — pre-load panel must not read 'sale' (display only; server decides). 2026-12-02 lane9 REFILL-4. */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok - ' + m); } else { fail++; console.log('  FAIL - ' + m); } }
function load() {
  const els = [];
  const sandbox = {
    console, setInterval: () => 0,
    document: {
      createElement: () => { const el = { style: {}, innerHTML: '', addEventListener() {} }; els.push(el); return el; },
      body: { appendChild() {} }, addEventListener() {},
    },
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../../public/world-home-deeds.js'), 'utf8'), sandbox);
  return { D: sandbox.WorldHomeDeeds, els };
}
const lot = { id: 'home:central:0', realm: 'grid', x: 0, z: 0 };
// pre-load: no successful refresh yet
let { D, els } = load();
ok(D._status(lot.id) === 'loading', 'pre-load status is loading, not sale');
D._open(lot);
ok(!/data-a="buy"/.test(els[0].innerHTML), 'pre-load panel shows no Buy button');
ok(/Checking this home/.test(els[0].innerHTML), 'pre-load panel shows checking-deed line');
// loaded, unowned -> sale with Buy
({ D, els } = load()); D._set({}, 2500, 'me1', null);
ok(D._status(lot.id) === 'sale', 'loaded unowned status is sale');
D._open(lot);
ok(/data-a="buy"/.test(els[0].innerHTML), 'loaded sale panel shows Buy button');
// loaded, owned by me / by other
({ D, els } = load()); D._set({ 'home:central:0': { owner: 'me1', furnished: false } }, 2500, 'me1', null);
ok(D._status(lot.id) === 'mine', 'loaded own deed status is mine');
D._open(lot);
ok(!/data-a="buy"/.test(els[0].innerHTML) && /This home is yours/.test(els[0].innerHTML), 'mine panel: no Buy, yours line');
({ D, els } = load()); D._set({ 'home:central:0': { owner: 'other', furnished: true } }, 2500, 'me1', null);
ok(D._status(lot.id) === 'owned', 'loaded other deed status is owned');
console.log(`world-home-deeds-display: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
