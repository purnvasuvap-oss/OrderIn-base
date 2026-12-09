// GENERATED from shared/customer/cartRefresh.test.js by scripts/sync-shared.js. Do not edit this copy.

import { refreshCartWithMenu, isUsableKey } from './cartRefresh';

const price = (v) => parseFloat(String(v ?? '').replace(/[^0-9.]/g, '')) || 0;
const keyOf = (l) => `${l.name}|${(l.selectedOptions || []).map((o) => o.label).sort().join(',')}`;
const priceOf = (l) => price(l.price) + (l.selectedOptions || []).reduce((s, o) => s + price(o.price), 0);
const opts = { placeholder: 'ph.png', keyOf, priceOf };

const menu = [
  { id: 'd1', name: 'Paneer Tikka', price: '₹220', image: 'paneer.jpg', availability: 'yes' },
  { id: 'd2', name: 'Coke Float', price: '₹90', image: 'float.jpg' },
];

describe('refreshCartWithMenu', () => {
  it('keeps the cart key, options and quantity, and refreshes picture, price and availability', () => {
    const line = { name: 'Paneer Tikka', price: '₹200', quantity: 2, instructions: 'less oil', cartKey: 'Paneer Tikka|Large', selectedOptions: [{ label: 'Large', price: 40 }], effectivePrice: 240 };
    const [out] = refreshCartWithMenu([line], menu, opts);
    expect(out).toMatchObject({ cartKey: 'Paneer Tikka|Large', selectedOptions: [{ label: 'Large', price: 40 }], quantity: 2, instructions: 'less oil', image: 'paneer.jpg', price: '₹220', availability: 'yes', effectivePrice: 260 });
    expect(out.id).toBeUndefined();
  });

  it('never turns a line into a different dish with a similar name', () => {
    const [out] = refreshCartWithMenu([{ name: 'Coke', price: '₹40', quantity: 1, cartKey: 'Coke|', image: 'coke.jpg' }], menu, opts);
    expect(out).toMatchObject({ name: 'Coke', price: '₹40', image: 'coke.jpg', cartKey: 'Coke|' });
  });

  it('gives a key back to lines that lost it, and merges lines that share one', () => {
    const out = refreshCartWithMenu([
      { name: 'Paneer Tikka', price: '₹220', quantity: 1 },
      { name: 'Paneer Tikka', price: '₹220', quantity: 2, cartKey: 'Paneer Tikka|' },
    ], menu, opts);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ cartKey: 'Paneer Tikka|', quantity: 3, selectedOptions: [] });
  });

  it('leaves combos alone', () => {
    const combo = { kind: 'combo', name: 'Paneer Tikka', cartKey: 'combo:c1:x', price: 500, quantity: 1 };
    expect(refreshCartWithMenu([combo], menu, opts)[0]).toBe(combo);
  });

  it('works for name-keyed carts (no keyOf): keeps the line, adds no key', () => {
    const [out] = refreshCartWithMenu([{ name: 'paneer tikka', price: '₹200', quantity: 0 }], menu, { placeholder: 'ph.png' });
    expect(out).toMatchObject({ name: 'paneer tikka', price: '₹220', quantity: 1, image: 'paneer.jpg' });
    expect(out.cartKey).toBeUndefined();
  });

  it('uses the placeholder when nothing has a picture, and still repairs keys with no menu', () => {
    const [out] = refreshCartWithMenu([{ name: 'Lassi', price: '₹60', quantity: 1 }], null, opts);
    expect(out).toMatchObject({ image: 'ph.png', cartKey: 'Lassi|', effectivePrice: 60 });
  });
});

describe('isUsableKey', () => {
  it('rejects empty keys', () => {
    expect([undefined, null, ''].map(isUsableKey)).toEqual([false, false, false]);
    expect(isUsableKey('Coke|')).toBe(true);
  });
});
