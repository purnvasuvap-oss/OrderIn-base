'use strict';

/**
 * Online (Razorpay) payments marked paid by the server, not by a browser.
 *
 * After Razorpay checkout, the pay page sends the three values Razorpay gave
 * it. The server:
 *   1. checks Razorpay's signature (HMAC of "order_id|payment_id" with the key secret),
 *   2. asks Razorpay for the payment and checks it belongs to that Razorpay
 *      order, is captured or authorized, and is for exactly the order's total,
 *   3. checks the payment was not already used for another order,
 *   4. marks the order paid in customers/{phone}.pastOrders and orders/{id}.
 * Asking twice is harmless. Nothing here trusts an amount sent by a browser.
 */

const crypto = require('crypto');
const { OrderError } = require('./placeOrder');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const RZP_ID_RE = /^(order|pay)_[A-Za-z0-9]{6,40}$/;
const PHONE_RE = /^\+?[0-9]{6,16}$/;
const METHOD_NAMES = { upi: 'UPI', card: 'Card', netbanking: 'Net Banking', wallet: 'Wallet', emandate: 'E-Mandate' };

const sameHex = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * @param deps.db            firebase-admin Firestore
 * @param deps.keySecret     () => Razorpay key secret
 * @param deps.fetchPayment  async (paymentId) => Razorpay payment JSON
 * @param deps.now           () => ms
 */
function createOnlinePaymentService({ db, keySecret, fetchPayment, now = () => Date.now() }) {
  async function confirmOnlinePayment(request) {
    const rid = String(request?.rid || '');
    const orderId = String(request?.orderId || '');
    const phone = String(request?.phone || '');
    const rzpOrderId = String(request?.razorpay_order_id || '');
    const paymentId = String(request?.razorpay_payment_id || '');
    const signature = String(request?.razorpay_signature || '');
    if (!RID_RE.test(rid) || !orderId || orderId.includes('/') || orderId.length > 100 || !PHONE_RE.test(phone)) {
      throw new OrderError('invalid-argument', 'Unknown order.');
    }
    if (!RZP_ID_RE.test(rzpOrderId) || !RZP_ID_RE.test(paymentId) || !/^[a-f0-9]{64}$/.test(signature)) {
      throw new OrderError('invalid-argument', 'The payment details are incomplete.');
    }

    const secret = keySecret();
    if (!secret) throw new OrderError('failed-precondition', 'Online payments are not set up on the server.');
    const expected = crypto.createHmac('sha256', secret).update(`${rzpOrderId}|${paymentId}`).digest('hex');
    if (!sameHex(expected, signature)) throw new OrderError('permission-denied', 'The payment could not be verified.');

    const payment = await fetchPayment(paymentId);
    if (!payment || payment.id !== paymentId || payment.order_id !== rzpOrderId) {
      throw new OrderError('permission-denied', 'The payment could not be verified.');
    }
    if (!['captured', 'authorized'].includes(payment.status)) {
      throw new OrderError('failed-precondition', 'The payment has not gone through.');
    }

    const rest = db.collection('Restaurant').doc(rid);
    const customerRef = rest.collection('customers').doc(phone);
    const usedRef = rest.collection('razorpayPayments').doc(paymentId);
    const t = now();

    const outcome = await db.runTransaction(async (tx) => {
      const [customerSnap, usedSnap] = await Promise.all([tx.get(customerRef), tx.get(usedRef)]);
      if (usedSnap.exists && usedSnap.data().orderId !== orderId) return { error: 'reused' };
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      const index = pastOrders.findIndex((o) => String(o?.id) === orderId);
      if (index < 0) return { error: 'not-found' };
      const current = pastOrders[index];
      if (current.paymentStatus === 'paid') {
        return current.razorpayPaymentId === paymentId ? { order: current } : { error: 'already-paid' };
      }
      const due = Math.round(Number(current.total) * 100);
      if (!Number.isFinite(due) || due <= 0 || Number(payment.amount) !== due) return { error: 'amount' };

      const paidAt = new Date(t).toISOString();
      const fields = {
        paymentMethod: 'Online',
        PaymentMethod: 'Online',
        paymentStatus: 'paid',
        paidAt,
        paymentTimestamp: paidAt,
        paidVia: 'razorpay-verified',
        OnlinePayMethod: METHOD_NAMES[String(payment.method || '').toLowerCase()] || payment.method || 'Online',
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: paymentId,
        razorpayMethod: payment.method || null,
        razorpayStatus: payment.status,
        razorpayAmount: Number(payment.amount) / 100,
        razorpayCurrency: payment.currency || null,
      };
      const order = { ...current, ...fields };
      const next = [...pastOrders];
      next[index] = order;
      tx.set(customerRef, { pastOrders: next }, { merge: true });
      tx.set(rest.collection('orders').doc(orderId), { ...fields, phone }, { merge: true });
      tx.set(usedRef, { orderId, phone, amount: Number(payment.amount), at: paidAt });
      return { order };
    });

    switch (outcome.error) {
      case undefined: return { order: outcome.order };
      case 'not-found': throw new OrderError('not-found', 'We could not find that order.');
      case 'amount': throw new OrderError('failed-precondition', 'The amount paid does not match the order. Please contact the restaurant.');
      case 'already-paid': throw new OrderError('failed-precondition', 'This order is already paid.');
      default: throw new OrderError('permission-denied', 'This payment was already used for another order.');
    }
  }

  return { confirmOnlinePayment };
}

/** Razorpay's payments API with the key ID and secret (Node 22 fetch). */
function razorpayFetcher({ keyId, keySecret, fetchImpl = globalThis.fetch }) {
  return async (paymentId) => {
    const auth = Buffer.from(`${keyId()}:${keySecret()}`).toString('base64');
    const res = await fetchImpl(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new OrderError('unavailable', 'Could not reach Razorpay. Please try again.');
    return res.json();
  };
}

module.exports = { createOnlinePaymentService, razorpayFetcher };
