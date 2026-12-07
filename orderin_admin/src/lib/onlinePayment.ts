/**
 * Online payments run by the server (order-functions createPaymentOrder and
 * confirmOnlinePayment). The pay page sends only the restaurant and order
 * IDs; the server sets the amount and the Route split.
 *
 * This is the only payment path (the old browser-amount path is gone, TODO
 * A7). The pay page never marks an order paid itself: it sends what Razorpay
 * returned, and the server checks the signature, the payment and the amount
 * with Razorpay before marking the order paid. If that check fails, the diner is told so; the
 * page does not "assume success".
 * Optional: VITE_ORDER_FUNCTIONS_BASE_URL if not at the default region URL.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from 'firebase/functions';
import type { FirebaseApp } from 'firebase/app';

const orderFunction = (app: FirebaseApp, name: string) => {
  const fns = getFunctions(app, 'asia-south1');
  const base = String(import.meta.env.VITE_ORDER_FUNCTIONS_BASE_URL || '').replace(/\/+$/, '');
  return base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
};

export interface ServerPaymentOrder {
  razorpayOrderId: string;
  /** In paise (or cents). */
  amount: number;
  currency: string;
  keyId: string;
  restaurantName: string;
}

/** What is being paid: one order, or a table tab's bill (post-paid). */
export type PayableIds = { rid: string; orderId?: string; sessionId?: string; billId?: string };

/** Only the IDs, and only the ones for this kind of payment. */
export const payableIds = (ids: PayableIds) => (ids.billId
  ? { rid: ids.rid, sessionId: String(ids.sessionId || ''), billId: ids.billId }
  : { rid: ids.rid, orderId: String(ids.orderId || '') });

export async function createPaymentOrderOnServer(
  app: FirebaseApp, ids: PayableIds,
): Promise<ServerPaymentOrder> {
  const res = await orderFunction(app, 'createPaymentOrder')(payableIds(ids));
  const d = (res.data || {}) as Partial<ServerPaymentOrder>;
  if (!d.razorpayOrderId || !(Number(d.amount) > 0)) throw new Error('Could not start the payment. Please try again.');
  return {
    razorpayOrderId: String(d.razorpayOrderId),
    amount: Number(d.amount),
    currency: String(d.currency || 'INR'),
    keyId: String(d.keyId || ''),
    restaurantName: String(d.restaurantName || ''),
  };
}

/**
 * Pay-later tables: each table's QR key, made on the server when missing
 * (order-functions getTableQrKeys; staff and admins only).
 */
export async function getTableQrKeys(app: FirebaseApp, rid: string, tables: string[]): Promise<Record<string, string>> {
  const res = await orderFunction(app, 'getTableQrKeys')({ rid, tables });
  const keys = (res.data as { keys?: Record<string, string> } | null)?.keys;
  return keys && typeof keys === 'object' ? keys : {};
}

export interface RouteAccount {
  rid: string;
  routeAccountId: string;
  name: string;
  /** Optional (off by default): online payouts keep back platform charges still owed. */
  deductDuesFromTransfers?: boolean;
  updatedAt?: string | null;
}

/** Returns an error message, or null when the account ID can be saved ('' removes it). */
export function validateRouteAccountId(id: string): string | null {
  const v = id.trim();
  if (!v) return null;
  return /^acc_[A-Za-z0-9]{6,40}$/.test(v) ? null : 'A Razorpay linked account ID looks like acc_XXXXXXXXXXXXXX.';
}

/** Admins only: read / set the restaurant's Razorpay Route linked account. */
export async function getRouteAccount(app: FirebaseApp, rid: string): Promise<RouteAccount> {
  const res = await orderFunction(app, 'getRouteAccount')({ rid });
  return res.data as RouteAccount;
}

export async function setRouteAccount(app: FirebaseApp, account: Omit<RouteAccount, 'updatedAt'>): Promise<RouteAccount> {
  const res = await orderFunction(app, 'setRouteAccount')(account);
  return res.data as RouteAccount;
}

export interface OnlinePaymentProof {
  rid: string;
  orderId?: string;
  sessionId?: string;
  billId?: string;
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
}

export interface ConfirmedOnlinePayment {
  method?: string;
  payment_status?: string;
  amount?: number;
  currency?: string;
}

/**
 * Razorpay can report a payment a moment before it is captured. Retries
 * `confirm` while the server says the payment "has not gone through yet",
 * for about 10 seconds (5 tries, 2 s apart); any other error is final.
 */
export async function confirmWithRetry<T>(
  confirm: () => Promise<T>,
  log: (m: string) => void = () => {},
  { tries = 5, waitMs = 2000 }: { tries?: number; waitMs?: number } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await confirm();
    } catch (err) {
      const notYet = /not gone through yet/i.test(String((err as Error)?.message || ''));
      if (!notYet || attempt >= tries) throw err;
      log(`Payment not captured yet; checking again (${attempt}/${tries - 1})...`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

export async function confirmOnlinePaymentOnServer(app: FirebaseApp, proof: OnlinePaymentProof): Promise<ConfirmedOnlinePayment> {
  if (!proof.razorpay_order_id || !proof.razorpay_payment_id || !proof.razorpay_signature) {
    throw new Error('The payment could not be verified. If money was taken, please contact the restaurant.');
  }
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = proof;
  const res = await orderFunction(app, 'confirmOnlinePayment')({
    ...payableIds(proof), razorpay_order_id, razorpay_payment_id, razorpay_signature,
  });
  // An order, or a table tab's bill: both come back paid with the same fields.
  const data = res.data as { order?: Record<string, unknown>; bill?: Record<string, unknown> } | null;
  const order = data?.order || data?.bill;
  if (!order || order.paymentStatus !== 'paid') {
    throw new Error('The payment could not be verified. If money was taken, please contact the restaurant.');
  }
  return {
    method: typeof order.razorpayMethod === 'string' ? order.razorpayMethod : undefined,
    payment_status: typeof order.razorpayStatus === 'string' ? order.razorpayStatus : undefined,
    amount: typeof order.razorpayAmount === 'number' ? Math.round(order.razorpayAmount * 100) : undefined,
    currency: typeof order.razorpayCurrency === 'string' ? order.razorpayCurrency : undefined,
  };
}
