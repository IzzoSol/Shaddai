'use strict';
const { fetchJson, lead } = require('./http');
async function search({ queries, sinceDays, limit, signal, _fetchJson }) {
  const get = _fetchJson || fetchJson; const out = [];
  const since = Math.floor((Date.now() - (sinceDays || 30) * 864e5) / 1000);
  for (const q of queries) {
    const url = 'https://hn.algolia.com/api/v1/search_by_date?query=' + encodeURIComponent(q) +
      '&tags=(story,comment)&hitsPerPage=' + Math.min(20, limit || 10) + '&numericFilters=' + encodeURIComponent('created_at_i>' + since);
    const data = await get(url, { signal });
    for (const h of data.hits || []) {
      const item = lead('hn', {
        id: h.objectID, url: 'https://news.ycombinator.com/item?id=' + h.objectID,
        author: h.author, title: h.title || h.story_title || '',
        quote: h.comment_text || h.story_text || h.title || '',
        postedAt: h.created_at || null,
      });
      if (item) out.push(item);
    }
  }
  return out;
}
module.exports = { name: 'hn', enabled: () => true, search };
