'use strict';
// In-repo Stripe stub for the S1 billing-lock suite (vendored 2026-12-16).
// Previously this lived only in ~/tmp/s1-test-deps/node_modules/stripe,
// which disk-guard prunes after 7 days — the 7/7 proof silently depended
// on a temp dir. billing-s1-lock.test.js now jest.mock()s 'stripe' with
// this fixture, so the suite is self-contained and never touches the
// real Stripe SDK (backend/package.json does not even depend on stripe;
// only the repo-root package.json does) or any real key.
//
// Behaviour the suite relies on:
//   customers.create/update + checkout.sessions.create succeed,
//   subscriptions.* and webhooks.constructEvent throw 'stripe unavailable'.
function unavailable() { throw new Error('stripe unavailable'); }
module.exports = function StripeStub(key) {
  return {
    customers: {
      create: async () => ({ id: 'cus_s1test' }),
      update: async () => ({ id: 'cus_s1test' }),
    },
    checkout: {
      sessions: {
        create: async () => ({ id: 'cs_s1test', url: 'https://checkout.stripe.test/cs_s1test' }),
      },
    },
    subscriptions: {
      create: async () => unavailable(),
      retrieve: async () => unavailable(),
      update: async () => unavailable(),
      del: async () => unavailable(),
    },
    invoices: { list: async () => ({ data: [] }) },
    webhooks: { constructEvent: () => unavailable() },
  };
};
