'use strict';
const { fetchJson } = require('./http');
const { cleanText, clipQuote } = require('../score');

async function search(opts) {
  const o = opts || {};
  const queries = (o.queries || []).slice(0, 3);
  const limit = Math.max(1, Math.min(o.limit || 20, 50));
  const out = [];
  for (const q of queries) {
    if (out.length >= limit) break;
    const url = 'https://mastodon.social/api/v2/search?type=statuses&limit=' + Math.min(20, limit) +
      '&q=' + encodeURIComponent(q);
    let data;
    try { data = await fetchJson(url, o); } catch (e) {
      if (e.status === 401 || e.status === 403) return out; // instance needs a token: degrade silently
      throw e;
    }
    for (const s of data.statuses || []) {
      const quote = clipQuote(s.content || '');
      if (!quote || !s.url) continue;
      out.push({
        id: 'masto-' + s.id, source: 'mastodon', url: s.url,
        author: (s.account && (s.account.acct || s.account.username)) || '',
        title: '', quote, postedAt: s.created_at || null, raw: {},
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}
module.exports = { name: 'mastodon', search };
