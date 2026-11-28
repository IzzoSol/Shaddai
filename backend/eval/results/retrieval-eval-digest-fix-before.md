# SHADDAI RAG retrieval eval — `digest-fix-before`

Generated: 2026-11-06T09:29:35.842Z · duration 119681 ms · scope: **ALL**

Retrieval flags in effect: `{}` (empty = legacy behavior)

## Self-consistency check

A document must be retrievable at rank 1 when queried with its own name. **12/16 passed.**

| source | probe | rank |
|---|---|---|
| `DIGEST_hormozi_life_advice_27min` | "hormozi life advice 27min" | 5 |
| `DIGEST_ai_agents_full_course` | "ai agents full course" | 2 |
| `DIGEST_kanye_creative_process` | "kanye creative process" | 7 |
| `DIGEST_kanye_7_principles` | "kanye 7 principles" | 7 |

## Headline — retrieval stack, layer 1 BYPASSED

| scope | matching | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|---|---|
| **OVERALL** | strict | 45 | 11.1% | 33.3% | 44.4% | 57.8% | 33.7% | 0.242 |
| SHADDAI | strict | 6 | 0.0% | 0.0% | 16.7% | 50.0% | 41.7% | 0.085 |
| ORACLE | strict | 6 | 0.0% | 0.0% | 16.7% | 16.7% | 5.6% | 0.033 |
| ZEROX | strict | 9 | 44.4% | 44.4% | 44.4% | 55.6% | 33.3% | 0.456 |
| NEXUS | strict | 6 | 0.0% | 66.7% | 83.3% | 83.3% | 50.0% | 0.311 |
| TURTLE | strict | 6 | 0.0% | 83.3% | 83.3% | 100.0% | 55.6% | 0.357 |
| QUILL | strict | 6 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.000 |
| PIKADON | strict | 6 | 16.7% | 33.3% | 66.7% | 100.0% | 50.0% | 0.345 |

| scope | matching | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|---|---|
| **OVERALL** | normalized | 45 | 64.4% | 77.8% | 84.4% | 97.8% | 78.2% | 0.734 |
| SHADDAI | normalized | 6 | 0.0% | 50.0% | 50.0% | 100.0% | 83.3% | 0.283 |
| ORACLE | normalized | 6 | 50.0% | 66.7% | 83.3% | 83.3% | 50.0% | 0.589 |
| ZEROX | normalized | 9 | 88.9% | 88.9% | 88.9% | 100.0% | 94.4% | 0.907 |
| NEXUS | normalized | 6 | 83.3% | 83.3% | 83.3% | 100.0% | 83.3% | 0.857 |
| TURTLE | normalized | 6 | 100.0% | 100.0% | 100.0% | 100.0% | 77.8% | 1.000 |
| QUILL | normalized | 6 | 33.3% | 50.0% | 83.3% | 100.0% | 75.0% | 0.496 |
| PIKADON | normalized | 6 | 83.3% | 100.0% | 100.0% | 100.0% | 75.0% | 0.917 |

## Headline — full grounding context (what the agent receives)

| scope | n | expected sources named in context | (normalized) |
|---|---|---|---|
| **OVERALL** | 45 | 95.6% | 98.1% |
| SHADDAI | 6 | 83.3% | 91.7% |
| ORACLE | 6 | 100.0% | 100.0% |
| ZEROX | 9 | 100.0% | 100.0% |
| NEXUS | 6 | 100.0% | 100.0% |
| TURTLE | 6 | 83.3% | 94.4% |
| QUILL | 6 | 100.0% | 100.0% |
| PIKADON | 6 | 100.0% | 100.0% |

> The context number is an END-TO-END GROUNDING number, not a retrieval number:
> layer 1 (`routeContext`) prints the route's source ids verbatim, so any query
> matching a route keyword scores full marks without the retrieval stack doing
> anything. The bypassed-retrieval table above is the real signal.

## Layer attribution (which layer actually contributed the expected source)

Across 45 evaluated queries:

| layer | named the expected source | mentioned it (loose) |
|---|---|---|
| route | 43 (95.6%) | 43 (95.6%) |
| digest | 37 (82.2%) | 37 (82.2%) |
| static | 0 (0.0%) | 8 (17.8%) |
| tools | 0 (0.0%) | 0 (0.0%) |
| learned | 0 (0.0%) | 12 (26.7%) |

Rows where at least one layer named the expected source: **45/45**
Rows where the tools layer surfaced the route's amplify tools: **0/45**

## Per query variant (retrieval stack, normalized matching)

| variant | n | recall@1 | recall@3 | recall@5 | recall@10 | setCover@10 | MRR |
|---|---|---|---|---|---|---|
| title | 15 | 53.3% | 73.3% | 80.0% | 93.3% | 74.5% | 0.645 |
| template | 15 | 73.3% | 80.0% | 86.7% | 100.0% | 83.3% | 0.799 |
| keywords | 15 | 66.7% | 80.0% | 86.7% | 100.0% | 76.7% | 0.757 |

## Per-route detail (retrieval stack, normalized matching)

| route | query kind | expected | found @10 | first rank | MRR |
|---|---|---|---|---|---|
| SHADDAI/strategic-decision | title | 2 | DIGEST_hormozi_life_advice_27min@3 | 3 | 0.333 |
| SHADDAI/strategic-decision | template | 2 | DIGEST_buffett_advice_success@7, DIGEST_hormozi_life_advice_27min@10 | 7 | 0.143 |
| SHADDAI/strategic-decision | keywords | 2 | DIGEST_buffett_advice_success@9 | 9 | 0.111 |
| SHADDAI/lead-under-pressure | title | 1 | DIGEST_marcus_aurelius_meditations_full@9 | 9 | 0.111 |
| SHADDAI/lead-under-pressure | template | 1 | DIGEST_marcus_aurelius_meditations_full@2 | 2 | 0.500 |
| SHADDAI/lead-under-pressure | keywords | 1 | DIGEST_marcus_aurelius_meditations_full@2 | 2 | 0.500 |
| ORACLE/pattern-research | title | 3 | — | — | 0.000 |
| ORACLE/pattern-research | template | 3 | DIGEST_hicks_dyer_universe@5 | 5 | 0.200 |
| ORACLE/pattern-research | keywords | 3 | DIGEST_bomar_occult_hidden_knowledge@1, DIGEST_dispenza_inner_mission@3, DIGEST_hicks_dyer_universe@2 | 1 | 1.000 |
| ORACLE/state-and-belief | title | 3 | DIGEST_hicks_oprah_law_of_attraction@3, DIGEST_hicks_effortless_manifestation@8 | 3 | 0.333 |
| ORACLE/state-and-belief | template | 3 | DIGEST_hicks_oprah_law_of_attraction@1, DIGEST_hicks_effortless_manifestation@7 | 1 | 1.000 |
| ORACLE/state-and-belief | keywords | 3 | DIGEST_hicks_oprah_law_of_attraction@1 | 1 | 1.000 |
| ZEROX/price-the-offer | title | 3 | DIGEST_hormozi_100m_offer@1, MASTERY_hormozi_100m_offer@1, DIGEST_hormozi_sell_stupid@3 | 1 | 1.000 |
| ZEROX/price-the-offer | template | 3 | DIGEST_hormozi_100m_offer@1, MASTERY_hormozi_100m_offer@1, DIGEST_hormozi_sell_stupid@5 | 1 | 1.000 |
| ZEROX/price-the-offer | keywords | 3 | DIGEST_hormozi_100m_offer@1, MASTERY_hormozi_100m_offer@1, DIGEST_hormozi_sell_stupid@7 | 1 | 1.000 |
| ZEROX/invest-long-term | title | 2 | DIGEST_buffett_investing@1, DIGEST_kiyosaki_rich_dad_full@2 | 1 | 1.000 |
| ZEROX/invest-long-term | template | 2 | DIGEST_buffett_investing@10, DIGEST_kiyosaki_rich_dad_full@1 | 1 | 1.000 |
| ZEROX/invest-long-term | keywords | 2 | DIGEST_kiyosaki_rich_dad_full@6 | 6 | 0.167 |
| ZEROX/build-wealth-mindset | title | 2 | DIGEST_napoleon_hill_think_grow_rich@1, DIGEST_kiyosaki_rich_dad_full@9 | 1 | 1.000 |
| ZEROX/build-wealth-mindset | template | 2 | DIGEST_napoleon_hill_think_grow_rich@2, DIGEST_kiyosaki_rich_dad_full@1 | 1 | 1.000 |
| ZEROX/build-wealth-mindset | keywords | 2 | DIGEST_napoleon_hill_think_grow_rich@2, DIGEST_kiyosaki_rich_dad_full@1 | 1 | 1.000 |
| NEXUS/design-agent-system | title | 3 | DIGEST_langgraph_complete_course@7, DIGEST_first_ai_agent_25min@9 | 7 | 0.143 |
| NEXUS/design-agent-system | template | 3 | DIGEST_langgraph_complete_course@4, DIGEST_first_ai_agent_25min@1 | 1 | 1.000 |
| NEXUS/design-agent-system | keywords | 3 | DIGEST_langgraph_complete_course@1, DIGEST_first_ai_agent_25min@4 | 1 | 1.000 |
| NEXUS/scale-architecture | title | 3 | DIGEST_system_design_complete@1, DIGEST_system_design_concepts@2, DIGEST_system_design_tiktok@7 | 1 | 1.000 |
| NEXUS/scale-architecture | template | 3 | DIGEST_system_design_complete@2, DIGEST_system_design_concepts@1, DIGEST_system_design_tiktok@5 | 1 | 1.000 |
| NEXUS/scale-architecture | keywords | 3 | DIGEST_system_design_complete@3, DIGEST_system_design_concepts@1, DIGEST_system_design_tiktok@2 | 1 | 1.000 |
| TURTLE/creative-process | title | 3 | DIGEST_kanye_creative_process@4, DIGEST_kanye_genius_creative@1 | 1 | 1.000 |
| TURTLE/creative-process | template | 3 | DIGEST_kanye_creative_process@4, DIGEST_kanye_genius_creative@1 | 1 | 1.000 |
| TURTLE/creative-process | keywords | 3 | DIGEST_kanye_creative_process@9, DIGEST_kanye_genius_creative@1 | 1 | 1.000 |
| TURTLE/art-history-lens | title | 3 | DIGEST_picasso_cubism@2, DIGEST_picasso_untold_story@6, DIGEST_basquiat_real_story@1 | 1 | 1.000 |
| TURTLE/art-history-lens | template | 3 | DIGEST_picasso_cubism@1, DIGEST_picasso_untold_story@6, DIGEST_basquiat_real_story@9 | 1 | 1.000 |
| TURTLE/art-history-lens | keywords | 3 | DIGEST_picasso_cubism@1, DIGEST_picasso_untold_story@4 | 1 | 1.000 |
| QUILL/write-to-move | title | 3 | DIGEST_pulitzer_writing_process@4, DIGEST_jordan_peterson_power_writing@1 | 1 | 1.000 |
| QUILL/write-to-move | template | 3 | DIGEST_pulitzer_writing_process@5, DIGEST_jordan_peterson_power_writing@1 | 1 | 1.000 |
| QUILL/write-to-move | keywords | 3 | DIGEST_pulitzer_writing_process@5, DIGEST_jordan_peterson_power_writing@4 | 4 | 0.250 |
| QUILL/influence-without-friction | title | 2 | DIGEST_dale_carnegie_win_friends@4, DIGEST_stoic_self_discipline@9 | 4 | 0.250 |
| QUILL/influence-without-friction | template | 2 | DIGEST_dale_carnegie_win_friends@9, DIGEST_stoic_self_discipline@7 | 7 | 0.143 |
| QUILL/influence-without-friction | keywords | 2 | DIGEST_dale_carnegie_win_friends@3 | 3 | 0.333 |
| PIKADON/harden-privacy | title | 2 | DIGEST_invisible_online@1 | 1 | 1.000 |
| PIKADON/harden-privacy | template | 2 | DIGEST_invisible_online@1, DIGEST_online_privacy_2026@10 | 1 | 1.000 |
| PIKADON/harden-privacy | keywords | 2 | DIGEST_invisible_online@1, DIGEST_online_privacy_2026@8 | 1 | 1.000 |
| PIKADON/strategic-defense | title | 2 | DIGEST_sun_tzu_art_of_war@2 | 2 | 0.500 |
| PIKADON/strategic-defense | template | 2 | DIGEST_sun_tzu_art_of_war@1 | 1 | 1.000 |
| PIKADON/strategic-defense | keywords | 2 | DIGEST_sun_tzu_art_of_war@1, DIGEST_selfhost_security@7 | 1 | 1.000 |
