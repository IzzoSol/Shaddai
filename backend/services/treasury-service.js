'use strict';
/**
 * SHADDAI Treasury Service — the money-settlement LEDGER for real revenue events.
 *
 * Records a RevenueSettlement for every real money event (produced by the reward
 * engine) and accrues per-pool balances: treasury, ownerPayouts, referrer, eco
 * reserve, partner, asimov liquidity.
 *
 * PHASE LINE — record everything, cash-out nothing (yet):
 *   Settlements are stored with status 'pending' and pools accrue what is OWED.
 *   There is intentionally NO payout / withdraw / transfer method here. Actual
 *   cash movement (Stripe payouts, USDC transfers, refund/fraud windows, tax) is
 *   a separate, later, separately-reviewed sub-project. Keeping cash-out out of
 *   this module makes it impossible for a bug here to send real money anywhere.
 *
 * Amounts are integer CENTS. Idempotent on attributionId (one settlement per
 * attribution) so a replayed event never double-accrues.
 *
 * Persistence: atomic JsonStore at backend/data/treasury.json.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SAP GREEN-INITIATIVE EXTENSION (2026-11-04)
 * ─────────────────────────────────────────────────────────────────────────────
 * Three additive capabilities, none of which change existing behaviour:
 *
 *  1. asimovLiquidity POOL — a slice of every fee can be earmarked for
 *     deepening $ASIMOV liquidity. This is an ACCOUNTING BUCKET, not a market.
 *     Nothing here trades, and the pool cannot be withdrawn from; it becomes a
 *     queue of on-chain intents (see 2).
 *
 *  2. ON-CHAIN SETTLEMENT INTENTS — the treasury records an INTENT to move
 *     money on-chain (Solana liquidity leg, Hyperliquid USDC leg, Treegens
 *     tree-fund leg). It never moves the money itself. A settler (a separate,
 *     separately-reviewed component) drains the queue once the chain-side
 *     credentials exist. This is the same "record, don't cash out" rule that
 *     governs the rest of this module, applied to the on-chain leg.
 *
 *  3. TREE PAYMENTS — a payment for real planting work, split across a tree
 *     fund (Treegens), $ASIMOV liquidity, and platform. Because it is a
 *     payment for services already rendered (planting + verification), it is
 *     structured to stay OUT of securities territory: see TREE_PAYMENT_NOTE.
 *
 * COMPLIANCE NOTE (why the on-chain leg is intent-only):
 *   Hyperliquid geoblocks US residents; token-linked rewards attract a Howey
 *   securities analysis; and routing a project's own users' flow through its
 *   own pool to manufacture TVL is wash-trading-shaped. Every one of those is
 *   a reason this ledger records INTENT and lets a human-reviewed settler
 *   decide what actually executes. See docs/SAP_TREASURY.md.
 */

const path = require('path');
const { JsonStore } = require('../lib/json-store');

const POOLS = ['treasury', 'owner', 'referrer', 'eco', 'partner', 'asimovLiquidity'];

// SHAD-Credits fee-routing units: 1 SHAD-Credit = 100 credit units, so a
// 40/40/20 split of a 1-credit fee lands exactly on 40/40/20 units.
const CREDIT_UNIT_SCALE = 100;
const CREDIT_FEE_ROUTING_NOTE =
  'Credit fee-routing allocations are denominated in SHAD-Credits, NOT cents, '
  + 'and are excluded from every real-money (cents) total in this report.';

const EMPTY = {
  settlements: [],   // RevenueSettlement[]
  pools: { treasury: 0, owner: 0, referrer: 0, eco: 0, partner: 0, asimovLiquidity: 0 }, // cents accrued (owed)
  ownerPayouts: {},  // ownerUserId -> cents owed (pending)
  treePayments: [],  // TreePayment[] — payments for real planting work
  onchainIntents: [],// OnchainIntent[] — recorded intent to move money on-chain
  creditFeeAllocations: [], // CreditFeeAllocation[] — SHAD-Credits fee splits (NOT cents, NOT real money)
  _seq: 0,
};

/**
 * Attached to every tree payment. The distinction matters legally: this is a
 * payment for planting and verification work already performed, NOT a
 * distribution of a token in exchange for a promise of future value.
 */
const TREE_PAYMENT_NOTE =
  'Payment for planting and verification services already rendered. Not an investment, '
  + 'not a promise of appreciation, and not redeemable for fiat.';

class TreasuryError extends Error {
  constructor(message, code) { super(message); this.name = 'TreasuryError'; this.code = code || 'TREASURY_ERROR'; }
}

function assertCents(n, label) {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || !Number.isSafeInteger(n)) {
    throw new TreasuryError(`${label} must be a non-negative integer (cents)`, 'VALIDATION');
  }
}

class TreasuryService {
  constructor(opts = {}) {
    const file = opts.filePath || path.join(__dirname, '..', 'data', 'treasury.json');
    this.store = opts.store || new JsonStore(file, EMPTY);
  }

  /**
   * Older ledgers on disk predate the asimovLiquidity pool and the two new
   * collections. JsonStore's template merge restores missing TOP-LEVEL keys,
   * but a pre-existing `pools` object is assigned wholesale, so the new pool
   * key has to be backfilled explicitly. Without this, `db.pools.x += n`
   * would produce NaN and silently poison the ledger.
   */
  _normalize(db) {
    if (!db.pools || typeof db.pools !== 'object') db.pools = {};
    for (const p of POOLS) {
      if (typeof db.pools[p] !== 'number' || !Number.isFinite(db.pools[p])) db.pools[p] = 0;
    }
    if (!Array.isArray(db.settlements)) db.settlements = [];
    if (!Array.isArray(db.treePayments)) db.treePayments = [];
    if (!Array.isArray(db.onchainIntents)) db.onchainIntents = [];
    if (!Array.isArray(db.creditFeeAllocations)) db.creditFeeAllocations = [];
    if (!db.ownerPayouts || typeof db.ownerPayouts !== 'object') db.ownerPayouts = {};
    if (typeof db._seq !== 'number') db._seq = 0;
    return db;
  }

  /**
   * Record a real-money settlement and accrue pool balances. Idempotent on
   * attributionId. NEVER moves money out — only records what is owed.
   *
   * @param {object} s
   * @param {string} s.attributionId  one settlement per attribution
   * @param {string} s.sourceType     event type (paid_signup, hire, x402_purchase, ...)
   * @param {number} s.grossAmount    integer cents (must equal sum of split)
   * @param {string} s.currency       'USD' | 'USDC'
   * @param {object} s.split          { treasury, owner, referrer, eco, partner, asimovLiquidity } in cents
   * @param {string|null} [s.ownerUserId] owner credited the `owner` pool slice
   * @returns {Promise<object>} the persisted RevenueSettlement
   */
  async recordSettlement(s) {
    if (!s || !s.attributionId) throw new TreasuryError('attributionId required', 'VALIDATION');
    assertCents(s.grossAmount, 'grossAmount');
    const split = s.split || {};
    for (const p of POOLS) assertCents(split[p] || 0, `split.${p}`);

    // Money invariant: the split MUST sum to gross — no cent created or lost.
    const sum = POOLS.reduce((acc, p) => acc + (split[p] || 0), 0);
    if (sum !== s.grossAmount) {
      throw new TreasuryError(`split sum ${sum} != gross ${s.grossAmount}`, 'SPLIT_MISMATCH');
    }

    return this.store.withLock(async (db) => {
      this._normalize(db);
      const prior = db.settlements.find((x) => x.attributionId === s.attributionId);
      if (prior) return { ...prior, replayed: true };

      db._seq = (db._seq || 0) + 1;
      const settlement = {
        id: `set_${Date.now().toString(36)}_${db._seq}`,
        attributionId: s.attributionId,
        sourceType: s.sourceType || 'unknown',
        grossAmount: s.grossAmount,
        currency: s.currency === 'USDC' ? 'USDC' : 'USD',
        treasuryAmount: split.treasury || 0,
        ownerPayoutAmount: split.owner || 0,
        referrerAmount: split.referrer || 0,
        ecoReserveAmount: split.eco || 0,
        partnerAmount: split.partner || 0,
        asimovLiquidityAmount: split.asimovLiquidity || 0,
        ownerUserId: s.ownerUserId || null,
        status: 'pending',   // record only — NEVER auto-settled to real accounts here
        createdAt: new Date().toISOString(),
        settledAt: null,
      };
      db.settlements.push(settlement);

      // Accrue pool balances (what is OWED, not what is paid).
      db.pools.treasury += settlement.treasuryAmount;
      db.pools.owner    += settlement.ownerPayoutAmount;
      db.pools.referrer += settlement.referrerAmount;
      db.pools.eco      += settlement.ecoReserveAmount;
      db.pools.partner  += settlement.partnerAmount;
      db.pools.asimovLiquidity += settlement.asimovLiquidityAmount;

      if (settlement.ownerUserId && settlement.ownerPayoutAmount > 0) {
        db.ownerPayouts[settlement.ownerUserId] =
          (db.ownerPayouts[settlement.ownerUserId] || 0) + settlement.ownerPayoutAmount;
      }

      return { ...settlement, replayed: false };
    });
  }

  /**
   * Record a payment for real planting work (Treegens).
   *
   * The allocation is split across three destinations that the SAP initiative
   * promises to the payer:
   *   treeFund          -> the `eco` pool           (paid to Treegens for planting)
   *   asimovLiquidity   -> the `asimovLiquidity` pool (deepens $ASIMOV liquidity)
   *   platform          -> the `treasury` pool      (runs the platform)
   *
   * The three MUST sum to `amount`. The same split is ALSO recorded on the
   * settlement so the money flows through exactly one accounting path.
   *
   * @param {object} p
   * @param {string} p.paymentId          idempotency key for this payment
   * @param {string} p.payerUserId        who paid
   * @param {string} [p.plotId]           Treegens plot id
   * @param {number} [p.stems]            number of trees funded
   * @param {number} p.amount             integer cents
   * @param {string} [p.currency]         'USD' | 'USDC'
   * @param {object} p.allocation         { treeFund, asimovLiquidity, platform } cents
   * @param {string} [p.treegensProof]    Proof-of-Tree evidence reference
   * @param {string} [p.serviceType]      what service was paid for
   * @returns {Promise<object>} the persisted TreePayment
   */
  async recordTreePayment(p) {
    if (!p || !p.paymentId) throw new TreasuryError('paymentId required', 'VALIDATION');
    if (!p.payerUserId) throw new TreasuryError('payerUserId required', 'VALIDATION');
    assertCents(p.amount, 'amount');

    const alloc = p.allocation || {};
    for (const k of ['treeFund', 'asimovLiquidity', 'platform']) {
      assertCents(alloc[k] || 0, `allocation.${k}`);
    }
    const allocSum = (alloc.treeFund || 0) + (alloc.asimovLiquidity || 0) + (alloc.platform || 0);
    if (allocSum !== p.amount) {
      throw new TreasuryError(`allocation sum ${allocSum} != amount ${p.amount}`, 'SPLIT_MISMATCH');
    }

    return this.store.withLock(async (db) => {
      this._normalize(db);
      const prior = db.treePayments.find((x) => x.paymentId === p.paymentId);
      if (prior) return { ...prior, replayed: true };

      db._seq = (db._seq || 0) + 1;
      const currency = p.currency === 'USDC' ? 'USDC' : 'USD';
      const payment = {
        id: `pay_${Date.now().toString(36)}_${db._seq}`,
        paymentId: p.paymentId,
        payerUserId: p.payerUserId,
        plotId: p.plotId || null,
        stems: Number.isInteger(p.stems) ? p.stems : null,
        amount: p.amount,
        currency,
        allocation: {
          treeFund: alloc.treeFund || 0,
          asimovLiquidity: alloc.asimovLiquidity || 0,
          platform: alloc.platform || 0,
        },
        treegensProof: p.treegensProof || null,
        serviceType: p.serviceType || 'tree_planting',
        note: TREE_PAYMENT_NOTE,
        status: 'pending',
        createdAt: new Date().toISOString(),
        settledAt: null,
      };
      db.treePayments.push(payment);

      // One settlement, so the money appears in the pools exactly once and
      // through the same invariant as every other revenue event.
      db._seq = (db._seq || 0) + 1;
      const settlement = {
        id: `set_${Date.now().toString(36)}_${db._seq}`,
        attributionId: `tree:${p.paymentId}`,
        sourceType: 'tree_payment',
        grossAmount: p.amount,
        currency,
        treasuryAmount: payment.allocation.platform,
        ownerPayoutAmount: 0,
        referrerAmount: 0,
        ecoReserveAmount: payment.allocation.treeFund,
        partnerAmount: 0,
        asimovLiquidityAmount: payment.allocation.asimovLiquidity,
        ownerUserId: null,
        status: 'pending',
        createdAt: payment.createdAt,
        settledAt: null,
        treePaymentId: payment.id,
      };
      db.settlements.push(settlement);

      db.pools.treasury += settlement.treasuryAmount;
      db.pools.eco += settlement.ecoReserveAmount;
      db.pools.asimovLiquidity += settlement.asimovLiquidityAmount;

      return { ...payment, settlementId: settlement.id, replayed: false };
    });
  }

  /**
   * Record an INTENT to move money on-chain. The treasury never executes it.
   *
   * @param {object} i
   * @param {string} i.intentId         idempotency key
   * @param {string} i.chain            'solana' | 'hyperliquid' | 'treegens'
   * @param {string} i.kind             'asimov_liquidity' | 'tree_fund' | 'treasury_usdc'
   * @param {number} i.amount           integer minor units (cents / base units)
   * @param {string} i.currency         'USD' | 'USDC' | 'ASIMOV'
   * @param {string} [i.destination]    target address or wallet
   * @param {string} [i.refId]          link back to a settlement / payment id
   * @param {string} [i.memo]           human-readable note
   * @returns {Promise<object>} the persisted OnchainIntent
   */
  async queueOnchainIntent(i) {
    if (!i || !i.intentId) throw new TreasuryError('intentId required', 'VALIDATION');
    if (!i.chain) throw new TreasuryError('chain required', 'VALIDATION');
    if (!i.kind) throw new TreasuryError('kind required', 'VALIDATION');
    if (!Number.isInteger(i.amount) || i.amount <= 0) {
      throw new TreasuryError('amount must be a positive integer (minor units)', 'VALIDATION');
    }

    return this.store.withLock(async (db) => {
      this._normalize(db);
      const prior = db.onchainIntents.find((x) => x.intentId === i.intentId);
      if (prior) return { ...prior, replayed: true };

      db._seq = (db._seq || 0) + 1;
      const intent = {
        id: `ix_${Date.now().toString(36)}_${db._seq}`,
        intentId: i.intentId,
        chain: i.chain,
        kind: i.kind,
        amount: i.amount,
        currency: i.currency || 'USDC',
        destination: i.destination || null,
        refId: i.refId || null,
        memo: i.memo || null,
        status: 'pending',      // pending -> submitted -> confirmed | failed
        txId: null,
        error: null,
        createdAt: new Date().toISOString(),
        updatedAt: null,
      };
      db.onchainIntents.push(intent);
      return { ...intent, replayed: false };
    });
  }

  /**
   * Move an intent along its lifecycle. Only the status and the chain receipt
   * change — this records what the settler observed, it does not move money.
   *
   * @param {string} intentId
   * @param {string} status 'submitted' | 'confirmed' | 'failed'
   * @param {object} [detail] { txId, error }
   */
  async markOnchainIntent(intentId, status, detail = {}) {
    const allowed = ['pending', 'submitted', 'confirmed', 'failed'];
    if (!allowed.includes(status)) {
      throw new TreasuryError(`status must be one of ${allowed.join(', ')}`, 'VALIDATION');
    }
    return this.store.withLock(async (db) => {
      this._normalize(db);
      const intent = db.onchainIntents.find((x) => x.intentId === intentId);
      if (!intent) throw new TreasuryError(`unknown intentId ${intentId}`, 'NOT_FOUND');
      if (intent.status === 'confirmed') {
        throw new TreasuryError('intent is already confirmed and is immutable', 'CONFLICT');
      }
      intent.status = status;
      intent.txId = detail.txId || intent.txId;
      intent.error = detail.error || null;
      intent.updatedAt = new Date().toISOString();
      return { ...intent };
    });
  }

  /** List on-chain intents, newest first, optionally filtered. */
  async listOnchainIntents(filter = {}) {
    const db = this._normalize(await this.store.read());
    let list = db.onchainIntents;
    if (filter.status) list = list.filter((x) => x.status === filter.status);
    if (filter.chain) list = list.filter((x) => x.chain === filter.chain);
    if (filter.kind) list = list.filter((x) => x.kind === filter.kind);
    return list.slice().reverse().map((x) => ({ ...x }));
  }

  /** List tree payments, newest first, optionally filtered by payer. */
  async listTreePayments(filter = {}) {
    const db = this._normalize(await this.store.read());
    let list = db.treePayments;
    if (filter.payerUserId) list = list.filter((x) => x.payerUserId === filter.payerUserId);
    if (filter.plotId) list = list.filter((x) => x.plotId === filter.plotId);
    return list.slice().reverse().map((x) => ({ ...x }));
  }

  /**
   * Record a SHAD-Credits fee allocation (x402 marketplace fee split).
   *
   * This is an ACCOUNTING record in closed-loop soft currency, NOT real money:
   * it never touches the cents pools, never creates a settlement, a tree
   * payment, or an on-chain intent. The fee was already taken in the credits
   * ledger by the caller; this records how the fee is earmarked (tree fund /
   * $ASIMOV liquidity / platform) under the shared SAP policy.
   *
   * Invariants (both enforced here, so a bad record can never land):
   *   - the three allocation units MUST sum exactly to grossCreditUnits
   *   - the policy MUST sum to exactly 10000 bps
   * Idempotent on allocationId — a replayed allocation returns the original
   * with replayed: true and is never double-counted.
   *
   * @param {object} a
   * @param {string} a.allocationId      idempotency key for this allocation
   * @param {string} [a.source]          'x402_fee' (default)
   * @param {number} a.grossCreditUnits  integer credit units (1 credit = 100 units)
   * @param {number} [a.grossCredits]    credits (default grossCreditUnits / 100)
   * @param {object} a.allocation        { treeFund, asimovLiquidity, platform } in credit units
   * @param {object} [a.allocationCredits] { treeFund, asimovLiquidity, platform } in credits
   * @param {object} a.policy            { treeFundBps, asimovLiquidityBps, platformBps }
   * @returns {Promise<object>} the persisted CreditFeeAllocation
   */
  async recordCreditFeeAllocation(a) {
    if (!a || !a.allocationId) throw new TreasuryError('allocationId required', 'VALIDATION');
    if (!Number.isInteger(a.grossCreditUnits) || a.grossCreditUnits < 0) {
      throw new TreasuryError('grossCreditUnits must be a non-negative integer', 'VALIDATION');
    }
    const alloc = a.allocation || {};
    for (const k of ['treeFund', 'asimovLiquidity', 'platform']) {
      if (!Number.isInteger(alloc[k] || 0) || (alloc[k] || 0) < 0) {
        throw new TreasuryError(`allocation.${k} must be a non-negative integer (credit units)`, 'VALIDATION');
      }
    }
    const allocation = {
      treeFund: alloc.treeFund || 0,
      asimovLiquidity: alloc.asimovLiquidity || 0,
      platform: alloc.platform || 0,
    };
    const sum = allocation.treeFund + allocation.asimovLiquidity + allocation.platform;
    if (sum !== a.grossCreditUnits) {
      throw new TreasuryError(`sum ${sum} != grossCreditUnits ${a.grossCreditUnits}`, 'SPLIT_MISMATCH');
    }
    const policy = a.policy || {};
    const policySum = (policy.treeFundBps || 0) + (policy.asimovLiquidityBps || 0) + (policy.platformBps || 0);
    if (policySum !== 10000) {
      throw new TreasuryError(`policy must sum to 10000 bps (got ${policySum})`, 'BAD_POLICY');
    }

    return this.store.withLock(async (db) => {
      this._normalize(db);
      const prior = db.creditFeeAllocations.find((x) => x.allocationId === a.allocationId);
      if (prior) return { ...prior, replayed: true };

      db._seq = (db._seq || 0) + 1;
      const grossCredits = typeof a.grossCredits === 'number'
        ? a.grossCredits
        : a.grossCreditUnits / CREDIT_UNIT_SCALE;
      const allocationCredits = a.allocationCredits || {
        treeFund: allocation.treeFund / CREDIT_UNIT_SCALE,
        asimovLiquidity: allocation.asimovLiquidity / CREDIT_UNIT_SCALE,
        platform: allocation.platform / CREDIT_UNIT_SCALE,
      };
      const record = {
        id: `cfa_${Date.now().toString(36)}_${db._seq}`,
        allocationId: a.allocationId,
        source: a.source || 'x402_fee',
        grossCreditUnits: a.grossCreditUnits,
        grossCredits,
        allocation,
        allocationCredits,
        policy: {
          treeFundBps: policy.treeFundBps,
          asimovLiquidityBps: policy.asimovLiquidityBps,
          platformBps: policy.platformBps,
        },
        unit: 'SHAD-Credits',
        currency: 'SHAD-Credits',
        creditUnitScale: CREDIT_UNIT_SCALE,
        realMoneyValue: null,   // credits carry NO real-money value
        status: 'pending',      // earmarked only — nothing moves, nothing settles
        settlement: 'not_applicable',
        onchainIntentId: null,
        settledAt: null,
        treeFundPayment: {
          note: TREE_PAYMENT_NOTE,
          serviceType: a.serviceType || 'tree_planting',
        },
        createdAt: new Date().toISOString(),
      };
      db.creditFeeAllocations.push(record);
      // Deliberately NO pool accrual, NO settlement, NO tree payment, NO
      // on-chain intent: credits are not cents and must never leak into the
      // real-money totals.
      return { ...record, replayed: false };
    });
  }

  /** List credit fee allocations, newest first, optionally filtered by source. */
  async listCreditFeeAllocations(filter = {}) {
    const db = this._normalize(await this.store.read());
    let list = db.creditFeeAllocations;
    if (filter.source) list = list.filter((x) => x.source === filter.source);
    return list.slice().reverse().map((x) => ({ ...x }));
  }

  /** Pool balances snapshot (cents owed per pool) — for the admin treasury dashboard. */
  async getPools() {
    const db = this._normalize(await this.store.read());
    const out = {};
    for (const p of POOLS) out[p] = db.pools[p] || 0;
    return out;
  }

  /** Pending payout owed to a specific owner (cents). */
  async getOwnerOwed(ownerUserId) {
    const db = this._normalize(await this.store.read());
    return db.ownerPayouts[ownerUserId] || 0;
  }

  /** Full settlement list (admin). */
  async listSettlements() {
    const db = this._normalize(await this.store.read());
    return db.settlements.map((x) => ({ ...x }));
  }

  /**
   * The transparency report — the public-facing answer to "where does the fee
   * actually go?". This is the artifact that makes the fee-routing claim
   * checkable instead of marketing copy.
   */
  async getTransparencyReport() {
    const db = this._normalize(await this.store.read());
    const byStatus = { pending: 0, submitted: 0, confirmed: 0, failed: 0 };
    const byKind = {};
    for (const ix of db.onchainIntents) {
      byStatus[ix.status] = (byStatus[ix.status] || 0) + 1;
      byKind[ix.kind] = (byKind[ix.kind] || 0) + ix.amount;
    }
    let treeTotal = 0;
    let treeFundTotal = 0;
    let liquidityTotal = 0;
    for (const tp of db.treePayments) {
      treeTotal += tp.amount;
      treeFundTotal += tp.allocation.treeFund;
      liquidityTotal += tp.allocation.asimovLiquidity;
    }
    // Credit fee-routing totals — SHAD-Credits, kept strictly separate from
    // the cents totals above. Rounded to 10dp so unit/100 splits never show
    // float dust in the report.
    const round10 = (n) => Math.round(n * 1e10) / 1e10;
    const creditFeeRouting = {
      unit: 'SHAD-Credits',
      currency: 'SHAD-Credits',
      creditUnitScale: CREDIT_UNIT_SCALE,
      count: db.creditFeeAllocations.length,
      grossCredits: round10(db.creditFeeAllocations.reduce((s, x) => s + x.grossCredits, 0)),
      treeFundCredits: round10(db.creditFeeAllocations.reduce((s, x) => s + x.allocationCredits.treeFund, 0)),
      asimovLiquidityCredits: round10(db.creditFeeAllocations.reduce((s, x) => s + x.allocationCredits.asimovLiquidity, 0)),
      platformCredits: round10(db.creditFeeAllocations.reduce((s, x) => s + x.allocationCredits.platform, 0)),
      excludedFromRealMoneyTotals: true,
      realMoneyValue: null,
      note: CREDIT_FEE_ROUTING_NOTE,
      entries: db.creditFeeAllocations.map((x) => ({ ...x })),
    };
    return {
      generatedAt: new Date().toISOString(),
      currency: 'cents',
      currencies: {
        realMoney: 'cents',
        creditFeeRouting: 'SHAD-Credits',
      },
      pools: { ...db.pools },
      poolMeanings: {
        treasury: 'platform operating revenue',
        owner: 'owed to the agent/asset owner',
        referrer: 'owed to the referrer',
        eco: 'green initiative reserve — paid out to Treegens for real planting',
        partner: 'owed to a partner',
        asimovLiquidity: 'earmarked for deepening $ASIMOV liquidity (accounting bucket; settlement is a queued on-chain intent)',
      },
      treePayments: {
        count: db.treePayments.length,
        totalCents: treeTotal,
        treeFundCents: treeFundTotal,
        asimovLiquidityCents: liquidityTotal,
      },
      onchainIntents: {
        total: db.onchainIntents.length,
        byStatus,
        byKind,
      },
      settlements: {
        total: db.settlements.length,
        pending: db.settlements.filter((s) => s.status === 'pending').length,
      },
      creditFeeRouting,
      caveats: [
        'Amounts are what the platform OWES, not what has been paid out.',
        'This ledger records settlement INTENT for on-chain transfers; it does not move money.',
        'Illustrative averages, not site-specific predictions.',
        'Tree payments are payment for planting and verification services already rendered.',
        CREDIT_FEE_ROUTING_NOTE,
      ],
    };
  }

  // NOTE: There is intentionally NO payout(), withdraw(), transfer(), or
  // settleToAccount() method. Cash-out is a separate, later sub-project.
}

module.exports = { TreasuryService, TreasuryError, POOLS, TREE_PAYMENT_NOTE };
