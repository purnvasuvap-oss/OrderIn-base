'use strict';
/**
 * The live staffSignIn 500s, reproduced on the Firestore emulator (skipped
 * without FIRESTORE_EMULATOR_HOST). The demo logins are seeded in the shape
 * found live: plain { username, password } docs under
 * accessControl/roles/mainLogin, moved to secureCredentials on first use.
 * Passwords here are made-up test values, not the demo ones.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const functions = require('firebase-functions/v1');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';

const RID = `fail_rest_${process.pid}`;
const INACTIVE = `${RID}_inactive`;
const PASSWORD = 'test-pass-7731';
let admin; let db; let warned; let errors;

const signBlobDenied = () => Object.assign(
  new Error('Permission iam.serviceAccounts.signBlob denied on resource (or it may not exist).'),
  { code: 'auth/insufficient-permission' },
);

/** staffSignIn exactly as index.js wires it, with a chosen token maker. */
function handlerWith(mintToken) {
  const { createAuthService, AuthError } = require('../src/service');
  const { guardCallable } = require('../src/callableGuard');
  const service = createAuthService({
    db,
    FieldValue: admin.firestore.FieldValue,
    mintToken,
    now: () => Date.parse('2026-12-08T12:00:00Z'),
    logger: { warn: (msg, data) => warned.push({ msg, data }) },
  });
  return guardCallable('staffSignIn', (d) => service.staffSignIn(d), {
    logger: { error: (text, data) => errors.push({ text, data }) },
    HttpsError: functions.https.HttpsError,
    AuthError,
    clientIp: () => '198.51.100.9',
  });
}

const roles = (rid) => db.collection('Restaurant').doc(rid).collection('accessControl').doc('roles');

test.before(async () => {
  if (skip) return;
  admin = require('firebase-admin');
  // Its own emulator project: node --test runs the test files at the same time, and
  // each file's after() clears the whole authAttempts collection. Sharing one
  // project let one file wipe the other's lockout counters mid-test (CI failure).
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin-signin-failures' });
  db = admin.firestore();
  await db.collection('Restaurant').doc(RID).set({ Restaurant_name: 'Fail test', status: 'Active' });
  await db.collection('Restaurant').doc(INACTIVE).set({ Restaurant_name: 'Inactive test', status: 'Inactive' });
  await roles(RID).collection('mainLogin').doc('admin').set({ username: 'admin', password: PASSWORD });
  await roles(RID).collection('mainLogin').doc('numeric').set({ username: 'numeric', password: 7731 });
  await roles(INACTIVE).collection('mainLogin').doc('admin').set({ username: 'admin', password: PASSWORD });
});

test.beforeEach(() => { warned = []; errors = []; });

test.after(async () => {
  if (skip) return;
  await Promise.all([RID, INACTIVE].map((r) => db.recursiveDelete(db.collection('Restaurant').doc(r))));
  await db.recursiveDelete(db.collection('authAttempts'));
});

test('right password, token signing refused: internal for the app, the real cause in the log', { skip }, async () => {
  const call = handlerWith(async () => { throw signBlobDenied(); });
  await assert.rejects(call({ rid: RID, username: 'admin', password: PASSWORD }, {}), (err) => {
    assert.equal(err.code, 'internal');
    assert.equal(err.message, 'Something went wrong. Please try again.');
    return true;
  });
  assert.equal(errors.length, 1);
  assert.equal(errors[0].data.errorCode, 'auth/insufficient-permission');
  assert.match(errors[0].data.errorMessage, /signBlob denied/);
  assert.equal(JSON.stringify(errors).includes(PASSWORD), false);
  // Every database step before the token worked: the password moved to a hash.
  const secure = (await db.doc(`Restaurant/${RID}/secureCredentials/login__mainLogin__admin`).get()).data();
  assert.match(secure.hash, /^scrypt\$/);
  assert.equal(warned.length, 0, 'a right password is not a failed login');
});

test('the same login works once tokens can be signed', { skip }, async () => {
  const call = handlerWith(async (uid) => `token:${uid}`);
  const r = await call({ rid: RID, username: 'admin', password: PASSWORD }, {});
  assert.equal(r.role, 'mainLogin');
  assert.equal(r.token, `token:staff_${RID}_mainLogin_admin`);
});

test('wrong password: unauthenticated and login_failed is logged (no internal error)', { skip }, async () => {
  const call = handlerWith(async () => { throw signBlobDenied(); });
  await assert.rejects(call({ rid: RID, username: 'admin', password: 'wrong-pass' }, {}), (err) => err.code === 'unauthenticated');
  assert.equal(warned[0].msg, 'login_failed');
  assert.equal(errors.length, 0);
});

test('a number stored as the password is never moved, so that login is refused cleanly (not a 500)', { skip }, async () => {
  const call = handlerWith(async (uid) => `token:${uid}`);
  await assert.rejects(call({ rid: RID, username: 'numeric', password: '7731' }, {}), (err) => err.code === 'unauthenticated');
  assert.equal(errors.length, 0);
});

test('restaurant Inactive with no timestamp: failed-precondition', { skip }, async () => {
  const call = handlerWith(async (uid) => `token:${uid}`);
  await assert.rejects(call({ rid: INACTIVE, username: 'admin', password: PASSWORD }, {}), (err) => err.code === 'failed-precondition');
  assert.equal(errors.length, 0);
});
