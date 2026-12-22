'use strict';
/* ══════════════════════════════════════════════════════════════════════
   RAG-SUBJECTS — subject shelves for digests that carry no topics yet.

   knowledge-map.js groups an agent's sources by the `topics` array on
   each digest in backend/data/rag/kb_<agent>/digests.json. Digests
   produced before topic synthesis (and the extractive fallbacks) have
   no `topics` field at all, so their agent renders "No organised
   subjects yet" on /rag even though the sources are right there:
   TURTLE (6/6), QUILL (17/17) and PIKADON (5/5) were fully
   unorganised, NEXUS 5/6, SHADDAI and ORACLE 1 each.

   This map assigns those existing digests subjects from the same
   controlled vocabulary digest-llm.js synthesizes from (TOPICS), based
   on each digest's actual name and thesis. It invents no sources and
   no vocabulary. knowledge-map.js consults it ONLY when a digest has
   no topics of its own, so synthesized topics always win and this map
   can shrink as digests are re-synthesized. A digest added later with
   no topics and no entry here stays unorganised — visibly, not silently
   mis-shelved (backend/tests/knowledge-map-subjects.test.js fails).
   ══════════════════════════════════════════════════════════════════════ */

const SUBJECTS = {
  TURTLE: {
    basquiat_real_story: ['art', 'storytelling'],
    kanye_7_principles: ['music', 'design', 'mindset'],
    kanye_creative_process: ['music', 'design'],
    kanye_genius_creative: ['music', 'art', 'mindset'],
    picasso_cubism: ['art', 'design'],
    picasso_untold_story: ['art', 'storytelling'],
  },
  QUILL: {
    blackthought_flex_freestyle: ['music', 'writing', 'storytelling'],
    dale_carnegie_win_friends: ['people', 'negotiation', 'psychology'],
    jordan_peterson_power_writing: ['writing', 'learning'],
    jordan_peterson_reading_writing_path: ['writing', 'learning'],
    lupe_mural_highlighted: ['music', 'writing'],
    lupe_mural_lyrics: ['music', 'writing', 'storytelling'],
    marcus_aurelius_12_books_stoicism: ['mindset', 'discipline'],
    marcus_aurelius_meditations_full: ['mindset', 'discipline', 'spirituality'],
    marcus_aurelius_speak_leader: ['leadership', 'storytelling', 'mindset'],
    pulitzer_writing_process: ['writing'],
    rhetoric_get_what_you_want: ['negotiation', 'writing', 'people'],
    stoic_lessons_calm: ['mindset', 'discipline'],
    stoic_self_discipline: ['discipline', 'mindset', 'productivity'],
    vocal_branding_voice_shapes: ['marketing', 'people'],
    what_is_rhetoric: ['writing', 'negotiation', 'learning'],
    wittgenstein_complete_philosophy: ['consciousness', 'learning'],
    wittgenstein_philosophy_language: ['writing', 'consciousness', 'learning'],
  },
  PIKADON: {
    invisible_online: ['security', 'engineering'],
    online_privacy_2026: ['security'],
    selfhost_security: ['security', 'backend', 'engineering'],
    sun_tzu_art_of_war: ['strategy', 'leadership', 'security'],
    DIGEST_pikadon_pentagi_doctrine: ['security', 'agents', 'ai'],
  },
  NEXUS: {
    ai_agents_full_course: ['agents', 'ai', 'engineering'],
    first_ai_agent_25min: ['agents', 'ai'],
    system_design_complete: ['engineering', 'backend'],
    system_design_concepts: ['engineering', 'backend'],
    system_design_tiktok: ['engineering', 'backend'],
  },
  SHADDAI: {
    dispenza_seminar: ['mindset', 'consciousness', 'discipline'],
  },
  ORACLE: {
    hicks_oprah_law_of_attraction: ['spirituality', 'consciousness', 'mindset'],
  },
};

/** Subjects for one digest, or [] when it has no entry. Never throws. */
function topicsFor(agent, name) {
  const byName = SUBJECTS[String(agent || '').toUpperCase()];
  const topics = byName && byName[name];
  return Array.isArray(topics) ? topics.slice() : [];
}

module.exports = { SUBJECTS, topicsFor };
