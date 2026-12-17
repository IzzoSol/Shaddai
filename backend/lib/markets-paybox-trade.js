'use strict';
/**
 * markets-paybox-trade.js — Markets-tab trade intent → PayBox cap check →
 * approval gate → SIM execution → receipt (Lane I, 2026-12-15).
 *
 * Canon: PayBox is MoonPay's non-custodial agent wallet, NOT Shaddai's.
 * Approval stays in the user's PayBox. Shaddai routes, displays, cap-checks
 * and receipts only — NO custody, NO signing, agent never sees keys.
 * Local default is SIM: no provider call, no money moves, no live trade.
 * Real venue execution is PROPOSAL until a provider + approval verifier +
 * executor are wired by the owner. Venue copy is honest and fail-closed:
 * Kalshi is a US venue, Hyperliquid is not available to US persons (and we
 * never route around that), Jupiter has no NVDA perp.
 */
const core = require('./security-core');

const VENUES = {
  kalshi: {
    id: 'kalshi', name: 'Kalshi', region: 'US', instruments: ['event-contract'],
    copy: 'Kalshi is a US venue. SIM intent only here — no live order is placed.',
  },
  hyperliquid: {
    id: 'hyperliquid', name: 'Hyperliquid', usAvailable: false, instruments: ['perp', 'spot'],
    copy: 'Hyperliquid is not available to US persons. We do not route around that. SIM intent only — no live order is placed.',
  },
  jupiter: {
    id: 'jupiter', name: 'Jupiter', instruments: ['spot-swap'], perps: false,
    copy: 'Jupiter is spot swap here and has no NVDA perp. SIM intent only — no live order is placed.',
  },
};
const CANON = {
  payboxProvider: 'MoonPay', payboxCustody: 'non-custodial', shaddaiCustody: false,
  shaddaiSigning: false, approvalStaysInPayBox: true, agentSeesKeys: false,
};
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9._-]{0,23}$/;

function venueBlockers(v) {
  const blockers = [];
  const venue = VENUES[v.venue];
  if (!venue) return ['venue_not_supported'];
  if (!venue.instruments.includes(v.instrument)) {
    blockers.push(v.venue === 'jupiter' && v.instrument === 'perp'
      ? (v.symbol === 'NVDA' ? 'jupiter_has_no_nvda_perp' : 'jupiter_has_no_perps')
      : 'instrument_not_supported_on_venue');
  }
  if (!/^[A-Z]{2}$/.test(v.userRegion || '')) blockers.push('user_region_required');
  else if (v.venue === 'hyperliquid' && v.userRegion === 'US') blockers.push('hyperliquid_not_available_to_us_persons');
  else if (v.venue === 'kalshi' && v.userRegion !== 'US') blockers.push('kalshi_is_a_us_venue');
  return blockers;
}

function validateTradeIntent(input = {}) {
  if (core.findSecretFields(input).length) return { ok: false, status: 400, error: 'secret fields are refused — keys stay in PayBox, never in Shaddai records' };
  const v = {
    permissionId: String(input.permissionId || ''),
    agentId: String(input.agentId || ''),
    initiatedBy: String(input.initiatedBy || 'user'),
    venue: String(input.venue || '').toLowerCase(),
    symbol: String(input.symbol || '').toUpperCase(),
    side: String(input.side || '').toLowerCase(),
    instrument: String(input.instrument || '').toLowerCase(),
    amountCents: Math.round(Number(input.amountCents)),
    userRegion: String(input.userRegion || '').toUpperCase(),
  };
  if (!ID_RE.test(v.permissionId) || !ID_RE.test(v.agentId)) return { ok: false, status: 400, error: 'permissionId and agentId are required ids' };
  if (!['user', 'agent'].includes(v.initiatedBy)) return { ok: false, status: 400, error: 'initiatedBy must be user or agent' };
  if (!SYMBOL_RE.test(v.symbol)) return { ok: false, status: 400, error: 'valid symbol required' };
  if (!['buy', 'sell'].includes(v.side)) return { ok: false, status: 400, error: 'side must be buy or sell' };
  if (!Number.isFinite(v.amountCents) || v.amountCents <= 0) return { ok: false, status: 400, error: 'amountCents must be a positive exact cent amount (the max cost, shown before any charge)' };
  const blockers = venueBlockers(v);
  return { ok: true, value: v, blockers };
}

function createMarketsTradeService({ permissionService } = {}) {
  if (!permissionService) throw new Error('permissionService required');

  function shape(v, quote, extra = {}) {
    return {
      label: 'SIM', movedMoney: false, ...CANON,
      venue: VENUES[v.venue] ? { id: v.venue, name: VENUES[v.venue].name, copy: VENUES[v.venue].copy } : { id: v.venue },
      symbol: v.symbol, side: v.side, instrument: v.instrument,
      initiatedBy: v.initiatedBy, agentId: v.agentId,
      // Cost shown before charging: amountCents is the hard max. Venue fees
      // are not invented in SIM — feesCents stays null until a real quote.
      costShownBeforeChargeCents: v.amountCents, maxCostCents: v.amountCents, feesCents: null,
      quote: quote || null, ...extra,
    };
  }

  async function createIntent(ownerId, input) {
    const checked = validateTradeIntent(input);
    if (!checked.ok) return checked;
    const v = checked.value;
    if (checked.blockers.length) {
      return { ok: false, status: 409, error: 'venue rules block this trade intent', blockers: checked.blockers, intent: shape(v, null) };
    }
    const out = await permissionService.createQuote(ownerId, {
      permissionId: v.permissionId,
      buyerAgentId: v.agentId,
      checkoutOwnerId: 'venue-' + v.venue, // counterparty is the venue, never the buyer agent
      checkoutOwnerType: 'merchant',
      action: v.side === 'buy' ? 'buy' : 'resell',
      rail: 'paybox',
      amountCents: v.amountCents,
      currency: 'USD',
      itemRef: `${v.venue}:${v.symbol}:${v.instrument}:${v.side}`,
      marketCheckRef: `markets-tab:${v.initiatedBy}`,
    });
    return {
      ok: out.ok, status: out.status || (out.ok ? 200 : 400),
      error: out.error || undefined, blockers: out.blockers || [],
      intent: shape(v, out.quote || null, {
        status: out.quote ? out.quote.status : 'blocked',
        approvalRequired: out.quote ? out.quote.approvalRequired : null,
        nextStep: !out.ok ? 'Blocked by cap/permission — nothing charged.'
          : out.quote.status === 'awaiting_paybox_approval' ? 'Approve in your PayBox (SIM mock here), then execute.'
          : 'Within your standing caps and approval threshold — ready to execute in SIM.',
      }),
    };
  }

  // Approval gate: only a PayBox approval (SIM mock locally, verified real
  // approval when a provider is wired) can move an intent to approved.
  async function approveIntent(ownerId, quoteId, input = {}) {
    return permissionService.approveQuote(ownerId, quoteId, input);
  }

  async function executeIntent(ownerId, quoteId) {
    const executed = await permissionService.executeQuote(ownerId, quoteId);
    if (!executed.ok) return { ...executed, receipt: null, label: 'SIM', movedMoney: false, ...CANON };
    if (executed.replayed) {
      const settled = await permissionService.completeSimulatedQuote(ownerId, quoteId);
      return { ok: true, replayed: true, quote: settled.quote || executed.quote, receipt: settled.receipt || null, label: 'SIM', movedMoney: false, ...CANON };
    }
    const settled = await permissionService.completeSimulatedQuote(ownerId, quoteId);
    if (!settled.ok && settled.code === 'provider_configured') {
      return { ok: true, quote: executed.quote, receipt: null, receiptPending: 'verified PayBox webhook', label: 'PROPOSAL', movedMoney: false, ...CANON };
    }
    if (!settled.ok) return { ...settled, quote: executed.quote, receipt: null, label: 'SIM', movedMoney: false, ...CANON };
    return { ok: true, quote: settled.quote, receipt: settled.receipt, label: 'SIM', movedMoney: false, ...CANON };
  }

  return { createIntent, approveIntent, executeIntent, venues: () => ({ label: 'SIM', ...CANON, venues: Object.values(VENUES) }) };
}

module.exports = { createMarketsTradeService, validateTradeIntent, venueBlockers, VENUES, CANON };
