'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { hashSecret, verifySecret, plainEquals, isHash } = require('../src/passwords');
const { restaurantLoginAllowed, loginNamesFor, staffUid } = require('../src/service');

test('hash and verify', async () => {
  const h = await hashSecret('1234');
  assert.ok(isHash(h));
  assert.ok(!h.includes('1234'));
  assert.equal(await verifySecret('1234', h), true);
  assert.equal(await verifySecret('12345', h), false);
  assert.notEqual(await hashSecret('1234'), h, 'salted');
});

test('verify rejects junk', async () => {
  assert.equal(await verifySecret('x', 'x'), false);
  assert.equal(await verifySecret('x', null), false);
  assert.equal(await verifySecret(undefined, 'scrypt$1$1$1$a$b'), false);
});

test('plainEquals', () => {
  assert.equal(plainEquals('abc', 'abc'), true);
  assert.equal(plainEquals('abc', 'abd'), false);
  assert.equal(plainEquals('abc', undefined), false);
});

test('restaurant status gate matches the old browser rule', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.parse('2026-12-06T12:00:00Z');
  assert.equal(restaurantLoginAllowed({}, now), true);
  assert.equal(restaurantLoginAllowed({ status: 'Active' }, now), true);
  assert.equal(restaurantLoginAllowed({ status: 'Off' }, now), false);
  assert.equal(restaurantLoginAllowed({ status: 'Inactive' }, now), false);
  assert.equal(restaurantLoginAllowed({ status: 'Inactive', inactiveTimestamp: now - 2 * day }, now), true);
  assert.equal(restaurantLoginAllowed({ status: 'Inactive', inactiveTimestamp: now - 5 * day }, now), false);
});

test('login names and uids', () => {
  assert.deepEqual(loginNamesFor('Ravi%20K', 'Ravi K'), ['ravi k', 'ravi%20k']);
  assert.equal(staffUid('r1', 'mainLogin', 'admin'), 'staff_r1_mainLogin_admin');
  assert.ok(staffUid('r', 'mainLogin', 'x'.repeat(200)).length <= 128);
});
