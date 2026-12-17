'use strict';
/**
 * marketplace-security.js — listing integrity + anti-scam trade proofs.
 *
 * A listing is bound to a SHA-256 hash of its canonical core fields.
 * A trade offer is bound to that listing hash; changing the offer (or
 * the listing under it) resets both accepts, and settlement requires
 * both parties to have accepted the exact current offer hash.
 * PIKADON audit hooks fail closed on secret-shaped fields, missing
 * identity fields, hash mismatches, and self-dealing.
 */
const {
  hashRecord,
  hmacSha256Hex,
  timingSafeEqualHex,
  findSecretFields,
  redactSecrets,
  encodeFields,
} = require('./security-core');

const LISTING_DOMAIN = 'shaddai:marketplace:listing:v1';
const OFFER_DOMAIN = 'shaddai:marketplace:offer:v1';
const RECEIPT_DOMAIN = 'shaddai:marketplace:trade-receipt:v1';
const AUDIT_DOMAIN = 'shaddai:marketplace:audit:v1';
const PROOF_DOMAIN = 'shaddai:marketplace:party-proof:v1';

function listingCore(listing = {}) {
  return {
    id: listing.id || listing.itemId || null,
    seller: listing.seller || listing.sellerId || null,
    name: listing.name || listing.title || null,
    kind: listing.kind || listing.source || null,
    price: listing.price != null ? Number(listing.price) : (listing.priceCredits != null ? Number(listing.priceCredits) : null),
    desc: listing.desc || listing.description || '',
    skillId: listing.skillId || listing.skill_id || null,
    image: listing.image || null,
    status: listing.status || 'live',
    at: listing.at || listing.createdAt || null,
    // 3D asset terms are part of what a buyer relies on — bind them into
    // the hash so a rig/validator claim cannot change after audit.
    assetType: listing.assetType || null,
    joints: listing.joints != null ? Number(listing.joints) : null,
    validated: listing.validated === true ? true : null,
    assetRef: listing.assetRef || null,
  };
}

function listingHash(listing) {
  return hashRecord(LISTING_DOMAIN, listingCore(listing));
}

function auditListing(listing = {}, { buyerId, raw } = {}) {
  const core = listingCore(listing);
  const hash = listingHash(listing);
  const blockers = [];
  const warnings = [];
  if (!core.id) blockers.push('MISSING_ID');
  if (!core.seller) blockers.push('MISSING_SELLER');
  if (!core.name) blockers.push('MISSING_NAME');
  if (core.price == null || !Number.isFinite(core.price) || core.price < 0) blockers.push('BAD_PRICE');
  if (core.price === 0) warnings.push('ZERO_PRICE');
  if (core.kind === 'skill') {
    if (!core.skillId) blockers.push('MISSING_SKILL_ID');
    else if (!/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(String(core.skillId))) blockers.push('BAD_SKILL_ID');
  }
  if (listing.listingHash && !timingSafeEqualHex(String(listing.listingHash), hash)) blockers.push('LISTING_HASH_MISMATCH');
  const secretFields = findSecretFields(raw || listing);
  if (secretFields.length) blockers.push('SECRET_FIELD_PRESENT');
  if (buyerId && core.seller && String(buyerId) === String(core.seller)) blockers.push('SELF_DEALING');
  const verdict = blockers.length ? 'FAIL' : 'PASS';
  const auditHash = hashRecord(AUDIT_DOMAIN, {
    listingHash: hash,
    id: core.id,
    seller: core.seller,
    verdict,
    blockers,
    warnings,
  });
  return { ok: verdict === 'PASS', verdict, blockers, warnings, listingHash: hash, auditHash };
}

function sealListing(listing = {}, opts = {}) {
  const audit = auditListing(listing, opts);
  return {
    ...listing,
    listingHash: audit.listingHash,
    pikadonAudit: {
      verdict: audit.verdict,
      auditHash: audit.auditHash,
      blockers: audit.blockers,
      warnings: audit.warnings,
    },
  };
}

function verifyListing(listing = {}, opts = {}) {
  const audit = auditListing(listing, opts);
  return { ...audit, ok: audit.ok && (!listing.listingHash || timingSafeEqualHex(String(listing.listingHash), audit.listingHash)) };
}

function offerCore(offer = {}) {
  return {
    id: offer.id || null,
    listingId: offer.listingId || null,
    listingHash: offer.listingHash || null,
    buyerId: offer.buyerId || null,
    sellerId: offer.sellerId || null,
    terms: redactSecrets(offer.terms || {}),
    version: Number(offer.version) || 1,
  };
}

function offerHash(offer) {
  return hashRecord(OFFER_DOMAIN, offerCore(offer));
}

function createTradeOffer({ id, listing, buyerId, sellerId, terms } = {}) {
  const core = listingCore(listing || {});
  const offer = {
    id: id || ('offer_' + listingHash(listing || {}).slice(0, 12)),
    listingId: core.id,
    listingHash: listingHash(listing || {}),
    buyerId: buyerId || null,
    sellerId: sellerId || core.seller || null,
    terms: redactSecrets(terms || {}),
    version: 1,
    accepts: { buyer: false, seller: false },
    acceptedHash: { buyer: null, seller: null },
  };
  offer.offerHash = offerHash(offer);
  return offer;
}

function acceptTradeOffer(offer, party, acceptedOfferHash) {
  if (!offer || !['buyer', 'seller'].includes(party)) return { ok: false, code: 'BAD_PARTY' };
  const current = offerHash(offer);
  if (!timingSafeEqualHex(String(acceptedOfferHash || ''), current)) {
    return { ok: false, code: 'STALE_OFFER', offerHash: current };
  }
  offer.offerHash = current;
  offer.accepts[party] = true;
  offer.acceptedHash[party] = current;
  return { ok: true, code: 'ACCEPTED', offerHash: current };
}

function changeTradeOffer(offer, changes = {}) {
  const next = {
    ...offer,
    terms: redactSecrets({ ...(offer.terms || {}), ...(changes.terms || {}) }),
    version: (Number(offer.version) || 1) + 1,
    accepts: { buyer: false, seller: false },
    acceptedHash: { buyer: null, seller: null },
  };
  if (changes.listing) {
    next.listingId = listingCore(changes.listing).id;
    next.listingHash = listingHash(changes.listing);
  }
  next.offerHash = offerHash(next);
  return next;
}

function canSettleTrade(offer, { listing } = {}) {
  const blockers = [];
  if (!offer) return { ok: false, blockers: ['MISSING_OFFER'] };
  const current = offerHash(offer);
  if (!timingSafeEqualHex(String(offer.offerHash || ''), current)) blockers.push('OFFER_HASH_MISMATCH');
  if (!offer.buyerId || !offer.sellerId) blockers.push('MISSING_PARTY');
  if (offer.buyerId && offer.sellerId && String(offer.buyerId) === String(offer.sellerId)) blockers.push('SELF_DEALING');
  if (listing && !timingSafeEqualHex(String(offer.listingHash || ''), listingHash(listing))) blockers.push('LISTING_CHANGED');
  for (const party of ['buyer', 'seller']) {
    if (!offer.accepts || offer.accepts[party] !== true) blockers.push('NOT_ACCEPTED_' + party.toUpperCase());
    if (!offer.acceptedHash || !timingSafeEqualHex(String(offer.acceptedHash[party] || ''), current)) blockers.push('STALE_ACCEPT_' + party.toUpperCase());
  }
  return { ok: blockers.length === 0, blockers, offerHash: current };
}

function partyProof(receiptHash, partyId, role, secret) {
  const bytes = encodeFields(PROOF_DOMAIN, [
    ['receiptHash', String(receiptHash || '')],
    ['partyId', String(partyId || '')],
    ['role', String(role || '')],
  ]);
  return secret ? hmacSha256Hex(secret, bytes) : hashRecord(PROOF_DOMAIN, { receiptHash, partyId, role });
}

function createTradeReceipt(offer, { txId, amount, fee, net, at, secret } = {}) {
  const core = {
    offerId: offer && offer.id,
    offerHash: offer && offerHash(offer),
    listingId: offer && offer.listingId,
    listingHash: offer && offer.listingHash,
    buyerId: offer && offer.buyerId,
    sellerId: offer && offer.sellerId,
    txId: txId || null,
    amount: amount != null ? Number(amount) : null,
    fee: fee != null ? Number(fee) : null,
    net: net != null ? Number(net) : null,
    at: at || new Date().toISOString(),
  };
  const receiptHash = hashRecord(RECEIPT_DOMAIN, core);
  return {
    ...core,
    receiptHash,
    partyProofs: {
      buyer: partyProof(receiptHash, core.buyerId, 'buyer', secret),
      seller: partyProof(receiptHash, core.sellerId, 'seller', secret),
    },
  };
}

function verifyTradeReceipt(receipt, { secret } = {}) {
  if (!receipt || typeof receipt !== 'object') return { ok: false, code: 'BAD_RECEIPT' };
  const { receiptHash, partyProofs, ...core } = receipt;
  const expected = hashRecord(RECEIPT_DOMAIN, core);
  if (!timingSafeEqualHex(String(receiptHash || ''), expected)) return { ok: false, code: 'HASH_MISMATCH' };
  const buyer = partyProof(expected, core.buyerId, 'buyer', secret);
  const seller = partyProof(expected, core.sellerId, 'seller', secret);
  if (!partyProofs || !timingSafeEqualHex(String(partyProofs.buyer || ''), buyer)) return { ok: false, code: 'BUYER_PROOF_MISMATCH' };
  if (!timingSafeEqualHex(String(partyProofs.seller || ''), seller)) return { ok: false, code: 'SELLER_PROOF_MISMATCH' };
  return { ok: true, code: 'OK', receiptHash: expected };
}

module.exports = {
  LISTING_DOMAIN,
  OFFER_DOMAIN,
  RECEIPT_DOMAIN,
  listingCore,
  listingHash,
  auditListing,
  sealListing,
  verifyListing,
  createTradeOffer,
  acceptTradeOffer,
  changeTradeOffer,
  canSettleTrade,
  createTradeReceipt,
  verifyTradeReceipt,
};
