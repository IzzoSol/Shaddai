'use strict';
/* Mobile dock fix audit (2026-12-06) — dock-scoped re-application of the
   spacing-audit harness from da1538cd (realm-latest-2026-12-04).
   Serves the local dashboard in Puppeteer and measures, at 360x740 and
   390x844, in default and navpos-bottom modes:
     - #mainArea computed padding-bottom (must be >= 72px: --dock-h + safe-area)
     - dock tap targets #popChatBtn / #shopFab (must be >= 44x44px)
     - content/dock-button overlap at MAX scroll (the failure is content the
       user cannot scroll clear of; mid-scroll coverage under fixed chrome is
       expected and reported only for context)
     - page errors (reported, not a dock fail)
   Frames are captured scrolled to the bottom, where the dock zone matters.
   Run: TMPDIR=~/tmp node tools/dock-fix-audit.cjs --out <dir> --label before
   Note: headless Chrome reports env(safe-area-inset-bottom) = 0 (no notch is
   emulated), so the computed reserve is --dock-h exactly; the safe-area term
   is verified by rule text in tools/tests/mobile-dock-fix.test.cjs and needs
   real-phone proof to close (brief section 14). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const OUT = path.resolve(arg('--out', path.join(ROOT, 'frames-mobile-dock-fix-2026-12-06')));
const LABEL = arg('--label', 'audit');
const PORT = Number(arg('--port', '8948'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(PUB, p);
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404);
    return res.end('nf');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function measure(page) {
  return page.evaluate(() => {
    const visible = el => {
      if (!el || !(el instanceof Element)) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const describe = el => {
      const r = el.getBoundingClientRect();
      return {
        selector: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
          [...el.classList].slice(0, 3).map(c => '.' + c).join(''),
        text: (el.innerText || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        x: Math.round(r.x), y: Math.round(r.y),
        width: Math.round(r.width * 10) / 10, height: Math.round(r.height * 10) / 10
      };
    };
    const main = document.querySelector('#mainArea');
    const paddingBottom = main ? parseFloat(getComputedStyle(main).paddingBottom) : null;
    const dock = ['#popChatBtn', '#shopFab']
      .map(sel => ({ sel, el: document.querySelector(sel) }))
      .filter(({ el }) => el && visible(el))
      .map(({ sel, el }) => ({ sel, ...describe(el), zIndex: getComputedStyle(el).zIndex }));
    const panel = document.querySelector('#bottomPanel');
    const panelInfo = panel ? { visible: visible(panel), height: Math.round(panel.getBoundingClientRect().height) } : null;
    // Overlap: any visible #mainArea content intersecting a dock button rect.
    const content = [...document.querySelectorAll('#mainArea button, #mainArea a[href], #mainArea input, #mainArea select, #mainArea textarea, #mainArea p, #mainArea span, #mainArea li, #mainArea td, #mainArea h1, #mainArea h2, #mainArea h3')]
      .filter(el => visible(el) && (el.innerText || '').trim().length > 0);
    const overlaps = [];
    for (const btn of dock) {
      const b = document.querySelector(btn.sel);
      if (!b) continue;
      const br = b.getBoundingClientRect();
      for (const el of content) {
        const r = el.getBoundingClientRect();
        const ox = Math.min(r.right, br.right) - Math.max(r.left, br.left);
        const oy = Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top);
        if (ox > 1 && oy > 1) overlaps.push({ button: describe(b), el: describe(el), overlapW: Math.round(ox), overlapH: Math.round(oy) });
      }
    }
    // Gap between the last #mainArea content and the viewport bottom at max scroll.
    let lastContentBottom = null;
    if (content.length) lastContentBottom = Math.max(...content.map(el => el.getBoundingClientRect().bottom));
    return {
      paddingBottom, dock, panel: panelInfo, overlaps: overlaps.slice(0, 5),
      overlapCount: overlaps.length,
      lastContentBottom: lastContentBottom === null ? null : Math.round(lastContentBottom),
      viewportH: window.innerHeight, scrollH: document.documentElement.scrollHeight,
      maxScroll: document.documentElement.scrollHeight - window.innerHeight
    };
  });
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(resolve => server.listen(PORT, '127.0.0.1', resolve));
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
  const viewports = [
    { name: '360x740', width: 360, height: 740 },
    { name: '390x844', width: 390, height: 844 }
  ];
  const modes = ['default', 'navpos-bottom'];
  const results = [];
  let pageErrors = 0;
  let consoleErrors = 0;
  try {
    const page = await browser.newPage();
    page.on('pageerror', () => { pageErrors++; });
    page.on('console', m => { if (m.type() === 'error') consoleErrors++; });
    for (const vp of viewports) {
      await page.setViewport({ width: vp.width, height: vp.height, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'networkidle2', timeout: 60000 });
      await sleep(3000);
      for (const mode of modes) {
        await page.evaluate(m => {
          document.body.classList.remove('navpos-bottom', 'ly-sb', 'ly-sb-right');
          if (m === 'navpos-bottom') document.body.classList.add('navpos-bottom');
          window.scrollTo(0, 0);
        }, mode);
        await sleep(400);
        const perScroll = [];
        const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
        for (const frac of [0, 0.5, 1]) {
          await page.evaluate(f => window.scrollTo(0, f * (document.documentElement.scrollHeight - window.innerHeight)), frac);
          await sleep(350);
          perScroll.push({ scrollFrac: frac, ...(await measure(page)) });
        }
        // Frame at max scroll, where the dock zone matters.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - window.innerHeight));
        await sleep(350);
        const shot = path.join(OUT, `${LABEL}-${vp.name}-${mode}.png`);
        await page.screenshot({ path: shot });
        // Overlap verdict is taken at MAX scroll only: a fixed dock always
        // covers whatever scrolls beneath it mid-page; the failure is content
        // the user cannot scroll clear of the dock. Mid-scroll counts are
        // reported for context, never failed on.
        const maxScrollMeas = perScroll[2];
        results.push({
          viewport: vp.name, mode,
          paddingBottom: perScroll[0].paddingBottom,
          dock: perScroll[0].dock,
          panel: perScroll[0].panel,
          overlapByScroll: { top: perScroll[0].overlapCount, mid: perScroll[1].overlapCount, max: maxScrollMeas.overlapCount },
          maxScrollOverlap: maxScrollMeas.overlapCount,
          worstOverlaps: maxScrollMeas.overlaps,
          lastContentBottomAtMaxScroll: maxScrollMeas.lastContentBottom,
          viewportH: vp.height,
          frame: path.basename(shot)
        });
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  const fails = [];
  for (const r of results) {
    if (r.paddingBottom === null || r.paddingBottom < 72) fails.push(`${r.viewport}/${r.mode}: padding-bottom ${r.paddingBottom}px < 72px`);
    for (const d of r.dock) {
      if (d.height < 44 || d.width < 44) fails.push(`${r.viewport}/${r.mode}: dock target ${d.selector} ${d.width}x${d.height}px < 44x44`);
    }
    if (r.maxScrollOverlap > 0) fails.push(`${r.viewport}/${r.mode}: ${r.maxScrollOverlap} content/dock overlaps at max scroll`);
  }
  const summary = { label: LABEL, date: new Date().toISOString().slice(0, 10), pageErrors, consoleErrors, results, fails };
  fs.writeFileSync(path.join(OUT, `${LABEL}-audit.json`), JSON.stringify(summary, null, 2));
  for (const r of results) {
    console.log(`${r.viewport} ${r.mode}: padding-bottom=${r.paddingBottom}px dock=[${r.dock.map(d => `${d.selector} ${d.width}x${d.height} z=${d.zIndex}`).join(', ') || 'none visible'}] panel=${r.panel ? (r.panel.visible ? r.panel.height + 'px' : 'hidden') : 'absent'} overlap(top/mid/max)=${r.overlapByScroll.top}/${r.overlapByScroll.mid}/${r.overlapByScroll.max} lastContentBottom=${r.lastContentBottomAtMaxScroll}/${r.viewportH} frame=${r.frame}`);
  }
  console.log(`pageErrors=${pageErrors} consoleErrors=${consoleErrors}`);
  if (fails.length) { console.log('FAIL:'); fails.forEach(f => console.log(' - ' + f)); process.exit(1); }
  console.log('dock-fix-audit: PASS (all viewports/modes)');
}

run().catch(e => { console.error(e); process.exit(2); });
