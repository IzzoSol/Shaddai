'use strict';
const { fetchJson, lead } = require('./http');
async function search({ queries, sinceDays, limit, signal, _fetchJson }) {
  const get = _fetchJson || fetchJson; const out = [];
  const from = Math.floor((Date.now() - (sinceDays || 30) * 864e5) / 1000);
  for (const q of queries) {
    const url = 'https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=creation&site=stackoverflow' +
      '&pagesize=' + Math.min(20, limit || 10) + '&fromdate=' + from + '&q=' + encodeURIComponent(q);
    const data = await get(url, { signal });
    if (data.error_message) throw new Error('Stack Exchange: ' + data.error_message);
    for (const h of data.items || []) {
      const item = lead('stackexchange', {
        id: h.question_id, url: h.link, author: h.owner && h.owner.display_name,
        title: h.title, quote: h.title,
        postedAt: h.creation_date ? new Date(h.creation_date * 1000).toISOString() : null,
      });
      if (item) out.push(item);
    }
    if (data.quota_remaining !== undefined && data.quota_remaining <= 0) break;
  }
  return out;
}
module.exports = { name: 'stackexchange', enabled: () => true, search };
