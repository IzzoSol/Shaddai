// REFERENCE ONLY (external drop) — REWORK into a real migration per ../OPUS-REVIEW.md (R5).
// Do not run as-is: owner_id null violates agents.owner_id NOT NULL, no idempotency,
// wallets/ledger unimplemented, no checksums, no format guard.
// run with NODE_ENV=staging node scripts/migrate-json-to-postgres.js
const fs = require('fs');
const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  const agentsJson = JSON.parse(fs.readFileSync('./backend/data/custom_agents.json', 'utf8'));
  const walletsJson = JSON.parse(fs.readFileSync('./backend/data/agent_wallets.json', 'utf8'));

  // sample migration for agents
  for (const name in agentsJson) {
    const a = agentsJson[name];
    // create agent row and revision; map old name to new agent_id in migration map
    const res = await client.query('INSERT INTO agents(owner_id,name,status) VALUES($1,$2,$3) RETURNING agent_id', [a.owner_id || null, name, 'active']);
    const agent_id = res.rows[0].agent_id;
    await client.query('INSERT INTO agent_revisions(agent_id,persona_md,system_prompt,tools) VALUES($1,$2,$3,$4)', [agent_id, a.persona_md || null, a.system_prompt || null, JSON.stringify(a.tools || {})]);
    // update wallets
  }
  // wallet migration: convert NAME => agent_id, create wallets
  // add ledger entries as needed
  await client.end();
}

main().catch(e => { console.error(e); process.exit(1); });
