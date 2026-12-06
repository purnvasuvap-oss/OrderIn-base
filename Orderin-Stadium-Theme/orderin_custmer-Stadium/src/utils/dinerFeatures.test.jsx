// GENERATED from shared/customer/dinerFeatures.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import DietMark, { dietOf } from '../components/DietMark';
import { splitAmounts } from '../components/SplitBill';
import { requestDocId } from './serviceRequests';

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
