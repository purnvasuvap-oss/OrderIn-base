import { isOnlineTransaction, selectOnlineTransactions } from '../selectors';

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
