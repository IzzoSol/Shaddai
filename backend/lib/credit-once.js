'use strict';
// credit-once (2026-11-26) — pure idempotency plan for billing credits.
//
// billing.credit() is not idempotent: calling it twice grants twice.
// Webhook retries therefore need a per-grant key. A credit is applied
// at most once per key, where the key is the ledger entry's reason —
// the ledger is persisted with the balance, so the check survives a
// crash between the credit and any caller-side progress record.

function planCreditOnce(entries, key) {
  if (!key) return { apply: true };
  const list = Array.isArray(entries) ? entries : [];
  const already = list.some((e) => e && e.type === 'credit' && e.reason === key);
  return { apply: !already };
}

module.exports = { planCreditOnce };
