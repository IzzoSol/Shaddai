'use strict';
// tools/tests/media-consolidation.test.cjs — Media D1 guard (2026-12-16).
// VTuber + AI Influencer live inside Media. Their sections are authored as
// siblings of #mediaView in index.html, so sh-media-consolidation.js must
// relocate them inside, in order, idempotently, until the index.html
// nesting fix is approved. Run: node tools/tests/media-consolidation.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

function el(id, attrs) {
  return {
    id: id || '', children: [], parentElement: null, scrollTop: 99, textContent: '',
    _attrs: Object.assign({}, attrs), _classes: new Set(),
    appendChild(c) {
      if (c.parentElement) c.parentElement.children = c.parentElement.children.filter((x) => x !== c);
      c.parentElement = this; this.children.push(c); return c;
    },
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; },
    classList: null, // wired below (needs `this`)
    querySelectorAll(sel) {
      if (sel === '[data-media-sec-btn]') return this.children.filter((c) => c.getAttribute('data-media-sec-btn'));
      return [];
    },
  };
}
function wire(e) {
  e.classList = {
    toggle(c, on) { if (on) e._classes.add(c); else e._classes.delete(c); },
    contains(c) { return e._classes.has(c); },
  };
  return e;
}

const main = wire(el('mainArea'));
const media = wire(el('mediaView'));
const vtuber = wire(el('vtuberView'));
const influencer = wire(el('influencerView'));
const btns = ['home', 'vtuber', 'influencer'].map((s) => wire(el('', { 'data-media-sec-btn': s })));
btns.forEach((b) => media.appendChild(b));
main.appendChild(media); main.appendChild(vtuber); main.appendChild(influencer); // authored siblings
const byId = { mediaView: media, vtuberView: vtuber, influencerView: influencer };
let influencerLoads = 0;
const sandbox = {
  window: { influencerLoad() { influencerLoads++; }, shdEmojiMap: {} },
  document: {
    readyState: 'complete',
    getElementById: (id) => byId[id] || null,
    querySelectorAll: () => [],
    addEventListener() {},
  },
  setTimeout() {},
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(read('public/js/sh-media-consolidation.js'), sandbox);

test('relocation moves both studio sections inside Media, in authored order', () => {
  assert.deepStrictEqual(media.children.slice(-2).map((c) => c.id), ['vtuberView', 'influencerView']);
  assert.strictEqual(vtuber.parentElement, media);
  assert.strictEqual(influencer.parentElement, media);
  assert.deepStrictEqual(main.children.map((c) => c.id), ['mediaView']);
});

test('relocation is idempotent (second call moves 0, order unchanged)', () => {
  assert.strictEqual(sandbox.window.mediaRelocateStudios(), 0);
  assert.deepStrictEqual(media.children.slice(-2).map((c) => c.id), ['vtuberView', 'influencerView']);
});

test('section routing: vtuber/influencer/home set state + aria, invalid falls home', () => {
  assert.strictEqual(sandbox.window.mediaOpenSection('vtuber'), 'vtuber');
  assert.strictEqual(media.getAttribute('data-media-section'), 'vtuber');
  assert.strictEqual(btns[1].getAttribute('aria-pressed'), 'true');
  assert.strictEqual(btns[0].getAttribute('aria-pressed'), 'false');
  assert.strictEqual(sandbox.window.mediaOpenSection('influencer'), 'influencer');
  assert.strictEqual(influencerLoads, 1, 'influencerLoad called once on open');
  assert.strictEqual(sandbox.window.mediaOpenSection('bogus'), 'home');
  assert.strictEqual(media.getAttribute('data-media-section'), 'home');
  assert.strictEqual(media.scrollTop, 0);
});

test('index.html wiring: css+js linked once, each studio id authored once', () => {
  const html = read('public/index.html');
  for (const needle of ['/css/sh-media-consolidation.css', '/js/sh-media-consolidation.js',
    'id="mediaView"', 'id="vtuberView"', 'id="influencerView"', 'id="mediaSectionBar"']) {
    assert.strictEqual(html.split(needle).length - 1, 1, needle + ' exactly once');
  }
  assert.ok(html.indexOf('id="mediaView"') < html.indexOf('id="vtuberView"'), 'media before vtuber');
  assert.ok(html.indexOf('id="vtuberView"') < html.indexOf('id="influencerView"'), 'vtuber before influencer');
});

test('labels honest: no stale "not live", held-local state named in js+css', () => {
  for (const f of ['public/js/sh-media-consolidation.js', 'public/css/sh-media-consolidation.css']) {
    const src = read(f);
    assert.ok(!/— not live/.test(src), f + ' stale label gone');
    assert.ok(/not pushed\/live until/i.test(src), f + ' held-local label present');
  }
  const css = read('public/css/sh-media-consolidation.css');
  assert.ok(css.includes('#mediaView[data-media-section="vtuber"] #vtuberView'), 'vtuber visibility rule');
  assert.ok(css.includes('#mediaView[data-media-section="influencer"] #influencerView'), 'influencer visibility rule');
});

console.log('\nmedia-consolidation: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
