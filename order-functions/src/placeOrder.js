'use strict';

/**
 * Places a diner's order on the server: prices come from the menu, the bill
 * from the shared billing engine, the order number from the daily counter,
 * all in one transaction. The diner's browser only says what they want.
 *
 * Writes the order where the apps read it today (customers/{phone}.pastOrders)
 * and also as Restaurant/{rid}/orders/{orderId} (see
 * scripts/migrations/copy-orders-to-documents.js).
 *
 * Counter codes (Cash/Card): the code goes to Restaurant/{rid}/counterCodes/{orderId},
 * which only staff can read, never into the diner's own records. The cashier
 * reads it out after taking the money; the diner types it in and
 * confirmCounterCode marks the order paid. The diner's phone never sees the
 * right answer and never writes "paid" itself.
 */

const crypto = require('crypto');
const { currentPrice, resolveOptions, isUnavailable } = require('./pricing');

class OrderError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const TABLE_RE = /^[A-Za-z0-9 _-]{1,20}$/;
const MAX_LINES = 60;
const MAX_QTY = 99;
const MAX_CODE_TRIES = 5;
const CODE_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** DDMMYY in India time, as the apps' displayOrderIdGenerator uses. */
function dateKeyIST(ms) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { key: `${get('day')}${get('month')}${get('year')}`, iso: new Date(ms).toISOString().slice(0, 10) };
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Staff-only record of a Cash/Card counter code. expiresAt is for a TTL policy. */
const codeRecord = (code, phone, t) => ({
  code, phone, tries: 0, createdAtMs: t, expiresAt: new Date(t + CODE_LIFETIME_MS),
});

const billRecord = (bill) => ({
  lines: bill.lines,
  currency: bill.currency,
  paymentMethod: bill.paymentMethod,
  platformFee: bill.platformFee,
  platformFeeTax: bill.platformFeeTax || 0,
  restaurantAmount: bill.restaurantAmount,
  total: bill.total,
});

/** An order line as saved: what staff screens read, plus what re-billing needs. */
const itemForOrder = ({ id, name, price, quantity, instructions, selectedOptions, extraCharges }) => ({
  id,
  name,
  price,
  effectivePrice: price,
  quantity,
  instructions,
  ...(selectedOptions.length
    ? {
      selectedOptions,
      // The shape the Olive staff app reads.
      customizations: selectedOptions.map((o) => ({ label: o.group, option: o.label, price: o.price })),
    }
    : {}),
  ...(extraCharges.length ? { extraCharges } : {}),
});

function cleanRequest({ rid, items, paymentMethod, tableNo, confirmFirst }, methods) {
  if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
  // confirmFirst (Olive): staff confirm the order before the diner picks how to pay.
  const noMethodYet = confirmFirst === true && (paymentMethod == null || paymentMethod === '');
  if (!noMethodYet && !methods.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');
  const table = String(tableNo ?? '1').trim() || '1';
  if (!TABLE_RE.test(table)) throw new OrderError('invalid-argument', 'Unknown table.');
  if (!Array.isArray(items) || items.length === 0) throw new OrderError('invalid-argument', 'Your cart is empty.');
  if (items.length > MAX_LINES) throw new OrderError('invalid-argument', 'Too many dishes in one order.');
  const lines = items.map((it) => {
    const id = String(it?.id ?? '');
    const quantity = Number(it?.quantity);
    if (!id || id.includes('/') || id.length > 200) throw new OrderError('invalid-argument', 'A dish in your cart is not on the menu.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
      throw new OrderError('invalid-argument', 'Check the quantities in your cart.');
    }
    return {
      id,
      quantity,
      instructions: String(it?.instructions ?? '').slice(0, 200),
      selectedOptions: Array.isArray(it?.selectedOptions) ? it.selectedOptions.slice(0, 10) : [],
    };
  });
  return { rid, table, lines };
}

/**
 * @param deps.db          firebase-admin Firestore
 * @param deps.FieldValue  admin.firestore.FieldValue
 * @param deps.engine      the billing engine module (billingEngine.mjs)
 * @param deps.now         () => ms
 */
function createOrderService({ db, FieldValue, engine, now = () => Date.now(), randomCode = () => String(crypto.randomInt(0, 10000)).padStart(4, '0') }) {
  async function placeOrder({ caller, ...request }) {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again to place your order.');
    const { rid, table, lines } = cleanRequest(request, engine.PAYMENT_METHODS);
    const confirmFirst = request.confirmFirst === true;
    const method = engine.PAYMENT_METHODS.includes(request.paymentMethod) ? request.paymentMethod : null;
    const t = now();

    const rest = db.collection('Restaurant').doc(rid);
    const [restSnap, billingSnap, ...menuSnaps] = await db.getAll(
      rest,
      rest.collection('settings').doc('billing'),
      ...lines.map((l) => rest.collection('menu').doc(l.id)),
    );
    if (!restSnap.exists) throw new OrderError('not-found', 'Unknown restaurant.');
    const r = restSnap.data() || {};
    if (String(r.status || 'Active') === 'Off' || r.acceptingOrders === false) {
      throw new OrderError('failed-precondition', 'The restaurant is not taking orders right now.');
    }

    const priced = lines.map((line, i) => {
      const snap = menuSnaps[i];
      if (!snap.exists) throw new OrderError('failed-precondition', 'A dish in your cart is no longer on the menu.');
      const item = snap.data() || {};
      if (isUnavailable(item)) throw new OrderError('failed-precondition', `${item.name || 'A dish'} is not available right now.`);
      const options = resolveOptions(item, line.selectedOptions);
      if (!options) throw new OrderError('failed-precondition', `An option for ${item.name || 'a dish'} has changed. Please add it again.`);
      const unit = round2(currentPrice(item, t) + options.reduce((s, o) => s + o.price, 0));
      return {
        id: line.id,
        name: String(item.name || ''),
        price: unit,
        effectivePrice: unit,
        quantity: line.quantity,
        instructions: line.instructions,
        selectedOptions: options,
        extraCharges: Array.isArray(item.extraCharges) ? item.extraCharges : [],
      };
    });

    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const bill = engine.computeBill(priced, config, { paymentMethod: method, source: 'customer' });
    const taxes = round2(bill.total - bill.itemsSubtotal);
    const verificationCode = method === 'Cash' || method === 'Card' ? randomCode() : null;
    const { key: dateKey, iso } = dateKeyIST(t);
    const createdAt = new Date(t).toISOString();

    const counterRef = rest.collection('dailyOrderCounters').doc(dateKey);
    const customerRef = rest.collection('customers').doc(phone);

    const order = await db.runTransaction(async (tx) => {
      const [counterSnap, customerSnap] = await Promise.all([tx.get(counterRef), tx.get(customerRef)]);
      const seq = (counterSnap.exists ? Number(counterSnap.data().count) || 0 : 0) + 1;
      const id = `ORD-${dateKey}${seq}`;
      const saved = {
        id,
        items: priced.map(itemForOrder),
        subtotal: bill.itemsSubtotal,
        taxes,
        total: bill.total,
        platformFee: bill.platformFee,
        restaurantAmount: bill.restaurantAmount,
        bill: billRecord(bill),
        paymentMethod: method || '',
        status: 'Pending',
        tableNo: table,
        time: createdAt,
        createdAt,
        createdAtMs: t,
        paymentStatus: 'unpaid',
        verificationCode: null,
        ...(verificationCode ? { counterCode: 'server' } : {}),
        OnlinePayMethod: '',
        placedBy: 'server',
        ...(confirmFirst ? { awaitingConfirmation: true } : {}),
      };
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      tx.set(counterRef, { count: seq, date: iso, lastUpdated: createdAt }, { merge: true });
      tx.set(customerRef, { phone, pastOrders: [...pastOrders, saved], lastOrderAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(rest.collection('orders').doc(id), { ...saved, phone, source: 'customer', copiedFrom: 'placeOrder' });
      if (verificationCode) tx.set(rest.collection('counterCodes').doc(id), codeRecord(verificationCode, phone, t));
      return saved;
    });
    return { order };
  }

  /**
   * Olive's second step: the diner picks how to pay for an order staff have
   * confirmed. The bill is worked out again from the saved (server-priced)
   * lines for that payment method; nothing the browser says about money is used.
   */
  async function choosePayment({ caller, rid, orderId, paymentMethod }) {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again.');
    if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    if (!engine.PAYMENT_METHODS.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');
    const id = String(orderId || '');
    if (!id || id.includes('/') || id.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');

    const rest = db.collection('Restaurant').doc(rid);
    const customerRef = rest.collection('customers').doc(phone);
    const billingSnap = await rest.collection('settings').doc('billing').get();
    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const verificationCode = paymentMethod === 'Cash' || paymentMethod === 'Card' ? randomCode() : null;

    const order = await db.runTransaction(async (tx) => {
      const snap = await tx.get(customerRef);
      const pastOrders = snap.exists && Array.isArray(snap.data().pastOrders) ? snap.data().pastOrders : [];
      const index = pastOrders.findIndex((o) => String(o?.id) === id);
      if (index < 0) throw new OrderError('not-found', 'We could not find that order.');
      const current = pastOrders[index];
      if (current.placedBy !== 'server') throw new OrderError('failed-precondition', 'This order was not priced by the server.');
      if (String(current.paymentStatus || 'unpaid') !== 'unpaid') throw new OrderError('failed-precondition', 'This order is already paid.');
      const bill = engine.computeBill(current.items || [], config, { paymentMethod, source: 'customer' });
      const updated = {
        ...current,
        paymentMethod,
        subtotal: bill.itemsSubtotal,
        taxes: round2(bill.total - bill.itemsSubtotal),
        total: bill.total,
        platformFee: bill.platformFee,
        restaurantAmount: bill.restaurantAmount,
        bill: billRecord(bill),
        verificationCode: null,
        counterCode: verificationCode ? 'server' : null,
        awaitingConfirmation: false,
      };
      const next = [...pastOrders];
      next[index] = updated;
      tx.set(customerRef, { pastOrders: next }, { merge: true });
      tx.set(rest.collection('orders').doc(id), { ...updated, phone }, { merge: true });
      const codeRef = rest.collection('counterCodes').doc(id);
      if (verificationCode) tx.set(codeRef, codeRecord(verificationCode, phone, now()));
      else tx.delete(codeRef);
      return updated;
    });
    return { order };
  }

  /**
   * The diner types the code the cashier read out. Right code: the order is
   * marked paid (both copies) and the code is used up. Five wrong tries and
   * the code is locked; staff can still mark the order paid themselves.
   */
  async function confirmCounterCode({ caller, rid, orderId, code }) {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again.');
    if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    const id = String(orderId || '');
    if (!id || id.includes('/') || id.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');
    const entered = String(code ?? '').replace(/\D/g, '');
    if (entered.length !== 4) throw new OrderError('invalid-argument', 'Enter the 4-digit code from the counter.');

    const rest = db.collection('Restaurant').doc(rid);
    const codeRef = rest.collection('counterCodes').doc(id);
    const customerRef = rest.collection('customers').doc(phone);
    const t = now();

    const outcome = await db.runTransaction(async (tx) => {
      const [codeSnap, customerSnap] = await Promise.all([tx.get(codeRef), tx.get(customerRef)]);
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      const index = pastOrders.findIndex((o) => String(o?.id) === id);
      if (index < 0) return { error: 'not-found' };
      if (String(pastOrders[index].paymentStatus || 'unpaid') === 'paid') return { order: pastOrders[index] };
      if (!codeSnap.exists) return { error: 'no-code' };
      const record = codeSnap.data();
      if (record.phone !== phone) return { error: 'not-found' };
      if (record.expiresAt?.toMillis?.() < t) return { error: 'expired' };
      if ((record.tries || 0) >= MAX_CODE_TRIES) return { error: 'locked' };
      if (!crypto.timingSafeEqual(Buffer.from(String(record.code).padStart(4, '0')), Buffer.from(entered))) {
        tx.update(codeRef, { tries: (record.tries || 0) + 1 });
        return { error: 'wrong', left: MAX_CODE_TRIES - (record.tries || 0) - 1 };
      }
      const paidAt = new Date(t).toISOString();
      const order = { ...pastOrders[index], paymentStatus: 'paid', paidAt, paidVia: 'counter-code' };
      const next = [...pastOrders];
      next[index] = order;
      tx.set(customerRef, { pastOrders: next }, { merge: true });
      tx.set(rest.collection('orders').doc(id), { paymentStatus: 'paid', paidAt, paidVia: 'counter-code' }, { merge: true });
      tx.delete(codeRef);
      return { order };
    });

    switch (outcome.error) {
      case undefined: return { order: outcome.order };
      case 'not-found': throw new OrderError('not-found', 'We could not find that order.');
      case 'no-code': throw new OrderError('failed-precondition', 'This order has no counter code. Please ask the staff.');
      case 'expired': throw new OrderError('deadline-exceeded', 'This code has expired. Please ask the staff.');
      case 'locked': throw new OrderError('resource-exhausted', 'Too many wrong tries. Please ask the staff to mark your order paid.');
      default: throw new OrderError('permission-denied',
        outcome.left > 0 ? `That code is not right. ${outcome.left} ${outcome.left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Please ask the staff to mark your order paid.');
    }
  }

  return { placeOrder, choosePayment, confirmCounterCode };
}

module.exports = { createOrderService, OrderError, dateKeyIST, cleanRequest };
