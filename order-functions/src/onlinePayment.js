'use strict';

/**
 * Online (Razorpay) payments, decided by the server only.
 *
 * One Razorpay account for the whole platform; checkout runs on the admin
 * /pay page; Razorpay Route sends each restaurant its share.
 *
 * createPaymentOrder({ rid, orderId })
 *   The /pay page sends only these two IDs. The server reads the order the
 *   server itself placed (Restaurant/{rid}/orders/{orderId}), refuses it if it
 *   is paid or cancelled, and creates the Razorpay order for exactly
 *   bill.total, with a Route transfer of bill.restaurantAmount to the
 *   restaurant's linked account (Restaurant/{rid}/private/payments.routeAccountId,
 *   server-only). Asking again returns the same Razorpay order.
 *
 * confirmOnlinePayment({ rid, orderId, razorpay_order_id, razorpay_payment_id, razorpay_signature })
 *   Checks Razorpay's signature, then fetches the payment and requires:
 *   captured; the Razorpay order the server created for this order; the same
 *   amount and currency; notes.rid and notes.orderId matching. A payment can
 *   pay one order only, anywhere on the platform (paymentsUsed/{paymentId}).
 *   Then marks the order paid (the order record and the diner's copy).
 *
 * Nothing here trusts an amount, restaurant or phone sent by a browser.
 */

const crypto = require('crypto');
const { OrderError } = require('./errors');
const dues = require('./platformDues');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const RZP_ID_RE = /^(order|pay)_[A-Za-z0-9]{6,40}$/;
const ACC_RE = /^acc_[A-Za-z0-9]{6,40}$/;
const METHOD_NAMES = { upi: 'UPI', card: 'Card', netbanking: 'Net Banking', wallet: 'Wallet', emandate: 'E-Mandate' };

const sameText = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const checkIds = (rid, orderId) => {
  const r = String(rid || '');
  const id = String(orderId || '');
  if (!RID_RE.test(r) || !id || id.includes('/') || id.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');
  return { rid: r, id };
};

/** Next 23:30 IST after `ms` (the daily settlement sync), as a Date. */
const nextSettlementRun = (ms) => {
  const IST = 5.5 * 60 * 60 * 1000;
  const ist = new Date(ms + IST);
  let run = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 30) - IST;
  if (run <= ms) run += 24 * 60 * 60 * 1000;
  return new Date(run);
};

/** The order total in paise (or cents), from the server's own bill. */
const amountDue = (order) => {
  const total = Number(order?.bill?.total ?? order?.total);
  return Number.isFinite(total) ? Math.round(total * 100) : NaN;
};

/**
 * @param deps.db         firebase-admin Firestore
 * @param deps.keySecret  () => Razorpay key secret
 * @param deps.keyId      () => Razorpay key ID (public)
 * @param deps.razorpay   { createOrder(body), fetchPayment(id) }
 * @param deps.now        () => ms
 */
function createOnlinePaymentService({ db, keySecret, keyId = () => '', webhookSecret = () => '', razorpay, now = () => Date.now() }) {
  const orderRef = (rid, id) => db.collection('Restaurant').doc(rid).collection('orders').doc(id);

  async function createPaymentOrder(request) {
    const { rid, id } = checkIds(request?.rid, request?.orderId);
    const rest = db.collection('Restaurant').doc(rid);
    const [orderSnap, paySnap, restSnap] = await db.getAll(orderRef(rid, id), rest.collection('private').doc('payments'), rest);
    if (!orderSnap.exists || orderSnap.data().placedBy !== 'server') throw new OrderError('not-found', 'We could not find that order.');
    const order = orderSnap.data();
    if (order.paymentStatus === 'paid') throw new OrderError('failed-precondition', 'This order is already paid.');
    if (String(order.status || '') === 'Cancelled') throw new OrderError('failed-precondition', 'This order was cancelled.');
    if (order.paymentMethod && order.paymentMethod !== 'Online') throw new OrderError('failed-precondition', 'This order is not set to be paid online.');
    const amount = amountDue(order);
    if (!(amount > 0)) throw new OrderError('failed-precondition', 'This order has no amount to pay.');
    const currency = String(order.bill?.currency || 'INR').toUpperCase();
    const reply = (rzpOrderId) => ({
      razorpayOrderId: rzpOrderId,
      amount,
      currency,
      keyId: keyId(),
      restaurantName: String(restSnap.exists ? (restSnap.data().Restaurant_name || restSnap.data().name || '') : ''),
    });

    // The same order asking again gets the same Razorpay order.
    if (order.razorpayOrderId && order.razorpayAmountMinor === amount) return reply(order.razorpayOrderId);

    const account = paySnap.exists ? String(paySnap.data().routeAccountId || '') : '';
    if (!ACC_RE.test(account)) {
      throw new OrderError('failed-precondition', 'Online payment is not set up for this restaurant yet. Please pay at the counter.');
    }
    const transferAmount = Math.round(Number(order.restaurantAmount ?? order.bill?.restaurantAmount) * 100);
    if (!(transferAmount > 0) || transferAmount > amount) throw new OrderError('failed-precondition', 'This order cannot be paid online.');

    // Optional (admin switch, off by default): keep back platform charges the
    // restaurant still owes from cash/card orders. Never reduces the payout to
    // zero; whole dues lines only, reserved so no other payment takes them.
    const deduct = paySnap.exists && paySnap.data().deductDuesFromTransfers === true;
    const held = deduct
      ? await dues.reserveDues(db, { rid, orderId: id, maxMinor: transferAmount - dues.MIN_TRANSFER_MINOR, t: now() })
      : { ids: [], minor: 0 };

    let created;
    try {
      created = await razorpay.createOrder({
        amount,
        currency,
        receipt: `oi_${rid.slice(-8)}_${id.slice(-16)}_${now().toString(36).slice(-6)}`.slice(0, 40),
        partial_payment: false,
        notes: { rid, orderId: id },
        transfers: [{
          account,
          amount: transferAmount - held.minor,
          currency,
          notes: { rid, orderId: id },
          linked_account_notes: ['rid', 'orderId'],
          on_hold: false,
        }],
      });
    } catch (err) {
      await dues.releaseDues(db, { rid, orderId: id, ids: held.ids });
      throw err;
    }
    if (!created?.id || !RZP_ID_RE.test(created.id)) {
      await dues.releaseDues(db, { rid, orderId: id, ids: held.ids });
      throw new OrderError('unavailable', 'Could not start the payment. Please try again.');
    }

    // Two taps at once: keep whichever Razorpay order was saved first.
    const saved = await db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef(rid, id));
      const cur = snap.data() || {};
      if (cur.razorpayOrderId && cur.razorpayAmountMinor === amount) return cur.razorpayOrderId;
      tx.set(orderRef(rid, id), {
        razorpayOrderId: created.id,
        razorpayAmountMinor: amount,
        razorpayCurrency: currency,
        // Shown on the order: what went to the restaurant and what was kept back.
        restaurantTransfer: (transferAmount - held.minor) / 100,
        duesDeducted: held.minor / 100,
        duesDeductedIds: held.ids,
      }, { merge: true });
      return created.id;
    });
    if (saved !== created.id) await dues.releaseDues(db, { rid, orderId: id, ids: held.ids });
    return reply(saved);
  }

  async function confirmOnlinePayment(request) {
    const { rid, id } = checkIds(request?.rid, request?.orderId);
    const rzpOrderId = String(request?.razorpay_order_id || '');
    const paymentId = String(request?.razorpay_payment_id || '');
    const signature = String(request?.razorpay_signature || '');
    if (!RZP_ID_RE.test(rzpOrderId) || !RZP_ID_RE.test(paymentId) || !/^[a-f0-9]{64}$/.test(signature)) {
      throw new OrderError('invalid-argument', 'The payment details are incomplete.');
    }

    const secret = keySecret();
    if (!secret) throw new OrderError('failed-precondition', 'Online payments are not set up on the server.');
    const expected = crypto.createHmac('sha256', secret).update(`${rzpOrderId}|${paymentId}`).digest('hex');
    if (!sameText(expected, signature)) throw new OrderError('permission-denied', 'The payment could not be verified.');
    return settlePayment({ rid, id, rzpOrderId, paymentId });
  }

  /**
   * The checks and writes shared by the pay page (confirmOnlinePayment) and
   * Razorpay's webhook: the payment is fetched from Razorpay and must match
   * the Razorpay order the server created for this order, its amount,
   * currency and notes, and be captured.
   */
  async function settlePayment({ rid, id, rzpOrderId, paymentId }) {
    const orderSnap = await orderRef(rid, id).get();
    if (!orderSnap.exists || orderSnap.data().placedBy !== 'server') throw new OrderError('not-found', 'We could not find that order.');
    const stored = orderSnap.data();
    if (!stored.razorpayOrderId || stored.razorpayOrderId !== rzpOrderId) {
      throw new OrderError('permission-denied', 'This payment is not for this order.');
    }

    const payment = await razorpay.fetchPayment(paymentId);
    const notes = payment?.notes || {};
    const ok = payment
      && payment.id === paymentId
      && payment.order_id === rzpOrderId
      && Number(payment.amount) === stored.razorpayAmountMinor
      // Once staff marked it paid at the counter the bill may have changed
      // (cash rounding); the payment is then checked against the Razorpay
      // order only, so it can be recorded for a refund.
      && (stored.paymentStatus === 'paid' || Number(payment.amount) === amountDue(stored))
      && String(payment.currency || '').toUpperCase() === String(stored.razorpayCurrency || 'INR').toUpperCase()
      && String(notes.rid || '') === rid
      && String(notes.orderId || '') === id;
    if (!ok) throw new OrderError('permission-denied', 'The payment could not be verified.');
    if (payment.status !== 'captured') throw new OrderError('failed-precondition', 'The payment has not gone through yet. Please wait a moment and try again.');

    const usedRef = db.collection('paymentsUsed').doc(paymentId);
    const customerRef = db.collection('Restaurant').doc(rid).collection('customers').doc(String(stored.phone || '_'));
    const t = now();

    const outcome = await db.runTransaction(async (tx) => {
      const [snap, usedSnap, customerSnap] = await Promise.all([tx.get(orderRef(rid, id)), tx.get(usedRef), tx.get(customerRef)]);
      const current = snap.data() || {};
      const settleHeldDues = await dues.readReservedDues(tx, db, { rid, orderId: id, ids: current.duesDeductedIds });
      if (usedSnap.exists && (usedSnap.data().rid !== rid || usedSnap.data().orderId !== id)) return { error: 'reused' };
      const paidAt = new Date(t).toISOString();
      if (current.paymentStatus === 'paid') {
        if (current.razorpayPaymentId === paymentId || (usedSnap.exists && usedSnap.data().orderId === id)) {
          return current.razorpayPaymentId === paymentId ? { order: current } : { error: 'paid-twice' };
        }
        // Paid at the counter (staff marked it) and then online as well:
        // record the online payment and flag it for a refund.
        tx.set(orderRef(rid, id), {
          needsRefund: true,
          duplicatePayment: {
            razorpayPaymentId: paymentId, razorpayOrderId: rzpOrderId, amount: Number(payment.amount) / 100, at: paidAt, reason: 'paid_twice',
          },
        }, { merge: true });
        tx.set(usedRef, { rid, orderId: id, amount: Number(payment.amount), at: paidAt, needsRefund: true });
        return { error: 'paid-twice' };
      }
      if (String(current.status || '') === 'Cancelled') {
        // The money arrived for an order that was cancelled meanwhile. Record
        // the payment and flag it for a refund; never mark it paid.
        if (current.needsRefund && current.razorpayPaymentId === paymentId) return { error: 'cancelled' };
        tx.set(orderRef(rid, id), {
          paymentStatus: 'refund_due',
          needsRefund: true,
          refundReason: 'paid_after_cancel',
          razorpayOrderId: rzpOrderId,
          razorpayPaymentId: paymentId,
          razorpayMethod: payment.method || null,
          razorpayStatus: payment.status,
          razorpayAmount: Number(payment.amount) / 100,
          razorpayCurrency: payment.currency || null,
          paymentReceivedAt: paidAt,
        }, { merge: true });
        tx.set(usedRef, { rid, orderId: id, amount: Number(payment.amount), at: paidAt, needsRefund: true });
        return { error: 'cancelled' };
      }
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
        // OrderIn's share went through Route with the payment (TODO B4).
        ...dues.collectedFields(current, t),
      };
      tx.set(orderRef(rid, id), fields, { merge: true });
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      const index = pastOrders.findIndex((o) => String(o?.id) === id);
      if (index >= 0) {
        const next = [...pastOrders];
        next[index] = { ...pastOrders[index], ...fields };
        tx.set(customerRef, { pastOrders: next }, { merge: true });
      }
      tx.set(usedRef, { rid, orderId: id, amount: Number(payment.amount), at: paidAt });
      // The staff functions' daily settlement sync (23:30 IST) picks it up
      // from here to record when Razorpay settles it.
      tx.set(db.collection('razorpaySettlementQueue').doc(paymentId), {
        razorpayPaymentId: paymentId,
        razorpayOrderId: rzpOrderId,
        restaurantId: rid,
        customerPhone: String(current.phone || ''),
        orderId: id,
        status: 'pending',
        paymentStatus: payment.status,
        paymentAmount: Number(payment.amount) / 100,
        paymentCurrency: payment.currency || null,
        paymentCreatedAt: payment.created_at ? new Date(Number(payment.created_at) * 1000).toISOString() : paidAt,
        attempts: 0,
        nextAttemptAt: nextSettlementRun(t),
        createdAt: new Date(t),
        updatedAt: new Date(t),
      }, { merge: true });
      settleHeldDues({ paymentId, at: t });
      return { order: { ...current, ...fields } };
    });

    switch (outcome.error) {
      case undefined: {
        const { phone: _p, source: _s, copiedFrom: _c, ...order } = outcome.order;
        return { order };
      }
      case 'paid-twice': throw new OrderError('failed-precondition', 'This order was already paid. Your online payment is recorded and will be refunded.');
      case 'cancelled': throw new OrderError('failed-precondition', 'This order was cancelled before the payment arrived. Your payment is recorded and will be refunded.');
      default: throw new OrderError('permission-denied', 'This payment was already used for another order.');
    }
  }

  /**
   * Admins only: the restaurant's Razorpay Route linked account
   * (Restaurant/{rid}/private/payments, which no browser can read or write).
   * An empty routeAccountId removes it: online payment is then refused.
   */
  const payoutRef = (rid) => db.collection('Restaurant').doc(rid).collection('private').doc('payments');
  const requireAdmin = (caller) => {
    if (!caller || caller.admin !== true) throw new OrderError('permission-denied', 'Only an OrderIn admin can do this.');
  };

  async function getRouteAccount(request) {
    requireAdmin(request?.caller);
    const { rid } = checkIds(request?.rid, '_');
    const snap = await payoutRef(rid).get();
    const d = snap.exists ? snap.data() : {};
    return {
      rid,
      routeAccountId: String(d.routeAccountId || ''),
      name: String(d.name || ''),
      deductDuesFromTransfers: d.deductDuesFromTransfers === true,
      updatedAt: d.updatedAt || null,
    };
  }

  async function setRouteAccount(request) {
    requireAdmin(request?.caller);
    const { rid } = checkIds(request?.rid, '_');
    const routeAccountId = String(request?.routeAccountId || '').trim();
    const name = String(request?.name || '').trim().slice(0, 80);
    if (routeAccountId && !ACC_RE.test(routeAccountId)) {
      throw new OrderError('invalid-argument', 'A Razorpay linked account ID looks like acc_XXXXXXXXXXXXXX.');
    }
    const deductDuesFromTransfers = request?.deductDuesFromTransfers === true;
    await payoutRef(rid).set({
      routeAccountId,
      name,
      deductDuesFromTransfers,
      updatedAt: new Date(now()).toISOString(),
      updatedBy: String(request.caller.email || request.caller.uid || 'admin'),
    }, { merge: true });
    return { rid, routeAccountId, name, deductDuesFromTransfers };
  }

  /**
   * Razorpay webhook (payment.captured / order.paid): marks the order paid
   * even when the diner closed the page. The body must carry Razorpay's
   * X-Razorpay-Signature (HMAC-SHA256 of the raw body with the webhook
   * secret). Each event is handled once (webhookEvents/{eventId}).
   * Returns { status, result } for the HTTP reply.
   */
  async function handleWebhook({ rawBody, signature, eventId }) {
    const secret = webhookSecret();
    if (!secret) return { status: 503, result: 'webhook secret not set' };
    const expected = crypto.createHmac('sha256', secret).update(rawBody || '').digest('hex');
    if (!sameText(expected, String(signature || ''))) return { status: 400, result: 'bad signature' };

    let event;
    try { event = JSON.parse(String(rawBody)); } catch { return { status: 400, result: 'bad body' }; }
    const kind = String(event?.event || '');
    if (!['payment.captured', 'order.paid'].includes(kind)) return { status: 200, result: `ignored ${kind}` };

    const eventRef = eventId ? db.collection('webhookEvents').doc(String(eventId).slice(0, 100)) : null;
    if (eventRef && (await eventRef.get()).exists) return { status: 200, result: 'already handled' };

    const p = event?.payload?.payment?.entity || {};
    const notes = p.notes || {};
    const paymentId = String(p.id || '');
    const rzpOrderId = String(p.order_id || event?.payload?.order?.entity?.id || '');
    let result;
    if (!RZP_ID_RE.test(paymentId) || !RZP_ID_RE.test(rzpOrderId) || !notes.rid || !notes.orderId) {
      result = 'not an OrderIn payment';
    } else {
      try {
        const { rid, id } = checkIds(notes.rid, notes.orderId);
        await settlePayment({ rid, id, rzpOrderId, paymentId });
        result = 'paid';
      } catch (err) {
        // Nothing Razorpay can fix by retrying: record it and say OK.
        result = `${err.code || 'error'}: ${err.message}`;
      }
    }
    if (eventRef) await eventRef.set({ event: kind, paymentId, rzpOrderId, result, at: new Date(now()).toISOString() });
    return { status: 200, result };
  }

  return { createPaymentOrder, confirmOnlinePayment, getRouteAccount, setRouteAccount, handleWebhook };
}

/** Razorpay's REST API with the platform key (Node 22 fetch). */
function razorpayClient({ keyId, keySecret, fetchImpl = globalThis.fetch }) {
  const call = async (path, init = {}) => {
    const auth = Buffer.from(`${keyId()}:${keySecret()}`).toString('base64');
    const res = await fetchImpl(`https://api.razorpay.com/v1/${path}`, {
      ...init,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new OrderError('unavailable', 'Could not reach Razorpay. Please try again.');
    return res.json();
  };
  return {
    createOrder: (body) => call('orders', { method: 'POST', body: JSON.stringify(body) }),
    fetchPayment: (id) => call(`payments/${encodeURIComponent(id)}`),
  };
}

module.exports = { createOnlinePaymentService, razorpayClient, amountDue, nextSettlementRun };
