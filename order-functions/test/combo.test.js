'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isUnavailable } = require('../src/pricing');

test('combo.mjs greys out exactly the dishes pricing.js refuses', async () => {
  const combo = await import('../src/combo.mjs');
  const samples = [
    'no', 'NO', 'low', 'Sold out', 'sold-out', 'soldout', 'unavailable', 'Out of stock', 'false', '0', 'sold',
    'yes', 'available', 'in stock', 'true', '1', 'high', '', undefined, null,
  ];
  for (const s of samples) {
    for (const field of ['availability', 'status', 'availabilty']) { // cspell:disable-line
      const item = { name: 'x', price: 10, [field]: s };
      assert.equal(combo.isUnavailable(item), isUnavailable(item), `${field}=${JSON.stringify(s)}`);
    }
  }
});
