import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FirebaseApp } from 'firebase/app';

const calls: Array<{ name: string; data: unknown }> = [];
let reply: unknown = null;
vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_f: unknown, name: string) => async (data: unknown) => {
    calls.push({ name, data });
    return { data: reply };
  }),
  httpsCallableFromURL: vi.fn(),
}));

import { confirmOnlinePaymentOnServer, serverPaymentsEnabled } from '../onlinePayment';

const app = {} as FirebaseApp;
const proof = {
  rid: 'r1', orderId: 'ORD-1', phone: '+919800000001',
  razorpay_order_id: 'order_A', razorpay_payment_id: 'pay_B', razorpay_signature: 'sig',
};

describe('online payments confirmed by the server', () => {
  beforeEach(() => { calls.length = 0; });

  it('is off unless VITE_ORDER_API=server', () => {
    expect(serverPaymentsEnabled()).toBe(false);
  });

  it('sends what Razorpay returned and reports what the server saved', async () => {
    reply = { order: { paymentStatus: 'paid', razorpayMethod: 'upi', razorpayStatus: 'captured', razorpayAmount: 220, razorpayCurrency: 'INR' } };
    const out = await confirmOnlinePaymentOnServer(app, proof);
    expect(calls[0]).toEqual({ name: 'confirmOnlinePayment', data: proof });
    expect(out).toEqual({ method: 'upi', payment_status: 'captured', amount: 22000, currency: 'INR' });
  });

  it('never assumes success', async () => {
    await expect(confirmOnlinePaymentOnServer(app, { ...proof, razorpay_signature: undefined })).rejects.toThrow(/could not be verified/);
    expect(calls).toHaveLength(0);
    reply = { order: { paymentStatus: 'unpaid' } };
    await expect(confirmOnlinePaymentOnServer(app, proof)).rejects.toThrow(/could not be verified/);
  });
});
