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
const progress = require('./lib/stripe-webhook-progress');

// item id (from payment-config.json) -> what it grants.
// Tiers map to billing-service tiers (free/pro/elite). Founder = lifetime Pro + bonus credits.
// Credit packs add credits (billing-service credit scale). Tune here.
/* What each purchased item grants — derived from lib/tiers.js so a price or
   entitlement change happens in exactly one place. The founder bonus credits
   are kept here because they are a promotional decision, not a tier property. */
let GRANTS;
try {
  GRANTS = require('./lib/tiers').grants();
  GRANTS.founder = Object.assign({}, GRANTS.founder, { credits: 26000 });
} catch (e) {
  console.error('[stripe-webhook] lib/tiers unavailable:', e && e.message);
  GRANTS = { founder:{tier:'pro',founder:true,credits:26000}, builder:{tier:'pro'}, pro:{tier:'pro'}, alpha:{tier:'elite'},
             credits_10:{credits:1000}, credits_25:{credits:2750}, credits_50:{credits:6000}, credits_100:{credits:13000} };
}

// Idempotency + retry safety — Stripe retries webhooks; never grant twice
// for the same session, and never mark an event processed when a grant
// step failed. Progress is tracked per step (lib/stripe-webhook-progress):
// a step is recorded only after it succeeds, the event is marked done
// only after every step succeeds, and any failure returns 500 so Stripe
// retries the remaining steps. Each step is idempotent on its own
// (billing.creditOnce is ledger-keyed, founder claim is session-keyed,
// economy.grant is idempotency-keyed, tier re-apply does not
// double-top-up), so a retry can never double-grant.
const PROCESSED_FILE = path.join(__dirname, 'data', 'stripe-processed.json');
function loadState() {
  try { return progress.parseProcessed(fs.readFileSync(PROCESSED_FILE, 'utf8')); }
  catch (_) { return progress.parseProcessed(''); }
}
function saveState(state) {
  // Throws on write failure: the caller 500s and Stripe retries, which
  // is safe because every grant step is idempotent.
  fs.writeFileSync(PROCESSED_FILE, progress.serialize(state));
}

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
      const state = loadState();
      if (progress.isDone(state, s.id)) return res.json({ received: true, duplicate: true });

      const { uid, item } = parseRef(s.client_reference_id);
      const g = GRANTS[item];
      const decision = progress.decideCheckout({
        uid, billingAvailable: !!billing, grant: g, amountTotal: s.amount_total,
      });
      if (decision === 'done-unattributable') {
        console.warn('[stripe-webhook] no uid on session ' + s.id + ' — cannot attribute (guest checkout?)');
        progress.markDone(state, s.id);
        saveState(state);
        return res.json({ received: true });
      }
      if (decision === 'done-no-grant') {
        console.warn('[stripe-webhook] unknown item "' + item + '" (amount ' + s.amount_total + ') — no grant');
        progress.markDone(state, s.id);
        saveState(state);
        return res.json({ received: true });
      }
      if (decision === 'retry') {
        // Billing down, or a paid session with no grant defined: do NOT
        // mark processed — 500 so Stripe retries instead of the payment
        // being silently swallowed.
        console.error('[stripe-webhook] checkout ' + s.id + ' not grantable yet (billing ' +
          (billing ? 'up' : 'DOWN') + ', item "' + item + '") — asking Stripe to retry');
        return res.status(500).json({ ok: false, error: 'grant not applied — retry' });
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
      const sparksToGrant = isTopUp && Number(s.amount_total) > 0
        ? Math.floor(Number(s.amount_total) / 100) : 0;

      const steps = progress.checkoutStepsFor({ grant: g, item, sparksToGrant });
      for (const step of progress.remainingSteps(state, s.id, steps)) {
        try {
          if (step === 'customer') {
            const email = (s.customer_details && s.customer_details.email) || undefined;
            await billing.getOrCreateCustomer(uid, email);
            // Capture the Stripe customer id so later subscription/invoice events resolve to this uid.
            if (s.customer) { mapCustomer(s.customer, uid); linkBillingRecord(uid, s.customer); }
          } else if (step === 'tier') {
            await billing.updateSubscription(uid, g.tier);
            console.log(`[stripe-webhook] granted "${item}" tier ${g.tier} to ${uid}`);
          } else if (step === 'credits') {
            // PAID SPARKS (durable ledger, PR #4): the pack lands as integer
            // micro-Sparks first (idempotent on the Stripe session), then the
            // legacy billing credit mirrors it for display. ensureAccount
            // runs first so the legacy migration can never double-count.
            const cm = require('./credit-meter');
            try { await cm.ensureAccount(uid); } catch (_) { /* migration is best-effort */ }
            await require('./lib/credits/credit-ledger').getDefault()
              .grant(uid, Math.round(g.credits * cm.MICROS_PER_BILLING_CREDIT), 'stripe_purchase', 'stripe:' + s.id + ':credits', { ref: item });
            if (typeof billing.creditOnce !== 'function') throw new Error('billing.creditOnce unavailable');
            const r = billing.creditOnce(uid, g.credits, 'stripe:' + item, 'stripe:' + item + ':' + s.id);
            console.log(`[stripe-webhook] credit grant "${item}" to ${uid}: ` +
              (r.credited ? `+${g.credits} credits` : 'already applied'));
          } else if (step === 'founder') {
            /* A founding seat is more than a tier. pricing.html promises a mark
               that is never minted again, a name in the build, and first claim
               on land — none of which a 'pro' tier can express. The register
               assigns the seat number those promises are made of, and is
               idempotent on the session id so a Stripe retry cannot burn two. */
            if (!founders) throw new Error('founder register unavailable');
            const seat = founders.claim(uid, {
              sessionId: s.id,
              email: (s.customer_details && s.customer_details.email) || null,
              amountTotal: s.amount_total,
            });
            console.log(`[stripe-webhook] founder seat ${seat.seat}` +
              (seat.overflow ? ' (BEYOND CAP — decide: honour or refund)' : '') +
              (seat.alreadyRecorded ? ' (already held)' : ''));
          } else if (step === 'sparks') {
            if (!economy) throw new Error('economy unavailable');
            await economy.grant(uid, sparksToGrant, 'stripe_topup:' + item, 'stripe:' + s.id);
            console.log(`[stripe-webhook] granted ${sparksToGrant} Sparks top-up to ${uid} (session ${s.id})`);
          }
        } catch (e) {
          console.error(`[stripe-webhook] step "${step}" failed for session ${s.id}:`, e.message);
          try { saveState(state); } catch (_) {}
          return res.status(500).json({ ok: false, error: 'grant step failed: ' + step });
        }
        progress.markStep(state, s.id, step);
        saveState(state);
      }
      progress.markDone(state, s.id);
      saveState(state);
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
      const state = loadState();
      if (progress.isDone(state, event.id)) return res.json({ received: true, duplicate: true });

      const uid = uidForCustomer(customerId);
      const decision = progress.decideLifecycle({ uid, billingAvailable: !!billing });
      if (decision === 'retry') {
        // No uid mapping yet (the checkout may not have landed) or billing
        // down: do NOT mark processed — 500 so Stripe retries instead of
        // a downgrade/renewal being lost forever.
        console.error(`[stripe-webhook] ${event.type} for customer ${customerId} not applicable yet (billing ` +
          (billing ? 'up' : 'DOWN') + ', uid ' + (uid || 'unmapped') + ') — asking Stripe to retry');
        return res.status(500).json({ ok: false, error: 'lifecycle not applied — retry' });
      }

      // Ensure billing-service's own reverse lookup + reset logic can resolve this uid.
      linkBillingRecord(uid, customerId);

      const steps = event.type === 'customer.subscription.deleted' ? ['downgrade']
        : event.type === 'invoice.payment_succeeded' ? ['reset'] : ['sync'];
      for (const step of progress.remainingSteps(state, event.id, steps)) {
        try {
          if (step === 'downgrade') {
            // Churned → downgrade to free.
            await billing.updateSubscription(uid, 'free');
            console.log(`[stripe-webhook] subscription cancelled — downgraded ${uid} to free`);
          } else {
            // Renewal reset / tier sync — billing.handleWebhook performs
            // it AND persists it, resolving the uid via the
            // stripeCustomerId linked above. Its own event log makes a
            // retry after success a no-op.
            if (typeof billing.handleWebhook !== 'function') throw new Error('billing.handleWebhook unavailable');
            await billing.handleWebhook(event);
            console.log(`[stripe-webhook] ${event.type} applied for ${uid}`);
          }
        } catch (e) {
          console.error(`[stripe-webhook] step "${step}" failed for event ${event.id}:`, e.message);
          try { saveState(state); } catch (_) {}
          return res.status(500).json({ ok: false, error: 'lifecycle step failed: ' + step });
        }
        progress.markStep(state, event.id, step);
        saveState(state);
      }
      progress.markDone(state, event.id);
      saveState(state);
    }
    res.json({ received: true });
  } catch (e) {
    console.error('[stripe-webhook] handler error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
};
