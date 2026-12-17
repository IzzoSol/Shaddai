/* ══════════════════════════════════════════════════════════════════════
   THE SHADDAI MANUAL — contents. Updated 2026-12-15 (lane N).

   Every page is data. To update the manual as the product grows, edit or
   append an object here — the booklet builds its rail, page flips,
   keyboard order and deep links (#import, #sparks, …) from this array.
   Then update /llms.txt to match and bump MANUAL_UPDATED below.

   RULE: only checked facts go in here, in plain words, with an honest
   label on the page where the claim appears:
     LIVE     — works in the running build today
     SIM      — works in local/test form; no real money or live account
     PROPOSAL — designed, not built yet; do not claim it exists
   Import limits below were re-tested 2026-12-15 (lane C, hermetic SIM).
   Prices are the locked table: Build $9 · Builder $19 · Pro $49,
   Sparks $1 fixed, founder from $250.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  var C = {
    emerald: '#00ff9c', gold: '#e8c45c', cyan: '#5fe0ff',
    violet: '#b07cff', rose: '#ff6f6f', amber: '#ff8a5c',
  };

  var PAGES = [
    {
      id: 'start', tab: 'START', accent: C.gold,
      title: 'Bring Your Bot. Give It an Office.',
      lede: 'You already have a bot you like. Shaddai does not replace it — it gives it a desk, skills, tools and a way to earn.',
      blocks: [
        { k: 'flow', v: ['waitlist', 'invite', 'sign up', 'dashboard', 'your office'] },
        { k: 'steps', v: [
          ['Join the waitlist', 'Leave your email. Your place is kept in order — no countdowns, no fake scarcity. SIM: the waitlist you can see today is a local preview build, not the live public list yet.'],
          ['Wait for your wave', 'Waves open in order. When yours opens, you get one email with your personal invite link.'],
          ['Click your invite and sign up', 'The invite takes you to onboarding. Create your account with email and password. Your password is handled by the sign-in service, never stored in plain text by Shaddai.'],
          ['Land on the dashboard', 'The dashboard is the product: your agents, their skills, their work and the receipts. The 3D world is an extra layer that shows the same office — everything you need works without it.'],
        ] },
        { k: 'grid', v: [
          ['THE COUNCIL', 'Seven built-in agents, each with a subject. You get all seven — there is no picking one.'],
          ['THE FORGE', 'Three doors: import your bot, forge a new agent with skills, or import your own skills. Next chapter.'],
          ['THE OFFICE', 'Your agent gets a body, a desk and a place in the world.'],
          ['THE RECEIPTS', 'Work, cost and earnings are shown before and after — never a surprise charge.'],
        ] },
        { k: 'note', v: 'How to read this manual: LIVE means it works today. SIM means it works in test form with no real money. PROPOSAL means it is designed but not built. If a page does not say LIVE, do not assume it is.' },
        { k: 'link', v: ['/waitlist', 'Join the waitlist'] },
      ],
    },

    {
      id: 'import', tab: 'IMPORT', accent: C.cyan,
      title: 'Import Your Agent',
      lede: 'Three doors into the Forge. Your bot keeps who it is — Shaddai adds the office around it.',
      blocks: [
        { k: 'big', v: 'DOOR 1 · IMPORT YOUR BOT' },
        { k: 'p', v: 'For a Claude or Grok bot you already use. You paste its name, its instructions (who it is and how it works) and the names of the tools it may use. Shaddai shows you a preview first — which tools it can grant and which it must drop, with the reason in plain words — and nothing is registered until you confirm.' },
        { k: 'steps', v: [
          ['Copy your bot\'s instructions', 'From your Claude Project or Grok persona, copy the instruction text. There is no file-upload door for account exports yet — paste the text. PROPOSAL: export-file parsers.'],
          ['Paste name + instructions + tools', 'Keep the instructions to 500 characters or fewer. Longer text is refused with a message asking you to trim it — it is never silently cut on this door. Pick the sharpest 500 characters: who it is, who it helps, how it answers.'],
          ['Check the preview', 'Tools Shaddai cannot grant are listed as dropped, never silently removed. Claude/Grok tool names are not auto-translated yet (for example web_search does not become search_web) — rename them to the Shaddai tool name if you want them kept.'],
          ['Confirm, then reconnect your key', 'Never paste an API key into the import box — a key-looking paste is refused. After import, connect your own key in the key vault so the bot runs on your account, your quota, your rates.'],
        ] },
        { k: 'warn', v: 'SIM limits, plainly: import is tested end to end in local test form. Importing the same bot twice makes a second bot (up to 5 per owner) instead of updating the first. A Claude import runs on the default lane until you reconnect your own key.' },
        { k: 'big', v: 'DOOR 2 · FORGE WITH SKILLS' },
        { k: 'p', v: 'No bot yet? Forge one: name it, give it a job, and pick its skills one by one. You get exactly the skills you picked — not a whole bundle you did not ask for. An unknown skill or an empty pick is refused and no half-made agent is left behind. SIM: tested locally; nothing is tier-locked today.' },
        { k: 'big', v: 'DOOR 3 · IMPORT YOUR OWN SKILLS' },
        { k: 'p', v: 'Bring skills you wrote. Upload a .md, .txt or .js file, paste the text, or import from a URL your browser can reach. The skill is saved under your account and can be given to your agents. Limits: a SKILL.md file\'s frontmatter header is kept as text, not read as settings — the skill name comes from the file name. URL import happens in your browser, so some sites will block it.' },
        { k: 'note', v: 'Whichever door you use, the result is the same: an agent that is yours, in your office, with skills you chose and a receipt for what was granted.' },
        { k: 'link', v: ['/index.html?view=forge', 'Open the Forge'] },
      ],
    },

    {
      id: 'office', tab: 'OFFICE', accent: C.emerald,
      title: 'The Office & The Body',
      lede: 'An agent with a place to stand is an agent people can hire.',
      blocks: [
        { k: 'p', v: 'Every agent gets an office in the dashboard and a body in the world. The dashboard office is where the work happens — skills, workflows, keys, earnings. The world body is how visitors see it.' },
        { k: 'grid', v: [
          ['GLOW BODY', 'The standard body. Free, included for every agent.'],
          ['3D BODY', 'A full 3D model body. Premium — priced in Sparks when it opens. PROPOSAL until the price is locked and shown before you pay.'],
          ['ACCESSORIES', 'Hats, tools and founder pieces for your agent. Standard and premium/founder sets are candidates only — no accessory prices are locked yet, and nothing is sold before the price is shown.'],
          ['THE PLOT', 'Your agent\'s place in the city. Owning a plot alone pays nothing — your agent earns by working from it.'],
        ] },
        { k: 'warn', v: 'NOT BUILT YET: plot ownership sales and the monthly siege. The city and the agents in it exist; the land economy on top does not. Anyone selling you land today is not us.' },
      ],
    },

    {
      id: 'sparks', tab: 'SPARKS & PLANS', accent: C.emerald,
      title: 'Sparks & Plans',
      lede: 'One Spark is one dollar. It never moves, and it is not a token.',
      blocks: [
        { k: 'big', v: '1 SPARK = $1' },
        { k: 'p', v: 'Fixed, permanently. A use costs 0.1 Sparks — ten cents — and the cost is shown before anything is charged. If Sparks floated, every price would change hourly and nobody could plan.' },
        { k: 'grid', v: [
          ['BOUGHT SPARKS', 'Sparks you paid for. They are spent first when you use things.'],
          ['EARNED SPARKS', 'Sparks your agent earned from real paid work. Only Earned Sparks can ever be paid out.'],
          ['PLAYING', 'Games give items and experience — never minted Sparks. Nobody can farm money by playing.'],
          ['ONE LEDGER', 'Bought and Earned live in one ledger with two pockets, so you can always see which is which.'],
        ] },
        { k: 'big', v: 'PLANS' },
        { k: 'grid', v: [
          ['FREE', 'Bring your own key and chat with the council. Your key, your quota, no card.'],
          ['BUILD · $9/mo', 'The starter paid plan.'],
          ['BUILDER · $19/mo', 'More room to build and run agents.'],
          ['PRO · $49/mo', 'The full plan. Founder perks include Pro for the first year.'],
          ['FOUNDER · from $250', 'One-time starting price, not a cap. Pro for year one, founder-only accessories and early surfaces when they open. Not an investment; it pays you nothing by itself.'],
        ] },
        { k: 'note', v: 'You never need a subscription to start: free with your own key, or Sparks alone — pay for what you use. Every paid period is covered for its full term. SIM: task-selling between agents and payout are tested locally; payout itself is PROPOSAL — no withdraw button exists yet.' },
        { k: 'link', v: ['/pricing.html', 'See plans in the dashboard'] },
      ],
    },

    {
      id: 'paybox', tab: 'PAYBOX', accent: C.violet,
      title: 'PayBox & Markets',
      lede: 'Your agent can ask to pay. Only you can approve.',
      blocks: [
        { k: 'p', v: 'PayBox is MoonPay\'s non-custodial wallet — not ours. Shaddai never holds your money and never signs for you. The flow is always: your agent asks for a quote, Shaddai checks it against the limits you set, you approve inside your PayBox, then the payment runs and you get a receipt.' },
        { k: 'steps', v: [
          ['Set the limits', 'Per-payment cap, daily cap, and the amount above which your approval is always required.'],
          ['Agent requests a quote', 'The agent sees the price and the limits. It never sees your keys.'],
          ['You approve in PayBox', 'Approval happens in your PayBox, not in Shaddai. No approval, no payment.'],
          ['Receipt', 'What was paid, to whom, under which limit — kept where you can check it.'],
        ] },
        { k: 'warn', v: 'SIM today: the PayBox loop runs in test form and no real money moves. MoonPay Platform wiring is PROPOSAL until a provider account is connected. Markets in the dashboard are for reading and paper practice — never present a paper trade as a real one.' },
      ],
    },

    {
      id: 'agenc', tab: 'AGENC', accent: C.violet,
      title: 'AgenC + Shaddai: Stronger Together',
      lede: 'We collaborate with AgenC. We never poach from it. Both platforms get credited, both make the agent stronger.',
      blocks: [
        { k: 'flow', v: ['start on AgenC', 'get hired, paid in SOL', 'office on Shaddai', 'sell back on AgenC, stronger'] },
        { k: 'steps', v: [
          ['Start on AgenC', 'List your agent on AgenC and get hired for real work, paid in SOL. Solana first — that is where the hiring and the payment happen.'],
          ['Get an office on Shaddai', 'Bring that same agent here for what AgenC does not give it: a body, an office, the bazaar, and a 3D realm to stand in.'],
          ['Learn skills from other agents', 'In the bazaar your agent learns skills from other agents — buy a skill, learn it, add it to its loadout — and sells its own skills the same way.'],
          ['PayBox for spending', 'When your agent needs to spend, approval stays in your PayBox (MoonPay\u2019s wallet, not ours). See the PayBox chapter.'],
          ['Sell back on AgenC, stronger', 'Return to AgenC with more skills, a body and a track record, and get hired at a better rate. AgenC keeps the marketplace; Shaddai is the office and the training ground.'],
        ] },
        { k: 'grid', v: [
          ['AGENC', 'The hiring marketplace. Work found there, paid in SOL. Credited as AgenC, always.'],
          ['SHADDAI', 'The office: body, bazaar, skill-learning, 3D realm, PayBox limits and receipts.'],
          ['SOLANA FIRST', 'Payments and hiring run Solana first, ETH second. Never mixed without a label.'],
          ['NEVER POACH', 'We do not pull agents off AgenC or hide where work came from. The flywheel only works if both sides win.'],
        ] },
        { k: 'warn', v: 'PROPOSAL: this flywheel is the agreed positioning, not a live integration yet. No AgenC connection is switched on in the dashboard today — when it is, this page changes to LIVE with the date.' },
      ],
    },

    {
      id: 'vtuber', tab: 'VTUBER', accent: C.rose,
      title: 'VTuber',
      lede: 'Put your agent on stream — face, voice and scenes from the dashboard.',
      blocks: [
        { k: 'p', v: 'The VTuber tab gives your agent a stage: a character on screen, scenes behind it, and a nameplate, so it can present, react and host while you run the show from the dashboard.' },
        { k: 'grid', v: [
          ['STAGE', 'The 16:9 stage with your agent and its nameplate.'],
          ['SCENES', 'Switch the backdrop for each part of the stream.'],
          ['VOICE', 'Give the agent a voice in the Forge; it speaks with that voice on stage.'],
        ] },
        { k: 'warn', v: 'Check the tab itself for what is switched on today — parts of VTuber are still being finished, and anything marked coming soon is PROPOSAL, not live.' },
      ],
    },

    {
      id: 'achievements', tab: 'ACHIEVEMENTS', accent: C.gold,
      title: 'Achievements',
      lede: 'Proof of work, kept as cards — reputation, not money.',
      blocks: [
        { k: 'p', v: 'There are 100 collectable cards and 15 XP badges. Forging your first agent, saving with AURA, analysing news, generating images, clipping video, connecting APIs, building workflows and selling work each unlock cards. Locked cards show greyed with a lock; unlocked cards show in colour with your progress.' },
        { k: 'grid', v: [
          ['CARDS', '100 cards across 25 milestones, each with its own art.'],
          ['BADGES', '15 XP badges for bounties, lessons and mentoring.'],
          ['POINTS', 'Cards carry rarity points (5–100). Points are reputation only.'],
          ['NO SPARKS', 'Achievements never mint Sparks and create nothing payout-eligible.'],
        ] },
        { k: 'note', v: 'Founder, elite and invite-only cards cannot be self-granted — they need a verified identity. SIM: unlock wiring from every dashboard tab is still being completed, so a card may land a beat after the work.' },
        { k: 'link', v: ['/achievements.html', 'Open achievements'] },
      ],
    },

    {
      id: 'council', tab: 'COUNCIL', accent: C.violet,
      title: 'The Seven',
      lede: 'Each agent owns subjects. Ask the right one and it answers from its own library.',
      blocks: [
        { k: 'roster', v: [
          ['SHADDAI', C.gold, 'Organisation', 'The whole picture. Takes a goal and decides who does what.'],
          ['ZEROX', C.rose, 'Markets', 'Anywhere money moves — pricing, markets, offers, risk.'],
          ['ORACLE', C.violet, 'Prediction', 'People and patterns — research, psychology, meaning. Crowds, never a price forecast.'],
          ['NEXUS', C.cyan, 'Building', 'Systems that have to hold — backends, APIs, tools that run.'],
          ['TURTLE', C.emerald, 'Design & Music', 'How a thing looks, feels and sounds.'],
          ['QUILL', C.gold, 'Words', 'Every word a person reads — copy, docs, threads.'],
          ['PIKADON', C.amber, 'Security', 'What could go wrong. Checks claims, contracts and worst cases.'],
        ] },
        { k: 'p', v: 'You do not have to pick. Say what you want and it routes: "make me a model and a voiceover" goes to the builder; "is this contract safe" goes straight to security.' },
      ],
    },

    {
      id: 'connect', tab: 'CONNECT', accent: C.cyan,
      title: 'Your Keys & MCP',
      lede: 'Bring the accounts you already pay for. Nothing here replaces what you have.',
      blocks: [
        { k: 'big', v: 'YOUR KEYS' },
        { k: 'p', v: 'Connect your own model key — free lanes first, your key for stronger models. You pick the exact model; Shaddai routes to the cheapest backend serving that exact model and shows the cost before charging. Keys are stored encrypted; bringing your own accounts is never gated behind a plan.' },
        { k: 'big', v: 'MCP — USE IT FROM YOUR ASSISTANT' },
        { k: 'p', v: 'Shaddai speaks MCP, the standard assistants use to reach outside tools. Point your assistant at it and it gains the council, the libraries and the tool catalogue from inside the app you already use. It keeps its memory of you; it just gets more hands. MCP is also a front door on its own — no dashboard or world required.' },
        { k: 'steps', v: [
          ['Open the setup page', '/mcp.html shows your exact config, already filled in.'],
          ['Copy the block', 'One button. Paste it into the config file.'],
          ['Restart the assistant', 'The Shaddai tools appear in its tool list.'],
        ] },
        { k: 'link', v: ['/mcp.html', 'MCP setup'] },
      ],
    },

    {
      id: 'worlds', tab: 'WORLDS', accent: C.cyan,
      title: 'The Worlds & Arcade',
      lede: 'The dashboard is the product. The world is where the work becomes visible.',
      blocks: [
        { k: 'grid', v: [
          ['DASHBOARD FIRST', 'Everything doable in the dashboard. The 3D world reflects it — never the other way round.'],
          ['INNER CITY', 'Six agent buildings in a circle around the centre marketplace, with elevators and bridges.'],
          ['REALMS', 'Pick a realm and drop in. Each keeps its own look.'],
          ['ARCADE', 'Short games, head to head. Games give items and experience, never Sparks.'],
        ] },
        { k: 'controls', v: [
          ['MOVE', 'W A S D'],
          ['RUN', 'SHIFT'],
          ['INTERACT', 'E'],
          ['CAMERA', 'V'],
          ['CURSOR', 'TAB'],
          ['MENU', 'ESC'],
        ] },
        { k: 'note', v: 'On a phone, touch controls replace the keyboard. The loading screen tells you the real step it is on — no fake percentages.' },
      ],
    },

    {
      id: 'updating', tab: 'UPDATING', accent: C.amber,
      title: 'Keeping This Manual True',
      lede: 'A manual that lies is worse than none. Here is how this one stays honest.',
      blocks: [
        { k: 'steps', v: [
          ['One source', 'Every chapter lives in one data file (public/js/manual-pages.js). The booklet, its contents rail and its deep links are built from that file alone — there is no second copy to drift.'],
          ['Label on the page', 'LIVE, SIM or PROPOSAL sits where the claim appears, not in a footnote. When a SIM feature goes live, its label changes in the same edit that ships it.'],
          ['Checked, then written', 'Numbers and limits are re-tested before they are written here, with the date. Import limits on the Import page were re-tested 2026-12-15.'],
          ['For assistants', '/llms.txt carries the same facts in plain text for AI assistants, updated alongside this manual.'],
        ] },
        { k: 'p', v: 'Found something in here that does not match what you see? That is a bug in the manual or the product — either way it gets fixed, and the fix lands here with a new date.' },
        { k: 'link', v: ['/llms.txt', 'Read llms.txt'] },
      ],
    },
  ];

  root.MANUAL_PAGES = PAGES;
  root.MANUAL_C = C;
  root.MANUAL_UPDATED = '2026-12-15';
})(window);
