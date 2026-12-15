import { describe, it, expect } from 'vitest';
import { validateRouteAccountId } from '../../lib/onlinePayment';

describe('payout account ID', () => {
  it('accepts a Razorpay linked account ID, or empty to turn online payment off', () => {
    expect(validateRouteAccountId('acc_SjLjWf24odYA9k')).toBeNull();
    expect(validateRouteAccountId('  ')).toBeNull();
  });
  it('refuses anything else (bank numbers, keys)', () => {
    expect(validateRouteAccountId('00011122233')).toMatch(/acc_/);
    expect(validateRouteAccountId('rzp_live_abc')).toMatch(/acc_/);
  });
});
