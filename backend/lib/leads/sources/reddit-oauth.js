'use strict';
const { fetchJson, lead, UA } = require('./http');
// Optional, OFF unless approved credentials are supplied via env vars.
function enabled(env) {
  const e = env || process.env;
  return Boolean(e.LEADS_REDDIT_CLIENT_ID && e.LEADS_REDDIT_CLIENT_SECRET && e.LEADS_REDDIT_USERNAME);
}
async function search({ queries, limit, signal, _fetchJson, _env }) {
  if (!enabled(_env)) return [];
  const e = _env || process.env; const get = _fetchJson || fetchJson;
  const basic = Buffer.from(e.LEADS_REDDIT_CLIENT_ID + ':' + e.LEADS_REDDIT_CLIENT_SECRET).toString('base64');
  const token = await get('https://www.reddit.com/api/v1/access_token', {
    signal, method: 'POST', body: 'grant_type=client_credentials',
    headers: { authorization: 'Basic ' + basic, 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA },
  });
  const out = [];
  for (const q of queries) {
    const data = await get('https://oauth.reddit.com/search?sort=new&limit=' + Math.min(25, limit || 10) + '&q=' + encodeURIComponent(q), {
      signal, headers: { authorization: 'Bearer ' + token.access_token, 'user-agent': UA },
    });
    for (const child of ((data.data || {}).children || [])) {
      const d = child.data || {};
      const item = lead('reddit-oauth', {
        id: d.id, url: 'https://www.reddit.com' + d.permalink, author: d.author,
        title: d.title, quote: d.selftext || d.title,
        postedAt: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : null,
      });
      if (item) out.push(item);
    }
  }
  return out;
}
module.exports = { name: 'reddit-oauth', enabled, search };
