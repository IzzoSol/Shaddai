const puppeteer = require('/home/hatch/workspace/scratch/shaddai-integration-2026-12-04/wt/node_modules/puppeteer-core');
const fs = require('fs');
const OUT = '/home/hatch/workspace/realm-finalize-2026-12-02/frames-ingame-2026-12-04';
fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/home/hatch/.cache/puppeteer/chrome-headless-shell/linux-157.0.8103.78/chrome-headless-shell-linux64/chrome-headless-shell',
    headless: 'new',
    args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--no-sandbox','--disable-setuid-sandbox','--window-size=1280,800'],
    protocolTimeout: 300000,
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PE:' + e.message.slice(0, 200)));
  page.on('console', m => { if (m.type() === 'error') errs.push('CE:' + m.text().slice(0, 200)); });
  await page.setViewport({ width: 480, height: 300 });
  const cdp = await page.createCDPSession();
  await cdp.send('Debugger.enable');
  const snap = async (path) => {
    await cdp.send('Debugger.pause').catch(() => {});
    await wait(500);
    try {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path, Buffer.from(r.data, 'base64'));
    } finally { await cdp.send('Debugger.resume').catch(() => {}); }
  };
  // Seed a valid saved pick BEFORE page scripts run: autoShowDecision skips the intro-pick gate.
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem('shaddai.introPick.v1', JSON.stringify({ characterId: 'vanguard', realmId: 'grid' })); } catch (e) {}
    window.__precompile = { off: true };
  });
  await page.goto('http://127.0.0.1:8917/SHADDAI-WORLD-3D.html?warmcap=0', { waitUntil: 'load', timeout: 120000 });
  const t0 = Date.now();
  let state = null;
  while (Date.now() - t0 < 240000) {
    state = await page.evaluate(() => ({
      playable: !!window.__loadPlayable,
      inWorld: document.body.classList.contains('in-world'),
      pick: window.__introPickAuto ? { shown: window.__introPickAuto.shown, reason: window.__introPickAuto.reason } : null,
      introGone: !!(document.getElementById('intro') && document.getElementById('intro').classList.contains('gone')),
      enterShow: !!(document.getElementById('enterBtn') && document.getElementById('enterBtn').classList.contains('show')),
    })).catch(() => null);
    if (state && state.playable && state.inWorld) break;
    if (state && state.enterShow && !state.inWorld) await page.evaluate(() => document.getElementById('enterBtn').click()).catch(() => {});
    await wait(3000);
  }
  console.log('STATE', JSON.stringify(state), 'afterMs', Date.now() - t0);
  await snap(OUT + '/00-entry-state.png');
  if (!state || !state.inWorld) { console.log('BLOCKED entry'); console.log('ERRS', errs.slice(0, 10)); await browser.close(); process.exit(3); }
  await wait(8000);
  const shot = async (name, fn) => {
    if (fn) await page.evaluate(fn).catch(e => console.log('evalfail', name, e.message));
    await wait(6000);
    await snap(OUT + '/' + name + '.png');
    console.log('shot', name);
  };
  await shot('01-city-centre', () => { if (window.teleportTo) window.teleportTo(0, 70); });
  await shot('02-emberfall-mountains', () => { if (window.teleportTo) window.teleportTo(1478, -642); });
  await shot('03-navi-open', () => {
    if (window.teleportTo) window.teleportTo(0, 70);
    const b = document.getElementById('naviBtn'); if (b) b.click();
    if (window.WorldNavi && window.WorldNavi.open) window.WorldNavi.open();
  });
  await page.evaluate(() => { if (window.WorldNavi && window.WorldNavi.close) window.WorldNavi.close(); }).catch(() => {});
  await wait(2000);
  await shot('04-colosseum', () => {
    const c = window.COLOSSEUM_WORLD;
    if (c && window.teleportTo) window.teleportTo(c.x, c.z);
  });
  const info = await page.evaluate(() => ({
    colo: window.COLOSSEUM_WORLD ? { x: window.COLOSSEUM_WORLD.x, z: window.COLOSSEUM_WORLD.z } : null,
    naviOpen: document.body.classList.contains('navi-open'),
    meshes: (() => { let n = 0; const s = window.__scene || (window.__w3dDebug && window.__w3dDebug.scene); if (s && s.traverse) s.traverse(o => { if (o.isMesh) n++; }); return n; })(),
  })).catch(() => ({}));
  console.log('INFO', JSON.stringify(info));
  console.log('ERRS', errs.length, errs.slice(0, 8));
  await browser.close();
})().catch(e => { console.log('FATAL', e.message); process.exit(2); });
