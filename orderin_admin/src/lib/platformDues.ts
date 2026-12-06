/**
 * The platform charge ledger (TODO B4), read through order-functions
 * (admins only; the platformDues and platformSettlements collections are
 * closed to every browser).
 *  - Collected: OrderIn's share of online payments, kept through Route.
 *  - Owed: the charge on cash, card, staff and POS orders, which the
 *    restaurant received in full and owes OrderIn.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from 'firebase/functions';
import type { FirebaseApp } from 'firebase/app';

const orderFunction = (app: FirebaseApp, name: string) => {
  const fns = getFunctions(app, 'asia-south1');
  const base = String(import.meta.env.VITE_ORDER_FUNCTIONS_BASE_URL || '').replace(/\/+$/, '');
  return base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
};

export interface LedgerRow {
  rid: string;
  name: string;
  collected: number;
  collectedOrders: number;
  owed: number;
  owedOrders: number;
  settled: number;
  beingDeducted: number;
  balance: number;
}
export interface PlatformSettlement {
  id: string;
  rid: string;
  method: 'manual' | 'route_deduction';
  amount: number;
  count: number;
  note?: string;
  at: string;
}
export interface PlatformLedger { month: string; rows: LedgerRow[]; settlements: PlatformSettlement[] }
export interface DuesStatement { rid: string; month: string; restaurantName: string; csv: string; lines: unknown[] }

/** "2026-12" for the current month in India time. */
export const currentMonth = (ms = Date.now()): string => {
  const d = new Date(ms + 5.5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

export async function getPlatformLedger(app: FirebaseApp, month: string): Promise<PlatformLedger> {
  return (await orderFunction(app, 'platformLedger')({ month })).data as PlatformLedger;
}

export async function getDuesStatement(app: FirebaseApp, rid: string, month: string): Promise<DuesStatement> {
  return (await orderFunction(app, 'platformDuesStatement')({ rid, month })).data as DuesStatement;
}

export async function settleDues(app: FirebaseApp, rid: string, month: string, note: string): Promise<{ settlementId: string; amount: number; count: number }> {
  return (await orderFunction(app, 'settlePlatformDues')({ rid, month, note })).data as { settlementId: string; amount: number; count: number };
}

/** Saves text as a file in the browser. */
export function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
