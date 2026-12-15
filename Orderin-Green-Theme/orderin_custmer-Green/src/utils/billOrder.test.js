// GENERATED from shared/customer/billOrder.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, beforeEach } from 'vitest';
import { findBillOrder, pickBillOrder, localBillOrder } from './billOrder';

const PHONE = '+919800000001';
const paid = (id, at, over = {}) => ({ id, items: [{ name: 'Dosa', price: 100, quantity: 1 }], total: 105, paymentStatus: 'paid', createdAt: at, ...over });

describe('which order /bill shows (PR #9 rectification, item 2)', () => {
  beforeEach(() => { localStorage.clear(); });

  it('reads the order record when its id is known, even with no local history', async () => {
    const docs = { 'Restaurant/r1/orders/ORD-1': { ...paid('ORD-1', '2026-12-11T10:00:00Z'), phone: PHONE } };
    const read = async (p) => docs[p.join('/')] || null;
    const order = await findBillOrder({ read, rid: 'r1', phone: PHONE, orderId: 'ORD-1', orderHistory: [] });
    expect(order.id).toBe('ORD-1');
    expect(order.total).toBe(105);
  });

  it("never shows another diner's order", async () => {
    const docs = { 'Restaurant/r1/orders/ORD-1': { ...paid('ORD-1', 1), phone: '+919800000002' } };
    const read = async (p) => docs[p.join('/')] || null;
    expect(await findBillOrder({ read, rid: 'r1', phone: PHONE, orderId: 'ORD-1', orderHistory: [] })).toBeNull();
  });

  it("falls back to the diner's latest paid order in pastOrders", async () => {
    const docs = { [`Restaurant/r1/customers/${PHONE}`]: { pastOrders: [
      paid('ORD-1', '2026-12-10T10:00:00Z'),
      paid('ORD-2', '2026-12-11T10:00:00Z'),
      paid('ORD-3', '2026-12-11T11:00:00Z', { paymentStatus: 'unpaid' }),
    ] } };
    const read = async (p) => docs[p.join('/')] || null;
    expect((await findBillOrder({ read, rid: 'r1', phone: PHONE, orderId: null, orderHistory: [] })).id).toBe('ORD-2');
  });

  it('uses local history when the cloud cannot be reached, and null when there is no order', async () => {
    const read = async () => { throw new Error('offline'); };
    const local = [paid('ORD-9', 1)];
    expect((await findBillOrder({ read, rid: 'r1', phone: PHONE, orderId: 'ORD-9', orderHistory: local })).id).toBe('ORD-9');
    expect(await findBillOrder({ read, rid: 'r1', phone: PHONE, orderId: null, orderHistory: [] })).toBeNull();
    expect(pickBillOrder(null, 'x')).toBeNull();
    expect(localBillOrder([{ id: 'junk' }], null)).toBeNull();
  });
});
