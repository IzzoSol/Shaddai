'use strict';
// paybox-settle.js — settle SHADDAI marketplace purchases into the selling AGENT's
// paybox, with a verifiable receipt/proof of task.
//
// This is a MERGE of two generations of this module:
//   • v2 (receipts-only) added idempotent per (user,itemId) receipts.
//   • v1 (ledger+escrow) provided the x402 credit ledger, 5% fee split, and the
//     job escrow rail (hold/release/refund) that /api/jobs and server-production use.
// Keeping BOTH means no caller breaks: settle() is idempotent AND still debits the
// buyer / credits the seller on the shared x402 ledger, and every legacy export
// (sellerBalance, listReceipts, resolveSkill, holdEscrow, releaseEscrow, refundEscrow,
// escrowFor, priceFor, rarityFor, hashStr, PayboxSettleError, FEE_RATE) remains intact.
//
//   await settle({ user, itemId, sellerAgent, amountCredits, reason, input, meta }) →
//     { ok, txId, charged, fee, net, buyerBalance, sellerBalance, receipt }
//   throws PayboxSettleError with .code/.status for the caller to map to HTTP.
//
// Non-custodial: it never moves real on-chain funds, only the in-app SHAD-Credits
// ledger (shared with x402-routes.js). No withdraw/cashout primitives exist by design.

const fs = require('fs');
const path = require('path');
const {
  chainReceipt,
  verifyReceiptChain,
  sealRecord,
  verifySealedRecord,
  commitValue,
  verifyCommitment,
} = require('./security-core');

const DATA_DIR = process.env.PAYBOX_DATA_DIR || path.join(__dirname, '..', 'data'); // override for tests
const LEDGER = path.join(DATA_DIR, 'x402-ledger.json');
const RECEIPTS = path.join(DATA_DIR, 'paybox-receipts.json');
const ESCROW = path.join(DATA_DIR, 'x402-escrow.json');
// Demo credits for new ids: 100 in dev/tests, 0 in production unless X402_DEMO_CREDITS is set (no free money from nothing).
const START_CREDITS = Math.max(0, Math.floor(Number(process.env.X402_DEMO_CREDITS ?? (process.env.NODE_ENV === 'production' ? 0 : 100)) || 0));   // matches x402-routes.js — every new user starts with demo credits
const FEE_RATE = 0.05;       // 5% marketplace fee
const RECEIPT_DOMAIN = 'shaddai:paybox:receipt:v1';
const WALLET_DOMAIN = 'shaddai:paybox:wallet-record:v1';

// PIKADON hardening 2026-11-30: hash-chained receipts are implemented but
// live money-path activation stays gated. Set
// SHADDAI_PAYBOX_RECEIPT_CHAIN=1 (and SHADDAI_RECEIPT_HMAC_SECRET for
// authenticated chain heads) only after Israel's explicit go. With the
// gate off, receipts keep the legacy shape byte-for-byte.
function receiptChainEnabled(env = process.env) {
  return env.SHADDAI_PAYBOX_RECEIPT_CHAIN === '1';
}
function receiptChainSecret(env = process.env) {
  return env.SHADDAI_RECEIPT_HMAC_SECRET || null;
}
function chainPayboxReceipt(receipt, receipts, { secret } = {}) {
  return chainReceipt(receipt, receipts, { secret, domain: RECEIPT_DOMAIN });
}
function verifyPayboxReceipts(receipts, { secret } = {}) {
  const list = Array.isArray(receipts) ? receipts : readReceipts();
  const allowPartial = list.length > 0 && Number.isInteger(list[0].seq) && list[0].seq !== 1;
  return verifyReceiptChain(list, { secret, domain: RECEIPT_DOMAIN, allowPartial });
}

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------- x402 credit ledger (shared with x402-routes.js) ---------------- */
function readLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')) || { balances: {}, txns: [] }; }
  catch (e) { return { balances: {}, txns: [] }; }
}
function writeLedger(d) {
  try { fs.writeFileSync(LEDGER, JSON.stringify(d, null, 2)); } catch (e) {}
}
function bal(db, u) {
  const id = String(u || '');
  // G1 SEV-5(b) (vi) — transplanted 2026-11-24: NEVER auto-fund the anonymous
  // shared identity. softAuth assigns 'local' to unauthenticated callers, so
  // the old auto-grant let anon hire/skill calls charge one shared wallet
  // that started at 100 demo credits. Verified guest ids are `guest:<uuid>`,
  // never 'local', so guest demo credits are unaffected. Returns 0 without
  // creating an entry; a stored 'local' balance (if any) is unreachable
  // through bal() — charges against it 402 as insufficient.
  if (!id || id === 'local') return 0;
  return (id in db.balances ? db.balances[id] : (db.balances[id] = START_CREDITS));
}
function r2(n) { return Math.round(n * 100) / 100; }

/* ---------------- receipts (array format, backward compatible) ---------------- */
function readReceipts() {
  try {
    const parsed = JSON.parse(fs.readFileSync(RECEIPTS, 'utf8'));
    return Array.isArray(parsed) ? parsed : (parsed && parsed.receipts) || [];
  } catch (e) { return []; }
}
function writeReceipts(list) {
  try { fs.writeFileSync(RECEIPTS, JSON.stringify(list.slice(-2000), null, 2)); } catch (e) {}
}
function findReceipt(user, itemId) {
  return readReceipts().find(r => r.user === user && r.itemId === itemId && r.type !== 'refund' && !r.refunded) || null;
}
function generateReceiptId() { return 'r_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

class PayboxSettleError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/* ---------------- settle: idempotent buy (debit buyer, credit seller, receipt) ---------------- */
async function settle({ user, itemId, sellerAgent, amountCredits, reason, input, meta }) {
  const buyer = String(user || '');
  // SECURITY (sweep C9): paid items need a real, verified account — never a
  // shared 'guest' bucket or a cheap-to-mint guest identity.
  const { isRealUserId } = require('./security/config');
  if (!isRealUserId(buyer) || buyer.indexOf('guest:') === 0) {
    throw new PayboxSettleError('AUTH_REQUIRED', 401, 'sign in with an account to buy this');
  }
  const seller = String(sellerAgent || 'SHADDAI').toUpperCase();
  const amt = Number(amountCredits);
  if (!itemId) throw new PayboxSettleError('ITEM_REQUIRED', 400, 'itemId is required');
  if (!(amt > 0)) throw new PayboxSettleError('BAD_AMOUNT', 400, 'amountCredits must be a positive number');

  const existing = findReceipt(buyer, itemId);
  if (existing) {
    // Idempotent replay: return the original outcome without double-charging.
    return {
      ok: true,
      txId: existing.txId || 'pb_replay',
      charged: existing.amount != null ? existing.amount : existing.amountCredits,
      fee: existing.fee || 0,
      net: existing.net != null ? existing.net : (existing.amount || 0) - (existing.fee || 0),
      buyerBalance: bal(readLedger(), buyer),
      sellerBalance: sellerBalance(seller),
      receipt: existing,
      replayed: true,
    };
  }

  const db = readLedger();
  const buyerBalance = bal(db, buyer);
  if (buyerBalance < amt) {
    throw new PayboxSettleError('INSUFFICIENT_CREDITS', 402, `Insufficient SHAD-Credits: have ${buyerBalance}, need ${amt}`);
  }

  const fee = r2(amt * FEE_RATE);
  const net = r2(amt - fee);
  db.balances[buyer] = r2(buyerBalance - amt);
  db.balances[seller] = r2(bal(db, seller) + net);
  const tx = {
    id: 'pb_' + Date.now().toString(36),
    user: buyer,
    payee: seller,
    itemId: String(itemId),
    amount: amt,
    fee,
    net,
    reason: reason || ('skill:' + itemId),
    at: Date.now(),
  };
  db.txns.unshift(tx);
  db.txns = db.txns.slice(0, 2000);
  writeLedger(db);

  const mergedMeta = Object.assign({}, meta || {});
  if (input !== undefined) mergedMeta.input = input;

  const receipt = {
    id: generateReceiptId(),
    txId: tx.id,
    user: buyer,
    seller,
    itemId: String(itemId),
    amount: amt,
    fee,
    net,
    reason: tx.reason,
    receiptAt: new Date().toISOString(),
    atUs: Date.now(),
    meta: Object.keys(mergedMeta).length ? mergedMeta : null,
  };
  const receipts = readReceipts();
  const storedReceipt = receiptChainEnabled()
    ? chainPayboxReceipt(receipt, receipts, { secret: receiptChainSecret() })
    : receipt;
  receipts.push(storedReceipt);
  writeReceipts(receipts);

  return {
    ok: true,
    txId: tx.id,
    charged: amt,
    fee,
    net,
    buyerBalance: db.balances[buyer],
    sellerBalance: db.balances[seller],
    receipt: storedReceipt,
  };
}

/* ---------------- refund: failed paid work nets zero ---------------- */
async function refundSettle({ txId, receiptId, reason } = {}) {
  const receipts = readReceipts();
  const receipt = receipts.find(r => (receiptId && r.id === receiptId) || (txId && r.txId === txId)) || null;
  if (!receipt) return { ok: false, refunded: false, error: 'receipt not found' };
  if (receipt.refunded) {
    return { ok: true, refunded: true, replayed: true, charged: 0, refundedAmount: receipt.amount || 0, receipt };
  }
  const buyer = String(receipt.user || '');
  const seller = String(receipt.seller || '').toUpperCase();
  const amt = Number(receipt.amount || receipt.amountCredits || 0);
  const net = Number(receipt.net != null ? receipt.net : amt - (receipt.fee || 0));
  if (!buyer || buyer === 'local' || !(amt > 0)) return { ok: false, refunded: false, error: 'receipt cannot be refunded' };

  const db = readLedger();
  db.balances[buyer] = r2(bal(db, buyer) + amt);
  if (seller && seller !== 'LOCAL') {
    const sellerBefore = seller in db.balances ? db.balances[seller] : bal(db, seller);
    db.balances[seller] = r2(sellerBefore - net);
  }
  const refundTx = {
    id: 'pb_refund_' + Date.now().toString(36),
    user: buyer,
    payee: seller || null,
    itemId: receipt.itemId,
    amount: -amt,
    fee: receipt.fee || 0,
    net: -net,
    reason: reason || ('refund:' + receipt.itemId),
    refundOf: receipt.txId,
    at: Date.now(),
  };
  db.txns.unshift(refundTx);
  db.txns = db.txns.slice(0, 2000);
  writeLedger(db);

  receipt.refunded = true;
  receipt.refundedAt = new Date().toISOString();
  receipt.refundTxId = refundTx.id;
  const refundReceipt = {
    id: generateReceiptId(),
    txId: refundTx.id,
    type: 'refund',
    user: buyer,
    seller,
    itemId: receipt.itemId,
    amount: amt,
    fee: receipt.fee || 0,
    net,
    reason: refundTx.reason,
    refundOf: receipt.txId,
    receiptAt: receipt.refundedAt,
    atUs: Date.now(),
    meta: { failedPaidCallNet: 0 },
  };
  const storedRefund = receiptChainEnabled()
    ? chainPayboxReceipt(refundReceipt, receipts, { secret: receiptChainSecret() })
    : refundReceipt;
  receipts.push(storedRefund);
  writeReceipts(receipts);
  return {
    ok: true,
    refunded: true,
    charged: 0,
    refundedAmount: amt,
    buyerBalance: db.balances[buyer],
    sellerBalance: seller ? db.balances[seller] : null,
    receipt,
    refundReceipt: storedRefund,
  };
}

/* ---------------- balance + receipts queries (legacy) ---------------- */
function sellerBalance(sellerAgent) {
  const seller = String(sellerAgent || 'SHADDAI').toUpperCase();
  return bal(readLedger(), seller);
}
function getReceipt(receiptId) {
  return readReceipts().find(r => r.id === receiptId) || null;
}
function listReceipts(user) {
  return readReceipts().filter(r => !user || r.user === user);
}

/* ---------------- wallet record integrity (local proofs) ---------------- */
// A sealed wallet record proves the snapshot was not altered after
// sealing; a commitment hides the balance until the salt is revealed.
// Neither moves money and neither changes the ledger format.
function sealWalletRecord(user, { secret, at } = {}) {
  const id = String(user || '');
  return sealRecord(WALLET_DOMAIN, {
    user: id,
    balance: bal(readLedger(), id),
    at: at || new Date().toISOString(),
  }, { secret });
}
function verifyWalletRecord(sealed, { secret } = {}) {
  return verifySealedRecord(WALLET_DOMAIN, sealed, { secret });
}
function commitWalletRecord(user, { salt, at } = {}) {
  const id = String(user || '');
  const value = { user: id, balance: bal(readLedger(), id), at: at || new Date().toISOString() };
  const { commitment, salt: usedSalt } = commitValue(value, { salt, domain: WALLET_DOMAIN + ':commitment' });
  return { user: id, commitment, salt: usedSalt, at: value.at };
}
function verifyWalletCommitment(user, salt, commitment, { balance, at } = {}) {
  const id = String(user || '');
  const value = { user: id, balance: balance != null ? Number(balance) : bal(readLedger(), id), at };
  return verifyCommitment(value, salt, commitment, { domain: WALLET_DOMAIN + ':commitment' });
}

/* ---------------- job escrow rail (legacy) ---------------- */
function readEscrow() {
  try { return JSON.parse(fs.readFileSync(ESCROW, 'utf8')) || { holds: {} }; }
  catch (e) { return { holds: {} }; }
}
function writeEscrow(d) {
  try { fs.mkdirSync(path.dirname(ESCROW), { recursive: true }); fs.writeFileSync(ESCROW, JSON.stringify(d, null, 2)); } catch (e) {}
}

async function holdEscrow({ buyer, jobId, amountCredits, reason }) {
  const user = String(buyer || 'guest');
  const amt = Number(amountCredits);
  if (!jobId) throw new PayboxSettleError('JOB_REQUIRED', 400, 'jobId is required');
  if (!(amt > 0)) throw new PayboxSettleError('BAD_AMOUNT', 400, 'amountCredits must be a positive number');

  const db = readLedger();
  const balance = bal(db, user);
  if (balance < amt) {
    throw new PayboxSettleError('INSUFFICIENT_CREDITS', 402, `Insufficient SHAD-Credits to hold escrow: have ${balance}, need ${amt}`);
  }
  db.balances[user] = r2(balance - amt);
  writeLedger(db);

  const esc = readEscrow();
  esc.holds[jobId] = {
    buyer: user,
    amount: amt,
    status: 'held',
    reason: reason || ('job:' + jobId),
    heldAt: Date.now(),
  };
  writeEscrow(esc);
  return { ok: true, jobId, buyer: user, held: amt, remainingBalance: db.balances[user] };
}

async function releaseEscrow({ jobId, toAgent }) {
  const esc = readEscrow();
  const hold = esc.holds[jobId];
  if (!hold || hold.status !== 'held') return { ok: false, released: false };
  const agent = String(toAgent || 'SHADDAI').toUpperCase();

  const db = readLedger();
  db.balances[agent] = r2(bal(db, agent) + hold.amount);
  writeLedger(db);

  hold.status = 'released';
  hold.releasedTo = agent;
  hold.releasedAt = Date.now();
  esc.holds[jobId] = hold;
  writeEscrow(esc);
  return { ok: true, released: true, jobId, toAgent: agent, amount: hold.amount };
}

async function refundEscrow({ jobId }) {
  const esc = readEscrow();
  const hold = esc.holds[jobId];
  if (!hold || hold.status !== 'held') return { ok: false, refunded: false };

  const db = readLedger();
  db.balances[hold.buyer] = r2(bal(db, hold.buyer) + hold.amount);
  writeLedger(db);

  hold.status = 'refunded';
  hold.refundedAt = Date.now();
  esc.holds[jobId] = hold;
  writeEscrow(esc);
  return { ok: true, refunded: true, jobId, toBuyer: hold.buyer, amount: hold.amount };
}

function escrowFor(jobId) {
  return readEscrow().holds[jobId] || null;
}

/* ---------------- exact skill pricing (no hash-derived prices) ---------------- */
function hashStr(s) {
  let h = 2166136261;
  s = String(s || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}
// Legacy helpers fail closed: a price exists only when the skill record
// itself carries an exact credit price. Sparks tuition is not converted
// into run credits here.
function priceFor() { return null; }
function rarityFor() { return null; }

function resolveSkill(skill) {
  if (!skill || !skill.id) return null;
  const rawPrice = skill.price_credits != null ? skill.price_credits : skill.priceCredits;
  const price = Number(rawPrice);
  if (!Number.isFinite(price) || price <= 0) return null;
  const sellerRaw = skill.sellerAgent || skill.seller_agent || skill.agent || (skill.teacher && skill.teacher.id);
  const seller = sellerRaw ? String(sellerRaw).toUpperCase() : '';
  if (!seller) return null;
  return {
    id: skill.id,
    priceCredits: price,
    sellerAgent: seller,
    rarity: skill.tier || skill.rarity || null,
    category: String(skill.category || skill.track || skill.type || 'skill').toLowerCase(),
    priceSource: 'skill_record',
  };
}

module.exports = {
  settle,
  refundSettle,
  sellerBalance,
  getReceipt,
  listReceipts,
  receiptChainEnabled,
  chainPayboxReceipt,
  verifyPayboxReceipts,
  sealWalletRecord,
  verifyWalletRecord,
  commitWalletRecord,
  verifyWalletCommitment,
  resolveSkill,
  priceFor,
  rarityFor,
  hashStr,
  holdEscrow,
  releaseEscrow,
  refundEscrow,
  escrowFor,
  PayboxSettleError,
  FEE_RATE,
  START_CREDITS,
};