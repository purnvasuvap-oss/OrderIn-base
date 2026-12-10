import type { Transaction } from '../types';

/** Only payments made online count towards the admin totals (not cash/card/UPI at the counter). */
export const isOnlineTransaction = (t: Pick<Transaction, 'paymentMethod'>): boolean =>
  String(t.paymentMethod ?? '').toLowerCase() === 'online';

/** The one filter the Dashboard and the Ledger both use, so their counts always agree. */
export const selectOnlineTransactions = <T extends Pick<Transaction, 'paymentMethod'>>(transactions: T[]): T[] =>
  transactions.filter(isOnlineTransaction);

/** Where an order was paid: online (Razorpay), at the counter (cash/card/UPI), or on the POS. */
export type SalesChannel = 'online' | 'counter' | 'pos';
export type ChannelFilter = 'all' | SalesChannel;

export const channelOf = (t: Pick<Transaction, 'paymentMethod' | 'source'>): SalesChannel =>
  t.source === 'pos' ? 'pos' : isOnlineTransaction(t) ? 'online' : 'counter';

/**
 * Orders that count as sales: paid ones, in any channel. Old counter orders
 * that never had a payment status (countsAsSale unset, status Pending) still
 * count; failed, refunded and cancelled ones don't.
 */
export const countsAsSale = (t: Pick<Transaction, 'status' | 'countsAsSale'>): boolean =>
  t.countsAsSale ?? t.status === 'Paid';

/** The Dashboard, Restaurants and restaurant detail all count sales this way. */
export const selectSales = <T extends Pick<Transaction, 'paymentMethod' | 'source' | 'status' | 'countsAsSale' | 'createdAt'>>(
  transactions: T[],
  { channel = 'all', range = null }: { channel?: ChannelFilter; range?: { from: Date; to: Date } | null } = {},
): T[] =>
  transactions.filter((t) => countsAsSale(t)
    && (channel === 'all' || channelOf(t) === channel)
    && (!range || (t.createdAt >= range.from && t.createdAt <= range.to)));

/** Pie slices: one per way of paying, across every channel. */
export const paymentMethodLabel = (t: Pick<Transaction, 'paymentMethod' | 'source' | 'OnlinePayMethod'>): string => {
  if (t.source === 'pos') return `POS · ${t.paymentMethod || 'Other'}`;
  if (isOnlineTransaction(t)) return t.OnlinePayMethod ? `Online · ${t.OnlinePayMethod}` : 'Online';
  return String(t.paymentMethod || 'Other');
};

export const CHANNEL_FILTERS: Array<{ key: ChannelFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'online', label: 'Online' },
  { key: 'counter', label: 'Cash & card' },
  { key: 'pos', label: 'POS' },
];
