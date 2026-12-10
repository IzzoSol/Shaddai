'use strict';
const fs = require('fs');
const path = require('path');
const { scoreLead, buildQueries } = require('../lib/leads/score');
const { dedupeLeads, normalizeUrl, assertPublicUrl, jaccard } = require('../lib/leads/dedupe');
const { runSweep, sourceStatus } = require('../lib/leads');
const hn = require('../lib/leads/sources/hn');
const websearchReddit = require('../lib/leads/sources/websearch-reddit');
const redditOauth = require('../lib/leads/sources/reddit-oauth');
const manual = require('../lib/leads/sources/manual');

const NOW = new Date('2026-12-09T12:00:00Z').getTime();
const brief = { sell: 'lead tracking for small shops', problem: 'manual spreadsheet tracking' };
const recent = new Date(NOW - 3 * 3600000).toISOString();
const old = new Date(NOW - 90 * 86400000).toISOString();

const fixtures = [
  ['Looking for a lead tracking tool for my small shop, any recommendations?', 'high'],
  ['Anyone recommend software to replace our manual spreadsheet tracking?', 'high'],
  ['Is there a tool for tracking leads? Tired of spreadsheets, need a way to organize this', 'high'],
  ['Alternative to our current lead tracker? Budget is set, need to switch this week', 'high'],
  ['How do you track customer leads? We use a manual spreadsheet and it is painful', 'high'],
  ['Need a way to manage shop leads, anyone use anything good?', 'high'],
  ['Recommend a simple tracking app please, urgent', 'high'],
  ['Looking for help organizing leads', 'medium'],
  ['What do people use for lead tracking?', 'low'],
  ['Our shop had a busy Saturday with lots of customers', 'low'],
  ['I built a lead tracking tool, check out my new app', 'low'],
  ['We are hiring a sales rep, apply now, send your resume', 'low'],
  ['Giveaway: free tokens for everyone who shares this', 'low'],
  ['Looking for a job in sales, open to work', 'low'],
  ['Check out my product for lead tracking, launched today', 'low'],
  ['Anyone tried the new coffee place downtown?', 'low'],
  ['Tired of manual spreadsheet tracking for leads, is there a tool?', 'high'],
  ['Frustrated with tracking leads in spreadsheets, need help', 'high'],
  ['Switching from spreadsheets, looking for lead tracking recommendations', 'high'],
  ['How do you handle lead follow-ups in a small shop?', 'medium'],
  ['Budget approved: looking for lead tracking software, paying monthly', 'high'],
  ['Manual process for leads is breaking, anyone recommend a fix?', 'high'],
  ['Just a photo of our shop window display', 'low'],
  ['We made a tracking dashboard for ourselves, my startup ships it', 'low'],
  ['Need a tool to track leads before Friday, urgent, budget ready', 'high'],
  ['Is there an app for small shop lead tracking?', 'medium'],
];

describe('lead scoring fixtures', () => {
  test.each(fixtures)('%s -> %s', (quote, bucket) => {
    const r = scoreLead({ quote, url: 'https://example.com/p', postedAt: recent }, brief, NOW);
    expect(r.intent).toBe(bucket);
    expect(r.reasons.length).toBeGreaterThan(0);
  });
  test('old posts lose recency and are flagged', () => {
    const r = scoreLead({ quote: 'Looking for lead tracking recommendations?', url: 'https://example.com', postedAt: old }, brief, NOW);
    expect(r.reasons.join(' ')).toMatch(/older than 60 days/);
  });
  test('unknown date gets no bonus and says date unknown', () => {
    const r = scoreLead({ quote: 'Looking for lead tracking?', url: 'https://example.com', postedAt: null }, brief, NOW);
    expect(r.reasons).toContain('date unknown');
  });
  test('queries are generated from the brief', () => {
    const qs = buildQueries(brief);
    expect(qs.length).toBeGreaterThanOrEqual(6);
    expect(qs.join(' ')).toMatch(/looking for/);
  });
});

describe('dedupe and ssrf', () => {
  test('normalizes tracking params', () => {
    expect(normalizeUrl('https://www.example.com/p/?utm_source=x&a=1')).toBe('https://example.com/p?a=1');
  });
  test('private hosts rejected', () => {
    expect(() => assertPublicUrl('http://127.0.0.1/admin')).toThrow(/private/);
    expect(() => assertPublicUrl('http://192.168.1.1/')).toThrow(/private/);
    expect(() => assertPublicUrl('http://10.0.0.5/')).toThrow(/private/);
  });
  test('exact and near duplicates collapse', () => {
    const a = { url: 'https://example.com/1', quote: 'looking for lead tracking tool recommendations please help' };
    const b = { url: 'https://example.com/1?utm_source=x', quote: a.quote };
    const c = { url: 'https://example.com/2', quote: 'looking for lead tracking tool recommendations please help now' };
    expect(jaccard(a.quote, c.quote)).toBeGreaterThanOrEqual(0.8);
    const r = dedupeLeads([a, b, c]);
    expect(r.leads).toHaveLength(1);
    expect(r.duplicate).toBe(2);
  });
});

function fakeFetch(map) {
  return async (url) => {
    for (const [needle, body] of Object.entries(map)) {
      if (String(url).includes(needle)) {
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => body };
      }
    }
    return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
  };
}

describe('adapters with recorded fixtures (no network)', () => {
  test('hn maps hits with real dates', async () => {
    const fetchImpl = fakeFetch({ 'hn.algolia.com': { hits: [
      { objectID: '1', author: 'sam', title: 'Ask HN', comment_text: 'Looking for lead tracking?', created_at: recent },
    ] } });
    const hits = await hn.search({ queries: ['lead tracking'], limit: 5, fetchImpl });
    expect(hits[0]).toMatchObject({ source: 'hn', author: 'sam', postedAt: recent });
    expect(hits[0].url).toContain('news.ycombinator.com/item?id=1');
  });
  test('429 surfaces as an error, not fake leads', async () => {
    const fetchImpl = async () => ({ ok: false, status: 429, headers: { get: () => '60' }, json: async () => ({}) });
    await expect(hn.search({ queries: ['x'], fetchImpl })).rejects.toThrow(/429/);
  });
  test('reddit discovery keeps only reddit links and null dates', async () => {
    const webSearchImpl = async () => ({ ok: true, results: [
      { title: 'Need a tracker', snippet: 'looking for lead tracking help', url: 'https://www.reddit.com/r/smallbusiness/comments/abc/x/' },
      { title: 'Other', snippet: 'nope', url: 'https://example.com/x' },
    ] });
    const hits = await websearchReddit.search({ queries: ['lead tracking'], webSearchImpl });
    expect(hits).toHaveLength(1);
    expect(hits[0].postedAt).toBeNull();
    expect(hits[0].raw.community).toBe('r/smallbusiness');
  });
  test('reddit oauth is off without env credentials', async () => {
    expect(redditOauth.enabled({})).toBe(false);
    await expect(redditOauth.search({ queries: ['x'], env: {} })).resolves.toEqual([]);
  });
  test('manual lead validates url and quote', () => {
    expect(manual.fromManual({ url: 'https://example.com/p', quote: 'need help' }).source).toBe('manual');
    expect(() => manual.fromManual({ url: 'http://127.0.0.1/x', quote: 'hi' })).toThrow(/private/);
  });
});

describe('sweep engine', () => {
  test('no-key sweep returns scored leads, dropped weak, honest source report', async () => {
    const adapters = {
      hn: { search: async () => [
        { id: '1', source: 'hn', url: 'https://news.ycombinator.com/item?id=1', author: 'sam', title: '', quote: 'Looking for lead tracking recommendations? Tired of manual spreadsheet tracking', postedAt: recent },
        { id: '2', source: 'hn', url: 'https://news.ycombinator.com/item?id=2', author: 'jo', title: '', quote: 'Nice weather today', postedAt: recent },
        { id: '3', source: 'hn', url: '', author: 'x', title: '', quote: 'no url here', postedAt: recent },
      ] },
      mastodon: { search: async () => { throw new Error('HTTP 503'); } },
    };
    const r = await runSweep({ brief, sources: ['hn', 'mastodon'] }, { adapters });
    expect(r.leads).toHaveLength(1);
    expect(r.leads[0].url).toBeTruthy();
    expect(r.leads[0].quote).toBeTruthy();
    expect(r.leads[0].reasons.length).toBeGreaterThan(0);
    expect(r.skipped.weak).toBe(1);
    expect(r.dropped).toHaveLength(1);
    expect(r.sourcesTried).toEqual([
      { name: 'hn', ok: true, count: 2 },
      { name: 'mastodon', ok: false, count: 0, error: 'HTTP 503' },
    ]);
  });
  test('suppressed author hashes hide leads', async () => {
    const { sha1 } = require('../lib/leads/dedupe');
    const adapters = { hn: { search: async () => [
      { id: '1', source: 'hn', url: 'https://example.com/1', author: 'Sam', title: '', quote: 'Looking for lead tracking recommendations?', postedAt: recent },
    ] } };
    const r = await runSweep({ brief, sources: ['hn'], suppressHashes: [sha1('hn:sam')] }, { adapters });
    expect(r.leads).toHaveLength(0);
    expect(r.skipped.suppressed).toBe(1);
  });
  test('source status is honest about off sources', () => {
    const s = sourceStatus({});
    expect(s.find((x) => x.name === 'reddit-oauth').enabled).toBe(false);
    expect(s.find((x) => x.name === 'bluesky').enabled).toBe(false);
    expect(s.find((x) => x.name === 'hn').enabled).toBe(true);
  });
});

describe('draft-first guard', () => {
  test('no third-party send/post code paths in leads backend', () => {
    const root = path.join(__dirname, '..', 'lib', 'leads');
    const files = [];
    (function walk(dir) {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(path.join(dir, e.name));
        else if (e.name.endsWith('.js')) files.push(path.join(dir, e.name));
      }
    })(root);
    const banned = /(sendMail|sendMessage|postTweet|createPost|replyTo|sendDm|sendDM|\.post\(['"]https?:)/;
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      expect({ file: path.basename(f), hit: banned.test(text) }).toEqual({ file: path.basename(f), hit: false });
      expect(text).not.toMatch(/vercel|asimov/i);
    }
  });
});
