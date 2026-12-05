/* ══════════════════════════════════════════════════════════════════════════
   TIERS — the single source of truth for what a plan costs and unlocks.

   Canonical sale table (locked): Free / Build $9 / Builder $19 / Pro $49.
   Founder is a separate one-time purchase at $250 for 100 seats. Max
   (`alpha` item id, `elite` entitlement) is retired legacy only: it is kept
   in RETIRED_TIERS for existing-member entitlement lookup, and it is absent
   from TIERS, grants(), and checkAgainst(), so this file offers no Max
   checkout path.

   ── THE RULE ────────────────────────────────────────────────────────────────
   This file is the local source of truth for the locked sale table. Before
   any live sale, Stripe Payment Links must be made to match it and verified:
   run `checkAgainst()` (exposed at GET /api/stripe/tier-check) after any
   change in the Stripe dashboard. A live link that disagrees is a launch
   blocker, not a reason to silently move the locked table.

   ── ONE CURRENCY: SPARKS ────────────────────────────────────────────────────
   There is no second user-facing unit. "Credits" are an internal billing
   implementation detail at a fixed 1 Spark = 100 credits, and no surface shown
   to a person may mention them.

   TALKING IS NOT METERED. A grounded agent answer costs us about $0.0016, so
   metering it buys nothing and costs the user their peace of mind. Text is
   included at every tier and protected by a rate limit, which is abuse control
   rather than a price.

   SPARKS ARE ONLY FOR THINGS WE ACTUALLY PRODUCE AND PAY FOR — images, video,
   voice, 3D models, and finished deliverables from the council. That is the
   whole rule, and it is why a single $1 unit works: nothing priced in Sparks
   is ever worth less than a dollar.

   NO ALLOWANCE, NO FREE SPARKS. A monthly Spark grant would be issuing credit
   against work we have not been paid for and may not be able to deliver —
   every unspent Spark is a liability, and a member who spends theirs on the
   most expensive thing in the catalogue costs us more than they paid. Sparks
   are bought when wanted and spent on real output, never handed out as a
   subscription sweetener.

   backend/data/credit-costs.json remains the tuning surface for what an action
   costs internally; its `tiers` block is a read-only mirror.

   ITEM IDS ARE FROZEN. Sale ids are `build`, `builder`, `pro`, `founder`
   and `credits_*`; they are the keys in payment-config.json and in the
   webhook's grant table. `alpha` is a retired legacy item id retained only
   in RETIRED_TIERS so old entitlement records can resolve; it is never
   granted by grants(). Renaming a sale id silently breaks grants for anybody
   mid-checkout, so the DISPLAY name is separate from the id and only the
   display name may change.
   ══════════════════════════════════════════════════════════════════════════ */
'use strict';

/* Canonical plans. `id` is the frozen item id; `tier` is the entitlement key
   billing-service stores on the customer record. */
const TIERS = [
  {
    id: 'free', tier: 'free', name: 'Free', price: 0, interval: 'month',
    blurb: 'The workstation, with your own keys.',
    monthlyCredits: 500, rateLimit: 30, maxAgents: 7, modelTiers: ['cheap'],
    features: { scheduling: false, batching: false, byok: true, advancedWorkflows: false, prioritySupport: false, mcp: false },
    unlocks: [
      'All seven agents, grounded in the RAG brain — talking is never metered',
      'Simple Mode and the dashboard',
      'Forge one agent',
      'Bring your own API keys — the vault is free',
      'News and the free sentiment read',
    ],
  },
  {
    id: 'build', tier: 'build', name: 'Build', price: 9, interval: 'month',
    blurb: 'For everyday building with your own keys.',
    monthlyCredits: 1500, rateLimit: 60, maxAgents: 7, modelTiers: ['cheap'],
    features: { scheduling: false, batching: false, byok: true, advancedWorkflows: false, prioritySupport: false, mcp: false },
    unlocks: [
      'Everything in Free',
      'A higher rate limit for daily building',
      'Forge agents for everyday builds',
      'Bring your own API keys — the vault is free',
    ],
  },
  {
    id: 'builder', tier: 'builder', name: 'Builder', price: 19, interval: 'month',
    blurb: 'For builders running repeatable workflows.',
    monthlyCredits: 2500, rateLimit: 120, maxAgents: 7, modelTiers: ['cheap', 'standard'],
    features: { scheduling: true, batching: false, byok: true, advancedWorkflows: true, prioritySupport: false, mcp: false },
    unlocks: [
      'Everything in Build',
      'Standard models for council work',
      'Multi-agent workflow chains',
      'Scheduling for recurring runs',
    ],
  },
  {
    id: 'pro', tier: 'pro', name: 'Pro', price: 49, interval: 'month', highlight: true,
    blurb: 'For someone running a real workflow.',
    monthlyCredits: 5000, rateLimit: 200, maxAgents: 7, modelTiers: ['cheap', 'standard', 'premium'],
    features: { scheduling: true, batching: false, byok: true, advancedWorkflows: true, prioritySupport: false, mcp: false },
    unlocks: [
      'Pro Signals — the live feed, hot list and tracked wallets',
      'ZEROX sentiment and the market terminal',
      'Premium models for council deliverables',
      'Unlimited forged agents, each RAG-grounded',
      'Multi-agent workflow chains',
      'Video clipper and the Telegram signal bot',
      'Build 3D assets for the world',
      // NOT LISTED: selling your agent's work to other members. economy-service
      // has intentionally no transfer/payout/withdraw — Sparks are closed-loop
      // and one-directional — so there is currently NO way to pay an agent's
      // owner. Advertising it would be selling something that cannot happen.
    ],
  },
];

/* Retired legacy entitlements. These records exist only so an existing
   member whose stored entitlement is `elite` (or whose old item id was
   `alpha`) still resolves to the features they already had. They are not
   sale tiers: byId() does not return them, grants() does not grant them,
   and checkAgainst() does not verify a checkout link for them. */
const RETIRED_TIERS = [
  {
    id: 'alpha', tier: 'elite', name: 'Max (retired)', price: null, interval: 'month',
    status: 'retired', forSale: false, checkout: false,
    blurb: 'Retired legacy entitlement. Not on sale; no checkout path in tiers.js.',
    monthlyCredits: 50000, rateLimit: 600, maxAgents: 99, modelTiers: ['cheap', 'standard', 'premium'],
    features: { scheduling: true, batching: true, byok: true, advancedWorkflows: true, prioritySupport: true, mcp: true },
    unlocks: [
      'Legacy entitlement preserved for existing Max members only',
      'Not sold to new members',
    ],
  },
];

/* Founder is a ONE-TIME purchase, not a plan, so it is kept out of TIERS —
   putting it in a list of monthly prices is how a one-time founder price
   ends up misread as a monthly plan. It grants the Pro entitlement for the
   first year. */
const FOUNDER = {
  id: 'founder', tier: 'pro', name: 'Founding member',
  price: 250, interval: 'once', seats: 100,
  blurb: 'One hundred seats. Once, then never sold again.',
  unlocks: [
    'Pro access for the first year, no renewal and no price rise',
    'A founder mark on your agent — only one hundred are ever made',
    'First claim on land when plots open',
    'First access to the siege and to new realms',
    'Entered for every giveaway and for Agent of the Month',
    'A direct line to what gets built next',
  ],
  /* DELIBERATELY UNSAID: anything about revenue share, residuals or yield.
     Not a denial — a silence. The owner has not decided whether such a thing
     will ever exist, and a perk list is exactly the wrong place to speculate:
     promise it and it becomes an obligation, deny it and it forecloses an
     option. Say nothing, sell access and standing, decide later.

     "Permanently" and "for as long as SHADDAI runs" were also removed. Nobody
     can honour a forever promise on a product this young, and the first one
     hundred members are precisely the people who would remember it. */
};

const CREDIT_PACKS = [
  { id: 'credits_10',  label: '$10 in Sparks',  usd: 10,  sparks: 10 },
  { id: 'credits_25',  label: '$25 in Sparks',  usd: 25,  sparks: 25 },
  { id: 'credits_50',  label: '$50 in Sparks',  usd: 50,  sparks: 50 },
  { id: 'credits_100', label: '$100 in Sparks', usd: 100, sparks: 100 },
];

/* Sale-item lookup only. Retired ids intentionally do not resolve here, so
   a retired plan cannot be treated as a purchasable item by accident. */
const byId = (id) => TIERS.find((t) => t.id === id) || (FOUNDER.id === id ? FOUNDER : null);

/* Entitlement lookup. Retired entitlements resolve here so existing members
   keep what they already had; resolving an entitlement is not a sale. */
const byTier = (tier) => TIERS.find((t) => t.tier === tier)
  || RETIRED_TIERS.find((t) => t.tier === tier || t.id === tier)
  || null;

/** The shape billing-service wants: keyed by entitlement, not by item id.
 * Retired entitlements are included with status/forSale markers so legacy
 * records still resolve; sale surfaces must use TIERS, not this config, to
 * decide what can be bought. */
function tierConfig() {
  const out = {};
  for (const t of TIERS.concat(RETIRED_TIERS)) {
    out[t.tier] = {
      name: t.name, price: t.price, currency: 'usd', interval: t.interval,
      status: t.status || 'active', forSale: t.forSale !== false && t.price > 0,
      retired: t.status === 'retired',
      monthlyCredits: t.monthlyCredits, modelTiers: t.modelTiers,
      maxAgents: t.maxAgents, rateLimit: t.rateLimit,
      features: t.features, description: t.blurb,
    };
  }
  return out;
}

/** What the webhook grants per purchased item id. */
function grants() {
  const g = {};
  for (const t of TIERS) if (t.tier !== 'free') g[t.id] = { tier: t.tier };
  /* `alpha` is absent on purpose: retired Max has no grant path. */
  g.founder = { tier: FOUNDER.tier, founder: true };
  /* The billing-credit bonus per pack lives in credit-costs.json, which owns
     credit numbers. Sparks are separate and always 1 per $1. */
  let bonus = {};
  try { bonus = (require('../data/credit-costs.json').topups) || {}; } catch (_) {}
  for (const c of CREDIT_PACKS) {
    g[c.id] = { credits: (bonus[c.id] && bonus[c.id].credits) || c.usd * 100, sparks: c.sparks };
  }
  return g;
}

/**
 * Compare the locked sale prices against the live Stripe Payment Links.
 * Retired tiers are excluded: there is no retired checkout link to verify.
 * A mismatch is a launch blocker to fix in Stripe or by an explicit owner
 * pricing decision, not by silently moving the locked table.
 *
 * @param {object} links  payment-config.json `links` map
 * @param {function} [fetchAmount] async (url) => cents, when a secret key exists
 */
async function checkAgainst(links, fetchAmount) {
  const rows = [];
  const all = TIERS.filter((t) => t.price > 0 && t.forSale !== false).concat([FOUNDER]);
  for (const t of all) {
    const url = links && links[t.id];
    if (!url) { rows.push({ id: t.id, declared: t.price, status: 'no link configured' }); continue; }
    if (typeof fetchAmount !== 'function') {
      rows.push({ id: t.id, declared: t.price, status: 'unverified — open the link to confirm the amount', url });
      continue;
    }
    try {
      const cents = await fetchAmount(url);
      const actual = cents == null ? null : cents / 100;
      rows.push({
        id: t.id, declared: t.price, actual,
        status: actual == null ? 'could not read' : (actual === t.price ? 'match' : 'MISMATCH — launch blocker: fix the Stripe link or make an explicit owner pricing decision'),
      });
    } catch (e) { rows.push({ id: t.id, declared: t.price, status: 'error: ' + e.message }); }
  }
  return rows;
}

module.exports = { TIERS, RETIRED_TIERS, FOUNDER, CREDIT_PACKS, byId, byTier, tierConfig, grants, checkAgainst };
