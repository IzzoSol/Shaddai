'use strict';
/**
 * token-topup.js — INTERFACE STUB for a possible future $SPARKS token.
 *
 * Nothing here touches a chain. No RPC, no wallet, no mint, no keys. The
 * chain, mint, supply and conversion rate are undecided, so this file only
 * fixes the SHAPE of the integration so the credit ledger is ready for it:
 *
 *   a verified on-chain deposit  →  ledger.grant(uid, credits,
 *                                     'token_topup', 'token:<chain>:<txid>')
 *
 * The idempotency key is the chain + transaction id, so a deposit can never
 * be credited twice. Top-ups only flow INTO credits; there is no cash-out.
 * The core platform must keep working with this disabled (it is, by default).
 * Before enabling anything: legal review, an audited verifier, and a decided
 * conversion rate.
 */
class NotImplementedError extends Error { constructor(m) { super(m); this.code = 'NOT_IMPLEMENTED'; } }

/**
 * @typedef {object} TokenDepositVerifier
 * @property {string} chain                              e.g. 'solana'
 * @property {(txid: string) => Promise<{ to: string, amountBaseUnits: bigint, confirmations: number, memoUserId?: string }>} verifyDeposit
 * @property {(amountBaseUnits: bigint) => number} creditsFor  conversion rule (integer credits)
 */

function isEnabled() {
  return String(process.env.SPARKS_TOKEN_TOPUPS_ENABLED || '').toLowerCase() === 'true';
}

/** Placeholder verifier: always refuses. Replace with an audited implementation. */
const disabledVerifier = {
  chain: 'none',
  async verifyDeposit() { throw new NotImplementedError('$SPARKS token top-ups are not implemented'); },
  creditsFor() { throw new NotImplementedError('$SPARKS conversion rate is not decided'); },
};

/** Credit a verified deposit. Exported so the shape is tested; unused in prod. */
async function creditVerifiedDeposit({ ledger, verifier = disabledVerifier, userId, txid, minConfirmations = 32 }) {
  if (!isEnabled()) throw new NotImplementedError('$SPARKS token top-ups are disabled');
  if (typeof txid !== 'string' || !/^[A-Za-z0-9]{32,128}$/.test(txid)) throw new Error('bad txid');
  const dep = await verifier.verifyDeposit(txid);
  if (dep.confirmations < minConfirmations) throw new Error('deposit not final yet');
  if (dep.memoUserId && dep.memoUserId !== userId) throw new Error('deposit belongs to another user');
  const credits = verifier.creditsFor(dep.amountBaseUnits);
  if (!Number.isSafeInteger(credits) || credits <= 0) throw new Error('deposit too small');
  return ledger.grant(userId, credits, 'token_topup', `token:${verifier.chain}:${txid}`, { ref: txid });
}

module.exports = { isEnabled, disabledVerifier, creditVerifiedDeposit, NotImplementedError };
