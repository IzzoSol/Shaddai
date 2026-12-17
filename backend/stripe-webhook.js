'use strict';
// ============================================================================
// Stripe webhook — grants tier/credits when a hosted Payment Link checkout
// completes. This is the piece that turns "money in Stripe" into "user actually
// upgraded / got credits" in billing-service.
//
// Mounted in server-production.js with express.raw() BEFORE express.json(), because
// signature verification needs the RAW request body.
//
// Setup: after deploying, create an endpoint at dashboard.stripe.com/webhooks
//   URL:    https://<your-domain>/api/stripe/webhook
//   Event:  checkout.session.completed
// then paste the signing secret into .env as STRIPE_WEBHOOK_SECRET=whsec_...
// ============================================================================
const fs = require('fs');
const path = require('path');
let billing = null; try { billing = require('./billing-service'); } catch (_) {}
let Stripe = null;  try { Stripe = require('stripe'); } catch (_) {}
let economy = null; try { economy = require('./economy-service').getDefault(); } catch (_) {}
let founders = null; try { founders = require('./lib/founders'); } catch (_) {}

// item id (from payment-config.json) -> what it grants.
// Tiers map to billing-service tiers. Founder = Pro first year + perks.
// Credit packs add credits (billing-service credit scale). Tune here.
/* What each purchased item grants — derived from lib/tiers.js so a price or
   entitlement change happens in exactly one place. The founder bonus credits
   are kept here because they are a promotional decision, not a tier property. */
let GRANTS;
try {
  GRANTS = require('./lib/tiers').grants();
  /* founder: Pro first year + perks, no credit bonus (lock) */
} catch (e) {
  console.error('[stripe-webhook] lib/tiers unavailable:', e && e.message);
  GRANTS = { founder:{tier:'pro',founder:true}, build:{tier:'build'}, builder:{tier:'builder'}, pro:{tier:'pro'}, alpha:{tier:'elite'},
             credits_10:{credits:1000}, credits_25:{credits:2500}, credits_50:{credits:5000}, credits_100:{credits:10000} };
}

// Idempotency — Stripe retries webhooks; never grant twice for the same session.
const PROCESSED_FILE = path.join(__dirname, 'data', 'stripe-processed.json');
function loadProcessed() { try { return new Set(JSON.parse(fs.readFileSync(PROCESSED_FILE, 'utf8'))); } catch (_) { return new Set(); } }
function saveProcessed(set) { try { fs.writeFileSync(PROCESSED_FILE, JSON.stringify([...set].slice(-5000))); } catch (_) {} }

// uid ↔ stripeCustomerId map — captured at checkout so LATER lifecycle events
// (subscription.deleted / invoice.payment_succeeded) which carry only the Stripe
// customer id can resolve back to our internal uid. Durable JSON backup; also
// mirrored onto the live billing record so billing-service's own reverse lookup
// resolves after this.
const CUSTOMER_MAP_FILE = path.join(__dirname, 'data', 'stripe-customers.json');
function loadCustomerMap() { try { return JSON.parse(fs.readFileSync(CUSTOMER_MAP_FILE, 'utf8')); } catch (_) { return {}; } }
function saveCustomerMap(m) { try { fs.writeFileSync(CUSTOMER_MAP_FILE, JSON.stringify(m, null, 2)); } catch (_) {} }
function mapCustomer(customerId, uid) {
  if (!customerId || !uid || uid === 'guest') return;
  const m = loadCustomerMap();
  if (m[customerId] !== uid) { m[customerId] = uid; saveCustomerMap(m); }
}
function uidForCustomer(customerId) {
  if (!customerId) return null;
  const m = loadCustomerMap();
  return m[customerId] || null;
}
// Mirror the stripe customer id onto the (live) billing record so billing-service's
// own stripeCustomerId reverse lookup + reset logic works. getCustomer returns the
// live object reference, so this mutation sticks.
function linkBillingRecord(uid, customerId) {
  if (!uid || !customerId || !billing) return;
  try {
    const c = billing.getCustomer(uid);
    if (c && c.stripeCustomerId !== customerId) c.stripeCustomerId = customerId;
  } catch (_) {}
}

// client_reference_id is "uid-item" (Firebase uids have no hyphen; item may contain underscores).
function parseRef(ref) {
  if (!ref) return {};
  const i = ref.indexOf('-');
  if (i < 0) return { uid: ref };                       // legacy: uid only
  return { uid: ref.slice(0, i), item: ref.slice(i + 1) };
}

module.exports = async function stripeWebhook(req, res) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const sig = req.headers['stripe-signature'];
  if (!secret || !Stripe) {
    return res.status(503).json({ ok: false, error: 'webhook not configured — set STRIPE_WEBHOOK_SECRET' });
  }
  const stripe = Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_signature_check_only'); // constructEvent needs no real key

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, secret);   // req.body MUST be the raw Buffer
  } catch (e) {
    return res.status(400).json({ ok: false, error: 'bad signature' });
  }

  try {
    if (event.type === 'checkout.session.completed') {
      const s = event.data.object;
      const processed = loadProcessed();
      if (processed.has(s.id)) return res.json({ received: true, duplicate: true });

      const { uid, item } = parseRef(s.client_reference_id);
      // SECURITY (2026-12-16): client_reference_id is attacker-controlled —
      // anyone can append uid-founder to the CHEAPEST public Payment Link.
      // Grant only when Stripe says the session is actually PAID and the
      // amount charged covers the claimed item's canonical price (USD).
      // Underpaid/unpaid sessions are recorded processed (no retry loop)
      // and grant NOTHING.
      const _expectedCents = (() => {
        try {
          const tiers = require('./lib/tiers');
          const t = tiers.byId(item);
          if (t && t.price > 0) return Math.round(t.price * 100);
          const pack = (tiers.CREDIT_PACKS || []).find((c) => c.id === item);
          if (pack) return Math.round(pack.usd * 100);
        } catch (_) {}
        return null;
      })();
      const _paidOk = s.payment_status === 'paid' || s.payment_status === 'no_payment_required';
      const _amountOk = _expectedCents != null
        && String(s.currency || 'usd').toLowerCase() === 'usd'
        && Number(s.amount_total) >= _expectedCents;
      if (!_paidOk || !_amountOk) {
        console.warn('[stripe-webhook] REFUSED grant: item=' + item + ' payment_status=' + s.payment_status
          + ' amount_total=' + s.amount_total + ' expected>=' + _expectedCents + ' currency=' + s.currency);
        processed.add(s.id); saveProcessed(processed);
        return res.json({ received: true, granted: false, reason: 'unpaid_or_underpaid' });
      }
      if (uid && uid !== 'guest' && billing) {
        const email = (s.customer_details && s.customer_details.email) || undefined;
        try { await billing.getOrCreateCustomer(uid, email); } catch (_) {}
        // Capture the Stripe customer id so later subscription/invoice events resolve to this uid.
        if (s.customer) { mapCustomer(s.customer, uid); linkBillingRecord(uid, s.customer); }
        const g = GRANTS[item];
        // PAID SPARKS (durable ledger): packs land in the append-only,
        // idempotent ledger as integer micro-Sparks (billing credits × 10,000,
        // since 100 billing credits = 1 Spark). ensureAccount runs FIRST so the one-time legacy
        // migration snapshot can never also count this purchase. If the ledger
        // write fails we return 500 WITHOUT marking the session processed, so
        // Stripe retries; the idempotency key makes the retry safe.
        if (g && g.credits) {
          const cm = require('./credit-meter');
          try { await cm.ensureAccount(uid); } catch (_) { /* migration is best-effort */ }
          await require('./lib/credits/credit-ledger').getDefault()
            .grant(uid, Math.round(g.credits * cm.MICROS_PER_BILLING_CREDIT), 'stripe_purchase', 'stripe:' + s.id + ':credits', { ref: item });
        }
        if (g) {
          if (g.tier)    { try { await billing.updateSubscription(uid, g.tier); } catch (e) { console.warn('[stripe-webhook] tier grant failed:', e.message); } }
          if (g.credits) { try { billing.credit(uid, g.credits, 'stripe:' + item); } catch (e) { console.warn('[stripe-webhook] credit grant failed:', e.message); } }
          console.log(`[stripe-webhook] granted "${item}" to ${uid}` + (g.credits ? ` (+${g.credits} credits)` : ''));

          /* A founding seat is more than a tier. pricing.html promises a mark
             that is never minted again, a name in the build, and first claim
             on land — none of which a 'pro' tier can express. The register
             assigns the seat number those promises are made of, and is
             idempotent on the session id so a Stripe retry cannot burn two. */
          if (item === 'founder' && founders) {
            try {
              const seat = founders.claim(uid, {
                sessionId: s.id,
                email: (s.customer_details && s.customer_details.email) || null,
                amountTotal: s.amount_total,
              });
              console.log(`[stripe-webhook] founder seat ${seat.seat}` +
                (seat.overflow ? ' (BEYOND CAP — decide: honour or refund)' : '') +
                (seat.alreadyRecorded ? ' (already held)' : ''));
            } catch (e) { console.warn('[stripe-webhook] founder register failed:', e.message); }
          }
        } else {
          console.warn('[stripe-webhook] unknown item "' + item + '" (amount ' + s.amount_total + ') — no grant');
        }
        // SPARKS: 1 Spark = $1, fixed — computed from the REAL amount Stripe
        // charged (amount_total, in cents), not from the credit-pack table
        // above (those numbers bake in marketing bonuses, not a clean $1
        // rate). This is the "$1 = 1 Spark" TOP-UP path into the real Sparks
        // economy (economy-service.js), separate from the credits/tier grant.
        // s.id is the idempotency key, so a retry can never double-grant.
        //
        // TOP-UPS ONLY. This used to fire on every payment including
        // subscriptions, which — once tiers carried a monthly Spark allowance —
        // meant a $49 Pro signup granted 49 Sparks from the amount PLUS the 20
        // Spark allowance: $69 of credit sold for $49, on every subscription.
        // A subscription buys its allowance; a pack buys Sparks by the dollar.
        const isTopUp = /^credits_/.test(String(item || ''));
        if (economy && isTopUp && Number(s.amount_total) > 0) {
          const sparksToGrant = Math.floor(Number(s.amount_total) / 100);
          if (sparksToGrant > 0) {
            try {
              await economy.grantSparks(uid, sparksToGrant, 'stripe_topup:' + item, 'stripe:' + s.id); // whole Sparks, not units
              console.log(`[stripe-webhook] granted ${sparksToGrant} Sparks top-up to ${uid} (session ${s.id})`);
            } catch (e) { console.warn('[stripe-webhook] Sparks grant failed:', e.message); }
          }
        }
      } else {
        console.warn('[stripe-webhook] no uid on session ' + s.id + ' — cannot attribute (guest checkout?)');
      }
      processed.add(s.id);
      saveProcessed(processed);
    }

    // ── SUBSCRIPTION LIFECYCLE ────────────────────────────────────────────────
    // Churned/renewed users must not keep a paid tier forever. These events carry
    // only the Stripe customer id, so we resolve the uid from the checkout-time map.
    else if (
      event.type === 'customer.subscription.deleted' ||
      event.type === 'invoice.payment_succeeded' ||
      event.type === 'customer.subscription.updated'
    ) {
      const obj = event.data.object || {};
      const customerId = obj.customer;
      const uid = uidForCustomer(customerId);

      // Idempotency — skip if we've already handled this exact event id.
      const processed = loadProcessed();
      if (processed.has(event.id)) return res.json({ received: true, duplicate: true });

      if (!uid || !billing) {
        console.warn(`[stripe-webhook] ${event.type} for customer ${customerId} — no uid mapping (checkout predates map?)`);
      } else {
        // Ensure billing-service's own reverse lookup + reset logic can resolve this uid.
        linkBillingRecord(uid, customerId);

        if (event.type === 'customer.subscription.deleted') {
          // Churned → downgrade to free.
          try {
            await billing.updateSubscription(uid, 'free');
            console.log(`[stripe-webhook] subscription cancelled — downgraded ${uid} to free`);
          } catch (e) { console.warn('[stripe-webhook] downgrade failed:', e.message); }
        } else if (event.type === 'invoice.payment_succeeded') {
          // Successful renewal → reset monthly credits for the current tier.
          // billing.handleWebhook performs the reset AND persists it (no public setter exists),
          // resolving the uid via the stripeCustomerId we just linked above.
          try {
            if (typeof billing.handleWebhook === 'function') await billing.handleWebhook(event);

            console.log(`[stripe-webhook] invoice paid — ${uid} renewed`);
          } catch (e) { console.warn('[stripe-webhook] credit reset failed:', e.message); }
        } else if (event.type === 'customer.subscription.updated') {
          // Tier/status change from Stripe (plan swap, past_due, etc.) — let billing sync it.
          try { if (typeof billing.handleWebhook === 'function') await billing.handleWebhook(event); }
          catch (e) { console.warn('[stripe-webhook] subscription update sync failed:', e.message); }
        }
      }
      processed.add(event.id);
      saveProcessed(processed);
    }
    res.json({ received: true });
  } catch (e) {
    console.error('[stripe-webhook] handler error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
};
