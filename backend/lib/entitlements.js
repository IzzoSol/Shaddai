'use strict';
/* lib/entitlements.js — per-tier feature flags, resolved for a user.
 *
 * ONE question, answered in ONE place: "does this user's plan carry feature X?"
 * The flags themselves live in lib/tiers.js (the plans table — the only place
 * plan contents are defined). This module resolves a userId to their tier via
 * billing-service (the same getCustomer lookup navi-routes.js uses) and reads
 * the flag off that tier.
 *
 * Callers: the Markets paper-trading routes (backend/markets/routes.js), the
 * Alpaca paper-order route (api-proxy-routes.js), the agent roster (Asimov,
 * server-production.js GET /api/agents), GET /api/entitlements/me, and the
 * dashboard gate script (public/shd-paper-gate.js, via that endpoint).
 *
 * Identity rules (the same ones the rest of the backend already uses):
 *   - no/unknown userId -> the 'free' tier. Anonymous is treated as free,
 *     never as anything above it.
 *   - legacy ids ('alpha'/'elite') resolve through tiers.byTier, the same
 *     mapping checkout uses, so a legacy member keeps their entitlements.
 * An unknown FLAG fails closed (a typo'd flag name reads false, never true).
 * A billing lookup failure reads as 'free' — the same fallback navi-routes
 * uses — it never invents a paid tier.
 *
 * FOUNDER (wave-11 W7): founder is orthogonal to tier, not a tier. A founder
 * carries tier 'pro' AND the three founder flags in tiers.FOUNDER.features.
 * Who is a founder is decided ONLY by lib/founders.js — the webhook's seat
 * register (backend/data/founders.json), the one durable founder record.
 * The webhook's `founder: true` grant was never persisted to billing, so
 * billing alone cannot tell a founder from a Pro subscriber, and no
 * client-supplied value is ever trusted: a founder flag is computed
 * server-side from that register, never from a header, body, or cookie.
 * No register entry (the normal case today — zero seats claimed) means
 * not a founder, for everyone, including Pro subscribers.
 */
const tiers = require('./tiers');

function tierOfUser(userId) {
  if (!userId) return 'free';
  try {
    const billing = require('../billing-service');
    const c = typeof billing.getCustomer === 'function' ? billing.getCustomer(userId) : null;
    const t = c && c.tier;
    if (t && tiers.byTier(t)) return t;
  } catch (_) { /* billing unavailable -> free */ }
  return 'free';
}

function featuresOfTier(tierId) {
  const t = tiers.byTier(tierId) || tiers.byTier('free');
  return (t && t.features) || {};
}

/* Founder status for a user, from the webhook's seat register only.
 * Returns { founder: boolean, seat: number|null }. A missing/unreadable
 * register reads as "nobody is a founder" — never fatal, never invented. */
function founderInfo(userId) {
  if (!userId) return { founder: false, seat: null };
  try {
    const founders = require('./founders');
    const rec = typeof founders.get === 'function' ? founders.get(userId) : null;
    if (rec) return { founder: true, seat: rec.seat };
  } catch (_) { /* register unavailable -> not a founder */ }
  return { founder: false, seat: null };
}

function isFounder(userId) { return founderInfo(userId).founder; }

/* The founder flags, as declared on the FOUNDER record in the plans table.
 * Kept behind a function (not a top-level read) so a table edit propagates
 * without a restart-sensitive cache. */
function founderFeatures() {
  return (tiers.FOUNDER && tiers.FOUNDER.features) || {};
}

function entitlementsFor(userId) {
  const tier = tierOfUser(userId);
  const found = founderInfo(userId);
  const features = Object.assign({}, featuresOfTier(tier));
  if (found.founder) Object.assign(features, founderFeatures());
  return { tier, founder: found.founder, founderSeat: found.seat, features };
}

function hasFeature(userId, flag) {
  if (!flag) return false;
  return entitlementsFor(userId).features[flag] === true;
}

/* The upgrade a gate should point at for `flag`, read from the plans table —
 * never hard-coded, so a table edit moves every gate's prompt with it.
 * The cheapest tier that carries the flag AND costs more than the caller's
 * current tier; if the caller's own tier already carries it, null (no upgrade
 * to sell them). If no pricier tier carries it, the cheapest carrier overall. */
/* The founder purchase as an upgrade target, read from the plans table —
 * never hard-coded, so a price/seat change moves every founder gate's
 * prompt with it. Shape matches a tier row (id/name/price/interval) so
 * gate responses stay uniform. */
function founderPurchase() {
  const f = tiers.FOUNDER;
  if (!f) return null;
  return { id: f.id, name: f.name, price: f.price, interval: f.interval, seats: f.seats };
}

function upgradeTierFor(flag, currentTierId, founderCarrier) {
  /* Founder flags are carried by no tier — a founder carrier already has
   * them (null: nothing to sell), and the only way in for anyone else is
   * the founder purchase. `founderCarrier` is the caller's founder status
   * from entitlementsFor(); omitted callers get the purchase pointer. */
  if (founderFeatures()[flag] === true) {
    if (founderCarrier) return null;
    return founderPurchase();
  }
  const carriers = tiers.TIERS.filter(t => t.features && t.features[flag] === true)
    .slice().sort((a, b) => (a.price || 0) - (b.price || 0));
  if (!carriers.length) return null;
  const cur = currentTierId ? tiers.byTier(currentTierId) : null;
  const curPrice = cur ? (cur.price || 0) : 0;
  if (cur && cur.features && cur.features[flag] === true) return null;
  const above = carriers.filter(t => (t.price || 0) > curPrice);
  const pick = (above.length ? above : carriers)[0];
  return { id: pick.id, name: pick.name, price: pick.price, interval: pick.interval };
}

module.exports = { tierOfUser, featuresOfTier, entitlementsFor, hasFeature, upgradeTierFor, isFounder, founderInfo, founderPurchase, founderFeatures };
