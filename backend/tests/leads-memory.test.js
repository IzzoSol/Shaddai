'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { authorHash, filterSuppressed, normalizeHandle } = require('../lib/leads/dedupe');

const NOW = Date.parse('2026-12-09T12:00:00Z');
let mem;
beforeAll(async () => {
  mem = await import(pathToFileURL(path.join(__dirname, '..', '..', 'public', 'leads', 'leads-memory.js')).href);
});

describe('Lead Desk slice 3 outreach memory', () => {
  test('sha1 and author hash match the backend exactly', () => {
    expect(mem.sha1Hex('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect(mem.sha1Hex('')).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect(mem.authorHash('HN', '@ShopOwner')).toBe(authorHash('hn', 'shopowner'));
    expect(normalizeHandle(' @ShopOwner ')).toBe('shopowner');
  });

  test('contacted author is hidden in the next sweep, hashes only', () => {
    const store = new mem.MemoryStore([], { now: () => NOW });
    store.markLead({ source: 'hn', author: 'shopowner' }, 'contacted', 'Replied 9 Dec');
    const payload = store.sweepPayload(NOW);
    expect(payload.suppressHashes).toEqual([authorHash('hn', 'shopowner')]);
    expect(JSON.stringify(payload)).not.toContain('shopowner');
    const { leads, suppressed } = filterSuppressed(
      [{ source: 'hn', author: 'ShopOwner' }, { source: 'hn', author: 'other' }], payload.suppressHashes);
    expect(suppressed).toBe(1);
    expect(leads).toHaveLength(1);
    const match = mem.matchLead({ source: 'hn', author: '@shopowner' }, store.entries, NOW);
    expect(match.hidden).toBe(true);
    expect(match.badge).toMatch(/Already contacted .* — hidden/);
    expect(mem.matchLead({ source: 'hn', author: 'newperson' }, store.entries, NOW).badge).toBe('New');
  });

  test('cooldown expiry brings a contacted author back', () => {
    const store = new mem.MemoryStore([], { now: () => NOW });
    store.add({ kind: 'author', status: 'contacted', source: 'hn', handle: 'a', cooldownDays: 90 });
    expect(mem.matchLead({ source: 'hn', author: 'a' }, store.entries, NOW + 89 * 86400000).hidden).toBe(true);
    const later = mem.matchLead({ source: 'hn', author: 'a' }, store.entries, NOW + 91 * 86400000);
    expect(later.hidden).toBe(false);
    expect(later.badge).toMatch(/cooldown over/);
    expect(store.suppressHashes(NOW + 91 * 86400000)).toEqual([]);
  });

  test('url, domain and phrase memory match', () => {
    const store = new mem.MemoryStore([], { now: () => NOW });
    store.bulkAdd([
      { kind: 'url', status: 'skipped', url: 'https://example.com/post/1?utm_source=x' },
      { kind: 'domain', status: 'ignored', domain: 'spam.example' },
      { kind: 'phrase', status: 'ignored', phrase: 'crypto giveaway' },
    ]);
    expect(mem.matchLead({ url: 'https://www.example.com/post/1/' }, store.entries, NOW).hidden).toBe(true);
    expect(mem.matchLead({ url: 'https://sub.spam.example/x' }, store.entries, NOW).hidden).toBe(true);
    expect(mem.matchLead({ quote: 'Join our Crypto Giveaway now' }, store.entries, NOW).hidden).toBe(true);
    expect(mem.matchLead({ url: 'https://example.com/other', quote: 'looking for help' }, store.entries, NOW).hidden).toBe(false);
  });

  test('undo restores state exactly over random op sequences', () => {
    let seed = 42;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (let trial = 0; trial < 25; trial++) {
      const store = new mem.MemoryStore([], { now: () => NOW });
      const snapshots = [JSON.stringify(store.entries)];
      for (let i = 0; i < 12; i++) {
        const pick = rand();
        if (pick < 0.5 || !store.entries.length) {
          store.add({ kind: 'author', status: 'contacted', source: 'hn', handle: 'user' + Math.floor(rand() * 5), why: 'w' + i });
        } else if (pick < 0.75) {
          store.edit(store.entries[0].id, { why: 'edited ' + i, cooldownDays: 30 });
        } else {
          store.remove(store.entries[store.entries.length - 1].id);
        }
        snapshots.push(JSON.stringify(store.entries));
      }
      for (let i = snapshots.length - 1; i > 0; i--) {
        expect(store.undo()).toBeTruthy();
        expect(JSON.stringify(store.entries)).toBe(snapshots[i - 1]);
      }
      expect(store.undo()).toBeNull();
    }
  });

  test('import/export round-trips and search finds entries', () => {
    const a = new mem.MemoryStore([], { now: () => NOW });
    a.bulkAdd([
      { kind: 'author', status: 'blocked', source: 'mastodon', handle: 'noisy', why: 'Spam' },
      { kind: 'domain', status: 'ignored', domain: 'junk.example', why: 'Ads' },
    ]);
    const b = new mem.MemoryStore([], { now: () => NOW });
    b.importJson(a.exportJson());
    expect(b.entries.map((e) => e.handle || e.domain).sort()).toEqual(['junk.example', 'noisy']);
    expect(b.search('spam')).toHaveLength(1);
    expect(b.search('mastodon')).toHaveLength(1);
    b.undo();
    expect(b.entries).toHaveLength(0);
  });

  test('history is capped at 50 and undo toast defaults to 10s', () => {
    const store = new mem.MemoryStore([], { now: () => NOW });
    for (let i = 0; i < 60; i++) store.add({ kind: 'phrase', status: 'ignored', phrase: 'phrase ' + i });
    expect(store.history.length).toBe(50);
    expect(mem.UNDO_TOAST_MS).toBe(10000);
    expect(mem.DEFAULT_COOLDOWN_DAYS).toBe(90);
  });

  test('memory module has no network or banned strings', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'leads', 'leads-memory.js'), 'utf8');
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|WebSocket/);
    expect(src).not.toMatch(/vercel|asimov/i);
    expect(src).not.toContain('sw-heal');
  });
});
