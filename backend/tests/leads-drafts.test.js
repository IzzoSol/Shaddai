'use strict';
const fs = require('fs'); const path = require('path');
const { generateDrafts, cleanDraft, safetyChecks, xReplyDraft, transition } = require('../lib/leads/drafts');
const lead = { id: 'l1', quote: 'Looking for a simpler way to track follow-ups in a spreadsheet', problemTag: 'manual tracking', url: 'https://x.com/someone/status/1234567890' };
describe('lead desk drafts', () => {
  test('3 variants reference quote id, labelled template', () => {
    const d = generateDrafts(lead, { offer: 'Lead Desk' });
    expect(d).toHaveLength(3); d.forEach((v) => { expect(v.quoteRef).toBe('l1'); expect(v.label).toBe('template draft'); expect(v.text.length).toBeGreaterThan(10); });
  });
  test('strips CA/base58, unapproved URLs, hype', () => {
    const ca = 'So11111111111111111111111111111111111111112';
    expect(cleanDraft(`guaranteed 100x ${ca} https://evil.example/x`)).not.toMatch(/guaranteed|100x|evil|So111/);
  });
  test('x draft <=280 and intent only for X posts', () => {
    const x = xReplyDraft(lead, 'a'.repeat(400));
    expect(x.text.length).toBeLessThanOrEqual(280); expect(x.intentUrl).toContain('in_reply_to=1234567890');
    expect(xReplyDraft({ url: 'https://news.ycombinator.com/item?id=1' }, 'hi').intentUrl).toBeNull();
  });
  test('approve required before copy/open, no bypass state', () => {
    const d = generateDrafts(lead)[0];
    expect(() => transition(d, 'Copied/Opened')).toThrow(/Approve/);
    expect(transition(transition(d, 'Approved'), 'Copied/Opened').state).toBe('Copied/Opened');
  });
  test('safety checks flag price/claim/links', () => {
    const c = safetyChecks('Best proven results for $50 https://x.example');
    expect(c.every((x) => x.warn)).toBe(true);
  });
  test('no send/post network calls in slice files', () => {
    for (const f of ['../lib/leads/drafts.js', '../../public/leads/leads-queue.js']) {
      const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
      expect(src).not.toMatch(/fetch\(|axios|sendMail|postTweet|api\.x\.com|oauth.*post/i);
      expect(src).not.toMatch(/vercel|asimov/i);
    }
  });
});
