'use strict';
const fs = require('fs');
const path = require('path');
const { buildQueries, scoreLead } = require('../lib/leads/score');
const { normalizeUrl, dedupeLeads, suppressHash } = require('../lib/leads/dedupe');
const { assertPublicHttpsUrl } = require('../lib/leads/sources/http');
const hn = require('../lib/leads/sources/hn');
const redditSearch = require('../lib/leads/sources/websearch-reddit');
const redditOauth = require('../lib/leads/sources/reddit-oauth');
const manual = require('../lib/leads/sources/manual');
const { runSweep, sourceStatus } = require('../lib/leads');

const brief = { what: 'lead tracking tool', who: 'small teams', problem: 'manual spreadsheet' };
const now = Date.parse('2026-12-09T12:00:00Z');
const fresh = new Date(now - 3 * 36e5).toISOString();
const lead = (quote, extra) => ({ source: 'hn', url: 'https://example.com/p', author: 'sam', title: '', quote, postedAt: fresh, ...(extra || {}) });

describe('scoring fixtures', () => {
  const cases = [
    ['Looking for a lead tracking tool, anyone recommend one?', 'high'],
    ['Any recommendations for tracking leads? Tired of a manual spreadsheet', 'high'],
    ['Alternative to our spreadsheet for lead tracking?', 'high'],
    ['How do you track leads without a spreadsheet?', 'high'],
    ['Is there a tool for lead tracking for small teams?', 'high'],
    ['Need a way to track leads, budget is ready this week', 'medium'],
    ['What do you use for lead tracking?', 'high'],
    ['Frustrated, manual lead tracking takes me hours', 'medium'],
    ['Looking for recommendations', 'high'],
    ['Anyone use a lead tool?', 'high'],
    ['Best way to track leads?', 'medium'],
    ['I built a lead tracking tool, check out my new app', 'low'],
    ['We are hiring a lead tracking specialist, apply now', 'low'],
    ['Giveaway: promo code for our tool', 'low'],
    ['Nice weather today', 'low'],
    ['Our team launched a thing', 'low'],
    ['Job opening, salary listed', 'low'],
    ['Random thought about spreadsheets', 'low'],
    ['Hello world', 'low'],
    ['Check out my new product for leads', 'low'],
    ['We launched lead tracking, official account here', 'low'],
    ['Any suggestions?', 'medium'],
    ['Searching for a lead tracking tool urgently, budget approved', 'high'],
    ['Switching from spreadsheets, need a replacement for lead tracking?', 'high'],
    ['Tired of manual work, anyone recommend a lead tracking tool?', 'high'],
    ['How do I track leads?', 'medium'],
  ];
  test.each(cases)('%s -> %s', (quote, bucket) => {
    expect(scoreLead(lead(quote), brief, now).intent).toBe(bucket);
  });
  test('reasons explain the score', () => {
    const r = scoreLead(lead('Anyone recommend a lead tracking tool?'), brief, now);
    expect(r.reasons.join(' ')).toMatch(/recommendation/);
    expect(r.score).toBeGreaterThanOrEqual(35);
  });
  test('unknown date gets no recency bonus and is flagged', () => {
    const r = scoreLead(lead('Anyone recommend a tool?', { postedAt: null }), brief, now);
    expect(r.reasons).toContain('date unknown');
  });
  test('hard drop unsafe content', () => {
    expect(scoreLead(lead('nsfw looking for a tool'), brief, now).hardDrop).toBe(true);
  });
  test('queries are generated from the brief', () => {
    const qs = buildQueries(brief);
    expect(qs.length).toBeGreaterThanOrEqual(6);
    expect(qs.join(' ')).toMatch(/lead tracking/);
  });
});

describe('dedupe and ssrf', () => {
  test('tracking params stripped', () => {
    expect(normalizeUrl('https://Example.com/a/?utm_source=x&b=1')).toBe('https://example.com/a?b=1');
  });
  test('exact and near duplicates removed', () => {
    const a = lead('looking for a lead tracking tool please help');
    const b = { ...a, url: 'https://example.com/p?utm_source=x' };
    const c = lead('looking for a lead tracking tool please help me', { url: 'https://example.com/q' });
    const { kept, duplicates } = dedupeLeads([a, b, c]);
    expect(kept).toHaveLength(1);
    expect(duplicates).toBe(2);
  });
  test('private urls blocked', () => {
    expect(() => assertPublicHttpsUrl('https://127.0.0.1/admin')).toThrow();
    expect(() => assertPublicHttpsUrl('http://example.com')).toThrow();
    expect(() => assertPublicHttpsUrl('https://169.254.169.254/latest')).toThrow();
  });
});

describe('adapters with fixtures, no network', () => {
  test('hn maps hits', async () => {
    const hits = await hn.search({ queries: ['x'], sinceDays: 7, limit: 5, _fetchJson: async () => ({ hits: [{ objectID: '1', author: 'sam', title: 'Looking for a tool', created_at: fresh }] }) });
    expect(hits[0].url).toMatch(/news\.ycombinator\.com/);
    expect(hits[0].postedAt).toBe(fresh);
  });
  test('reddit search keeps only reddit links, date unknown', async () => {
    const hits = await redditSearch.search({ queries: ['x'], limit: 5, _webSearch: async () => ({ results: [
      { url: 'https://www.reddit.com/r/smallbusiness/comments/1', title: 'Looking for a tool', snippet: 'anyone recommend?' },
      { url: 'https://example.com/nope', title: 'x', snippet: 'y' },
    ] }) });
    expect(hits).toHaveLength(1);
    expect(hits[0].postedAt).toBeNull();
  });
  test('reddit oauth off without env', async () => {
    expect(redditOauth.enabled({})).toBe(false);
    await expect(redditOauth.search({ queries: ['x'], _env: {} })).resolves.toEqual([]);
  });
  test('manual validates urls', async () => {
    const hits = await manual.search({ manual: [
      { url: 'https://example.com/post', quote: 'looking for a tool' },
      { url: 'https://127.0.0.1/post', quote: 'looking for a tool' },
    ] });
    expect(hits).toHaveLength(1);
  });
});

describe('sweep', () => {
  test('no-key sweep works, weak dropped and counted, suppress hashes honoured', async () => {
    const r = await runSweep(
      { brief, sources: ['manual'], manual: [
        { url: 'https://example.com/a', author: 'sam', quote: 'Looking for a lead tracking tool, anyone recommend one? Tired of manual spreadsheet' },
        { url: 'https://example.com/b', author: 'kim', quote: 'nice day' },
        { url: 'https://example.com/c', author: 'blocked', quote: 'Looking for a lead tracking tool, anyone recommend?' },
      ], suppressHashes: [suppressHash('manual', 'blocked')] },
    );
    expect(r.ok).toBe(true);
    expect(r.leads).toHaveLength(1);
    expect(r.leads[0].url).toBeTruthy();
    expect(r.leads[0].quote).toBeTruthy();
    expect(r.skipped.weak).toBe(1);
    expect(r.skipped.suppressed).toBe(1);
    expect(r.sourcesTried[0]).toMatchObject({ name: 'manual', ok: true });
  });
  test('source status is honest about off sources', () => {
    const s = Object.fromEntries(sourceStatus().map((x) => [x.name, x.enabled]));
    expect(s.hn).toBe(true);
    expect(s.bluesky).toBe(false);
  });
  test('draft-first: no send/post calls in lead desk files', () => {
    const dir = path.join(__dirname, '..', 'lib', 'leads');
    const files = [];
    (function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(p); } })(dir);
    const text = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(text).not.toMatch(/sendMail|sendMessage|createPost|submitPost|\/api\/submit|chat\.postMessage/);
    expect(text).not.toMatch(/vercel|asimov/i);
  });
});
