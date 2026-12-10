'use strict';
const { fetchJson } = require('./http');
const { cleanText, clipQuote } = require('../score');

async function search(opts) {
  const o = opts || {};
  const queries = (o.queries || []).slice(0, 4);
  const limit = Math.max(1, Math.min(o.limit || 20, 50));
  const since = Math.floor(Date.now() / 1000) - (o.sinceDays || 14) * 86400;
  const out = [];
  for (const q of queries) {
    if (out.length >= limit) break;
    const url = 'https://hn.algolia.com/api/v1/search_by_date?query=' + encodeURIComponent(q) +
      '&tags=(story,comment)&hitsPerPage=' + Math.min(20, limit) +
      '&numericFilters=' + encodeURIComponent('created_at_i>' + since);
    const data = await fetchJson(url, o);
    for (const h of data.hits || []) {
      const quote = clipQuote(h.comment_text || h.story_text || h.title || '');
      if (!quote) continue;
      out.push({
        id: 'hn-' + h.objectID, source: 'hn',
        url: 'https://news.ycombinator.com/item?id=' + h.objectID,
        author: h.author || '', title: cleanText(h.title || h.story_title || ''),
        quote, postedAt: h.created_at || null, raw: { objectID: h.objectID },
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}
module.exports = { name: 'hn', search };
