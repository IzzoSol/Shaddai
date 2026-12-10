'use strict';
const { fetchJson, lead } = require('./http');
async function search({ queries, limit, signal, _fetchJson }) {
  const get = _fetchJson || fetchJson; const out = [];
  for (const q of queries) {
    const url = 'https://mastodon.social/api/v2/search?type=statuses&resolve=false&limit=' +
      Math.min(20, limit || 10) + '&q=' + encodeURIComponent(q);
    const data = await get(url, { signal });
    for (const s of data.statuses || []) {
      const item = lead('mastodon', {
        id: s.id, url: s.url, author: s.account && s.account.acct,
        title: '', quote: s.content, postedAt: s.created_at || null,
      });
      if (item) out.push(item);
    }
  }
  return out;
}
module.exports = { name: 'mastodon', enabled: () => true, search };
