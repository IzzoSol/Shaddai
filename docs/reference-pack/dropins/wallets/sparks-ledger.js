'use strict';
// DROP-IN PROPOSAL (reference only). Promote to backend/sparks-ledger.js in Sprint 4/5,
// backed by backend/economy-schema.sql (economy_accounts + spark_transactions).
// Respects the closed-loop rule: Sparks move between users/agents/escrow — never out.
// POST /api/ledger/sparks → atomic debit+credit in one SQL tx → wallet_update event.
// Body: { from_user, to_user, amount_sparks, reason, ref_id, idempotency_key, escrow? }
const express = require('express');
const router = express.Router();

function rails() {
  // PRODUCTION: return pg pool; enforce: amount integer > 0, idempotency_key UNIQUE,
  // row locks (SELECT ... FOR UPDATE) on both accounts, single tx:
  //   INSERT spark_transactions(from grant/spend rows) + UPDATE economy_accounts
  // See backend/economy-schema.sql design notes. Wire POST /api/events
  // { type:'wallet_update', payload:{ agent_id, delta_sparks, balance_sparks, reason } } on commit.
  return null;
}

router.post('/sparks', async (req, res) => {
  const { from_user, to_user, amount_sparks, reason, ref_id, idempotency_key } = req.body || {};
  if (!from_user || !to_user || !reason || !idempotency_key) {
    return res.status(400).json({ error: 'from_user, to_user, reason and idempotency_key required' });
  }
  if (!Number.isInteger(amount_sparks) || amount_sparks <= 0) {
    return res.status(400).json({ error: 'amount_sparks must be a positive integer (Sparks have no floats)' });
  }
  void rails();
  // PRODUCTION: run the SQL transaction here; on unique-violation of idempotency_key
  // return the original result (replay-safe). Then emit wallet_update for both parties.
  return res.json({ status: 'stubbed', note: 'wire to economy_accounts/spark_transactions per economy-schema.sql' });
});

module.exports = router;
