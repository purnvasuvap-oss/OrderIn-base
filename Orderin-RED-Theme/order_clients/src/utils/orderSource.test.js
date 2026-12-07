// GENERATED from shared/staff/orderSource.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { groupOrdersByCustomer, phoneOfOrder, changedFields } from './orderSource';

const d = (id, data) => ({ id, data: () => data });

describe('staff order source (TODO F2)', () => {
  it('groups order documents per phone, shaped like customer records', () => {
    const snap = groupOrdersByCustomer([
      d('ORD-1', { phone: '+919800000001', total: 100, customerNames: ['Asha'] }),
      d('ORD-2', { phone: '+919800000001', total: 50 }),
      d('ORD-3', { phoneNumber: '9800000002', username: 'Walk-in Ravi', isManualOrder: true }),
      d('pos_1', { source: 'pos', total: 200 }),
    ]);
    expect(snap.size).toBe(3);
    const first = snap.docs.find((x) => x.id === '+919800000001').data();
    expect(first.names).toEqual(['Asha']);
    expect(first.pastOrders.map((o) => o.id)).toEqual(['ORD-1', 'ORD-2']);
    expect(snap.docs.find((x) => x.id === '9800000002').data().names).toEqual(['Walk-in Ravi']);
    expect(snap.docs.find((x) => x.id === 'walk-in').data().pastOrders[0].id).toBe('pos_1');
  });

  it('uses the document ID as the order ID, and names from customer records when the order has none', () => {
    const snap = groupOrdersByCustomer([d('a_b', { id: 'a/b', phone: '1' })], new Map([['1', ['Ravi']]]));
    const data = snap.docs[0].data();
    expect(data.pastOrders[0].id).toBe('a_b');
    expect(data.names).toEqual(['Ravi']);
  });

  it('finds the phone whichever writer saved the order', () => {
    expect(phoneOfOrder({ phone: '1' })).toBe('1');
    expect(phoneOfOrder({ phoneNumber: '2' })).toBe('2');
    expect(phoneOfOrder({ migratedFrom: { phone: '3' } })).toBe('3');
    expect(phoneOfOrder({})).toBe('');
  });

  it('writes only the fields that changed', () => {
    expect(changedFields({ status: 'Pending', total: 5, items: [1] }, { status: 'Preparing', total: 5, items: [1], inventoryDeducted: true }))
      .toEqual({ status: 'Preparing', inventoryDeducted: true });
  });
});
