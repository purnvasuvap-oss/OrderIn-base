// cspell:ignore jlap
import { buildTransactionsFromPosOrders } from '../index';

const doc = (id: string, data: Record<string, unknown>) => ({ id, data: () => data });

describe('buildTransactionsFromPosOrders', () => {
  it('shows the receipt order number (ORD-1026), not the internal id', () => {
    const [t] = buildTransactionsFromPosOrders({ id: 'orderin_restaurant_pos' }, [
      doc('ord_mxm1jlap_kx3uwd', { id: 'ord_mxm1jlap_kx3uwd', orderNo: 'ORD-1026', invoiceNo: 'INV-1026', source: 'pos', paymentStatus: 'paid', total: 120, payments: [{ method: 'cash' }] }),
    ]);
    expect(t.orderId).toBe('ORD-1026');
    expect(t.referenceId).toBe('INV-1026');
  });

  it('falls back to the internal id when an old order has no order number', () => {
    const [t] = buildTransactionsFromPosOrders({ id: 'orderin_restaurant_pos' }, [
      doc('ord_old', { invoiceNo: 'INV-1001', cashierId: 'c1', paymentStatus: 'paid', total: 50 }),
    ]);
    expect(t.orderId).toBe('ord_old');
  });
});
