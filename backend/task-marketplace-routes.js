/**
 * TASK MARKETPLACE ROUTES
 *
 * Tasks = monetized work for agents:
 *   - Users post tasks (e.g., "Fetch crypto prices, format as CSV, pay $0.50")
 *   - Agents bid / accept
 *   - Agents execute via tool invocation
 *   - On completion: charge user + credit agent
 *   - Pro tier gating for high-value tasks
 *
 * Routes:
 *   POST   /tasks                  — create task
 *   GET    /tasks                  — list open tasks (filterable)
 *   GET    /tasks/:id              — get task details
 *   POST   /tasks/:id/bid          — agent bids on task
 *   POST   /tasks/:id/accept       — user accepts agent's bid
 *   POST   /tasks/:id/execute      — agent executes task
 *   POST   /tasks/:id/complete     — mark complete + process payment
 *   GET    /tasks/user/:userId     — user's posted tasks
 *   GET    /tasks/agent/:agentId   — agent's accepted/completed tasks
 *   DELETE /tasks/:id              — cancel task (if not accepted)
 *
 * Identity law (2026-11-27): every write acts for the VERIFIED
 * session only (lib/task-marketplace-binding; x-user-id is never
 * read), and a bid/execution acts only for a registered agent
 * owned by that verified session (lib/task-agent-binding). This
 * router is currently unmounted — mount it with softAuth so
 * verified identity reaches it.
 *
 * Amount law (2026-11-27): a task cost is a non-negative,
 * cents-exact number and a bid states a positive, cents-exact
 * amount no greater than the posted cost (lib/task-bid-amount);
 * completion charges the accepted bid amount, and a stored bid
 * whose amount is not payable is neither accepted nor paid.
 *
 * Accept law (2026-11-27): acceptance is state-guarded and
 * idempotent (lib/task-accept-binding) — a completed/completing
 * task can never be re-accepted back to executing, a different
 * bid cannot replace an accepted one, and re-presenting the
 * accepted bid never duplicates its escrow note.
 *
 * Bid law (2026-11-27): competing bids are accepted while a
 * task is open or bidding and no bid has been accepted
 * (lib/task-bid-state); one agent carries one live bid per
 * task, and bids after acceptance or in terminal states refuse
 * with nothing recorded.
 *
 * Complete law (2026-11-27): a charged task records its
 * transactionId under the 'completing' claim before any ledger
 * note is written (lib/task-complete-state); a note failure
 * surfaces 503 with the task resumable, and re-presenting
 * complete finishes recording without charging again. A
 * 'completing' task with no recorded transactionId refuses —
 * its charge outcome is unknown and it is never auto-recharged.
 *
 * Provider law (2026-11-27): the charging provider is
 * recorded under the claim and a resume settles only through
 * it (lib/task-charge-provider); an unknown provider refuses
 * before any record or claim, and tasks are USD-only — a
 * non-USD amount is never charged as USD.
 *
 * Self-dealing law (2026-11-27): the creator cannot bid on
 * their own task (lib/task-self-dealing), a stored self-bid
 * cannot be accepted or escrowed, and a self-accepted task
 * cannot execute or be paid — no fabricated paid completion
 * or earnings record.
 *
 * Read law (2026-11-27): open/bidding tasks are public
 * listings; every other state is readable only by its
 * participants (creator + accepted bidder) and refuses
 * identically to a missing task (lib/task-read-visibility).
 * The per-user list is self-only, the per-agent list is
 * agent-owner-only, and no task view carries the payment
 * transactionId.
 *
 * Deadline law (2026-11-27): a stated deadline must be a
 * future epoch-ms number or nothing is recorded
 * (lib/task-deadline); bid, fresh accept, and execute refuse
 * once the recorded deadline has passed, and a fresh
 * completion pays only work executed before it. Resuming an
 * already-charged completion is never deadline-blocked.
 *
 * Tools law (2026-11-27): a task is recorded only when it
 * names at least one tool the engine registry can run
 * (lib/task-tools-contract) — an unexecutable task never
 * collects bids or an escrow note. Creator-supplied
 * toolParams are validated and stored, and execute runs the
 * creator's stored params, not the executor's; tasks
 * without stored params keep the executor-params path.
 * Stored params never leave the server in a task view.
 */
'use strict';

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { paymentRegistry } = require('./payment-providers');
const billingService = require('./billing-service');
const agentEngine = require('./agent-engine');
const path = require('path');
const { resolveTaskUser, resolveTaskCreator } = require('./lib/task-marketplace-binding');
const {
  resolveOwnedTaskAgent,
  resolveTaskBidForAccept,
  resolveTaskExecutor,
  resolveTaskPaymentAgent,
} = require('./lib/task-agent-binding');
const { loadTasks, persistTasks } = require('./lib/task-store');
const {
  validateTaskCost,
  validateBidAmount,
  validateStoredBidAmount,
  resolvePayableAmount,
} = require('./lib/task-bid-amount');
const { resolveTaskAcceptState } = require('./lib/task-accept-binding');
const { resolveTaskBidState } = require('./lib/task-bid-state');
const { resolveTaskCompleteState } = require('./lib/task-complete-state');
const { classifyChargeResult, resolveResumeCharge } = require('./lib/task-charge-state');
const {
  resolveFreshChargeProvider,
  resolveResumeChargeProvider,
  validateTaskCurrency,
  resolveTaskCurrency,
} = require('./lib/task-charge-provider');
const { resolveTaskBidderEligibility, resolveTaskSelfDealing } = require('./lib/task-self-dealing');
const { planTaskExecution, validateToolParams, runTaskExecution } = require('./lib/task-execution');
const { validateTaskTools } = require('./lib/task-tools-contract');
const { verifiedUserId } = require('./lib/media-actor-binding');
const { resolveTaskRead, visibleTasks, resolveUserTaskList } = require('./lib/task-read-visibility');
const {
  validateTaskDeadline,
  resolveTaskDeadline,
  resolveTaskCompletionTimeliness,
} = require('./lib/task-deadline');

// SHADDAI_TASKS_FILE is a test seam (mirrors the auctions seam);
// production keeps the default data/tasks.json path.
const TASKS_FILE = process.env.SHADDAI_TASKS_FILE || path.join(__dirname, 'data', 'tasks.json');

// Helpers ───────────────────────────────────────────────────────────────

// Store honesty (2026-11-27): a missing file is an empty store;
// a corrupt/unreadable store throws a taskStore error every
// handler surfaces as 503 before recording or charging anything,
// and a failed persist returns false so no handler claims a
// change it did not record. See lib/task-store.
function _storeError() {
  const e = new Error('task store unavailable');
  e.taskStore = true;
  return e;
}

function _readTasks() {
  const loaded = loadTasks(TASKS_FILE);
  if (!loaded.ok) throw _storeError();
  return loaded.data;
}

function _getTask(id) {
  const db = _readTasks();
  return db.tasks.find(t => t.id === id);
}

// Returns true only when the change is durably recorded.
function _saveTask(task) {
  const db = _readTasks();
  const idx = db.tasks.findIndex(t => t.id === task.id);
  if (idx >= 0) {
    db.tasks[idx] = task;
  } else {
    db.tasks.push(task);
  }
  return persistTasks(TASKS_FILE, db);
}

function _storeUnavailable(res) {
  return res.status(503).json({ ok: false, error: 'task store unavailable' });
}

// Provider law (2026-11-27): a provider name is usable only
// when the payment registry resolves it. Probing before any
// record or claim means an unknown provider refuses with
// nothing recorded and nothing charged. See
// lib/task-charge-provider.
function _providerOrNull(name) {
  try {
    return paymentRegistry.get(name) || null;
  } catch (e) {
    return null;
  }
}

// bidderId/executedBy are server-side accountability fields (the
// verified agent owner behind a bid/execution), the escrow
// marker is server-side idempotency state, and the payment
// transactionId is a payment fact the complete response carries
// in its payment object; none of them leave the server in a
// task or bid view.
function _publicBid(bid) {
  if (!bid || typeof bid !== 'object') return bid;
  const view = { ...bid };
  delete view.bidderId;
  return view;
}

function _publicTask(task) {
  if (!task || typeof task !== 'object') return task;
  const view = { ...task };
  delete view.executedBy;
  delete view.escrowRecorded;
  delete view.escrowRecordedAt;
  delete view.chargeStatus;
  delete view.chargeProvider;
  delete view.transactionId;
  // Creator-stored tool params are execution inputs the server
  // applies itself; they never leave in a task view.
  delete view.toolParams;
  if (Array.isArray(view.bids)) view.bids = view.bids.map(_publicBid);
  return view;
}

async function checkTierPermission(userId, taskCost) {
  // Check if user tier allows this task cost
  try {
    const user = billingService.getUser(userId);
    const tier = billingService.getTier(user.tier || 'free');

    if (taskCost > 0 && tier.name === 'free') {
      return { allowed: false, reason: 'Free users cannot execute paid tasks' };
    }
    if (taskCost > (tier.maxTaskCost || 0)) {
      return { allowed: false, reason: `Task cost $${taskCost} exceeds tier max $${tier.maxTaskCost}` };
    }
    return { allowed: true };
  } catch (e) {
    return { allowed: false, reason: e.message };
  }
}

// Routes ────────────────────────────────────────────────────────────────

/**
 * POST /tasks
 * Create a new task
 *
 * body: {
 *   title: "Fetch 10 crypto prices"
 *   description: "Get prices for BTC, ETH, SOL... format as CSV"
 *   tools: ["fetch_price", "format_csv"]
 *   cost: 0.50
 *   currency: "USD"
 *   deadline: 1724000000000  (optional, ms since epoch)
 *   provider: "stripe|paybox|cashapp|robinhood|moonpay"  (payment method)
 * }
 */
router.post('/tasks', async (req, res) => {
  try {
    const { title, description, tools, toolParams, cost, currency, deadline, provider } = req.body;
    const actor = resolveTaskUser(req);
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    const userId = actor.userId;

    if (!title || cost === undefined) {
      return res.status(400).json({ ok: false, error: 'title and cost required' });
    }

    // Amount law (2026-11-27): cost is a non-negative,
    // cents-exact number; anything else records nothing.
    const costCheck = validateTaskCost(cost);
    if (!costCheck.ok) {
      return res.status(costCheck.status).json({ ok: false, error: costCheck.message });
    }

    // Provider + currency law (2026-11-27): a task records
    // only a provider the registry resolves and the USD
    // currency every provider charges; anything else records
    // nothing.
    const currencyCheck = validateTaskCurrency(currency);
    if (!currencyCheck.ok) {
      return res.status(currencyCheck.status).json({ ok: false, error: currencyCheck.message });
    }
    const providerName = resolveFreshChargeProvider(provider, undefined);
    if (!_providerOrNull(providerName)) {
      return res.status(400).json({ ok: false, error: `Unknown payment provider '${providerName}'` });
    }

    // Deadline law (2026-11-27): a stated deadline must be a
    // future epoch-ms number; anything else records nothing.
    // An omitted deadline keeps the 7-day default.
    const deadlineCheck = validateTaskDeadline(deadline, Date.now());
    if (!deadlineCheck.ok) {
      return res.status(deadlineCheck.status).json({ ok: false, error: deadlineCheck.message });
    }

    // Tools law (2026-11-27): a task is recorded only when it
    // names at least one tool the engine registry can run, so
    // an unexecutable task never collects bids or an escrow
    // note. Creator-supplied toolParams are validated here
    // and stored; execute runs them, not the executor's.
    const toolsCheck = validateTaskTools(tools, agentEngine && agentEngine.TOOLS);
    if (!toolsCheck.ok) {
      return res.status(toolsCheck.status).json({ ok: false, error: toolsCheck.message });
    }
    let storedToolParams = null;
    if (toolParams !== undefined && toolParams !== null) {
      const paramsCheck = validateToolParams(toolParams, toolsCheck.tools);
      if (!paramsCheck.ok) {
        return res.status(paramsCheck.status).json({ ok: false, error: paramsCheck.message });
      }
      storedToolParams = paramsCheck.params;
    }

    // Check tier permission
    const tierCheck = await checkTierPermission(userId, costCheck.amount);
    if (!tierCheck.allowed) {
      return res.status(403).json({ ok: false, error: tierCheck.reason });
    }

    const task = {
      id: `task-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      title,
      description: description || '',
      tools: toolsCheck.tools,
      toolParams: storedToolParams,
      cost: costCheck.amount,
      currency: currencyCheck.currency,
      provider: providerName,
      status: 'open', // open, bidding, executing, completing (payment claimed), completed, disputed, canceled
      createdBy: userId,
      createdAt: Date.now(),
      deadline: deadlineCheck.deadline,
      bids: [],
      acceptedBy: null,
      acceptedBid: null,
      escrowRecorded: false,
      completedAt: null,
      transactionId: null,
      chargeStatus: null,
      chargeProvider: null,
      result: null,
      executedBy: null
    };

    if (!_saveTask(task)) return _storeUnavailable(res);

    res.json({ ok: true, task: _publicTask(task) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] POST /tasks error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * GET /tasks
 * List open tasks (paginated, filterable)
 *
 * query: { status: 'open', minCost: 0, maxCost: 100, tools: 'fetch_price', skip: 0, limit: 20 }
 */
router.get('/tasks', (req, res) => {
  try {
    const { status, minCost, maxCost, tools, skip, limit } = req.query;
    let db = _readTasks();
    // Read law (2026-11-27): the list carries public
    // listings for everyone and private states only for
    // their participants; filters apply within that set.
    let tasks = visibleTasks(db.tasks || [], verifiedUserId(req));

    // Filters
    if (status) tasks = tasks.filter(t => t.status === status);
    if (minCost !== undefined) tasks = tasks.filter(t => t.cost >= Number(minCost));
    if (maxCost !== undefined) tasks = tasks.filter(t => t.cost <= Number(maxCost));
    if (tools) {
      const toolList = String(tools).split(',').map(t => t.trim());
      tasks = tasks.filter(t => Array.isArray(t.tools) && toolList.some(tool => t.tools.includes(tool)));
    }

    // Sort by newest first
    tasks.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    // Paginate
    const s = Number(skip) || 0;
    const l = Math.min(Number(limit) || 20, 100);
    const paginated = tasks.slice(s, s + l);

    res.json({ ok: true, total: tasks.length, tasks: paginated.map(_publicTask) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] GET /tasks error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * GET /tasks/:id
 * Get task details
 */
router.get('/tasks/:id', (req, res) => {
  try {
    const task = _getTask(req.params.id);
    // Read law (2026-11-27): a private task refuses
    // identically to a missing one.
    const read = resolveTaskRead(task, verifiedUserId(req));
    if (!read.ok) return res.status(read.status).json({ ok: false, error: read.message });
    res.json({ ok: true, task: _publicTask(task) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /tasks/:id/bid
 * Agent bids on a task
 *
 * body: { agentId, bidAmount }
 */
router.post('/tasks/:id/bid', async (req, res) => {
  try {
    const actor = resolveTaskUser(req);
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    const userId = actor.userId;
    const { agentId, bidAmount } = req.body;
    const task = _getTask(req.params.id);

    if (!task) return res.status(404).json({ ok: false, error: 'Task not found' });

    // Bid state (2026-11-27): competing bids are accepted while
    // the task is open or bidding and no bid has been accepted;
    // accepted/terminal states refuse before any registry or
    // amount work and record nothing.
    const bidState = resolveTaskBidState(task);
    if (!bidState.ok) {
      return res.status(bidState.status).json({ ok: false, error: bidState.message });
    }

    // Deadline law (2026-11-27): an expired task takes no
    // bids; the refusal records nothing.
    const deadlineState = resolveTaskDeadline(task, Date.now());
    if (!deadlineState.ok) {
      return res.status(deadlineState.status).json({ ok: false, error: deadlineState.message });
    }

    // Self-dealing (2026-11-27): the creator cannot bid on
    // their own task; the refusal records nothing.
    const eligibility = resolveTaskBidderEligibility(task, userId);
    if (!eligibility.ok) {
      return res.status(eligibility.status).json({ ok: false, error: eligibility.message });
    }

    // Agent ownership (2026-11-27): the named agent must be a
    // registered agent owned by the verified bidder. Unknown,
    // foreign, and ownerless agents refuse identically and record
    // nothing; a corrupt registry is a 503 before any write.
    const owned = resolveOwnedTaskAgent(userId, agentId);
    if (!owned.ok) {
      return res.status(owned.status).json({ ok: false, error: owned.message });
    }

    // Amount law (2026-11-27): a bid states a positive,
    // cents-exact amount no greater than the posted cost;
    // invalid amounts record nothing.
    const amountCheck = validateBidAmount(bidAmount, task.cost);
    if (!amountCheck.ok) {
      return res.status(amountCheck.status).json({ ok: false, error: amountCheck.message });
    }

    // One live bid per agent: a second pending bid from the same
    // owned agent refuses and records nothing, while other agents
    // may still compete before acceptance.
    const liveBidState = resolveTaskBidState(task, owned.agentId);
    if (!liveBidState.ok) {
      return res.status(liveBidState.status).json({ ok: false, error: liveBidState.message });
    }

    const bid = {
      bidId: crypto.randomUUID(),
      agentId: owned.agentId,
      bidderId: userId,
      bidAmount: amountCheck.amount,
      biddedAt: Date.now(),
      status: 'pending' // pending, accepted, rejected
    };

    task.bids = Array.isArray(task.bids) ? task.bids : [];
    task.bids.push(bid);
    task.status = 'bidding';

    if (!_saveTask(task)) return _storeUnavailable(res);

    res.json({ ok: true, bid: _publicBid(bid), task: _publicTask(task) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] POST /tasks/:id/bid error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /tasks/:id/accept
 * User accepts an agent's bid
 *
 * body: { bidId }
 */
router.post('/tasks/:id/accept', async (req, res) => {
  try {
    const { bidId } = req.body;
    const task = _getTask(req.params.id);

    if (!task) return res.status(404).json({ ok: false, error: 'Task not found' });
    const actor = resolveTaskCreator(req, task, 'accept bids');
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    const userId = actor.userId;

    const bid = task.bids?.find(b => b.bidId === bidId);
    if (!bid) return res.status(404).json({ ok: false, error: 'Bid not found' });

    // Revalidate agent ownership at accept time: the bid must
    // carry its verified bidder and that bidder must still own
    // the agent, or nothing is accepted and no escrow is noted.
    const bidCheck = resolveTaskBidForAccept(bid);
    if (!bidCheck.ok) {
      return res.status(bidCheck.status).json({ ok: false, error: bidCheck.message });
    }

    // Self-dealing (2026-11-27): a stored self-bid is never
    // accepted and no escrow is noted.
    const selfDealing = resolveTaskSelfDealing(task, bidId);
    if (!selfDealing.ok) {
      return res.status(selfDealing.status).json({ ok: false, error: selfDealing.message });
    }

    // Amount revalidation (2026-11-27): a stored bid whose
    // amount is not payable (legacy negative/invalid) is never
    // accepted and no escrow is noted.
    const amountCheck = validateStoredBidAmount(bid, task);
    if (!amountCheck.ok) {
      return res.status(amountCheck.status).json({ ok: false, error: amountCheck.message });
    }

    // Accept state (2026-11-27): a completed/completing task can
    // never be re-accepted back to executing, a different bid
    // cannot replace an accepted one, and re-presenting the
    // accepted bid with its escrow recorded is an idempotent
    // no-op. Refusals record nothing and note no escrow.
    const acceptState = resolveTaskAcceptState(task, bidId);
    if (!acceptState.ok) {
      return res.status(acceptState.status).json({ ok: false, error: acceptState.message });
    }
    if (acceptState.mode === 'already-accepted') {
      return res.json({ ok: true, task: _publicTask(task), bid: _publicBid(bid), idempotent: true });
    }

    // Deadline law (2026-11-27): a fresh acceptance after the
    // deadline refuses with no escrow noted. Retrying a
    // missing escrow note for an acceptance recorded before
    // the deadline stays allowed — the acceptance was timely.
    if (acceptState.mode === 'accept') {
      const deadlineState = resolveTaskDeadline(task, Date.now());
      if (!deadlineState.ok) {
        return res.status(deadlineState.status).json({ ok: false, error: deadlineState.message });
      }
    }

    // Mark bid as accepted
    bid.status = 'accepted';
    task.acceptedBy = bid.agentId;
    task.acceptedBid = bidId;
    task.status = 'executing';
    task.escrowRecorded = false;

    // Record the acceptance before the escrow ledger note: a
    // failed persist refuses with nothing recorded anywhere, and
    // a failed escrow note surfaces as 503 the creator can retry
    // (re-presenting the same accepted bid retries the escrow
    // note only, per the accept-state law above).
    if (!_saveTask(task)) return _storeUnavailable(res);

    // Hold payment (escrow) in ledger
    try {
      billingService.addTransaction({
        type: 'task_escrow',
        userId,
        amount: amountCheck.amount,
        taskId: task.id,
        bidId,
        status: 'pending'
      });
    } catch (eErr) {
      console.warn('[tasks] escrow ledger failed:', eErr.message);
      return res.status(503).json({ ok: false, error: 'escrow ledger unavailable' });
    }

    // Mark the escrow note recorded so a repeat accept is an
    // idempotent no-op instead of a duplicate ledger entry. A
    // failed marker persist surfaces as 503: the escrow note is
    // real but unmarked, and the task stays executing.
    task.escrowRecorded = true;
    task.escrowRecordedAt = Date.now();
    if (!_saveTask(task)) return _storeUnavailable(res);

    res.json({ ok: true, task: _publicTask(task), bid: _publicBid(bid) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] POST /tasks/:id/accept error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /tasks/:id/execute
 * Agent executes the task (invoke tools via agent-engine)
 *
 * body: (optional; tools and parameters inferred from task.tools)
 *
 * Returns: { ok, result, output }
 */
router.post('/tasks/:id/execute', async (req, res) => {
  try {
    const actor = resolveTaskUser(req);
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    const task = _getTask(req.params.id);
    if (!task) return res.status(404).json({ ok: false, error: 'Task not found' });
    if (task.status !== 'executing') {
      return res.status(400).json({ ok: false, error: `Task is ${task.status}, cannot execute` });
    }

    // Only the accepted agent's verified owner may execute: the
    // caller must be the accepted bid's bidder and still own the
    // agent, or no result is recorded.
    const executor = resolveTaskExecutor(task, actor.userId);
    if (!executor.ok) {
      return res.status(executor.status).json({ ok: false, error: executor.message });
    }

    // Self-dealing (2026-11-27): a legacy self-accepted task
    // records no result.
    const selfDealing = resolveTaskSelfDealing(task);
    if (!selfDealing.ok) {
      return res.status(selfDealing.status).json({ ok: false, error: selfDealing.message });
    }

    // Deadline law (2026-11-27): work executed after the
    // deadline is never recorded, so it can never be paid.
    const deadlineState = resolveTaskDeadline(task, Date.now());
    if (!deadlineState.ok) {
      return res.status(deadlineState.status).json({ ok: false, error: deadlineState.message });
    }

    // Execution law (2026-11-27): success is recorded only
    // when every tool the task names actually ran through
    // the engine registry and returned. Planning and params
    // refusals record nothing; a tool that throws records a
    // failed result, which completion can never pay for.
    const plan = planTaskExecution(task, agentEngine && agentEngine.TOOLS);
    if (!plan.ok) {
      return res.status(plan.status).json({ ok: false, error: plan.message });
    }
    // Tools law (2026-11-27): when the creator stored params,
    // they define the work and the executor's body params are
    // ignored; tasks without stored params keep the legacy
    // executor-params path. Stored params are re-validated,
    // so a malformed stored record refuses before anything
    // runs or is recorded.
    const hasStoredParams = task.toolParams !== null && task.toolParams !== undefined;
    const paramsCheck = validateToolParams(
      hasStoredParams ? task.toolParams : (req.body && req.body.toolParams),
      plan.steps.map((s) => s.name)
    );
    if (!paramsCheck.ok) {
      return res.status(paramsCheck.status).json({ ok: false, error: paramsCheck.message });
    }

    const run = await runTaskExecution(plan, paramsCheck.params);
    let result = null;
    if (run.ok) {
      result = {
        success: true,
        output: `Executed tools: ${plan.steps.map((s) => s.name).join(', ')}`,
        toolOutputs: run.toolOutputs,
        timestamp: Date.now()
      };
    } else {
      result = {
        success: false,
        error: run.error,
        failedTool: run.failedTool,
        toolOutputs: run.toolOutputs,
        timestamp: Date.now()
      };
    }

    task.result = result;
    // Stamp the verified executor on success: completion pays
    // only when this stamp is the accepted bid's bidder.
    task.executedBy = result.success ? actor.userId : null;
    // Persist the result: complete re-reads the task and requires
    // result.success, so an unsaved result dead-ends the payment path.
    if (!_saveTask(task)) return _storeUnavailable(res);

    res.json({ ok: true, task: _publicTask(task), result });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] POST /tasks/:id/execute error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * POST /tasks/:id/complete
 * Mark task complete and process payment
 *
 * body: { provider: 'paybox'|'stripe'|... }
 * → charge user via chosen provider
 * → credit agent (minus platform fee, e.g., 10%)
 * → both get receipts
 */
router.post('/tasks/:id/complete', async (req, res) => {
  try {
    const { provider } = req.body;
    const task = _getTask(req.params.id);

    if (!task) return res.status(404).json({ ok: false, error: 'Task not found' });
    const actor = resolveTaskCreator(req, task, 'mark complete');
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    const userId = actor.userId;
    // Exactly-once + reconciliation (2026-11-27): a completed
    // task never charges again; a 'completing' task with its
    // charge transactionId recorded resumes recording without
    // charging; a 'completing' task with no recorded
    // transactionId has an unknown charge outcome and refuses.
    const completeState = resolveTaskCompleteState(task);
    if (!completeState.ok) {
      return res.status(completeState.status).json({ ok: false, error: completeState.message, transactionId: task.transactionId || null });
    }
    const resuming = completeState.mode === 'resume';
    if (!task.result?.success) {
      return res.status(400).json({ ok: false, error: 'Task not successfully executed' });
    }

    // Payment ownership snapshot: charge and credit only when
    // the recorded executor is the accepted bid's verified
    // bidder. A result recorded without that stamp (old law)
    // refuses before any money moves.
    const paymentAgent = resolveTaskPaymentAgent(task);
    if (!paymentAgent.ok) {
      return res.status(paymentAgent.status).json({ ok: false, error: paymentAgent.message });
    }

    // Self-dealing (2026-11-27): a legacy self-accepted task
    // is never charged or credited.
    const selfDealing = resolveTaskSelfDealing(task);
    if (!selfDealing.ok) {
      return res.status(selfDealing.status).json({ ok: false, error: selfDealing.message });
    }

    // Payable amount (2026-11-27): completion charges the
    // accepted bid, not the posted cost. An accepted bid whose
    // amount is not payable refuses before the payment claim,
    // so no money moves and the task stays unclaimed.
    const payable = resolvePayableAmount(task);
    if (!payable.ok) {
      return res.status(payable.status).json({ ok: false, error: payable.message });
    }
    const payableAmount = payable.amount;

    let transactionId = resuming ? completeState.transactionId : null;
    let chargeStatus = resuming ? (task.chargeStatus || 'pending') : null;
    // Provider law (2026-11-27): a resume settles only
    // through the provider recorded with the charge; a
    // provider named by the resuming call is ignored.
    let chargeProvider = resuming ? resolveResumeChargeProvider(task) : null;

    if (!resuming) {
      // Deadline law (2026-11-27): a fresh completion pays
      // only work executed before the deadline; late work
      // refuses before the claim and no money moves. Timely
      // work completed late still pays, and a resume (money
      // already moved) never reaches this gate.
      const timeliness = resolveTaskCompletionTimeliness(task);
      if (!timeliness.ok) {
        return res.status(timeliness.status).json({ ok: false, error: timeliness.message });
      }
      // Currency law: a legacy non-USD task refuses before
      // the claim — its amount is never charged as USD.
      const currencyState = resolveTaskCurrency(task);
      if (!currencyState.ok) {
        return res.status(currencyState.status).json({ ok: false, error: currencyState.message });
      }
      // Resolve and probe the charging provider before the
      // claim: an unknown provider refuses with the task
      // unclaimed and nothing charged.
      chargeProvider = resolveFreshChargeProvider(provider, task.provider);
      const payProvider = _providerOrNull(chargeProvider);
      if (!payProvider) {
        return res.status(400).json({ ok: false, error: `Unknown payment provider '${chargeProvider}'` });
      }

      // Check tier permission for payment
      const tierCheck = await checkTierPermission(userId, payableAmount);
      if (!tierCheck.allowed) {
        return res.status(403).json({ ok: false, error: tierCheck.reason });
      }

      // Claim the payment before charging: persisting
      // 'completing' first means a crash or failed completion
      // write can never leave the task silently payable a second
      // time. A failed claim persist refuses before money moves.
      const prevStatus = task.status;
      task.status = 'completing';
      if (!_saveTask(task)) return _storeUnavailable(res);

      // Charge user
      let chargeResult = null;
      try {
        chargeResult = await payProvider.charge(userId, payableAmount, {
          taskId: task.id,
          description: `SHADDAI Task: ${task.title}`,
          reference: task.id
        });
      } catch (chargeError) {
        // No charge happened: release the claim so the creator
        // can retry. A failed release persist leaves the claim
        // standing, so it surfaces as reconciliation, not 402.
        task.status = prevStatus;
        if (!_saveTask(task)) {
          return res.status(503).json({ ok: false, error: 'Payment failed and the claim could not be released; reconciliation required', transactionId: null });
        }
        return res.status(402).json({ ok: false, error: `Payment failed: ${chargeError.message}` });
      }

      // Settlement law (2026-11-27): a non-throwing charge is
      // not a paid charge. Only a settled status with a
      // transactionId records notes and completes; a failed
      // status releases the claim; a pending/unknown outcome
      // keeps the claim with no notes written.
      const charge = classifyChargeResult(chargeResult);
      transactionId = charge.transactionId;
      chargeStatus = charge.status || 'pending';

      if (charge.kind === 'failed') {
        task.status = prevStatus;
        if (!_saveTask(task)) {
          return res.status(503).json({ ok: false, error: 'Payment failed and the claim could not be released; reconciliation required', transactionId });
        }
        return res.status(402).json({ ok: false, error: `Payment failed: provider reported ${chargeStatus}` });
      }

      // Record the charge under the claim before any ledger
      // note: from here a retry resumes recording from this
      // transactionId and never charges again. A failed persist
      // leaves the claim without a recorded charge, so it
      // surfaces for founder reconciliation with the id.
      task.transactionId = transactionId;
      task.chargeStatus = chargeStatus;
      task.chargeProvider = chargeProvider;
      if (!_saveTask(task)) {
        return res.status(503).json({
          ok: false,
          error: 'Payment charged but completion could not be recorded; reconciliation required',
          transactionId
        });
      }

      if (charge.kind !== 'settled') {
        return res.status(409).json({
          ok: false,
          error: 'Task payment pending provider confirmation; completion not recorded',
          transactionId
        });
      }
    } else {
      // Resume law (2026-11-27): recording finishes only from a
      // settled charge. A pending recorded status is refreshed
      // from the provider when it can report one; a refresh
      // failure or a still-pending status keeps the claim and
      // writes no notes. A provider-confirmed failure releases
      // the claim back to executing so the creator can retry.
      const resumeCharge = resolveResumeCharge(task);
      if (!resumeCharge.ok) {
        if (resumeCharge.kind !== 'pending') {
          return res.status(resumeCharge.status).json({ ok: false, error: resumeCharge.message, transactionId });
        }
        let refreshed = null;
        try {
          const payProvider = _providerOrNull(chargeProvider);
          if (payProvider && typeof payProvider.getStatus === 'function') {
            const reported = await payProvider.getStatus(transactionId);
            // The status was queried by the recorded id, so a
            // report that omits the id still settles that charge.
            refreshed = classifyChargeResult({ ...(reported || {}), transactionId: (reported && reported.transactionId) || transactionId });
          }
        } catch (statusError) {
          refreshed = null;
        }
        if (!refreshed || refreshed.kind === 'pending') {
          return res.status(409).json({ ok: false, error: resumeCharge.message, transactionId });
        }
        if (refreshed.kind === 'failed') {
          task.status = 'executing';
          task.chargeStatus = refreshed.status;
          if (!_saveTask(task)) {
            return res.status(503).json({ ok: false, error: 'Payment failed and the claim could not be released; reconciliation required', transactionId });
          }
          return res.status(402).json({ ok: false, error: `Payment failed: provider reported ${refreshed.status}` });
        }
        chargeStatus = refreshed.status;
        task.chargeStatus = chargeStatus;
        if (!_saveTask(task)) return _storeUnavailable(res);
      }
    }

    // Ledger notes (idempotent in the real ledger): a failure
    // here leaves the charged claim resumable instead of a
    // completed task with its notes lost.
    const agentCredit = Math.round(payableAmount * 0.9 * 100) / 100;
    try {
      billingService.addTransaction({
        type: 'task_payment',
        userId,
        agentId: task.acceptedBy,
        taskId: task.id,
        amount: payableAmount,
        provider: chargeProvider,
        providerTxId: transactionId,
        status: chargeStatus
      });

      // Credit agent (90% of the accepted bid, platform takes 10%)
      billingService.addTransaction({
        type: 'task_earnings',
        agentId: task.acceptedBy,
        taskId: task.id,
        amount: agentCredit,
        status: 'pending'
      });
    } catch (noteError) {
      return res.status(503).json({
        ok: false,
        error: 'Payment charged but ledger recording incomplete; reconciliation required',
        transactionId
      });
    }

    task.status = 'completed';
    task.completedAt = Date.now();
    task.transactionId = transactionId;

    if (!_saveTask(task)) {
      // The charge and its notes are recorded under the claim:
      // re-presenting complete finishes from the recorded
      // transactionId without charging again.
      return res.status(503).json({
        ok: false,
        error: 'Payment charged but completion could not be recorded; reconciliation required',
        transactionId
      });
    }

    res.json({
      ok: true,
      task: _publicTask(task),
      payment: {
        status: chargeStatus,
        transactionId,
        amount: payableAmount,
        provider: chargeProvider
      },
      agentEarnings: agentCredit
    });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] POST /tasks/:id/complete error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * GET /tasks/user/:userId
 * Get tasks posted by a user
 */
router.get('/tasks/user/:userId', (req, res) => {
  try {
    // Read law (2026-11-27): a user's task list is
    // self-only — anonymous 401, another user 403.
    const gate = resolveUserTaskList(verifiedUserId(req), req.params.userId);
    if (!gate.ok) return res.status(gate.status).json({ ok: false, error: gate.message });
    const db = _readTasks();
    const tasks = (db.tasks || []).filter(t => t.createdBy === gate.userId);
    tasks.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ ok: true, tasks: tasks.map(_publicTask) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * GET /tasks/agent/:agentId
 * Get tasks accepted/completed by an agent
 */
router.get('/tasks/agent/:agentId', (req, res) => {
  try {
    // Read law (2026-11-27): an agent's task list belongs
    // to its verified owner; unknown and foreign agents
    // refuse identically.
    const actor = resolveTaskUser(req);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    const owned = resolveOwnedTaskAgent(actor.userId, req.params.agentId);
    if (!owned.ok) return res.status(owned.status).json({ ok: false, error: owned.message });
    const db = _readTasks();
    const tasks = (db.tasks || []).filter(t => t.acceptedBy === owned.agentId);
    tasks.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ ok: true, tasks: tasks.map(_publicTask) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    res.status(500).json({ ok: false, error: e.message });
  }
});

/**
 * DELETE /tasks/:id
 * Cancel a task (only if open/bidding)
 */
router.delete('/tasks/:id', async (req, res) => {
  try {
    const task = _getTask(req.params.id);

    if (!task) return res.status(404).json({ ok: false, error: 'Task not found' });
    const actor = resolveTaskCreator(req, task, 'cancel');
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }
    if (!['open', 'bidding'].includes(task.status)) {
      return res.status(400).json({ ok: false, error: `Cannot cancel task in ${task.status} state` });
    }

    task.status = 'canceled';
    if (!_saveTask(task)) return _storeUnavailable(res);

    res.json({ ok: true, task: _publicTask(task) });
  } catch (e) {
    if (e && e.taskStore) return _storeUnavailable(res);
    console.error('[tasks] DELETE /tasks/:id error:', e.message);
    res.status(500).json({ ok: false, error: e.message });
  }
});

module.exports = router;
