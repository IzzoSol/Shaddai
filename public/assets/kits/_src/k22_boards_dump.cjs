// dump every hoverboard design as primitive calls (three frame, metres) -> JSON for the Blender K22 generator
const fs = require('fs'), vm = require('vm');
let src = fs.readFileSync(process.argv[2], 'utf8');
src = src.replace(/\n\s*\/\/ ── the 9 designs/, '\n  root.__mkB = makeBuilder;\n  // ── the 9 designs').replace(/var DESIGNS = \{/, 'var DESIGNS = root.__DESIGNS = {');
const ctx = { window: {}, Math, console }; ctx.window.window = ctx.window; vm.createContext(ctx); vm.runInContext(src, ctx);
const W = ctx.window, out = {};
W.HoverboardKit.STYLES.forEach((st) => {
  const calls = [], noz = [];
  const rec = (k) => (...a) => { calls.push([k, ...a.map((v) => (typeof v === 'object' && v && v.__m) ? v.__m : v)]); };
  const B = { box: rec('box'), slab: rec('slab'), fin: rec('fin'), cyl: rec('cyl'), torus: rec('torus'), cone: rec('cone'), sphere: rec('sphere') };
  const M = {}; ['deck', 'trim', 'accent', 'metal', 'glow'].forEach((k) => (M[k] = { __m: k }));
  W.__DESIGNS[st.id](B, M, (x, y, z, r, dir) => noz.push([x, y, z, r, dir]));
  out[st.id] = { name: st.name, palette: st.palette, calls, nozzles: noz };
});
fs.writeFileSync(process.argv[3], JSON.stringify(out));
console.log(Object.keys(out).map((k) => k + ':' + out[k].calls.length + '/' + out[k].nozzles.length).join(' '));
