'use strict';
// MCP session gate (2026-11-27): spend/execute tools require a BOUND
// session principal. A principal is bound only by the transport — the
// operator-set session identity (SHADDAI_MCP_USER_ID) or a
// server-threaded workflow ctx caller. args.user_id is a bare client
// assertion: it may only AGREE with a bound principal, never create
// one. Unbound direct calls to spend/execute tools refuse before any
// handler work; reads, PAPER tools, and plan-only calls stay open.
// Pure module: no I/O, no env reads (callers pass the session id).

// Spend class: moves/settles value, grants spend authority, or creates
// payable/credited state. Mirrors the money registry classes.
const SPEND_TOOLS = new Set([
  'shaddai_create_agent', 'shaddai_set_spend_policy', 'shaddai_revoke_agent', 'shaddai_get_agent_ledger',
  'market_create', 'market_execute', 'market_open_early', 'market_flag_scam',
  'zerox_virtuals_job', 'x402_confirm', 'ledger_receipt', 'plot_buy',
  'hall_conviction', 'hall_arcade', 'hall_arena',
  'x402_intent', 'zerox_record_deal', 'forge_complete_work', 'forge_delegate', 'forge_spawn_sub',
  'directory_register', 'bridge_register', 'mastery_create',
  'hall_daily_bonus', 'hall_quests', 'hall_claim_referral',
]);

// Execute class: runs work (agent runs, generation, workflows, external
// bridge calls) that spends provider/compute quota or acts externally.
const EXECUTE_TOOLS = new Set([
  'shaddai_run_agent', 'shaddai_generate_image', 'workflow_run', 'bridge_call',
]);

// Specialist aliases (2026-11-27 refill): the unified server registers
// one named tool per specialist (SPECIALISTS in mcp-unified.js); each
// alias runs the same /api/agentic/run work as shaddai_run_agent, so
// it carries the execute class. Alias names derive from those keys
// (oracle, zerox, nexus, turtle, quill, pikadon) — no other names.
const SPECIALIST_ALIASES = new Set([
  'shaddai_oracle', 'shaddai_zerox', 'shaddai_nexus',
  'shaddai_turtle', 'shaddai_quill', 'shaddai_pikadon',
]);

const SPEND_SCHED_TYPES = new Set(['collect_rent', 'sub_agent_work']);

function sessionGateClass(name, args, ctx) {
  const tool = String(name || '');
  if (SPEND_TOOLS.has(tool)) return 'spend';
  if (EXECUTE_TOOLS.has(tool)) return 'execute';
  if (SPECIALIST_ALIASES.has(tool)) return 'execute';
  if (tool === 'shaddai_orchestrate' && args && args.execute) return 'execute';
  if (tool === 'zerox_commission_rate' && args && args.rate !== undefined) return 'spend';
  if (tool === 'sched_add' && args && SPEND_SCHED_TYPES.has(String(args.type || ''))) return 'spend';
  if (tool === 'workflow_create' && args) {
    let steps = args.steps;
    if (typeof steps === 'string') { try { steps = JSON.parse(steps); } catch (_) { steps = null; } }
    if (Array.isArray(steps)) {
      for (const s of steps) {
        const stepTool = String((s && (s.tool || s.agent)) || '');
        if (stepTool && sessionGateClass(stepTool, (s && s.args) || {}, ctx)) return 'execute';
      }
    }
  }
  return null;
}

// Resolve the bound principal. ctx.callerId (server-threaded by the
// workflow runner) outranks the transport session; step args can never
// reset either. Returns { principal, bound, error }.
function resolvePrincipal(args, ctx, sessionUserId) {
  const ctxCaller = ctx && ctx.callerId ? String(ctx.callerId) : null;
  if (ctxCaller) return { principal: ctxCaller, bound: true, error: null };
  const session = sessionUserId ? String(sessionUserId).trim() : null;
  if (session) {
    const asserted = args && args.user_id ? String(args.user_id) : null;
    if (asserted && asserted !== session) {
      return { principal: null, bound: false, error: 'identity mismatch: this MCP session is bound to a different user — args.user_id cannot override the session identity' };
    }
    return { principal: session, bound: true, error: null };
  }
  return { principal: null, bound: false, error: null };
}

function gateDecision(name, args, ctx, sessionUserId) {
  const gateClass = sessionGateClass(name, args, ctx);
  if (!gateClass) return { allowed: true, gateClass: null, principal: null, error: null };
  const p = resolvePrincipal(args, ctx, sessionUserId);
  if (p.error) return { allowed: false, gateClass, principal: null, error: p.error };
  if (!p.bound) {
    return {
      allowed: false,
      gateClass,
      principal: null,
      error: 'session identity required: ' + String(name || 'tool') + ' is a ' + gateClass +
        ' tool and this MCP session is not bound to a user. Bind the session (SHADDAI_MCP_USER_ID) — args.user_id alone is not a principal.',
    };
  }
  return { allowed: true, gateClass, principal: p.principal, error: null };
}

module.exports = { SPEND_TOOLS, EXECUTE_TOOLS, SPECIALIST_ALIASES, sessionGateClass, resolvePrincipal, gateDecision };
