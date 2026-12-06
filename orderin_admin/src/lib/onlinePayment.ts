/**
 * Online payments confirmed by the server (order-functions confirmOnlinePayment).
 *
 * Off until the build sets VITE_ORDER_API=server. Then the pay page never
 * marks an order paid itself: it sends what Razorpay returned, and the server
 * checks the signature, the payment and the amount with Razorpay before
 * marking the order paid. If that check fails, the diner is told so; the
 * page does not "assume success".
 * Optional: VITE_ORDER_FUNCTIONS_BASE_URL if not at the default region URL.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from 'firebase/functions';
import type { FirebaseApp } from 'firebase/app';

export const serverPaymentsEnabled = (): boolean =>
  String(import.meta.env.VITE_ORDER_API || '').trim().toLowerCase() === 'server';

export interface OnlinePaymentProof {
  rid: string;
  orderId: string;
  phone: string;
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

export async function confirmOnlinePaymentOnServer(app: FirebaseApp, proof: OnlinePaymentProof): Promise<ConfirmedOnlinePayment> {
  if (!proof.razorpay_order_id || !proof.razorpay_payment_id || !proof.razorpay_signature) {
    throw new Error('The payment could not be verified. If money was taken, please contact the restaurant.');
  }
  const fns = getFunctions(app, 'asia-south1');
  const base = String(import.meta.env.VITE_ORDER_FUNCTIONS_BASE_URL || '').replace(/\/+$/, '');
  const fn = base ? httpsCallableFromURL(fns, `${base}/confirmOnlinePayment`) : httpsCallable(fns, 'confirmOnlinePayment');
  const res = await fn(proof);
  const order = (res.data as { order?: Record<string, unknown> } | null)?.order;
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
