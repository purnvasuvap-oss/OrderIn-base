import type { Transaction } from '../types';

/** Only payments made online count towards the admin totals (not cash/card/UPI at the counter). */
export const isOnlineTransaction = (t: Pick<Transaction, 'paymentMethod'>): boolean =>
  String(t.paymentMethod ?? '').toLowerCase() === 'online';

/** The one filter the Dashboard and the Ledger both use, so their counts always agree. */
export const selectOnlineTransactions = <T extends Pick<Transaction, 'paymentMethod'>>(transactions: T[]): T[] =>
  transactions.filter(isOnlineTransaction);
