import { channelOf, isOnlineTransaction, paymentMethodLabel, selectOnlineTransactions, selectSales } from '../selectors';

describe('selectOnlineTransactions', () => {
  it('keeps online payments in any letter case and drops counter payments', () => {
    const txns = [
      { id: 'a', paymentMethod: 'Online' },
      { id: 'b', paymentMethod: 'online' },
      { id: 'c', paymentMethod: 'ONLINE' },
      { id: 'd', paymentMethod: 'Cash' },
      { id: 'e', paymentMethod: 'Card' },
      { id: 'f', paymentMethod: undefined as unknown as string },
    ];
    expect(selectOnlineTransactions(txns).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('isOnlineTransaction is false for a missing method', () => {
    expect(isOnlineTransaction({ paymentMethod: '' as never })).toBe(false);
  });
});

describe('selectSales', () => {
  const t = (over: Record<string, unknown>) => ({ paymentMethod: 'Cash', status: 'Paid', createdAt: new Date('2026-12-10T10:00:00Z'), ...over }) as never;

  it('counts paid orders in every channel, and old counter orders with no payment status', () => {
    const list = [
      t({ id: 'online', paymentMethod: 'Online' }),
      t({ id: 'cash' }),
      t({ id: 'pos', source: 'pos' }),
      t({ id: 'unpaid', status: 'Pending', countsAsSale: false }),
      t({ id: 'old-cash', status: 'Pending', countsAsSale: true }),
      t({ id: 'refunded', status: 'Refunded' }),
    ];
    expect(selectSales(list).map((x: { id: string }) => x.id)).toEqual(['online', 'cash', 'pos', 'old-cash']);
    expect(selectSales(list, { channel: 'pos' }).map((x: { id: string }) => x.id)).toEqual(['pos']);
    expect(selectSales(list, { channel: 'counter' }).map((x: { id: string }) => x.id)).toEqual(['cash', 'old-cash']);
  });

  it('keeps only orders inside the date range', () => {
    const list = [t({ id: 'feb', createdAt: new Date('2026-02-01') }), t({ id: 'dec' })];
    const range = { from: new Date('2026-12-01'), to: new Date('2026-12-31') };
    expect(selectSales(list, { range }).map((x: { id: string }) => x.id)).toEqual(['dec']);
  });

  it('labels pie slices so Cash shows up next to the online methods', () => {
    expect(paymentMethodLabel({ paymentMethod: 'Cash' } as never)).toBe('Cash');
    expect(paymentMethodLabel({ paymentMethod: 'Online', OnlinePayMethod: 'UPI' } as never)).toBe('Online · UPI');
    expect(paymentMethodLabel({ paymentMethod: 'Card', source: 'pos' } as never)).toBe('POS · Card');
    expect(channelOf({ paymentMethod: 'Online' } as never)).toBe('online');
  });
});
