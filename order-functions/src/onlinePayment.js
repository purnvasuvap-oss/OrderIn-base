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
 * A table tab's bill (post-paid, tabs.js) is paid the same way: the page
 * sends { rid, sessionId, billId } instead of orderId. loadPayable() is the
 * one place that turns either into the document to pay, so the amount, Route
 * split, idempotency and refund checks are shared. A paid bill marks every
 * round on it paid and the tab paid.
 *
 * Nothing here trusts an amount, restaurant or phone sent by a browser.
 */

const crypto = require('crypto');
const { OrderError } = require('./errors');
const dues = require('./platformDues');
const { prepareInvoice, readBillingConfig } = require('./invoice');
const { createTabService, publicBill } = require('./tabs');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const RZP_ID_RE = /^(order|pay)_[A-Za-z0-9]{6,40}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const TAB_ROUND_TEXT = 'This order is on your table tab. Pay for it with the tab\'s bill.';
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
function createOnlinePaymentService({ db, keySecret, keyId = () => '', webhookSecret = () => '', razorpay, engine = null, now = () => Date.now() }) {
  const orderRef = (rid, id) => db.collection('Restaurant').doc(rid).collection('orders').doc(id);
  const tabService = createTabService({ db, engine, now });

  /**
   * What a payment is for: one order { rid, orderId }, or a table tab's bill
   * { rid, sessionId, billId }. Checks the IDs only.
   */
  function payableFor(request) {
    const billId = request?.billId;
    if (billId == null || billId === '') {
      const { rid, id } = checkIds(request?.rid, request?.orderId);
      return { rid, id, kind: 'order', ref: orderRef(rid, id), notes: { rid, orderId: id } };
    }
    const rid = String(request?.rid || '');
    const sessionId = String(request?.sessionId || '');
    const id = String(billId);
    if (!RID_RE.test(rid) || !ID_RE.test(sessionId) || !ID_RE.test(id)) throw new OrderError('invalid-argument', 'Unknown bill.');
    const ref = db.collection('Restaurant').doc(rid).collection('tableSessions').doc(sessionId).collection('bills').doc(id);
    return { rid, id, sessionId, kind: 'bill', ref, notes: { rid, sessionId, billId: id } };
  }
  const notFound = (p) => new OrderError('not-found', p.kind === 'bill' ? 'We could not find that bill.' : 'We could not find that order.');
  /** Only what the server itself made (orders placed by the server, bills from createBill). */
  const serverMade = (snap) => snap.exists && snap.data().placedBy === 'server';
  /** Cancelled order, or a bill that was replaced or written off. */
  const isCancelled = (p, d) => (p.kind === 'bill'
    ? ['superseded', 'walkout', 'void'].includes(String(d.status || ''))
    : String(d.status || '') === 'Cancelled');
  const notesMatch = (p, notes) => String(notes.rid || '') === p.rid && (p.kind === 'bill'
    ? String(notes.billId || '') === p.id && String(notes.sessionId || '') === p.sessionId
    : String(notes.orderId || '') === p.id && !notes.billId);
  /** An order that is a round on a pay-later tab (paid only through the tab's bill). */
  const isTabRound = (p, d) => p.kind === 'order' && (d.paymentStatus === 'on_tab' || Boolean(d.sessionId));
  const usedBy = (p) => (p.kind === 'bill' ? { rid: p.rid, sessionId: p.sessionId, billId: p.id } : { rid: p.rid, orderId: p.id });
  const usedMatches = (p, used) => used.rid === p.rid && (p.kind === 'bill' ? used.billId === p.id : used.orderId === p.id && !used.billId);

  /** The ONE loader (from payableFor's result, never browser data) for createPaymentOrder, confirmOnlinePayment, settlePayment and the webhook. */
  async function loadPayable(p) {
    const snap = await p.ref.get();
    if (!serverMade(snap)) throw notFound(p);
    return { p, data: snap.data() };
  }

  async function createPaymentOrder(request) {
    const { p, data: order } = await loadPayable(payableFor(request));
    const { rid, id } = p;
    const rest = db.collection('Restaurant').doc(rid);
    const [paySnap, restSnap] = await db.getAll(rest.collection('private').doc('payments'), rest);
    if (order.paymentStatus === 'paid') throw new OrderError('failed-precondition', `This ${p.kind} is already paid.`);
    // A round on a pay-later table tab is paid only with the tab's bill.
    if (isTabRound(p, order)) throw new OrderError('failed-precondition', TAB_ROUND_TEXT);
    if (isCancelled(p, order)) {
      throw new OrderError('failed-precondition', p.kind === 'bill' ? 'This bill was replaced. Please ask for the bill again.' : 'This order was cancelled.');
    }
    if (p.kind === 'bill' ? order.paymentMethod !== 'Online' : (order.paymentMethod && order.paymentMethod !== 'Online')) {
      throw new OrderError('failed-precondition', `This ${p.kind} is not set to be paid online.`);
    }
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
    if (!(transferAmount > 0) || transferAmount > amount) throw new OrderError('failed-precondition', `This ${p.kind} cannot be paid online.`);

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
        notes: p.notes,
        transfers: [{
          account,
          amount: transferAmount - held.minor,
          currency,
          notes: p.notes,
          linked_account_notes: Object.keys(p.notes),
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
      const snap = await tx.get(p.ref);
      const cur = snap.data() || {};
      if (cur.razorpayOrderId && cur.razorpayAmountMinor === amount) return cur.razorpayOrderId;
      tx.set(p.ref, {
        // A tab's bill: when the payment started (tabWatcher retires it after 30 minutes).
        ...(p.kind === 'bill' ? { razorpayStartedAtMs: now() } : {}),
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
    const p = payableFor(request);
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
    return settlePayment({ p, rzpOrderId, paymentId });
  }

  /**
   * The checks and writes shared by the pay page (confirmOnlinePayment) and
   * Razorpay's webhook: the payment is fetched from Razorpay and must match
   * the Razorpay order the server created for this order, its amount,
   * currency and notes, and be captured.
   */
  async function settlePayment({ p, rzpOrderId, paymentId }) {
    const { data: stored } = await loadPayable(p);
    const { rid, id } = p;
    const what = p.kind;
    // A Razorpay order retired when the diner changed the payment method
    // (Fix 8): a genuine payment against it is recorded for a refund.
    const previous = (Array.isArray(stored.previousRazorpayOrders) ? stored.previousRazorpayOrders : [])
      .find((p) => p && p.id === rzpOrderId);
    const isCurrent = Boolean(stored.razorpayOrderId) && stored.razorpayOrderId === rzpOrderId;
    if (!isCurrent && !previous) {
      throw new OrderError('permission-denied', `This payment is not for this ${what}.`);
    }

    const payment = await razorpay.fetchPayment(paymentId);
    const notes = payment?.notes || {};
    const genuine = payment
      && payment.id === paymentId
      && payment.order_id === rzpOrderId
      && Number(payment.amount) === (isCurrent ? stored.razorpayAmountMinor : Number(previous.amountMinor))
      && String(payment.currency || '').toUpperCase() === String(stored.razorpayCurrency || 'INR').toUpperCase()
      && notesMatch(p, notes);
    if (!genuine) throw new OrderError('permission-denied', 'The payment could not be verified.');
    if (payment.status !== 'captured') throw new OrderError('failed-precondition', 'The payment has not gone through yet. Please wait a moment and try again.');
    // Real money for this order, but not for the bill as it stands now (the
    // diner switched method, or the bill changed). Once staff marked it paid
    // at the counter the payment is checked against the Razorpay order only.
    const matchesBill = isCurrent && (stored.paymentStatus === 'paid' || Number(payment.amount) === amountDue(stored));

    const usedRef = db.collection('paymentsUsed').doc(paymentId);
    const rest = db.collection('Restaurant').doc(rid);
    const customerRef = p.kind === 'order' ? rest.collection('customers').doc(String(stored.phone || '_')) : null;
    const ref = p.ref;
    const t = now();
    const config = engine ? await readBillingConfig(rest, engine) : null;

    const outcome = await db.runTransaction(async (tx) => {
      const [snap, usedSnap, customerSnap] = await Promise.all([tx.get(ref), tx.get(usedRef), customerRef ? tx.get(customerRef) : null]);
      const current = snap.data() || {};
      // A tab's bill: the diners' copies of its rounds are marked paid too.
      const billCustomers = p.kind === 'bill' ? await tabService.readCustomers(tx, rid, current.phones) : [];
      const settleHeldDues = await dues.readReservedDues(tx, db, { rid, orderId: id, ids: current.duesDeductedIds });
      const invoice = await prepareInvoice(tx, rest, config, engine, t);
      if (usedSnap.exists && !usedMatches(p, usedSnap.data())) return { error: 'reused' };
      const paidAt = new Date(t).toISOString();
      if (current.paymentStatus === 'paid') {
        if (current.razorpayPaymentId === paymentId || (usedSnap.exists && usedMatches(p, usedSnap.data()))) {
          return current.razorpayPaymentId === paymentId ? { order: current } : { error: 'paid-twice' };
        }
        // Paid at the counter (staff marked it) and then online as well:
        // record the online payment and flag it for a refund.
        tx.set(ref, {
          needsRefund: true,
          duplicatePayment: {
            razorpayPaymentId: paymentId, razorpayOrderId: rzpOrderId, amount: Number(payment.amount) / 100, at: paidAt, reason: 'paid_twice',
          },
        }, { merge: true });
        tx.set(usedRef, { ...usedBy(p), amount: Number(payment.amount), at: paidAt, needsRefund: true });
        return { error: 'paid-twice' };
      }
      if (isCancelled(p, current)) {
        // The money arrived for an order that was cancelled meanwhile. Record
        // the payment and flag it for a refund; never mark it paid.
        if (current.needsRefund && current.razorpayPaymentId === paymentId) return { error: 'cancelled' };
        tx.set(ref, {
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
        tx.set(usedRef, { ...usedBy(p), amount: Number(payment.amount), at: paidAt, needsRefund: true });
        return { error: 'cancelled' };
      }
      if (isTabRound(p, current)) {
        // Money for one round of a pay-later tab (e.g. an old Razorpay order):
        // never mark the round paid on its own, or the tab bill would charge
        // it again. Record it for a refund, like a bill-changed payment.
        if (usedSnap.exists) return { error: 'on-tab' };
        tx.set(ref, {
          needsRefund: true,
          mismatchedPayments: [...(Array.isArray(current.mismatchedPayments) ? current.mismatchedPayments : []), {
            razorpayPaymentId: paymentId,
            razorpayOrderId: rzpOrderId,
            amount: Number(payment.amount) / 100,
            billTotal: null,
            at: paidAt,
            reason: 'on_tab',
          }],
        }, { merge: true });
        tx.set(usedRef, { ...usedBy(p), amount: Number(payment.amount), at: paidAt, needsRefund: true, reason: 'on_tab' });
        return { error: 'on-tab' };
      }
      if (!matchesBill) {
        // Genuine payment that no longer matches the bill: never mark the
        // order paid with it; record it so staff refund it (Fix 8).
        if (usedSnap.exists) return { error: 'mismatch' };
        tx.set(ref, {
          needsRefund: true,
          mismatchedPayments: [...(Array.isArray(current.mismatchedPayments) ? current.mismatchedPayments : []), {
            razorpayPaymentId: paymentId,
            razorpayOrderId: rzpOrderId,
            amount: Number(payment.amount) / 100,
            billTotal: Number.isFinite(amountDue(current)) ? amountDue(current) / 100 : null,
            at: paidAt,
            reason: 'bill_changed',
          }],
        }, { merge: true });
        tx.set(usedRef, { ...usedBy(p), amount: Number(payment.amount), at: paidAt, needsRefund: true, reason: 'bill_changed' });
        return { error: 'mismatch' };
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
        // Tax invoice number, when the restaurant turned invoices on (TODO F1).
        ...invoice.assign(current),
      };
      if (p.kind === 'bill') {
        fields.status = 'paid';
        tx.set(ref, fields, { merge: true });
        tabService.markTabPaid(tx, {
          rid,
          sessionRef: ref.parent.parent,
          bill: { ...current, ...fields },
          customerSnaps: billCustomers,
          fields: { paymentMethod: 'Online', PaymentMethod: 'Online', paidAt, paidVia: 'razorpay-verified', razorpayPaymentId: paymentId },
          t,
          by: 'razorpay',
        });
      } else {
        tx.set(ref, fields, { merge: true });
        const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
        const index = pastOrders.findIndex((o) => String(o?.id) === id);
        if (index >= 0) {
          const next = [...pastOrders];
          next[index] = { ...pastOrders[index], ...fields };
          tx.set(customerRef, { pastOrders: next }, { merge: true });
        }
      }
      tx.set(usedRef, { ...usedBy(p), amount: Number(payment.amount), at: paidAt });
      // The staff functions' daily settlement sync (23:30 IST) picks it up
      // from here to record when Razorpay settles it.
      tx.set(db.collection('razorpaySettlementQueue').doc(paymentId), {
        razorpayPaymentId: paymentId,
        razorpayOrderId: rzpOrderId,
        restaurantId: rid,
        customerPhone: String(current.phone || (Array.isArray(current.phones) ? current.phones[0] : '') || ''),
        orderId: id,
        ...(p.kind === 'bill' ? { billId: id, sessionId: p.sessionId } : {}),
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
        if (p.kind === 'bill') return { bill: publicBill(outcome.order) };
        const { phone: _p, source: _s, copiedFrom: _c, ...order } = outcome.order;
        return { order };
      }
      case 'paid-twice': throw new OrderError('failed-precondition', `This ${what} was already paid. Your online payment is recorded and will be refunded.`);
      case 'on-tab': throw new OrderError('failed-precondition', `${TAB_ROUND_TEXT} Your online payment is recorded and will be refunded.`);
      case 'mismatch': throw new OrderError('failed-precondition', 'Your bill changed after this payment was started, so it was not used. Your payment is recorded and will be refunded.');
      case 'cancelled': throw new OrderError('failed-precondition', p.kind === 'bill'
        ? 'This bill was replaced before the payment arrived. Your payment is recorded and will be refunded.'
        : 'This order was cancelled before the payment arrived. Your payment is recorded and will be refunded.');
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
   * Razorpay webhook (TODO A8, F4). The body must carry Razorpay's
   * X-Razorpay-Signature (HMAC-SHA256 of the raw body with the webhook
   * secret, compared with timingSafeEqual). Events:
   *   payment.captured, order.paid: mark the order paid (same checks as
   *     confirmOnlinePayment), even when the diner closed the page;
   *   payment.failed: note the failure on the still-unpaid order;
   *   refund.processed: record the refund on the order it paid for.
   * Each event is handled once: webhookEvents/{eventId} is created before
   * the work (create() fails if another delivery got there first), and
   * removed again if the work crashes, so Razorpay's retry runs it.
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
    const handlers = { 'payment.captured': onCaptured, 'order.paid': onCaptured, 'payment.failed': onFailed, 'refund.processed': onRefund };
    if (!handlers[kind]) return { status: 200, result: `ignored ${kind}` };

    const eventRef = eventId ? db.collection('webhookEvents').doc(String(eventId).slice(0, 100)) : null;
    if (eventRef) {
      try {
        await eventRef.create({ event: kind, status: 'processing', at: new Date(now()).toISOString() });
      } catch (err) {
        if (err?.code === 6 || /already exists/i.test(String(err?.message))) return { status: 200, result: 'already handled' };
        throw err;
      }
    }
    let result;
    try {
      result = await handlers[kind](event);
    } catch (err) {
      if (isRetryable(err, isFresh(event))) {
        // Might work later: forget the event so Razorpay's retry runs it.
        if (eventRef) await eventRef.delete().catch(() => {});
        return { status: 500, result: `retry later: ${err.code}` };
      }
      if (err instanceof OrderError) {
        // Nothing Razorpay can fix by retrying: record it and say OK.
        result = { text: `${err.code}: ${err.message}`, info: {} };
      } else {
        if (eventRef) await eventRef.delete().catch(() => {});
        throw err; // 500: Razorpay retries
      }
    }
    if (eventRef) await eventRef.set({ status: 'done', result: result.text, ...result.info }, { merge: true });
    return { status: 200, result: result.text };
  }

  /**
   * Refusals Razorpay should retry (status 500, the event record removed):
   * Razorpay itself unavailable, the payment not captured yet, or the order
   * not saved yet. "Not saved yet" only while the payment is under
   * 10 minutes old (FINAL_CHECK N3): an order that is still missing after
   * that was deleted or is not ours, and retrying it for a day helps no one.
   * Anything else is permanent: recorded, answered 200.
   */
  const NOT_FOUND_RETRY_MS = 10 * 60 * 1000;
  const isFresh = (event) => {
    const sec = Number(event?.payload?.payment?.entity?.created_at || event?.created_at);
    return sec > 0 && now() - sec * 1000 < NOT_FOUND_RETRY_MS;
  };
  const isRetryable = (err, fresh = true) => err instanceof OrderError && (
    err.code === 'unavailable'
    || (err.code === 'not-found' && fresh)
    || (err.code === 'failed-precondition' && /not gone through yet/i.test(String(err.message))));

  /** The order or tab bill a Razorpay payment's notes point at, or null. */
  const ourPayable = (payment) => {
    const notes = payment?.notes || {};
    if (!notes.rid || !(notes.orderId || notes.billId)) return null;
    try {
      return payableFor(notes.billId
        ? { rid: notes.rid, sessionId: notes.sessionId, billId: notes.billId }
        : { rid: notes.rid, orderId: notes.orderId });
    } catch { return null; }
  };

  async function onCaptured(event) {
    const p = event?.payload?.payment?.entity || {};
    const paymentId = String(p.id || '');
    const rzpOrderId = String(p.order_id || event?.payload?.order?.entity?.id || '');
    const info = { paymentId, rzpOrderId };
    const payable = ourPayable(p);
    if (!RZP_ID_RE.test(paymentId) || !RZP_ID_RE.test(rzpOrderId) || !payable) return { text: 'not an OrderIn payment', info };
    try {
      await settlePayment({ p: payable, rzpOrderId, paymentId });
    } catch (err) {
      if (isRetryable(err)) throw err; // handleWebhook decides: 500 (Razorpay retries) or recorded
      if (err instanceof OrderError) return { text: `${err.code}: ${err.message}`, info };
      throw err;
    }
    return { text: 'paid', info };
  }

  /** A failed attempt: the order stays unpaid; staff see why on the order. */
  async function onFailed(event) {
    const p = event?.payload?.payment?.entity || {};
    const paymentId = String(p.id || '');
    const info = { paymentId };
    const payable = ourPayable(p);
    if (!RZP_ID_RE.test(paymentId) || !payable) return { text: 'not an OrderIn payment', info };
    const ref = payable.ref;
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().placedBy !== 'server') return 'no such order';
      if (String(snap.data().paymentStatus || 'unpaid') !== 'unpaid') return 'order already settled';
      tx.update(ref, {
        lastPaymentFailure: {
          paymentId,
          reason: String(p.error_description || p.error_reason || 'Payment failed').slice(0, 200),
          code: String(p.error_code || '').slice(0, 60),
          at: new Date(now()).toISOString(),
        },
      });
      return 'failure noted';
    });
    return { text: outcome, info };
  }

  /**
   * A refund went through (e.g. a duplicate payment refunded from the
   * Razorpay dashboard). Found through paymentsUsed/{paymentId}; adds it to
   * the order's refunds once and clears needsRefund when the whole
   * duplicate payment is back with the diner.
   */
  async function onRefund(event) {
    const r = event?.payload?.refund?.entity || {};
    const refundId = String(r.id || '');
    const paymentId = String(r.payment_id || event?.payload?.payment?.entity?.id || '');
    const amountMinor = Number(r.amount) || 0;
    const info = { paymentId, refundId };
    if (!RZP_ID_RE.test(paymentId) || !refundId) return { text: 'not an OrderIn refund', info };
    const usedRef = db.collection('paymentsUsed').doc(paymentId);
    const outcome = await db.runTransaction(async (tx) => {
      const used = await tx.get(usedRef);
      if (!used.exists) return 'not an OrderIn payment';
      const u = used.data();
      let ref;
      try {
        ref = (u.billId ? payableFor({ rid: u.rid, sessionId: u.sessionId, billId: u.billId }) : payableFor({ rid: u.rid, orderId: u.orderId })).ref;
      } catch { return 'no such order'; }
      const snap = await tx.get(ref);
      if (!snap.exists) return 'no such order';
      const order = snap.data();
      const refunds = Array.isArray(order.refunds) ? order.refunds : [];
      if (refunds.some((x) => x.refundId === refundId)) return 'already recorded';
      const entry = { refundId, paymentId, amount: amountMinor / 100, at: new Date(now()).toISOString() };
      const refundedForPayment = refunds.filter((x) => x.paymentId === paymentId).reduce((t, x) => t + Math.round(x.amount * 100), 0) + amountMinor;
      const paidMinor = Number(used.data().amount) || 0;
      const fully = paidMinor > 0 && refundedForPayment >= paidMinor;
      const fields = { refunds: [...refunds, entry], refundedAmount: Math.round(((Number(order.refundedAmount) || 0) * 100 + amountMinor)) / 100 };
      if (fully && used.data().needsRefund) {
        tx.update(usedRef, { needsRefund: false, refundedAt: entry.at });
        if (order.duplicatePayment?.razorpayPaymentId === paymentId || order.razorpayPaymentId === paymentId) fields.needsRefund = false;
      }
      tx.update(ref, fields);
      return fully ? 'refund recorded (full)' : 'refund recorded (part)';
    });
    return { text: outcome, info };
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
