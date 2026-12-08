'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const functions = require('firebase-functions/v1');
const realLogger = require('firebase-functions/logger');
const { guardCallable, guardBlocking, INTERNAL_TEXT, BLOCKING_TEXT } = require('../src/callableGuard');
const { AuthError } = require('../src/service');
const { BlockedError } = require('../src/dinerGuard');

const SECRET = 'not-a-real-password-9f3k';
const fakeLogger = () => {
  const entries = [];
  return { entries, error: (text, data) => entries.push({ text, data }) };
};
const deps = (logger) => ({ logger, HttpsError: functions.https.HttpsError, AuthError, clientIp: () => '203.0.113.7' });
const signBlobDenied = () => Object.assign(new Error('boom'), { code: 'auth/insufficient-permission' });

test('an unexpected error reaches the app as the generic internal text', async () => {
  const logger = fakeLogger();
  const handler = guardCallable('staffSignIn', async () => { throw signBlobDenied(); }, deps(logger));
  await assert.rejects(handler({ username: 'admin', password: SECRET }, {}), (err) => {
    assert.equal(err.code, 'internal');
    assert.equal(err.message, INTERNAL_TEXT);
    return true;
  });
});

test('the log names the function and keeps the real code and message, never the password', async () => {
  const logger = fakeLogger();
  const handler = guardCallable('staffSignIn', async () => { throw signBlobDenied(); }, deps(logger));
  await assert.rejects(handler({ username: 'admin', password: SECRET }, {}));
  assert.equal(logger.entries.length, 1);
  const { text, data } = logger.entries[0];
  assert.equal(text, 'auth function failed: staffSignIn');
  assert.equal(data.fn, 'staffSignIn');
  assert.equal(data.errorMessage, 'boom');
  assert.equal(data.errorCode, 'auth/insufficient-permission');
  assert.equal(data.errorName, 'Error');
  assert.match(data.errorStack, /boom/);
  assert.equal(JSON.stringify(logger.entries).includes(SECRET), false);
});

test('a known refusal (AuthError) goes to the app unchanged and is not logged as a failure', async () => {
  const logger = fakeLogger();
  const handler = guardCallable('staffSignIn', async () => { throw new AuthError('unauthenticated', 'Wrong username or password.'); }, deps(logger));
  await assert.rejects(handler({ password: SECRET }, {}), (err) => err.code === 'unauthenticated' && err.message === 'Wrong username or password.');
  assert.equal(logger.entries.length, 0);
});

test('the service gets the caller and the IP from the request, not from the data', async () => {
  const seen = [];
  const handler = guardCallable('x', async (d) => { seen.push(d); return { ok: true }; }, deps(fakeLogger()));
  assert.deepEqual(await handler({ a: 1 }, { auth: { token: { uid: 'u1' } } }), { ok: true });
  assert.deepEqual(seen[0], { a: 1, caller: { uid: 'u1' }, ip: '203.0.113.7' });
});

test('with the real firebase-functions logger, errorMessage and errorCode reach the log entry', async () => {
  // The old code logged { message }, which the logger overwrote. Check the
  // entry it really writes.
  // The logger writes through the console it saved when it loaded.
  const path = require('node:path');
  const common = require(path.join(path.dirname(require.resolve('firebase-functions/logger')), 'common.js'));
  const written = [];
  const original = common.UNPATCHED_CONSOLE.error;
  common.UNPATCHED_CONSOLE.error = (line) => written.push(String(line));
  try {
    const handler = guardCallable('staffSignIn', async () => { throw signBlobDenied(); }, { ...deps(realLogger) });
    await assert.rejects(handler({ password: SECRET }, {}));
  } finally {
    common.UNPATCHED_CONSOLE.error = original;
  }
  const entry = JSON.parse(written.find((l) => l.includes('auth function failed')));
  assert.equal(entry.severity, 'ERROR');
  assert.equal(entry.errorMessage, 'boom');
  assert.equal(entry.errorCode, 'auth/insufficient-permission');
  assert.equal(entry.fn, 'staffSignIn');
  assert.equal(written.join('\n').includes(SECRET), false);
});

test('a blocking function logs the same way and refuses with its own text', async () => {
  const logger = fakeLogger();
  const handler = guardBlocking('beforeSignIn', async () => { throw signBlobDenied(); }, { logger, HttpsError: functions.auth.HttpsError, BlockedError });
  await assert.rejects(handler({ uid: 'u' }, {}), (err) => err.code === 'internal' && err.message === BLOCKING_TEXT);
  assert.equal(logger.entries[0].text, 'auth blocking check failed: beforeSignIn');
  assert.equal(logger.entries[0].data.errorCode, 'auth/insufficient-permission');
});

test('a BlockedError is passed through unchanged', async () => {
  const logger = fakeLogger();
  const handler = guardBlocking('beforeCreate', async () => { throw new BlockedError('resource-exhausted', 'Too many tries.'); }, { logger, HttpsError: functions.auth.HttpsError, BlockedError });
  await assert.rejects(handler({}, {}), (err) => err.code === 'resource-exhausted');
  assert.equal(logger.entries.length, 0);
});
