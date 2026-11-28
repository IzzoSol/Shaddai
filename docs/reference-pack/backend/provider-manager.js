// REFERENCE ONLY (external drop) — ADAPT into the provider layer, do not import as-is.
// Gaps documented in ../OPUS-REVIEW.md (R3): `db` is undefined, no metering hook,
// no muse adapter entry, no timeout/cancel wiring.
// Simple pluggable provider manager. Each adapter MUST return { stream?, request(), estimate(), cancel() }.
const adapters = {
  openrouter: require('./providers/openrouter'),
  openai_compatible: require('./providers/openai_compatible'),
  grok: require('./providers/grok')
};

async function requestToProvider({ providerId, model, requestPayload, opts }) {
  // lookup provider config from DB (call into db layer)
  const provider = await db.getProvider(providerId);
  const adapter = adapters[provider.type] || adapters.openai_compatible;
  const result = await adapter.request(provider.config, model, requestPayload, opts);
  // result: { text, tokensIn, tokensOut, costCents, raw }
  return result;
}

module.exports = { requestToProvider };
