'use strict';
const fs = require('fs');
const path = require('path');

const leadsDir = path.join(__dirname, '..', '..', 'public', 'leads');
const compare = fs.readFileSync(path.join(leadsDir, 'compare.html'), 'utf8');
const llms = fs.readFileSync(path.join(leadsDir, 'llms.txt'), 'utf8');
const sitemap = fs.readFileSync(path.join(leadsDir, 'sitemap-leads.txt'), 'utf8');

describe('lead desk compare page + llms.txt', () => {
  test('compare page credits the rival first and dates its facts', () => {
    expect(compare).toMatch(/What studio by sharenow does well/);
    expect(compare.indexOf('does well')).toBeLessThan(compare.indexOf('Side by side'));
    expect(compare).toContain('2026-12-10');
  });

  test('pricing facts match the checked values', () => {
    expect(compare).toContain('$50/month');
    expect(compare).toContain('$500/year');
    expect(compare).toMatch(/7 days free|7-day free/);
  });

  test('every external claim carries data-source and data-checked', () => {
    const claims = compare.match(/data-source="https:\/\/[^"]+"/g) || [];
    const checked = compare.match(/data-checked="\d{4}-\d{2}-\d{2}"/g) || [];
    expect(claims.length).toBeGreaterThanOrEqual(4);
    expect(checked.length).toBe(claims.length);
  });

  test('internal links resolve to shipped lead-desk paths', () => {
    const internal = [...compare.matchAll(/href="(\/leads\/[^"]*)"/g)].map((m) => m[1]);
    expect(internal.length).toBeGreaterThan(0);
    for (const href of internal) {
      expect(['/leads/', '/leads/compare.html', '/leads/llms.txt']).toContain(href);
    }
    expect(sitemap).toContain('/leads/compare.html');
    expect(sitemap).toContain('/leads/llms.txt');
  });

  test('no banned wording in page or llms.txt', () => {
    const banned = ['asi' + 'mov', 'ver' + 'cel', 'part' + 'ner', 'offi' + 'cial', 'guaran' + 'tee'];
    const re = new RegExp(banned.join('|'), 'i');
    expect(compare).not.toMatch(re);
    expect(llms).not.toMatch(re);
  });

  test('llms.txt states limits and the never-send rule', () => {
    expect(llms).toMatch(/never sends/i);
    expect(llms).toMatch(/does NOT do/);
    expect(llms).toContain('Example format — not real people');
    expect(llms).toContain('2026-12-10');
  });

  test('page is accessible basics: lang, title, viewport, one h1', () => {
    expect(compare).toContain('<html lang="en">');
    expect(compare).toMatch(/<title>[^<]+<\/title>/);
    expect(compare).toContain('name="viewport"');
    expect((compare.match(/<h1>/g) || []).length).toBe(1);
  });
});
