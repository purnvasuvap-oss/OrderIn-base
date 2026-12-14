// GENERATED from shared/customer/dinerFeatures.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import DietMark, { dietOf } from '../components/DietMark';
import { splitAmounts } from '../components/SplitBill';
import { requestDocId } from './serviceRequests';
import { helpButtonBottom, helpButtonClearBottom, isCompactHelp, AVOID_SELECTOR, CLEAR_SELECTOR } from '../components/ServiceRequestButton';

describe('dietOf / DietMark', () => {
  it('reads common type and tag spellings', () => {
    expect(dietOf('Veg')).toBe('veg');
    expect(dietOf('Non-Veg')).toBe('nonveg');
    expect(dietOf('non vegetarian')).toBe('nonveg');
    expect(dietOf(['spicy', 'veg'])).toBe('veg');
    expect(dietOf('Egg curry')).toBe('nonveg');
    expect(dietOf('eggless cake veg')).toBe('veg');
    expect(dietOf('')).toBeNull();
  });
  it('renders an accessible mark, or nothing', () => {
    const { container, rerender } = render(<DietMark type="Veg" />);
    expect(screen.getByRole('img', { name: 'Vegetarian' })).toBeInTheDocument();
    rerender(<DietMark type="" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});

describe('splitAmounts', () => {
  it('splits exactly, to the paisa', () => {
    const s = splitAmounts(100, 3);
    expect(s).toEqual([33.34, 33.33, 33.33]);
    expect(s.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 2);
  });
  it('uses whole rupees for cash', () => {
    expect(splitAmounts(101, 2, { wholeRupees: true })).toEqual([51, 50]);
  });
});

describe('requestDocId', () => {
  it('is one id per table and request type', () => {
    expect(requestDocId('7', 'bill')).toBe('7_bill');
    expect(requestDocId('7/../x', 'waiter')).toBe('7x_waiter');
  });
});

describe('"Need help" button placement', () => {
  const screen390 = { viewportWidth: 390, viewportHeight: 800, buttonWidth: 130, buttonHeight: 48 };
  // A fixed element `bottom` px from the screen bottom, `height` tall, spanning left..right.
  const rect = ({ bottom, height, left, right }) => ({ left, right, width: right - left, height, top: 800 - bottom - height, bottom: 800 - bottom });

  it('stays in its usual spot when nothing is there', () => {
    expect(helpButtonBottom([], screen390)).toBe(88);
  });
  it('moves above the menu filter button instead of covering it', () => {
    const filter = rect({ bottom: 96, height: 44, left: 300, right: 370 });
    const bottom = helpButtonBottom([filter], screen390);
    expect(bottom).toBe(96 + 44 + 12);
    // The two no longer overlap.
    expect(800 - bottom).toBeLessThanOrEqual(filter.top);
  });
  it('moves above a full-width cart bar and the round Stadium filter', () => {
    expect(helpButtonBottom([rect({ bottom: 88, height: 60, left: 16, right: 374 })], screen390)).toBe(88 + 60 + 12);
    expect(helpButtonBottom([rect({ bottom: 96, height: 54, left: 320, right: 374 })], screen390)).toBe(96 + 54 + 12);
  });
  it('clears controls stacked on top of each other', () => {
    const bar = rect({ bottom: 78, height: 60, left: 12, right: 378 });
    const fab = rect({ bottom: 145, height: 44, left: 300, right: 370 });
    expect(helpButtonBottom([bar, fab], screen390)).toBe(145 + 44 + 12);
  });
  it('ignores controls on the other side, far away or hidden', () => {
    const leftSide = rect({ bottom: 90, height: 44, left: 16, right: 120 });
    const high = rect({ bottom: 400, height: 44, left: 300, right: 370 });
    const hidden = { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    expect(helpButtonBottom([leftSide, high, hidden], screen390)).toBe(88);
  });
  it('moves above the cart total and Place Order button as they scroll under it', () => {
    for (const cls of ['.summary-row', '.cart-total-row', '.checkout-btn', '.billing-total', '.place-order-btn']) {
      expect(AVOID_SELECTOR).toContain(cls);
    }
    const placeOrder = rect({ bottom: 70, height: 52, left: 16, right: 374 });
    expect(helpButtonBottom([placeOrder], screen390)).toBe(70 + 52 + 12);
  });
  it('never climbs past the middle of the screen', () => {
    const tall = rect({ bottom: 60, height: 500, left: 16, right: 374 });
    expect(helpButtonBottom([tall], screen390)).toBe(88);
  });
  it('shrinks to a round icon on every page on phones (480px and below)', () => {
    expect(isCompactHelp('/cart', 360)).toBe(true);
    expect(isCompactHelp('/payments', 390)).toBe(true);
    expect(isCompactHelp('/menu', 430)).toBe(true);
    expect(isCompactHelp('/menu', 768)).toBe(false);
    expect(isCompactHelp('/cart', 1280)).toBe(false);
  });
});

describe('"Need help" button keeps prices, names and buttons clear', () => {
  const rect = ({ bottom, height, left, right }) => ({ top: 844 - bottom - height, bottom: 844 - bottom, left, right, width: right - left, height });
  const phone = { viewportWidth: 390, viewportHeight: 844, buttonWidth: 44, buttonHeight: 44 };

  it('stays put when nothing important is under it', () => {
    expect(helpButtonClearBottom([], [], phone)).toBe(88);
  });
  it('moves up off a dish price (Maroon menu, Coke)', () => {
    const price = rect({ bottom: 92, height: 22, left: 300, right: 370 });
    const bottom = helpButtonClearBottom([], [price], phone);
    expect(bottom).toBeGreaterThan(88);
    const top = 844 - bottom - 44;
    expect(top > price.bottom || 844 - bottom < price.top).toBe(true);
  });
  it('never sits on a bar it already avoided while looking for a clear spot', () => {
    const bar = rect({ bottom: 88, height: 60, left: 16, right: 374 });
    const add = rect({ bottom: 160, height: 36, left: 320, right: 360 });
    const bottom = helpButtonClearBottom([bar], [add], phone);
    expect(bottom).toBeGreaterThanOrEqual(88 + 60 + 12);
    expect(844 - bottom < add.top || 844 - bottom - 44 > add.bottom).toBe(true);
  });
  it('ignores whole cards and sections, which are not prices or buttons', () => {
    const card = rect({ bottom: 60, height: 300, left: 200, right: 370 });
    expect(helpButtonClearBottom([], [card], phone)).toBe(88);
  });
  it('picks the spot that covers least when nothing is clear, and stays in the lower half', () => {
    const rows = Array.from({ length: 40 }, (_, i) => rect({ bottom: 80 + i * 12, height: 10, left: 300, right: 380 }));
    const bottom = helpButtonClearBottom([], rows, phone);
    expect(bottom).toBeGreaterThanOrEqual(88);
    expect(bottom).toBeLessThanOrEqual(844 / 2);
  });
  it('looks at prices, names and tappable things', () => {
    document.body.innerHTML = '<span class="price-current">₹129</span><h3 class="food-card-title">Coke</h3><button class="tile-add">+</button><div class="food-card"></div>';
    expect([...document.querySelectorAll(CLEAR_SELECTOR)].map((e) => e.className)).toEqual(['price-current', 'food-card-title', 'tile-add']);
    document.body.innerHTML = '';
  });
});
