'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createPasscodeSeal } = require('../src/passcodeSeal');

const key = () => crypto.randomBytes(32).toString('base64');

test('no key: sealing is off', () => {
  assert.equal(createPasscodeSeal(undefined), null);
  assert.equal(createPasscodeSeal(''), null);
});

test('a key of the wrong size is refused', () => {
  assert.throws(() => createPasscodeSeal(crypto.randomBytes(16).toString('base64')), /32 bytes/);
});

test('seal then open gives the passcode back, and never stores it as is', () => {
  const s = createPasscodeSeal(key());
  const sealed = s.seal('4321');
  assert.ok(!sealed.includes('4321'));
  assert.equal(s.open(sealed), '4321');
  assert.notEqual(s.seal('4321'), sealed, 'a fresh IV every time');
});

test('a changed, foreign or broken value opens to null', () => {
  const s = createPasscodeSeal(key());
  const other = createPasscodeSeal(key());
  const sealed = s.seal('9876');
  assert.equal(other.open(sealed), null);
  const parts = sealed.split(':');
  parts[3] = Buffer.from('xxxx').toString('base64');
  assert.equal(s.open(parts.join(':')), null);
  assert.equal(s.open('nonsense'), null);
  assert.equal(s.open(null), null);
});
