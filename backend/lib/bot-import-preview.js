'use strict';
/* Bot import preview — plain words before anything goes live.
   Pure helper: no registration, no key handling, no network, no store writes.
   Landed SIM/local 2026-11-27 from the bot-import-value branch reference,
   with the lane-14 fixes: unified source enum, office landing
   /dashboard?view=office, BYOK reconnect at the per-user vault door. */

const KEY_LOOKING = /\b(xai-[A-Za-z0-9_\-]{10,}|sk-[A-Za-z0-9_\-]{10,}|gsk_[A-Za-z0-9_\-]{10,}|AIza[A-Za-z0-9_\-]{10,})\b/;
const SOURCE_LABELS = { grok: 'Grok', muse: 'Muse', claude: 'Claude', openai: 'OpenAI-style', mcp: 'MCP agent', custom: 'Custom' };
const VALID_SOURCES = Object.keys(SOURCE_LABELS);
const OFFICE_URL = '/dashboard?view=office';
const REALM_URL = '/SHADDAI-WORLD-3D.html';
const BYOK_DOOR = 'POST /api/vault/key';
const GAIN_DOORS = {
  office: OFFICE_URL,
  realm: REALM_URL,
  workflows: '/dashboard?view=workflows',
  atheneum: '/dashboard?view=skills',
  atheneumSkills: '/api/school/skills',
  bazaar: '/dashboard?view=marketplace',
  skillsMarket: '/api/skills/market',
  prompts: '/dashboard?view=prompts',
  voiceLab: '/dashboard?view=voice',
  walletView: '/dashboard?view=wallet',
};
const NEVER_TRANSFERS = ['trading', 'signing', 'custody', 'moving money'];

function buildImportGains({ sourceLabel, grantedNames = [], dropped = [] } = {}) {
  const granted = grantedNames.slice();
  return {
    brought: [`${sourceLabel || 'Custom'} bot name`, 'Persona / instructions (who it is)', 'Tool names it asked to keep'],
    shaddaiAdds: [
      'Office seat and realm/operative link',
      'Safe tools only, with dropped tools listed by reason',
      'Workflows and N8N templates it can be picked into',
      'Skill learning through the Atheneum; skill buying/selling through the Bazaar',
      'Prompt access for reusable instructions',
      'Voice Lab / Voice Studio where a voice lane is appropriate',
      'PayBox wallet listing under its codename (approval stays in PayBox)',
      'Receipts for import, runs, refusals, and cost',
    ],
    workflows: { door: GAIN_DOORS.workflows, note: 'Imported agents can be picked into workflows and N8N-template chains. Chained runs quote cost before running; broken chains must not burn Sparks.' },
    skills: {
      atheneum: GAIN_DOORS.atheneum,
      atheneumSkills: GAIN_DOORS.atheneumSkills,
      bazaar: GAIN_DOORS.bazaar,
      skillsMarket: GAIN_DOORS.skillsMarket,
      note: 'Forge/import connects exact skills. Learning more skills belongs to the Atheneum; buying or selling skills belongs to the Bazaar.',
    },
    tiers: { note: 'Tiered access is labelled honestly. The active-skill cap model is not settled, so no settled cap is claimed here.', settledCap: false },
    prompts: { door: GAIN_DOORS.prompts, note: 'Reusable prompts can be attached without changing who the bot is.' },
    voiceLab: { door: GAIN_DOORS.voiceLab, note: 'Voice Lab / Voice Studio is available where appropriate; browser/local lanes quote 0 Sparks from Shaddai, BYOK stays on the user key.' },
    paybox: { walletView: GAIN_DOORS.walletView, note: 'PayBox approval stays in the user PayBox. Shaddai routes, displays, cap-checks, and receipts; import never grants custody or money-moving power.' },
    cost: { importDraftSparks: 0, byokOrLocalSparksFromShaddai: 0, failedPaidCallsNetSparks: 0, note: 'Cost is quoted before charge. Import preview/drafting is 0 Sparks.' },
    safety: { neverTransfers: NEVER_TRANSFERS.slice(), note: 'Safety refusals never transfer: no trading, signing, custody, or moving money via import.' },
    improvementProof: {
      before: ['Name and instructions only', granted.length ? `Asked tools: ${granted.join(', ')}` : 'No safe tools granted yet'],
      after: ['Office seat + realm link', 'Safe tools with reasons for anything dropped', 'Workflows/N8N, Atheneum/Bazaar skills, prompts, Voice Lab, PayBox listing, receipts'],
      task: 'Research-and-summarize proof: pick the imported agent, quote cost, run exact connected skills/tools, save the result to the chosen destination, and receipt it.',
      droppedCount: dropped.length,
    },
  };
}

function resolveImportSource(source) {
  if (source == null || String(source).trim() === '') return { ok: true, source: 'custom' };
  const s = String(source).trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SOURCE_LABELS, s)) return { ok: true, source: s };
  return { ok: false, source: null, valid_sources: VALID_SOURCES.slice() };
}

function normalizeImportSource(source) {
  const r = resolveImportSource(source);
  return r.ok ? r.source : 'custom';
}

function containsKeyLooking(value) {
  return KEY_LOOKING.test(String(value || ''));
}

function classifyTools(asked, opts = {}) {
  const safe = opts.safeTools == null ? null
    : (opts.safeTools instanceof Set ? opts.safeTools : new Set(opts.safeTools));
  const engine = opts.engineTools ? (opts.engineTools instanceof Set ? opts.engineTools : new Set(opts.engineTools)) : null;
  const max = Number.isFinite(opts.maxTools) ? opts.maxTools : 20;
  const granted = [];
  const dropped = [];
  const seen = new Set();
  const list = Array.isArray(asked) ? asked : [];
  for (const raw of list) {
    if (typeof raw !== 'string' || !raw.trim()) {
      dropped.push({ name: String(raw).slice(0, 40), reason: 'Not a tool name — tool names are plain text.' });
      continue;
    }
    const name = raw.trim();
    if (seen.has(name)) { dropped.push({ name, reason: 'Duplicate — listed once is enough.' }); continue; }
    seen.add(name);
    if (granted.length >= max) { dropped.push({ name, reason: `Over the ${max}-tool import limit.` }); continue; }
    if (safe && !safe.has(name)) {
      dropped.push({ name, reason: 'Not on the safe import list. Imported bots only get read-only or simple tools — no trading, spending, posting, code-running, or file-changing tools.' });
      continue;
    }
    if (engine && !engine.has(name)) {
      dropped.push({ name, reason: 'Safe name, but Shaddai does not have that tool ready yet.' });
      continue;
    }
    granted.push({ name, reason: safe ? 'Safe read-only/simple tool.' : 'Safe list unavailable in this build — registration decides.' });
  }
  return { granted, dropped };
}

function buildImportPreview(input = {}) {
  const resolved = resolveImportSource(input.source);
  const source = resolved.ok ? resolved.source : 'custom';
  const sourceLabel = SOURCE_LABELS[source];
  const name = String(input.name || '').trim();
  const persona = String(input.persona || input.instructions || '');
  const personaCap = Number.isFinite(input.personaCap) ? input.personaCap : 500;
  const asked = Array.isArray(input.tools) ? input.tools : [];
  const tools = classifyTools(asked, input);
  const warnings = [];
  if (!resolved.ok) warnings.push(`Unknown source — use one of: ${VALID_SOURCES.join(', ')}.`);
  if (!name) warnings.push('Give the bot a name.');
  if (name.length > 40) warnings.push('Name is long — Shaddai keeps the first 40 characters.');
  if (!persona.trim()) warnings.push('No instructions pasted — the bot will use a plain default voice until you add its instructions.');
  const personaOverCap = persona.length > personaCap;
  if (personaOverCap) warnings.push(`Instructions are ${persona.length} characters; the import limit is ${personaCap}. Trim them — Shaddai does not cut personas silently.`);
  if (input.toolsDefaulted) warnings.push('No tools picked — the preview shows the default safe starter tools.');
  if (input.keyProvided) warnings.push('A key was included in the request. Keys do not transfer or get stored here — reconnect BYOK in your own key vault.');
  const grantedNames = tools.granted.map((t) => t.name);
  const gains = buildImportGains({ sourceLabel, grantedNames, dropped: tools.dropped });
  const plain = [
    `You bring: your ${sourceLabel} bot's name and instructions — who it is stays.`,
    'Shaddai adds: an office seat, a realm link, safe tools, workflows/N8N, Atheneum/Bazaar skill learning, prompt access, Voice Lab where appropriate, a PayBox listing, and receipts.',
    'Where it lives: Dashboard → Office first. The realm shows the same bot when the world link is ready.',
    grantedNames.length ? `It can use now: ${grantedNames.join(', ')}.` : 'It can use now: chat and office presence; add safe tools to give it hands.',
    'Cost before charge: import drafting is 0 Sparks. BYOK/local runs are 0 Sparks from Shaddai; failed paid calls net 0 Sparks.',
    'Keys do not move. Reconnect your own key in your Shaddai key vault, or use a Shaddai lane when one is available.',
    'This is a draft until you press Import. After import, check the receipt: granted tools, dropped tools with reasons, gains, and where to open it.',
  ];
  return {
    ok: resolved.ok && !!name && !personaOverCap && !containsKeyLooking(name) && !containsKeyLooking(persona),
    status: 'draft',
    previewOnly: true,
    registered: false,
    source,
    sourceLabel,
    validSources: VALID_SOURCES.slice(),
    name: name.slice(0, 40),
    personaChars: persona.length,
    personaCap,
    personaOverCap,
    bring: gains.brought,
    shaddaiAdds: gains.shaddaiAdds,
    gains,
    lives: { office: OFFICE_URL, realm: REALM_URL, note: 'Office is the working home. Realm is the visible body/presence layer.' },
    canDoNow: grantedNames.length ? [`Use ${grantedNames.length} safe tool${grantedNames.length === 1 ? '' : 's'}`, 'Appear in the office roster', 'Be picked for chat, workflows, and agent/game hooks that use the roster'] : ['Appear in the office roster', 'Chat with a plain/default voice until tools or BYOK are added'],
    byok: {
      keyTransfers: false,
      keyProvidedIgnored: !!input.keyProvided,
      reconnectDoor: BYOK_DOOR,
      note: 'Your provider key never travels with the bot. Reconnect it in your own per-user key vault (signed in, your password) — not a shared or admin key.',
      steps: ['Sign in with the account that owns the bot.', 'Open your key vault and store your provider key there.', 'Run the bot from the office; Shaddai uses your vault key for your runs and receipts the spend.'],
    },
    needsReconnect: ['BYOK key in your own key vault if you want your own provider brain', 'Any outside MCP/native tools stay declared only until a gateway lane is approved'],
    draftVsLive: { draft: 'Preview only — nothing is registered yet.', live: 'After Import, Shaddai registers the bot and links its office/realm operative when the store is available.' },
    tools,
    counts: { asked: asked.length, granted: tools.granted.length, dropped: tools.dropped.length },
    warnings,
    plain,
  };
}

function buildImportReceipt({ preview, bot, usableTools, operative, keyIgnored }) {
  const usable = new Set(usableTools || []);
  const dropped = [...(preview && preview.tools ? preview.tools.dropped : [])];
  for (const g of (preview && preview.tools ? preview.tools.granted : [])) {
    if (!usable.has(g.name)) dropped.push({ name: g.name, reason: 'Passed the safe list, but the live engine did not register it.' });
  }
  const gains = buildImportGains({ sourceLabel: preview && preview.sourceLabel, grantedNames: [...usable], dropped });
  return {
    status: 'live',
    botId: bot && bot.id,
    source: preview && preview.source,
    office: OFFICE_URL,
    realm: REALM_URL,
    operativeLinked: !!operative,
    grantedTools: [...usable],
    droppedTools: dropped,
    counts: { granted: usable.size, dropped: dropped.length },
    keyIgnored: !!keyIgnored,
    byok: { keyTransfers: false, reconnectDoor: BYOK_DOOR },
    gains,
    nextSteps: [
      'Open Dashboard → Office and find the bot.',
      'Reconnect BYOK in your own key vault if it needs your provider brain.',
      'Pick it into a workflow or N8N template; cost is quoted before the run.',
      'Learn more skills in the Atheneum, or buy/sell skills in the Bazaar.',
      'Attach prompts or open Voice Lab where a voice lane fits.',
      'Check its PayBox listing in the Wallet view; approval stays in PayBox.',
      'Check receipts after runs; dropped tools stay listed with reasons.',
    ],
    plain: [
      `${(bot && bot.name) || 'Your bot'} is in — who it is stayed, Shaddai added the office layer.`,
      operative ? 'Office and realm link are ready.' : 'Office seat is ready; realm link will appear when the operative store is available.',
      usable.size ? `Tools granted: ${[...usable].join(', ')}.` : 'No tools granted yet — it can still sit in the office while you add safe tools.',
      'Gains ready: workflows/N8N, Atheneum/Bazaar skills, prompts, Voice Lab where appropriate, PayBox listing, receipts.',
      dropped.length ? `Not granted: ${dropped.map((d) => d.name).join(', ')}. Reasons are in the receipt.` : 'Nothing was dropped.',
      'Keys did not transfer. Reconnect BYOK in your own key vault when you want your own brain lane.',
    ],
  };
}

module.exports = { KEY_LOOKING, SOURCE_LABELS, VALID_SOURCES, OFFICE_URL, REALM_URL, BYOK_DOOR, GAIN_DOORS, NEVER_TRANSFERS, buildImportGains, resolveImportSource, normalizeImportSource, containsKeyLooking, classifyTools, buildImportPreview, buildImportReceipt };
