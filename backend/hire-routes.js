// hire-routes.js — walk-in agent hiring (multi-day plan §1.4).
//   Pay a deposit (base fee) upfront → agent runs the task → final cost settled at poll,
//   the difference refunded. If the job FAILS, it produced no work (the engine
//   has no partial-result failure state), so the deposit is refunded IN FULL
//   at the poll that first sees the failure — automatically, exactly reversing
//   the charge (buyer/operative/treasury). Routes through the existing x402
//   ledger + agent engine.
//   GET  /api/hire/rates            — per-agent rate card
//   POST /api/hire/:agent {user,task} — charge deposit, start the task
//   GET  /api/hire/task/:id         — poll; settles + refunds when complete
const express = require('express');
const router = express.Router();
const json = express.json();
const { softAuth } = require('./auth-guard');
const { resolveHireBuyer, canPollHireTask } = require('./lib/hire-buyer-binding');
const path = require('path');
const { loadSettlements, recordSettlement, refundReason } = require('./lib/hire-settlement-store');
let ae = null; try { ae = require('./agent-engine'); } catch (e) {}
let neo = null; try { neo = require('./lib/neocortex'); } catch (e) {}
// SECURITY/CORRECTNESS (2026-09-11): this used to settle via an internal HTTP
// self-call to POST /api/x402/charge (and /grant for refunds). That call
// never forwarded the caller's session, so x402-routes.js's own softAuth saw
// every such request as anonymous and silently charged the shared 'local'
// account regardless of which user's body.user was sent -- meanwhile
// body.user was ALSO trusted with no verification of its own, so nothing
// here ever reliably charged (or protected) the right account. Both fixed by
// calling the ledger directly, in-process, with the caller's real identity.
let x402 = null; try { x402 = require('./x402-routes'); } catch (e) {}

const RATES = {
  SHADDAI: { base: 10, perToken: 0.002 }, ORACLE: { base: 8, perToken: 0.003 },
  NEXUS: { base: 6, perToken: 0.001 }, ZEROX: { base: 12, perToken: 0.002 },
  QUILL: { base: 5, perToken: 0.001 }, TURTLE: { base: 4, perToken: 0.001 },
  PIKADON: { base: 15, perToken: 0.004 },
};
// Settlements persist to disk (hire-settlement-store, lane03 P11): loaded at
// module load, before any poll is served, so exactly-once settlement holds
// across restarts — not only within one process lifetime.
const SETTLEMENTS_FILE = path.join(__dirname, 'data', 'hire-settlements.json');
const settlements = loadSettlements(SETTLEMENTS_FILE);   // taskId -> { finalCost, refunded, settledAt }

router.get('/api/hire/rates', (req, res) => res.json({ ok: true, currency: 'SHAD-Credits', rates: RATES }));

router.post('/api/hire/:agent', softAuth, json, async (req, res) => {
  const agent = String(req.params.agent || '').toUpperCase();
  const rate = RATES[agent];
  if (!rate) return res.status(400).json({ ok: false, error: 'unknown agent (one of: ' + Object.keys(RATES).join(', ') + ')' });
  // Identity comes from the verified session only (hire-buyer-binding):
  // anonymous/guest sessions are 401 before any charge or engine work —
  // a guest id auto-funds demo credits in the ledger, so it must never
  // buy paid agent work. A body.user naming someone else is a 403
  // mismatch, never a fallback identity.
  const buyer = resolveHireBuyer(req, req.body && req.body.user);
  if (!buyer.ok) return res.status(buyer.status).json({ ok: false, error: buyer.message });
  const user = buyer.userId;
  const { task } = req.body || {};
  if (!task) return res.status(400).json({ ok: false, error: 'task required' });
  if (!x402 || !x402.chargeCredits) return res.status(503).json({ ok: false, error: 'ledger unavailable' });
  // 1) charge the deposit (base fee) up front
  const pay = await x402.chargeCredits({ user, amount: rate.base, reason: 'hire ' + agent, payee: agent });
  if (pay.status === 402) return res.status(402).json({ ok: false, error: 'INSUFFICIENT_CREDITS', x402: pay.body.x402 });
  if (!pay.body.ok) return res.status(502).json({ ok: false, error: 'deposit charge failed' });
  // 2) start the task on the agent engine. Stash the paying user on the task's
  // own options so the poll endpoint below can refund the RIGHT account later —
  // it used to trust req.query.user at poll time (spoofable, and never even
  // the same request as the original hire) instead of remembering who paid.
  if (!ae || !ae.createTask) return res.status(503).json({ ok: false, error: 'agent engine unavailable' });
  const t = ae.createTask(String(task), agent, { hireUser: user });
  ae.runAgentLoop(t.id).catch(() => {});
  // Neocortex: hiring this agent grows your bond + logs the request to its memory of you
  try { if (neo) { neo.incrementBond(agent, user, 'task_complete'); neo.addMemory(agent, user, { role: 'user', content: String(task).slice(0, 200), tags: ['hire'] }); } } catch (e) {}
  res.json({ ok: true, taskId: t.id, agent, deposit: rate.base, status: 'running', poll: '/api/hire/task/' + t.id });
});

router.get('/api/hire/task/:id', softAuth, async (req, res) => {
  if (!ae || !ae.getTask) return res.status(503).json({ ok: false, error: 'agent engine unavailable' });
  const t = ae.getTask(req.params.id);
  // Owner-only poll: the result is the buyer's work product and the
  // poll triggers settlement/refund, so only the verified session
  // that paid may read it. Everyone else gets the uniform 404 —
  // no result leak, no existence oracle, no stranger settlement.
  if (!t || !canPollHireTask(req, t)) return res.status(404).json({ ok: false, error: 'task not found' });
  const agent = String(t.agentName || t.agent || 'SHADDAI').toUpperCase();
  const rate = RATES[agent] || RATES.SHADDAI;
  const done = t.status === 'completed' || t.status === 'failed';
  let st = settlements.get(t.id);
  if (done && !st) {
    // Refund the user who actually PAID (stashed on the task at hire time),
    // never req.query.user -- that was spoofable and, worse, was read from
    // the POLL request, not the original hire, so it was rarely even the
    // right person to begin with.
    const hireUser = String(t.options.hireUser); // canPollHireTask above proved the owner
    if (t.status === 'failed') {
      // FAILURE REFUND (2026-11-23, founder complaint "it said error and
      // still charged"): the engine's failure path never attaches a result
      // (agent-engine's catch sets only status/error/completedAt — there is
      // no partial-result failure state), so a failed job produced NO work
      // and the deposit is refunded IN FULL by reversing the original charge
      // exactly (buyer +base, agent −net, treasury −fee). The old code could
      // never refund at all: finalCost = base + tokens×perToken ≥ base
      // always, so its `finalCost < rate.base` branch was unreachable, and
      // on failure tokensUsed = 0 made finalCost = base, refunded = 0.
      let refunded = 0;
      if (x402 && x402.refundCredits) {
        try {
          const r = x402.refundCredits({ user: hireUser, amount: rate.base, reason: refundReason(agent, t.id), payee: agent });
          if (r && r.body && r.body.ok) refunded = rate.base;
        } catch (e) {}
      }
      // Record the settlement ONLY once the refund has landed — if it did
      // not, the task stays unsettled and the next poll retries it, so a
      // transient ledger failure can never strand the customer's deposit.
      if (refunded > 0) st = { finalCost: 0, refunded };
    } else {
      const resultText = typeof t.result === 'string' ? t.result : JSON.stringify(t.result || '');
      const tokensUsed = t.tokensUsed || Math.round((resultText.length || 0) / 4);
      const finalCost = Math.round((rate.base + tokensUsed * rate.perToken) * 100) / 100;
      st = { finalCost, refunded: 0 };
      // NOTE (unchanged success semantics): finalCost ≥ base by construction
      // (base is the floor), so a completed job's metered difference was
      // never collected beyond the deposit and never refunded — the deposit
      // IS the charge for a completed job, exactly as before this fix.
    }
    if (st) {
      const recorded = recordSettlement(settlements, SETTLEMENTS_FILE, t.id, st);
      if (recorded && !recorded.persisted) console.error('[hire] settlement persist failed for task ' + t.id + ' (kept in memory; ledger reason carries the task id)');
      st = recorded || st;
    }
  }
  const finalCost = st ? st.finalCost : rate.base;
  const refunded = st ? st.refunded : 0;
  res.json({ ok: true, task: { id: t.id, agent, status: t.status, result: t.result, finalCost, refunded } });
});

module.exports = router;
