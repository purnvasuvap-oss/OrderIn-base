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

import { confirmOnlinePaymentOnServer, createPaymentOrderOnServer, serverPaymentsEnabled, setRouteAccount } from '../onlinePayment';

const app = {} as FirebaseApp;
const proof = {
  rid: 'r1', orderId: 'ORD-1',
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

  it('starts a payment with only the restaurant and order IDs', async () => {
    reply = { razorpayOrderId: 'order_A', amount: 22000, currency: 'INR', keyId: 'rzp_test_x', restaurantName: 'T' };
    const out = await createPaymentOrderOnServer(app, { rid: 'r1', orderId: 'ORD-1' });
    expect(calls[0]).toEqual({ name: 'createPaymentOrder', data: { rid: 'r1', orderId: 'ORD-1' } });
    expect(out.amount).toBe(22000);
    reply = {};
    await expect(createPaymentOrderOnServer(app, { rid: 'r1', orderId: 'ORD-1' })).rejects.toThrow(/Could not start/);
  });

  it('sets a payout account through the server', async () => {
    reply = { rid: 'r1', routeAccountId: 'acc_X', name: 'N' };
    await setRouteAccount(app, { rid: 'r1', routeAccountId: 'acc_X', name: 'N' });
    expect(calls[0]).toEqual({ name: 'setRouteAccount', data: { rid: 'r1', routeAccountId: 'acc_X', name: 'N' } });
  });
});
