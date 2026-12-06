import { describe, it, expect } from 'vitest';
import { platformEarnings } from '../platformEarnings';

describe('what OrderIn keeps from a GST-inclusive platform charge', () => {
  it('₹100 food + ₹5 charge paid online: Razorpay 2.48, GST 0.76, kept 1.76', () => {
    const r = platformEarnings({ paymentMethod: 'Online', paidTotal: 105, platformFee: 5 });
    expect(r.razorpayFee).toBeCloseTo(2.478, 3);
    expect(r.gst).toBeCloseTo(0.763, 3);
    expect(r.earnings).toBeCloseTo(1.759, 3);
  });
  it('cash or card at the counter: no Razorpay fee', () => {
    const r = platformEarnings({ paymentMethod: 'Cash', paidTotal: 105, platformFee: 5 });
    expect(r.razorpayFee).toBe(0);
    expect(r.earnings).toBeCloseTo(4.237, 3);
  });
  it('uses the GST the bill recorded when a tax was set', () => {
    expect(platformEarnings({ paymentMethod: 'Card', paidTotal: 105.9, platformFee: 5.9, recordedFeeTax: 0.9 }).gst).toBe(0.9);
  });
});

describe('GST added on top (owner decision 2026-12-07)', () => {
  it('₹100 food: diner pays ₹105.90; online OrderIn keeps ≈ ₹2.50', () => {
    // The bill records platformFee 5.90 (charge + GST) and platformFeeTax 0.90.
    const r = platformEarnings({ paymentMethod: 'Online', paidTotal: 105.9, platformFee: 5.9, recordedFeeTax: 0.9 });
    expect(r.earnings).toBeCloseTo(2.501, 2);
  });
  it('₹3,000 food: diner pays ₹3,177; online ≈ ₹75.02, cash ₹150', () => {
    expect(platformEarnings({ paymentMethod: 'Online', paidTotal: 3177, platformFee: 177, recordedFeeTax: 27 }).earnings).toBeCloseTo(75.02, 1);
    expect(platformEarnings({ paymentMethod: 'Cash', paidTotal: 3177, platformFee: 177, recordedFeeTax: 27 }).earnings).toBe(150);
  });
});
