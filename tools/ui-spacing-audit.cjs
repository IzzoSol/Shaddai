'use strict';
/* Dashboard spacing/readability audit + frames (2026-12-06).
   Run: TMPDIR=~/tmp node tools/ui-spacing-audit.cjs --out <dir> --label before */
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
const OUT = path.resolve(arg('--out', path.join(ROOT, 'ui-audit-frames')));
const LABEL = arg('--label', 'audit');
const PORT = Number(arg('--port', '8947'));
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

async function auditSurface(page, surface) {
  return page.evaluate(surfaceName => {
    const visible = el => {
      if (!el || !(el instanceof Element)) return false;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0 && r.width > 0 && r.height > 0;
    };
    const describe = el => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const text = (el.innerText || el.value || el.getAttribute('aria-label') || el.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const id = el.id ? '#' + el.id : '';
      const cls = [...el.classList].slice(0, 4).map(c => '.' + c).join('');
      return {
        selector: el.tagName.toLowerCase() + id + cls,
        text,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        fontSize: parseFloat(cs.fontSize),
        lineHeight: cs.lineHeight,
        x: Math.round(r.x), y: Math.round(r.y)
      };
    };
    const roots = ['#topBar', '#mainNav', '#sbNav', '.view.active'];
    const scope = [];
    for (const sel of roots) {
      const el = document.querySelector(sel);
      if (el && visible(el)) scope.push(el);
    }
    const inScope = el => scope.some(root => root === el || root.contains(el));
    const interactiveSel = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
    const interactive = [...document.querySelectorAll(interactiveSel)].filter(el => visible(el) && inScope(el));
    const targetFails = interactive.filter(el => {
      const r = el.getBoundingClientRect();
      return r.height < 43.5 || r.width < 43.5;
    }).map(describe);
    const fontFails = interactive.filter(el => parseFloat(getComputedStyle(el).fontSize) < 11.5).map(describe);
    const clipped = interactive.filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map(el => ({
      ...describe(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight
    }));
    const textEls = [...document.querySelectorAll('.view.active p, .view.active span, .view.active small, .view.active label, .view.active li, .view.active td, .view.active th')]
      .filter(el => visible(el) && (el.innerText || '').trim().length > 1 && el.children.length === 0);
    const smallText = textEls.filter(el => parseFloat(getComputedStyle(el).fontSize) < 11).map(describe);
    const tightLineHeight = textEls.filter(el => {
      const cs = getComputedStyle(el);
      const fs = parseFloat(cs.fontSize);
      const lh = cs.lineHeight === 'normal' ? fs * 1.2 : parseFloat(cs.lineHeight);
      return fs >= 11 && lh / fs < 1.15;
    }).map(describe);

    // Interactive siblings that visually crowd each other (<6px clear space).
    const crowded = [];
    const byParent = new Map();
    for (const el of interactive) {
      const p = el.parentElement;
      if (!p) continue;
      if (!byParent.has(p)) byParent.set(p, []);
      byParent.get(p).push(el);
    }
    for (const [parent, els] of byParent) {
      if (els.length < 2) continue;
      const boxes = els.map(el => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i].r, b = boxes[j].r;
          const xGap = Math.max(b.left - a.right, a.left - b.right);
          const yGap = Math.max(b.top - a.bottom, a.top - b.bottom);
          const sameRow = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;
          const sameCol = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4;
          if ((sameRow && xGap >= -1 && xGap < 6) || (sameCol && yGap >= -1 && yGap < 6)) {
            crowded.push({ parent: describe(parent), a: describe(boxes[i].el), b: describe(boxes[j].el), xGap: Math.round(xGap), yGap: Math.round(yGap) });
          }
        }
      }
    }

    const overflowEls = [...document.querySelectorAll('body *')].filter(el => {
      if (!visible(el) || !inScope(el)) return false;
      const r = el.getBoundingClientRect();
      return r.right > window.innerWidth + 2 || r.left < -2;
    }).slice(0, 30).map(describe);
    const cards = [...document.querySelectorAll('.view.active .card')].filter(visible).map(el => {
      const cs = getComputedStyle(el);
      return { ...describe(el), padding: cs.padding, marginBottom: cs.marginBottom };
    });
    return {
      surface: surfaceName,
      viewport: { width: window.innerWidth, height: window.innerHeight, scrollWidth: document.documentElement.scrollWidth },
      counts: {
        interactive: interactive.length,
        targetFails: targetFails.length,
        fontFails: fontFails.length,
        clipped: clipped.length,
        smallText: smallText.length,
        tightLineHeight: tightLineHeight.length,
        crowdedPairs: crowded.length,
        overflowEls: overflowEls.length,
        cards: cards.length
      },
      targetFails: targetFails.slice(0, 60),
      fontFails: fontFails.slice(0, 60),
      clipped: clipped.slice(0, 40),
      smallText: smallText.slice(0, 60),
      tightLineHeight: tightLineHeight.slice(0, 30),
      crowded: crowded.slice(0, 40),
      overflowEls,
      cards: cards.slice(0, 30)
    };
  }, surface);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${LABEL}-${name}.png`) });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(PORT, '127.0.0.1', r));
  const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e).slice(0, 240)));
  await page.setViewport({ width: 1400, height: 950 });
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#dashLauncher .dl-tile', { timeout: 30000 });
  await sleep(5000);

  const report = { label: LABEL, date: '2026-12-06', surfaces: [], pageErrors };
  report.surfaces.push(await auditSurface(page, 'dash-desktop'));
  await shot(page, 'dash-desktop');

  await page.evaluate(() => { if (typeof showView === 'function') showView('agents'); });
  await sleep(1800);
  report.surfaces.push(await auditSurface(page, 'agents-desktop'));
  await shot(page, 'agents-desktop');
  await page.evaluate(() => document.querySelector('#agentsView .data-table')?.scrollIntoView({ block: 'start' }));
  await sleep(700);
  await shot(page, 'agents-table-desktop');

  await page.evaluate(() => { if (typeof showView === 'function') showView('settings'); });
  await sleep(1500);
  report.surfaces.push(await auditSurface(page, 'settings-desktop'));
  await shot(page, 'settings-desktop');

  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => { if (typeof showView === 'function') showView('dash'); });
  await sleep(2600);
  report.surfaces.push(await auditSurface(page, 'dash-mobile'));
  await shot(page, 'dash-mobile');

  await page.evaluate(() => { if (typeof showView === 'function') showView('agents'); });
  await sleep(1500);
  report.surfaces.push(await auditSurface(page, 'agents-mobile'));
  await shot(page, 'agents-mobile');
  await page.evaluate(() => document.querySelector('#agentsView .data-table')?.scrollIntoView({ block: 'start' }));
  await sleep(700);
  await shot(page, 'agents-table-mobile');

  report.pageErrors = pageErrors;
  fs.writeFileSync(path.join(OUT, `${LABEL}-audit.json`), JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
  console.log(JSON.stringify(report.surfaces.map(s => ({ surface: s.surface, counts: s.counts, viewport: s.viewport })), null, 2));
  console.log('pageErrors', pageErrors.length);
  if (pageErrors.length) console.log(pageErrors.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
