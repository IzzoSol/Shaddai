'use strict';
const { lead } = require('./http');
// Default Reddit path: search-engine discovery only. No unauthenticated
// reddit.com scraping, no logged-in pages. Link + snippet, date unknown.
async function search({ queries, limit, _webSearch }) {
  const webSearch = _webSearch || require('../../websearch').webSearch;
  const out = [];
  for (const q of queries) {
    const r = await webSearch('site:reddit.com ' + q, { limit: Math.min(10, limit || 10) });
    for (const hit of (r && r.results) || []) {
      if (!/^https:\/\/([^/]+\.)?reddit\.com\//i.test(hit.url || '')) continue;
      const user = /\/user\/([^/]+)/i.exec(hit.url);
      const item = lead('reddit-search', {
        id: hit.url, url: hit.url, author: user ? user[1] : 'reddit',
        title: hit.title, quote: hit.snippet || hit.title, postedAt: null,
      });
      if (item) out.push(item);
    }
  }
  return out;
}
module.exports = { name: 'websearch-reddit', enabled: () => true, search };
