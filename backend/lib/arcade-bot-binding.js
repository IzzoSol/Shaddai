'use strict';
/**
 * Arcade bot + challenge ownership binding (G1(iii), 2026-11-26).
 *
 * The repo arcade router let anyone import a persistent bot with no
 * owner, challenge from any bot to any bot, and accept/decline any
 * challenge (accept runs a bout and writes battle/score records).
 * Imported bots are user-owned persona rebuilds, so imports now bind
 * to the VERIFIED session and stamp ownerId server-side. Challenges
 * bind the same way: a caller challenges with their own imported bot
 * (council bots are public house bots, usable only against the
 * caller's own bot or another council bot), and only the challenged
 * bot's owner can respond — for a council target, only the recorded
 * challenger can run/decline it. ownerId/challengerId never leave the
 * server; public views expose only a `mine` / `canAct` boolean.
 * Legacy ownerless bots/challenges fail closed. Pure, dependency-free.
 */
const { verifiedUserId } = require('./arcade-score-binding');

function isCouncilBot(bot) {
  return !!bot && String(bot.source || '').toLowerCase() === 'council';
}

function botOwnerId(bot) {
  if (!bot || isCouncilBot(bot)) return '';
  return String(bot.ownerId || '').trim();
}

function namedOwner(body) {
  if (!body || typeof body !== 'object') return '';
  for (const key of ['ownerId', 'userId', 'owner', 'uid']) {
    if (body[key] != null && String(body[key]).trim()) return String(body[key]).trim();
  }
  return '';
}

function bindBotImport(req, body) {
  const ownerId = verifiedUserId(req);
  if (!ownerId) return { ok: false, status: 401, error: 'sign in required to import a bot' };
  const named = namedOwner(body);
  if (named && named !== ownerId) return { ok: false, status: 403, error: 'cannot import a bot for another user' };
  return { ok: true, ownerId };
}

function publicArcadeBot(bot, req) {
  const b = bot || {};
  const ownerId = botOwnerId(b);
  return {
    id: b.id,
    name: b.name,
    source: b.source,
    persona: b.persona || '',
    createdAt: b.createdAt || null,
    label: b.label || null,
    mine: !!ownerId && ownerId === verifiedUserId(req),
  };
}

function bindChallengeCreate(req, fromBot, toBot) {
  const challengerId = verifiedUserId(req);
  if (!challengerId) return { ok: false, status: 401, error: 'sign in required to send a challenge' };
  if (!fromBot || !toBot) return { ok: false, status: 400, error: 'invalid bot' };
  if (!isCouncilBot(toBot) && !botOwnerId(toBot)) {
    return { ok: false, status: 403, error: 'target bot has no verified owner' };
  }
  if (!isCouncilBot(fromBot)) {
    if (botOwnerId(fromBot) !== challengerId) {
      return { ok: false, status: 403, error: 'you can only challenge with your own bot' };
    }
  } else if (!isCouncilBot(toBot) && botOwnerId(toBot) !== challengerId) {
    return { ok: false, status: 403, error: 'council challenges can only target your own bot' };
  }
  return { ok: true, challengerId };
}

function bindChallengeAction(req, challenge, toBot) {
  const uid = verifiedUserId(req);
  if (!uid) return { ok: false, status: 401, error: 'sign in required to respond to a challenge' };
  if (!challenge || !toBot) return { ok: false, status: 403, error: 'challenge cannot be acted on' };
  if (isCouncilBot(toBot)) {
    if (challenge.challengerId && String(challenge.challengerId) === uid) return { ok: true, uid };
    return { ok: false, status: 403, error: 'only the challenger can run a council challenge' };
  }
  if (botOwnerId(toBot) && botOwnerId(toBot) === uid) return { ok: true, uid };
  return { ok: false, status: 403, error: 'only the challenged bot owner can respond' };
}

function publicChallenge(challenge, req, toBot) {
  const c = challenge || {};
  return {
    id: c.id,
    from: c.from,
    to: c.to,
    game: c.game,
    status: c.status,
    result: c.result || null,
    createdAt: c.createdAt || null,
    updatedAt: c.updatedAt || null,
    canAct: c.status === 'pending' && bindChallengeAction(req, c, toBot).ok,
  };
}

module.exports = {
  bindBotImport,
  publicArcadeBot,
  bindChallengeCreate,
  bindChallengeAction,
  publicChallenge,
  isCouncilBot,
  botOwnerId,
};
