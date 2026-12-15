// GENERATED from shared/staff/stockQuantity.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { stockNumber, stockUnit, formatStock, roundStock } from './stockQuantity';

describe('stock quantity helpers', () => {
  it('reads numbers and old text quantities', () => {
    expect(stockNumber(12.5)).toBe(12.5);
    expect(stockNumber('12.5 Kgs')).toBe(12.5);
    expect(stockNumber('  3  Ltrs')).toBe(3);
    expect(stockNumber(undefined)).toBe(0);
    expect(stockNumber('abc')).toBe(0);
  });
  it('prefers the unit field, falls back to the text', () => {
    expect(stockUnit({ quantity: 2, unit: 'Kgs' })).toBe('Kgs');
    expect(stockUnit({ quantity: '2 Pcs' })).toBe('Pcs');
    expect(stockUnit({ quantity: 2 })).toBe('');
  });
  it('formats for display without float noise', () => {
    expect(formatStock({ quantity: 0.1 + 0.2, unit: 'Kgs' })).toBe('0.3 Kgs');
    expect(formatStock({ quantity: '5 Ltrs' })).toBe('5 Ltrs');
    expect(roundStock(1.23456)).toBe(1.235);
  });
});
