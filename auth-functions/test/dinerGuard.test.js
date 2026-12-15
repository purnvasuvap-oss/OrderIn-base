'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDinerGuard, signInMethod, phoneLimits, dinerEmailMatchesPhone, logHash, TOO_MANY } = require('../src/dinerGuard');
const { RateLimitError } = require('../src/rateLimit');

const fakeLimiter = (failKey = null) => {
  const calls = [];
  return {
    calls,
    take: async (rules) => {
      calls.push(rules);
      const hit = rules.find((r) => failKey && r.key.startsWith(failKey));
      if (hit) throw new RateLimitError(hit.key, 30 * 60 * 1000);
    },
  };
};
const phoneCtx = { ipAddress: '203.0.113.9', eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:phone' };

test('phone sign-ins are counted per number (hour, day) and per IP (TODO C5)', async () => {
  const limiter = fakeLimiter();
  await createDinerGuard({ limiter, limits: phoneLimits({}) }).beforeSignIn({ phoneNumber: '+919800000001' }, phoneCtx);
  assert.deepEqual(limiter.calls[0].map((r) => [r.key, r.limit]), [
    ['phone-signin|hour|+919800000001', 15],
    ['phone-signin|day|+919800000001', 30],
    ['phone-signin|ip|203.0.113.9', 200],
  ]);
});

test('over the limit: refused with a wait time, and logged', async () => {
  const logged = [];
  const guard = createDinerGuard({ limiter: fakeLimiter('phone-signin|day'), limits: phoneLimits({}), logger: { warn: (m, d) => logged.push([m, d]) } });
  await assert.rejects(guard.beforeSignIn({ phoneNumber: '+919800000001' }, phoneCtx),
    // permission-denied, not resource-exhausted: a 429 reaches the browser as 503 "Error code: 47".
    (e) => e.code === 'permission-denied' && e.message.startsWith(TOO_MANY) && e.message.includes('30 minutes'));
  assert.deepEqual(logged, [['phone_signin_limited', { phone: logHash('+919800000001'), ip: logHash('203.0.113.9'), rule: 'day' }]]);
  assert.ok(!JSON.stringify(logged).includes('9800000001'), 'no phone number in logs');
});

test('other sign-in methods are not counted', async () => {
  const limiter = fakeLimiter();
  await createDinerGuard({ limiter }).beforeSignIn({ email: 'a@b.c' }, { eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:password' });
  assert.equal(limiter.calls.length, 0);
  assert.equal(signInMethod({ credential: { providerId: 'phone' } }), 'phone');
  assert.equal(signInMethod({ additionalUserInfo: { providerId: 'password' } }), 'password');
});

test('limits come from env; 0 turns one off', () => {
  assert.deepEqual(phoneLimits({ PHONE_SIGNIN_PER_DAY: '0' }), { perHour: 15, perDay: 0, perIpHour: 200 });
});

test('fake diner email accounts are refused; linked ones sign in (TODO C6)', async () => {
  const logged = [];
  const guard = createDinerGuard({ limiter: fakeLimiter(), passwordUpdatedAt: async () => 77, logger: { warn: (m, d) => logged.push([m, d]) } });
  const pw = { eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:password' };
  const email = 'p919800000001@diners.orderin.invalid';
  await assert.rejects(guard.beforeCreate({ email }), (e) => e.code === 'permission-denied');
  await assert.rejects(guard.beforeSignIn({ uid: 'u1', email }, pw), (e) => e.code === 'permission-denied');
  await assert.rejects(guard.beforeSignIn({ uid: 'u2', email, phoneNumber: '+919800000002' }, pw), (e) => e.code === 'permission-denied');
  await guard.beforeSignIn({ uid: 'u3', email, phoneNumber: '+919800000001', customClaims: { dinerPasswordAt: 1, dinerPasswordStamp: 77 } }, pw);
  // D1: a password linked from the browser (no dinerPasswordAt claim) is refused.
  await assert.rejects(guard.beforeSignIn({ uid: 'u4', email, phoneNumber: '+919800000001' }, pw), (e) => e.code === 'permission-denied');
  await guard.beforeCreate({ phoneNumber: '+919800000001' }); // ordinary OTP sign-up
  await guard.beforeCreate({ email: 'owner@example.com' }); // other emails are not this check's business
  assert.equal(logged.length, 4);
  assert.ok(!JSON.stringify(logged).includes('919800000001'));
  assert.equal(dinerEmailMatchesPhone('P919800000001@Diners.OrderIn.invalid', '+91 98000 00001'), true);
});

test('a diner password changed outside dinerSetPassword is refused (TODO D1)', async () => {
  const logged = [];
  let current = 77;
  const guard = createDinerGuard({ limiter: fakeLimiter(), passwordUpdatedAt: async () => current, logger: { warn: (m, d) => logged.push([m, d]) } });
  const pw = { eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:password' };
  const user = { uid: 'u5', email: 'p919800000001@diners.orderin.invalid', phoneNumber: '+919800000001', customClaims: { dinerPasswordAt: 1, dinerPasswordStamp: 77 } };
  await guard.beforeSignIn(user, pw);
  current = 99; // unlinked and linked again from the browser
  await assert.rejects(guard.beforeSignIn(user, pw), (e) => e.code === 'permission-denied' && /OTP/.test(e.message));
  await assert.rejects(guard.beforeSignIn({ ...user, customClaims: { dinerPasswordAt: 1 } }, pw), (e) => e.code === 'permission-denied');
  // OTP sign-ins are not affected.
  await guard.beforeSignIn(user, { eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:phone', ipAddress: '1.2.3.4' });
  assert.deepEqual(logged.map((l) => l[0]), ['diner_password_changed_outside', 'diner_password_changed_outside']);
});
