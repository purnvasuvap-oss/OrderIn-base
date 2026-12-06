'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { clientIp } = require('../src/clientIp');

test('uses the address Google appended, not one the caller wrote (TODO C2)', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' } }), '203.0.113.9');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '203.0.113.9' } }), '203.0.113.9');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '10.0.0.1' } }), '10.0.0.1');
  assert.equal(clientIp(undefined), 'unknown');
});
