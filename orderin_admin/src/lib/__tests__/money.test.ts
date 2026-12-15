import { formatCompactINR } from '../money';

describe('formatCompactINR', () => {
  it.each([
    [0, '₹0'],
    [451.5, '₹451.5'],
    [2832, '₹2.8K'],
    [120000, '₹1.2L'],
    [25000000, '₹2.5Cr'],
    [Number.NaN, '₹0'],
  ])('%s -> %s', (value, expected) => {
    expect(formatCompactINR(value)).toBe(expected);
  });
});
