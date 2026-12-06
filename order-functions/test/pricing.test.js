'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { currentPrice, resolveOptions, isUnavailable } = require('../src/pricing');
const { dateKeyIST, cleanRequest } = require('../src/placeOrder');

const NOW = Date.parse('2026-12-06T12:00:00Z');

test('dish price: plain, running offer, ended offer, hand-changed price', () => {
  assert.equal(currentPrice({ price: '₹120' }, NOW), 120);
  const offer = { active: true, originalPrice: 120, offerPrice: 90, endsAt: NOW + 3600e3 };
  assert.equal(currentPrice({ price: '90', offer }, NOW), 90);
  assert.equal(currentPrice({ price: '90', offer: { ...offer, endsAt: NOW - 1 } }, NOW), 120);
  assert.equal(currentPrice({ price: '100', offer: { ...offer, endsAt: NOW - 1 } }, NOW), 100);
  // Restaurant turned real offers off: the running offer is ignored, normal price charged.
  assert.equal(currentPrice({ price: '90', offer }, NOW, { realOffersEnabled: false }), 120);
  assert.equal(currentPrice({ price: '90', offer }, NOW, { realOffersEnabled: true }), 90);
});

test('options come from the dish, never from the browser', () => {
  const item = { customizations: [{ id: 'size', label: 'Size', options: [{ name: 'Large', price: 30 }, 'Regular'] }] };
  assert.deepEqual(resolveOptions(item, [{ group: 'Size', label: 'Large', price: 0 }]), [{ group: 'Size', label: 'Large', price: 30 }]);
  assert.deepEqual(resolveOptions(item, [{ group: 'size', label: 'Regular' }]), [{ group: 'Size', label: 'Regular', price: 0 }]);
  assert.equal(resolveOptions(item, [{ group: 'Size', label: 'Huge', price: -50 }]), null);
  // Default groups the apps add (no prices) are free.
  assert.deepEqual(resolveOptions(item, [{ group: 'Spice Level', label: 'Hot', price: -99 }]), [{ group: 'Spice Level', label: 'Hot', price: 0 }]);
});

test('availability matches the menu', () => {
  assert.equal(isUnavailable({}), false);
  assert.equal(isUnavailable({ availability: 'Sold out' }), true);
  assert.equal(isUnavailable({ status: 'available' }), false);
});

test('order date is India time', () => {
  assert.deepEqual(dateKeyIST(Date.parse('2026-12-06T20:00:00Z')), { key: '071226', iso: '2026-12-06' });
});

test('request checks', () => {
  const ok = { rid: 'r1', paymentMethod: 'Cash', tableNo: '4', items: [{ id: 'dosa', quantity: 2 }] };
  assert.equal(cleanRequest(ok, ['Online', 'Cash', 'Card']).lines[0].quantity, 2);
  for (const bad of [
    { ...ok, paymentMethod: 'Free' },
    { ...ok, items: [] },
    { ...ok, items: [{ id: 'dosa', quantity: 0 }] },
    { ...ok, items: [{ id: 'dosa', quantity: 1.5 }] },
    { ...ok, items: [{ id: 'a/b', quantity: 1 }] },
    { ...ok, tableNo: '<script>' },
    { ...ok, rid: '../x' },
  ]) assert.throws(() => cleanRequest(bad, ['Online', 'Cash', 'Card']), { code: 'invalid-argument' });
});
