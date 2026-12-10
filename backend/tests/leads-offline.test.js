const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const FILES = [
  'public/leads/leads-sw.js',
  'public/leads/leads-install.js',
  'public/leads/offline.html',
  'public/leads/leads-manifest.json',
];

/* Load the service worker in a sandbox with mocked Cache Storage. */
function loadServiceWorker({ cacheNames = [], cached = {}, fetchImpl } = {}) {
  const listeners = {};
  const deleted = [];
  const added = [];
  const puts = [];
  const skipWaiting = jest.fn();
  const claim = jest.fn(() => Promise.resolve());
  const cache = {
    add: jest.fn((url) => { added.push(url); return Promise.resolve(); }),
    match: jest.fn((req) => {
      const key = typeof req === 'string' ? req : new URL(req.url).pathname;
      return Promise.resolve(cached[key] || cached[req] || undefined);
    }),
    put: jest.fn((req) => { puts.push(req); return Promise.resolve(); }),
  };
  const sandbox = {
    console, URL, Promise,
    fetch: fetchImpl || jest.fn(() => Promise.resolve({ ok: true, clone() { return this; } })),
    caches: {
      open: jest.fn(() => Promise.resolve(cache)),
      keys: jest.fn(() => Promise.resolve(cacheNames)),
      delete: jest.fn((name) => { deleted.push(name); return Promise.resolve(true); }),
      match: cache.match,
    },
  };
  sandbox.self = {
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting,
    clients: { claim },
    location: { origin: 'https://example.test' },
  };
  vm.createContext(sandbox);
  vm.runInContext(read('public/leads/leads-sw.js'), sandbox);
  return { listeners, deleted, added, puts, skipWaiting, claim, cache, fetch: sandbox.fetch };
}

function dispatch(listeners, type, event = {}) {
  const waits = [];
  let responded;
  listeners[type]({
    waitUntil: (p) => waits.push(p),
    respondWith: (p) => { responded = p; },
    ...event,
  });
  return { waits, responded };
}

describe('Lead Desk slice 7 service worker', () => {
  test('install precaches the shell under leads-shell-v1, no skipWaiting', async () => {
    const sw = loadServiceWorker();
    const { waits } = dispatch(sw.listeners, 'install');
    await Promise.all(waits);
    expect(sw.added).toEqual(expect.arrayContaining([
      'index.html', 'leads.css', 'leads.js', 'leads-db.js',
      'leads-install.js', 'leads-manifest.json', 'offline.html', 'icons/icon.svg',
    ]));
    expect(sw.skipWaiting).not.toHaveBeenCalled();
  });

  test('activate deletes only old leads- caches, never other caches', async () => {
    const sw = loadServiceWorker({
      cacheNames: ['leads-shell-v0', 'leads-shell-v1', 'someone-elses-cache'],
    });
    const { waits } = dispatch(sw.listeners, 'activate');
    await Promise.all(waits);
    expect(sw.deleted).toEqual(['leads-shell-v0']);
    expect(sw.claim).toHaveBeenCalled();
  });

  test('API requests are network-only and never cached', async () => {
    const sw = loadServiceWorker();
    const request = { method: 'GET', mode: 'cors', url: 'https://example.test/api/leads/sources' };
    const { responded } = dispatch(sw.listeners, 'fetch', { request });
    await responded;
    expect(sw.fetch).toHaveBeenCalledWith(request);
    expect(sw.puts).toEqual([]);
    expect(sw.cache.match).not.toHaveBeenCalled();
  });

  test('requests outside /leads/ are not handled (scope guard)', () => {
    const sw = loadServiceWorker();
    for (const url of ['https://example.test/', 'https://example.test/dashboard']) {
      const { responded } = dispatch(sw.listeners, 'fetch', {
        request: { method: 'GET', mode: 'navigate', url },
      });
      expect(responded).toBeUndefined();
    }
  });

  test('offline navigation falls back to saved shell, then offline.html', async () => {
    const offlineFetch = jest.fn(() => Promise.reject(new Error('offline')));
    const shell = { body: 'shell' };
    const sw = loadServiceWorker({ cached: { 'index.html': shell }, fetchImpl: offlineFetch });
    const nav = { method: 'GET', mode: 'navigate', url: 'https://example.test/leads/' };
    await expect(dispatch(sw.listeners, 'fetch', { request: nav }).responded)
      .resolves.toBe(shell);

    const offlinePage = { body: 'offline' };
    const sw2 = loadServiceWorker({ cached: { 'offline.html': offlinePage }, fetchImpl: offlineFetch });
    await expect(dispatch(sw2.listeners, 'fetch', { request: nav }).responded)
      .resolves.toBe(offlinePage);
  });

  test('shell assets are stale-while-revalidate', async () => {
    const cachedResponse = { body: 'cached css' };
    const sw = loadServiceWorker({ cached: { '/leads/leads.css': cachedResponse } });
    const request = { method: 'GET', mode: 'cors', url: 'https://example.test/leads/leads.css' };
    await expect(dispatch(sw.listeners, 'fetch', { request }).responded)
      .resolves.toBe(cachedResponse);
    expect(sw.fetch).toHaveBeenCalledWith(request);
  });

  test('update applies only on SKIP_WAITING message (user tap)', () => {
    const sw = loadServiceWorker();
    dispatch(sw.listeners, 'message', { data: { type: 'OTHER' } });
    expect(sw.skipWaiting).not.toHaveBeenCalled();
    dispatch(sw.listeners, 'message', { data: { type: 'SKIP_WAITING' } });
    expect(sw.skipWaiting).toHaveBeenCalledTimes(1);
  });
});

describe('Lead Desk slice 7 manifest + install wiring', () => {
  test('manifest is finalised: standalone, shortcuts, share target', () => {
    const manifest = JSON.parse(read('public/leads/leads-manifest.json'));
    expect(manifest).toMatchObject({
      name: 'Shaddai Lead Desk', short_name: 'Lead Desk', id: '/leads/',
      start_url: '/leads/?source=pwa', scope: '/leads/', display: 'standalone',
      theme_color: '#071018', background_color: '#071018',
    });
    expect(manifest.icons.map((i) => i.sizes)).toEqual(
      expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    expect(manifest.shortcuts.map((s) => s.name)).toEqual(['New sweep', 'Review drafts']);
    expect(manifest.share_target).toMatchObject({
      action: '/leads/', method: 'GET',
      params: { title: 'shared_title', text: 'shared_text', url: 'shared_url' },
    });
  });

  test('install helper: scoped registration, prompt, iOS card, offline queue', () => {
    const js = read('public/leads/leads-install.js');
    expect(js).toContain("register('/leads/leads-sw.js', { scope: '/leads/' })");
    expect(js).toContain('beforeinstallprompt');
    expect(js).toContain('Install Lead Desk');
    expect(js).toContain('Add to Home Screen');
    expect(js).toContain('appinstalled');
    expect(js).toContain('display-mode: standalone');
    expect(js).toContain('Offline — showing saved leads; sweeps need a connection.');
    expect(js).toContain('Run when back online');
    expect(js).toContain('New version ready — Reload');
    // Queued sweep must never auto-run on reconnect.
    const onlineHandler = js.split("addEventListener('online'")[1].split('});')[0];
    expect(onlineHandler).not.toContain('onRunSweep();\n    } else');
    expect(js).toContain("['Run sweep', () => { sweepQueued = false; hideBar(); onRunSweep(); }]");
  });

  test('share target helpers parse and build an honest manual lead', async () => {
    const code = read('public/leads/leads-install.js').replace(/^export /gm, '');
    const sandbox = { console, URLSearchParams, Date };
    vm.createContext(sandbox);
    vm.runInContext(
      `${code}\n;globalThis.__api = { parseShareTarget, manualLeadFromShare, handleShareTarget, isIosSafari };`,
      sandbox
    );
    const api = sandbox.__api;
    expect(api.parseShareTarget('')).toBeNull();
    const share = api.parseShareTarget('?shared_title=Hi&shared_text=need%20a%20tool&shared_url=https%3A%2F%2Fexample.test%2Fp');
    expect({ ...share }).toEqual({ title: 'Hi', text: 'need a tool', url: 'https://example.test/p' });
    const lead = api.manualLeadFromShare(share, new Date('2026-12-10T00:00:00Z'));
    expect(lead).toMatchObject({ source: 'manual', quote: 'need a tool', postedAt: null, example: false });

    const saved = [];
    const declined = await api.handleShareTarget({
      search: '?shared_text=x', confirmShare: () => false,
      saveLead: async (l) => saved.push(l),
    });
    expect(declined).toBeNull();
    expect(saved).toEqual([]);
    const accepted = await api.handleShareTarget({
      search: '?shared_text=x', confirmShare: () => true,
      saveLead: async (l) => saved.push(l),
    });
    expect(accepted.source).toBe('manual');
    expect(saved).toHaveLength(1);
    expect(api.isIosSafari({ userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit Safari/604.1' })).toBe(true);
    expect(api.isIosSafari({ userAgent: 'Mozilla/5.0 (Linux; Android) Chrome/120 Safari/537.36' })).toBe(false);
  });

  test('no shared-file change, no banned strings, no third-party send path', () => {
    const all = FILES.map(read).join('\n');
    expect(all).not.toContain(['sw', 'heal'].join('-'));
    expect(all).not.toMatch(new RegExp(['ver' + 'cel', 'asi' + 'mov'].join('|'), 'i'));
    expect(all).not.toMatch(/sendBeacon|XMLHttpRequest|\.post\s*\(/i);
    expect(read('public/leads/offline.html'))
      .toContain('Offline — showing saved leads; sweeps need a connection');
  });
});
