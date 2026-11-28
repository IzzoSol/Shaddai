// REFERENCE ONLY (external drop) — ADAPT into backend/lib/llm-router.js tiers,
// do not import as-is. Gaps documented in ../OPUS-REVIEW.md (R4): helper functions
// undefined, no semantic-cache tier, no budget check, needs config/router.json.
// Heuristic rule-based router; config-driven
const config = require('../../config/router.json');

function chooseRoute({ agent, jobInput, tools }) {
  // trivial rules (expressed as JSON in config)
  const promptLength = estimateTokens(JSON.stringify(jobInput));
  if (isDeterministic(jobInput)) return { mode: 'skill' };
  if (exactCacheHit(jobInput)) return { mode: 'cache' };
  if (promptLength < config.smallThreshold && (!tools || tools.length === 0))
    return { provider: config.cheapProvider, model: config.cheapModel, reason: 'short' };
  if (tools && tools.length > 0)
    return { provider: config.midProvider, model: config.midModel, reason: 'tools' };
  return { provider: agent.preferred_provider || config.frontierProvider, model: config.frontierModel, reason: 'default' };
}

module.exports = { chooseRoute };
