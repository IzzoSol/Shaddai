'use strict';
// Default Reddit path: search-engine discovery only (link + snippet).
// No unauthenticated reddit.com scraping, no logged-in pages, ever.
const { cleanText, clipQuote } = require('../score');

async function search(opts) {
  const o = opts || {};
  const webSearch = o.webSearchImpl || require('../../websearch').webSearch;
  const queries = (o.queries || []).slice(0, 3);
  const limit = Math.max(1, Math.min(o.limit || 20, 50));
  const out = [];
  for (const q of queries) {
    if (out.length >= limit) break;
    const r = await webSearch('site:reddit.com "' + q + '"', { limit: Math.min(10, limit) });
    for (const hit of (r && r.results) || []) {
      if (!/^https:\/\/(www\.|old\.)?reddit\.com\//i.test(hit.url || '')) continue;
      const quote = clipQuote(hit.snippet || hit.title || '');
      if (!quote) continue;
      const sub = /reddit\.com\/r\/([^/]+)/i.exec(hit.url);
      const user = /reddit\.com\/user\/([^/]+)/i.exec(hit.url);
      out.push({
        id: 'reddit-search-' + out.length + '-' + Buffer.from(hit.url).toString('hex').slice(0, 12),
        source: 'websearch-reddit', url: hit.url,
        author: user ? user[1] : '', title: cleanText(hit.title || ''),
        quote, postedAt: null, // snippet dates are not reliable: never fake one
        raw: { community: sub ? 'r/' + sub[1] : null },
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}
module.exports = { name: 'websearch-reddit', search };
