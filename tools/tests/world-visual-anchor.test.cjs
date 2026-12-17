/* world-visual-anchor.test.cjs — visual anchor acceptance: depth-driven water,
 * soft contact shadows, icon atlas + 54px readability, palette config.
 * Run: node tools/tests/world-visual-anchor.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });

t('depth absorption is Beer-Lambert: 1 at surface, monotonic down, red absorbed fastest', () => {
  const da = window.buildWorldWater.depthAbsorption;
  assert.ok(da, 'depthAbsorption exported');
  assert.deepStrictEqual(da(0), [1, 1, 1]);
  const shallow = da(1), deep = da(10);
  for (let i = 0; i < 3; i++) {
    assert.ok(shallow[i] < 1 && deep[i] < shallow[i], 'channel ' + i + ' darkens with depth');
  }
  assert.ok(deep[0] < deep[1] && deep[1] < deep[2], 'red absorbed fastest, blue slowest');
  assert.deepStrictEqual(da(NaN), [1, 1, 1], 'non-finite depth fails closed to surface');
  assert.deepStrictEqual(da(-5), [1, 1, 1], 'negative depth clamps to surface');
});

t('water shader carries baked shore occlusion from real depth', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8');
  assert.ok(src.includes('shoreOcc'), 'shoreOcc term present');
  assert.ok(src.includes('scatter *= mix(1.0, shoreOcc, 0.55)'), 'occlusion settles in-scatter');
  assert.ok(src.includes('shoreFade'), 'waterline edge fade present');
});

t('mob contact shadow uses a soft radial falloff texture, not a flat disc', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-mobs.js'), 'utf8');
  assert.ok(src.includes('shadowTex'), 'shadow texture built');
  assert.ok(src.includes('Math.pow(1 - d, 1.8)'), 'radial falloff curve present');
  assert.ok(src.includes('map: shadowTex'), 'shadow material uses the falloff texture');
  assert.ok(!src.includes("opacity: 0.34, depthWrite: false });\n    var ringMat"), 'old flat-disc material gone');
});

// shd-icons needs a DOM-ish sandbox: stub the pieces init touches.
const sandbox = {
  window: {}, document: {
    readyState: 'complete', body: {}, hidden: false,
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return null; },
    getElementById() { return null; }, createTreeWalker() { return { nextNode() { return null; } }; },
    createElement() { return { className: '', innerHTML: '' }; }, createDocumentFragment() { return { appendChild() {} }; }, createTextNode(s) { return s; }
  },
  MutationObserver: class { observe() {} }, setTimeout, setInterval: () => 0, location: { pathname: '/' }, console
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../public/shd-icons.js'), 'utf8'), sandbox, { filename: 'shd-icons.js' });
const icons = sandbox.window.shdIcons;

t('palette config holds the 60/30/10 hierarchy with emerald and gold', () => {
  assert.ok(icons && icons.palette, 'palette exported');
  assert.strictEqual(JSON.stringify(icons.palette.shares), JSON.stringify({ field: 60, support: 30, accent: 10 }));
  assert.ok(/^#[0-9a-f]{6}$/i.test(icons.palette.emerald), 'emerald named');
  assert.ok(/^#[0-9a-f]{6}$/i.test(icons.palette.accent), 'gold accent named');
});

t('atlas slicing cuts a 3x2 grid into six even cells', () => {
  const cells = icons.sliceAtlas(3, 2, 300, 200);
  assert.strictEqual(cells.length, 6);
  assert.strictEqual(JSON.stringify(cells[0]), JSON.stringify({ x: 0, y: 0, w: 100, h: 100 }));
  assert.strictEqual(JSON.stringify(cells[5]), JSON.stringify({ x: 200, y: 100, w: 100, h: 100 }));
});

t('every glyph renders at 54px with one shared stroke system', () => {
  assert.ok(icons.names.length >= 40, 'glyph family present: ' + icons.names.length);
  for (const name of icons.names) {
    const svg = icons.icon54(name);
    assert.ok(svg.includes('width="54"') && svg.includes('height="54"'), name + ' renders at 54px');
    assert.ok(svg.includes('stroke-width="1.8"'), name + ' shares the stroke system');
    assert.ok(svg.includes('viewBox="0 0 24 24"'), name + ' shares the grid');
  }
});

console.log('\nworld-visual-anchor: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
