'use strict';
// OPTIONAL, OFF by default. Enabled only when Izzo supplies approved
// credentials via env (LEADS_REDDIT_CLIENT_ID/SECRET/USERNAME). Read-only.
const { clipQuote, cleanText } = require('../score');
const { UA } = require('./http');

function enabled(env) {
  const e = env || process.env;
  return Boolean(e.LEADS_REDDIT_CLIENT_ID && e.LEADS_REDDIT_CLIENT_SECRET && e.LEADS_REDDIT_USERNAME);
}
async function search(opts) {
  const o = opts || {};
  if (!enabled(o.env)) return [];
  const e = o.env || process.env;
  const doFetch = o.fetchImpl || globalThis.fetch;
  const basic = Buffer.from(e.LEADS_REDDIT_CLIENT_ID + ':' + e.LEADS_REDDIT_CLIENT_SECRET).toString('base64');
  const tokenRes = await doFetch('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    signal: AbortSignal.timeout(5000),
    headers: { authorization: 'Basic ' + basic, 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!tokenRes.ok) throw new Error('reddit oauth HTTP ' + tokenRes.status);
  const token = (await tokenRes.json()).access_token;
  const out = [];
  const limit = Math.max(1, Math.min(o.limit || 20, 50));
  for (const q of (o.queries || []).slice(0, 2)) {
    const res = await doFetch('https://oauth.reddit.com/search.json?sort=new&limit=' + Math.min(25, limit) +
      '&q=' + encodeURIComponent(q), {
      method: 'GET', signal: AbortSignal.timeout(5000),
      headers: { authorization: 'Bearer ' + token, 'user-agent': UA },
    });
    if (res.status === 429) throw new Error('rate limited (429)');
    if (!res.ok) throw new Error('reddit search HTTP ' + res.status);
    const data = await res.json();
    for (const child of ((data.data || {}).children || [])) {
      const p = child.data || {};
      const quote = clipQuote(p.selftext || p.title || '');
      if (!quote || !p.permalink) continue;
      out.push({
        id: 'reddit-' + p.id, source: 'reddit-oauth',
        url: 'https://www.reddit.com' + p.permalink, author: p.author || '',
        title: cleanText(p.title || ''), quote,
        postedAt: p.created_utc ? new Date(p.created_utc * 1000).toISOString() : null,
        raw: { community: p.subreddit ? 'r/' + p.subreddit : null },
      });
      if (out.length >= limit) break;
    }
  }
  return out;
}
module.exports = { name: 'reddit-oauth', search, enabled };
