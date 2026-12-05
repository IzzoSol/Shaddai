'use strict';
/* agent-proof-passport.test.js — Proof Passport + pricing-honesty tests (2026-11-30).
 * Run: node backend/agent-proof-passport.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const {
  proofRegistry, validateRegistryEntry, creatorSplit, buildEmbedSnippet,
  createQuote, issueReceipt, verifyPassport, createProofPassportService
} = require('./lib/agent-proof-passport');
const { makeAgentProofRouter } = require('./agent-proof-routes');
const { JsonStore } = require('./lib/json-store');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

(async () => {
  console.log('agent-proof-passport (2026-11-30)');
  let clock = Date.parse('2026-11-30T10:00:00Z');
  const now = () => clock;
  const secret = 'test-secret-that-is-at-least-32-bytes-long';

  // Registry honesty
  const reg = proofRegistry();
  check('registry entries all validate', reg.entries.every((e) => e.valid));
  check('no LIVE claim without live evidence', reg.entries.every((e) => e.label !== 'LIVE'));
  check('LIVE entry without evidence is refused', validateRegistryEntry({ id: 'x', label: 'LIVE' }).ok === false);
  check('registry covers every revenue stream', ['subscriptions', 'cost-before-charge', 'creator-sales-95', 'world-tickets', 'skills-marketplace', 'embeds', 'voice-studio', 'forge-3d', 'tool-calls-mcp'].every((id) => reg.entries.some((e) => e.id === id)));

  // Creator split
  const split = creatorSplit(100);
  check('creator split 95/5 on 100 Sparks', split.creatorSparks === 95 && split.platformSparks === 5);
  check('creator split rejects negative price', creatorSplit(-1).ok === false);

  // Embed snippet
  const embed = buildEmbedSnippet({ agentId: 'op-1', origin: 'https://example.com', mode: 'agent' });
  check('embed snippet generated + SIM-labelled', embed.ok && embed.label === 'SIM' && embed.snippet.includes('data-shaddai-label="SIM"'));
  check('embed refuses non-https public origin', buildEmbedSnippet({ agentId: 'op-1', origin: 'http://example.com' }).ok === false);

  // Quotes
  const byok = createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'fast_chat', brainMode: 'own-key', actionCostSparks: 0, input: { prompt: 'hi', apiKey: 'should-not-leak' } }, { now });
  check('BYOK quote costs 0 Sparks and is executable', byok.ok && byok.quote.totalEstimatedSparks === 0 && byok.quote.executable === true);
  check('quote refuses secret fields at top level', createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'x', apiKey: 'k' }, { now }).ok === false);
  const paid = createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'website_build', brainMode: 'own-key', actionCostSparks: 200, maxSparks: 200, budgetCapSparks: 200, approvalRef: 'owner-dashboard' }, { now });
  check('paid quote shows cost before charge in fixed Sparks', paid.ok && paid.quote.costShownBeforeCharge === 200 && paid.quote.sparkValueUsd === 1 && paid.quote.chargeAllowed === true);
  const noApproval = createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'website_build', actionCostSparks: 200 }, { now });
  check('paid quote without approval is blocked', noApproval.quote.executable === false && noApproval.quote.blockers.includes('approval_required'));
  const platform = createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'strong_chat', brainMode: 'platform' }, { now });
  check('unpriced platform brain is blocked, never invented', platform.quote.executable === false && platform.quote.blockers.includes('platform_brain_unpriced'));
  check('LIVE label without live evidence is refused', createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'x', label: 'LIVE' }, { now }).ok === false);
  const proposal = createQuote({ ownerId: 'owner-1', agentId: 'op-1', action: 'world_ticket', label: 'PROPOSAL', actionCostSparks: 10, approvalRef: 'a' }, { now });
  check('PROPOSAL quote can never execute or charge', proposal.quote.executable === false && proposal.quote.chargeAllowed === false);

  // Receipts + verification
  const r1 = issueReceipt({ quote: paid.quote, outcome: 'completed', actualSparks: 200, output: { site: 'built' } }, { now, secret, priorReceipts: [] });
  check('completed receipt issued + chained', r1.ok && r1.receipt.seq === 1 && !!r1.receipt.hash);
  const r2 = issueReceipt({ quote: paid.quote, outcome: 'failed', actualSparks: 200, output: { error: 'boom' } }, { now, secret, priorReceipts: [r1.receipt] });
  check('failed call nets 0 Sparks (refund on failure)', r2.ok && r2.receipt.settlement.netSparks === 0 && r2.receipt.settlement.refundSparks === 200);
  check('passport chain verifies', verifyPassport([r1.receipt, r2.receipt], { secret }).ok === true);
  const tampered = JSON.parse(JSON.stringify([r1.receipt, r2.receipt]));
  tampered[0].settlement.chargedSparks = 1;
  check('tampered receipt fails verification', verifyPassport(tampered, { secret }).ok === false);
  check('charge above quoted maximum is refused', issueReceipt({ quote: paid.quote, outcome: 'completed', actualSparks: 201 }, { now, secret, priorReceipts: [] }).ok === false);
  clock += 400000;
  check('expired quote cannot complete', issueReceipt({ quote: paid.quote, outcome: 'completed', actualSparks: 200 }, { now, secret, priorReceipts: [] }).ok === false);
  clock = Date.parse('2026-11-30T10:00:00Z');

  // Service + routes (owner isolation)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-passport-'));
  const svc = createProofPassportService({ store: new JsonStore(path.join(dir, 'proof.json'), { quotes: {}, passports: {} }), now, secret });
  const app = express();
  app.use((req, res, next) => { req.userId = req.headers['x-test-user'] || null; next(); });
  app.use('/api/agent-proof', makeAgentProofRouter({ service: svc }));
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  async function call(method, p, user, body) {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json() };
  }
  check('registry route is readable', (await call('GET', '/api/agent-proof/registry')).json.entries.length >= 16);
  check('quote route requires sign-in', (await call('POST', '/api/agent-proof/quote', null, {})).status === 401);
  const q = await call('POST', '/api/agent-proof/quote', 'owner-1', { agentId: 'op-1', action: 'fast_chat', brainMode: 'local', actionCostSparks: 0 });
  check('route quote: local brain = 0 Sparks', q.json.ok && q.json.quote.totalEstimatedSparks === 0);
  const rc = await call('POST', '/api/agent-proof/receipts', 'owner-1', { quoteId: q.json.quote.quoteId, outcome: 'completed', actualSparks: 0, output: { reply: 'done' } });
  check('route receipt issued', rc.json.ok && rc.json.receipt.status === 'completed');
  const foreign = await call('POST', '/api/agent-proof/receipts', 'owner-2', { quoteId: q.json.quote.quoteId, outcome: 'completed', actualSparks: 0 });
  check('another owner cannot receipt against the quote', foreign.status === 403);
  const pp = await call('GET', '/api/agent-proof/passport?agentId=op-1', 'owner-1');
  check('passport returns verified receipts', pp.json.receipts.length === 1 && pp.json.verification.ok === true);
  const sp = await call('POST', '/api/agent-proof/creator-split', 'owner-1', { priceSparks: 40 });
  check('creator-split route: 38/2 on 40 Sparks', sp.json.creatorSparks === 38 && sp.json.platformSparks === 2);
  server.close();

  console.log('agent-proof-passport: ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
