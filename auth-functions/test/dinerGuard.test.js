'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDinerGuard, signInMethod, phoneLimits } = require('../src/dinerGuard');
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
    ['phone-signin|hour|+919800000001', 5],
    ['phone-signin|day|+919800000001', 10],
    ['phone-signin|ip|203.0.113.9', 20],
  ]);
});

test('over the limit: refused with a wait time, and logged', async () => {
  const logged = [];
  const guard = createDinerGuard({ limiter: fakeLimiter('phone-signin|day'), limits: phoneLimits({}), logger: { warn: (m, d) => logged.push([m, d]) } });
  await assert.rejects(guard.beforeSignIn({ phoneNumber: '+919800000001' }, phoneCtx),
    (e) => e.code === 'resource-exhausted' && e.message.includes('30 minutes'));
  assert.deepEqual(logged, [['phone_signin_limited', { phone: '+919800000001', ip: '203.0.113.9', rule: 'day' }]]);
});

test('other sign-in methods are not counted', async () => {
  const limiter = fakeLimiter();
  await createDinerGuard({ limiter }).beforeSignIn({ email: 'a@b.c' }, { eventType: 'providers/cloud.auth/eventTypes/user.beforeSignIn:password' });
  assert.equal(limiter.calls.length, 0);
  assert.equal(signInMethod({ credential: { providerId: 'phone' } }), 'phone');
  assert.equal(signInMethod({ additionalUserInfo: { providerId: 'password' } }), 'password');
});

test('limits come from env; 0 turns one off', () => {
  assert.deepEqual(phoneLimits({ PHONE_SIGNIN_PER_DAY: '0' }), { perHour: 5, perDay: 0, perIpHour: 20 });
});
