'use strict';
const { fetchJson } = require('./http');
const { cleanText, clipQuote } = require('../score');

async function search(opts) {
  const o = opts || {};
  const queries = (o.queries || []).slice(0, 3);
  const limit = Math.max(1, Math.min(o.limit || 20, 50));
  const from = Math.floor(Date.now() / 1000) - (o.sinceDays || 14) * 86400;
  const out = [];
  for (const q of queries) {
    if (out.length >= limit) break;
    const url = 'https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=creation&site=stackoverflow' +
      '&q=' + encodeURIComponent(q) + '&fromdate=' + from + '&pagesize=' + Math.min(20, limit);
    const data = await fetchJson(url, o);
    if (data.quota_remaining !== undefined && data.quota_remaining <= 0) throw new Error('stackexchange quota exhausted');
    for (const it of data.items || []) {
      const quote = clipQuote(it.title || '');
      if (!quote || !it.link) continue;
      out.push({
        id: 'se-' + it.question_id, source: 'stackexchange', url: it.link,
        author: (it.owner && it.owner.display_name) || '', title: cleanText(it.title || ''),
        quote, postedAt: it.creation_date ? new Date(it.creation_date * 1000).toISOString() : null,
        raw: { tags: it.tags || [], quotaRemaining: data.quota_remaining },
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}
module.exports = { name: 'stackexchange', search };
