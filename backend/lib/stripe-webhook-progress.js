'use strict';
// Stripe webhook progress ledger (2026-11-26) — pure state logic for
// backend/stripe-webhook.js.
//
// The webhook used to mark an event processed even when a grant or
// downgrade threw, so Stripe got 200 and never retried: paid users got
// nothing, churned users kept Pro. Progress is now tracked per grant
// step: a step is recorded only after it succeeds, the event is marked
// done only after every step succeeds, and any failure returns 500 so
// Stripe retries the remaining steps. Each step is idempotent on its
// own (billing.creditOnce is ledger-keyed, founder claim is
// session-keyed, economy.grant is idempotency-keyed, tier re-apply does
// not double-top-up), so a retry can never double-grant.
//
// Stored shape: { done: [id...], steps: { id: [step...] } }.
// The legacy shape (a bare JSON array of ids) parses as all-done.

const MAX_DONE = 5000;

function emptyState() {
  return { done: new Set(), steps: new Map() };
}

function parseProcessed(raw) {
  const state = emptyState();
  if (!raw) return state;
  let parsed;
  try { parsed = JSON.parse(raw); } catch (_) { return state; }
  if (Array.isArray(parsed)) {
    for (const id of parsed) if (typeof id === 'string') state.done.add(id);
    return state;
  }
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.done)) {
      for (const id of parsed.done) if (typeof id === 'string') state.done.add(id);
    }
    if (parsed.steps && typeof parsed.steps === 'object') {
      for (const [id, steps] of Object.entries(parsed.steps)) {
        if (Array.isArray(steps)) {
          state.steps.set(id, new Set(steps.filter((s) => typeof s === 'string')));
        }
      }
    }
  }
  return state;
}

function serialize(state) {
  const steps = {};
  for (const [id, set] of state.steps) {
    if (!state.done.has(id) && set.size) steps[id] = [...set];
  }
  return JSON.stringify({ done: [...state.done].slice(-MAX_DONE), steps });
}

function isDone(state, id) {
  return state.done.has(id);
}

function markStep(state, id, step) {
  if (!state.steps.has(id)) state.steps.set(id, new Set());
  state.steps.get(id).add(step);
}

function markDone(state, id) {
  state.done.add(id);
  state.steps.delete(id);
}

function remainingSteps(state, id, required) {
  if (state.done.has(id)) return [];
  const done = state.steps.get(id) || new Set();
  return required.filter((s) => !done.has(s));
}

// A checkout with no attributable uid can never be granted, on any
// retry — it is done. Billing being down, or a PAID session whose item
// has no grant (config/tiers failure), must retry: marking either done
// would silently swallow money Stripe already collected.
function decideCheckout({ uid, billingAvailable, grant, amountTotal }) {
  if (!uid || uid === 'guest') return 'done-unattributable';
  if (!billingAvailable) return 'retry';
  if (!grant) return Number(amountTotal) > 0 ? 'retry' : 'done-no-grant';
  return 'run';
}

// A lifecycle event with no uid mapping may simply have arrived before
// its checkout (out-of-order delivery); billing being down is
// transient. Both retry — neither may be marked processed, or a
// downgrade/renewal is lost forever.
function decideLifecycle({ uid, billingAvailable }) {
  if (!billingAvailable || !uid) return 'retry';
  return 'run';
}

function checkoutStepsFor({ grant, item, sparksToGrant }) {
  const steps = ['customer'];
  if (grant && grant.tier) steps.push('tier');
  if (grant && grant.credits) steps.push('credits');
  if (item === 'founder') steps.push('founder');
  if (Number(sparksToGrant) > 0) steps.push('sparks');
  return steps;
}

module.exports = {
  parseProcessed,
  serialize,
  isDone,
  markStep,
  markDone,
  remainingSteps,
  decideCheckout,
  decideLifecycle,
  checkoutStepsFor,
};
