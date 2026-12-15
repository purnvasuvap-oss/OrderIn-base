import { describe, it, expect } from 'vitest';
import { rupees } from '../rupees';

describe('rupees', () => {
  it('shows stored amounts with 2 decimals, without float noise', () => {
    expect(rupees(6.350000000000001)).toBe('6.35');
    expect(rupees(0.7627118644067794)).toBe('0.76');
    expect(rupees(1.3500000000000014)).toBe('1.35');
    expect(rupees(2885.04)).toBe('2885.04');
    expect(rupees(100)).toBe('100.00');
    expect(rupees('7.5')).toBe('7.50');
  });

  it('leaves missing or non-number values as they are', () => {
    expect(rupees(undefined)).toBe('');
    expect(rupees(null)).toBe('');
    expect(rupees('')).toBe('');
    expect(rupees('n/a')).toBe('n/a');
  });
});
