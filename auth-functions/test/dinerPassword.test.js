'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDinerPasswordService } = require('../src/dinerPassword');
const { AuthError } = require('../src/service');

const NOW = Date.parse('2026-12-07T10:00:00Z');
const nowSec = NOW / 1000;
const PHONE = '+919800000001';
const EMAIL = 'p919800000001@diners.orderin.invalid';

const fakeAuth = (users) => {
  const calls = [];
  const byUid = new Map(users.map((u) => [u.uid, u]));
  return {
    calls,
    getUser: async (uid) => byUid.get(uid),
    getUserByEmail: async (email) => {
      const u = [...byUid.values()].find((x) => x.email === email);
      if (!u) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' });
      return u;
    },
    deleteUser: async (uid) => { calls.push(['delete', uid]); byUid.delete(uid); },
    updateUser: async (uid, data) => { calls.push(['update', uid, data]); },
    setCustomUserClaims: async (uid, claims) => { calls.push(['claims', uid, claims]); },
  };
};
const STAMP = 1765101600123;
const service = (authAdmin) => createDinerPasswordService({ authAdmin, AuthError, passwordUpdatedAt: async () => STAMP, now: () => NOW });
const otpCaller = (over = {}) => ({ uid: 'd1', phone_number: PHONE, auth_time: nowSec - 60, firebase: { sign_in_provider: 'phone' }, ...over });

test('sets the password right after a fresh OTP, and marks the account (TODO D1)', async () => {
  const authAdmin = fakeAuth([{ uid: 'd1', phoneNumber: PHONE, customClaims: { other: 1 } }]);
  assert.deepEqual(await service(authAdmin).dinerSetPassword({ caller: otpCaller(), password: 'secret1' }), { ok: true });
  assert.deepEqual(authAdmin.calls, [
    ['update', 'd1', { email: EMAIL, password: 'secret1' }],
    ['claims', 'd1', { other: 1, dinerPasswordAt: nowSec, dinerPasswordStamp: STAMP }],
  ]);
});

test('refuses an old session, a password session, or no phone', async () => {
  const authAdmin = fakeAuth([{ uid: 'd1', phoneNumber: PHONE }]);
  const s = service(authAdmin);
  const refused = (caller, code) => assert.rejects(s.dinerSetPassword({ caller, password: 'secret1' }), (e) => e.code === code);
  await refused(otpCaller({ auth_time: nowSec - 11 * 60 }), 'failed-precondition');
  await refused(otpCaller({ firebase: { sign_in_provider: 'password' } }), 'failed-precondition');
  await refused(otpCaller({ phone_number: undefined }), 'unauthenticated');
  await refused(null, 'unauthenticated');
  await assert.rejects(s.dinerSetPassword({ caller: otpCaller(), password: '123' }), (e) => e.code === 'invalid-argument');
  assert.equal(authAdmin.calls.length, 0);
});

test('removes an account squatting on the diner\'s password email', async () => {
  const authAdmin = fakeAuth([{ uid: 'd1', phoneNumber: PHONE }, { uid: 'squat', email: EMAIL }]);
  await service(authAdmin).dinerSetPassword({ caller: otpCaller(), password: 'secret1' });
  assert.deepEqual(authAdmin.calls[0], ['delete', 'squat']);
  assert.equal(authAdmin.calls[1][0], 'update');
});
