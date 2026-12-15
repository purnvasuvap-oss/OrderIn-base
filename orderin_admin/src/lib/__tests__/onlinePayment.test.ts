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

import { confirmOnlinePaymentOnServer, confirmWithRetry, createPaymentOrderOnServer, setRouteAccount } from '../onlinePayment';

const app = {} as FirebaseApp;
const proof = {
  rid: 'r1', orderId: 'ORD-1',
  razorpay_order_id: 'order_A', razorpay_payment_id: 'pay_B', razorpay_signature: 'sig',
};

describe('online payments confirmed by the server', () => {
  beforeEach(() => { calls.length = 0; });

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

  it('starts a payment with only the restaurant and order IDs', async () => {
    reply = { razorpayOrderId: 'order_A', amount: 22000, currency: 'INR', keyId: 'rzp_test_x', restaurantName: 'T' };
    const out = await createPaymentOrderOnServer(app, { rid: 'r1', orderId: 'ORD-1' });
    expect(calls[0]).toEqual({ name: 'createPaymentOrder', data: { rid: 'r1', orderId: 'ORD-1' } });
    expect(out.amount).toBe(22000);
    reply = {};
    await expect(createPaymentOrderOnServer(app, { rid: 'r1', orderId: 'ORD-1' })).rejects.toThrow(/Could not start/);
  });

  it('pays a table tab bill with only the restaurant, tab and bill IDs', async () => {
    reply = { razorpayOrderId: 'order_A', amount: 107900, currency: 'INR', keyId: 'rzp_test_x', restaurantName: 'T' };
    await createPaymentOrderOnServer(app, { rid: 'r1', sessionId: 'TS-1', billId: 'TS-1-B1', orderId: 'ORD-OLD' });
    expect(calls[0]).toEqual({ name: 'createPaymentOrder', data: { rid: 'r1', sessionId: 'TS-1', billId: 'TS-1-B1' } });
    reply = { bill: { paymentStatus: 'paid', razorpayMethod: 'upi', razorpayStatus: 'captured', razorpayAmount: 1079, razorpayCurrency: 'INR' } };
    const out = await confirmOnlinePaymentOnServer(app, { ...proof, orderId: undefined, sessionId: 'TS-1', billId: 'TS-1-B1' });
    expect(calls[1].data).toEqual({
      rid: 'r1', sessionId: 'TS-1', billId: 'TS-1-B1', razorpay_order_id: 'order_A', razorpay_payment_id: 'pay_B', razorpay_signature: 'sig',
    });
    expect(out.amount).toBe(107900);
  });

  it('sets a payout account through the server', async () => {
    reply = { rid: 'r1', routeAccountId: 'acc_X', name: 'N' };
    await setRouteAccount(app, { rid: 'r1', routeAccountId: 'acc_X', name: 'N' });
    expect(calls[0]).toEqual({ name: 'setRouteAccount', data: { rid: 'r1', routeAccountId: 'acc_X', name: 'N' } });
  });

  it('retries a payment that is not captured yet, for about 10 seconds, then gives up', async () => {
    let n = 0;
    const notYet = () => { n += 1; return Promise.reject(new Error('The payment has not gone through yet. Please wait a moment and try again.')); };
    await expect(confirmWithRetry(notYet, undefined, { tries: 5, waitMs: 1 })).rejects.toThrow(/not gone through/);
    expect(n).toBe(5);
    let m = 0;
    expect(await confirmWithRetry(() => { m += 1; return m < 3 ? Promise.reject(new Error('has not gone through yet')) : Promise.resolve('ok'); }, undefined, { waitMs: 1 })).toBe('ok');
    expect(m).toBe(3);
    // Any other error is final at once.
    let k = 0;
    await expect(confirmWithRetry(() => { k += 1; return Promise.reject(new Error('could not be verified')); }, undefined, { waitMs: 1 })).rejects.toThrow(/verified/);
    expect(k).toBe(1);
  });
});
