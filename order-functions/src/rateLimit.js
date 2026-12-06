// GENERATED from shared/build/rateLimit.js by scripts/sync-shared.js. Do not edit this copy.

'use strict';

/**
 * Source: shared/build/rateLimit.js (synced into auth-functions/src and
 * order-functions/src). Fixed-window counters for abuse limits (TODO C5):
 * phone sign-ins per number and per IP, orders per phone and per table.
 *
 * Stored in rateLimits/{sha256(key|window)} (server-only, rules deny all;
 * a TTL rule on expiresAt deletes old windows). A limit of 0 turns that
 * check off, so a buyer can switch any of them off in the functions' .env.
 */
const crypto = require('crypto');

class RateLimitError extends Error {
  constructor(key, retryAfterMs) {
    super('Too many requests. Please wait and try again.');
    this.name = 'RateLimitError';
    this.key = key;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Reads a whole-number limit from env; missing or invalid means the default; 0 = off. */
const limitFromEnv = (env, name, fallback) => {
  const raw = String(env?.[name] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

function createRateLimiter({ db, now = () => Date.now() }) {
  const ref = (key, windowIndex) => db.collection('rateLimits')
    .doc(crypto.createHash('sha256').update(`${key}|${windowIndex}`).digest('hex'));

  /**
   * Counts one use of every rule, all in one transaction; throws
   * RateLimitError (and counts nothing) if any rule is already at its limit.
   * rules: [{ key, limit, windowMs }]
   */
  async function take(rules) {
    const active = rules.filter((r) => r && r.key && r.limit > 0 && r.windowMs > 0);
    if (!active.length) return;
    const t = now();
    await db.runTransaction(async (tx) => {
      const slots = active.map((r) => {
        const windowIndex = Math.floor(t / r.windowMs);
        return { ...r, doc: ref(r.key, windowIndex), windowEnd: (windowIndex + 1) * r.windowMs };
      });
      const snaps = await Promise.all(slots.map((s) => tx.get(s.doc)));
      slots.forEach((s, i) => {
        if (Number(snaps[i].data()?.count || 0) >= s.limit) throw new RateLimitError(s.key, s.windowEnd - t);
      });
      slots.forEach((s, i) => {
        tx.set(s.doc, {
          count: Number(snaps[i].data()?.count || 0) + 1,
          expiresAt: new Date(s.windowEnd + 60 * 60 * 1000),
        });
      });
    });
  }

  return { take };
}

/** "5 minutes" / "2 hours" for messages. */
function waitText(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

module.exports = { createRateLimiter, RateLimitError, limitFromEnv, waitText };
