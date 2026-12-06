// GENERATED from shared/build/rateLimit.emulator.test.js by scripts/sync-shared.js. Do not edit this copy.

'use strict';
// Source: shared/build/rateLimit.emulator.test.js (synced next to rateLimit.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRateLimiter, RateLimitError, limitFromEnv, waitText } = require('../src/rateLimit');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';

test('limitFromEnv and waitText', () => {
  assert.equal(limitFromEnv({}, 'X', 5), 5);
  assert.equal(limitFromEnv({ X: '0' }, 'X', 5), 0);
  assert.equal(limitFromEnv({ X: 'lots' }, 'X', 5), 5);
  assert.equal(waitText(61 * 60 * 1000), '2 hours');
  assert.equal(waitText(1000), '1 minute');
});

test('fixed-window limits, all-or-nothing, 0 = off (TODO C5)', { skip }, async () => {
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  const db = admin.firestore();
  let clock = Date.parse('2026-12-07T10:00:00Z');
  const { take } = createRateLimiter({ db, now: () => clock });
  const key = `t|${process.pid}`;
  const rules = [{ key: `${key}|a`, limit: 2, windowMs: 60000 }, { key: `${key}|b`, limit: 3, windowMs: 3600000 }];
  await take(rules);
  await take(rules);
  await assert.rejects(take(rules), (e) => e instanceof RateLimitError && e.key === `${key}|a`);
  clock += 60000; // a fresh minute; b has 2 of 3 used
  await take(rules);
  await assert.rejects(take(rules), (e) => e instanceof RateLimitError && e.key === `${key}|b`);
  await take([{ key: `${key}|off`, limit: 0, windowMs: 60000 }]);
  await db.recursiveDelete(db.collection('rateLimits'));
});
