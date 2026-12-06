'use strict';

/**
 * Places a diner's order on the server: prices come from the menu, the bill
 * from the shared billing engine, the order number from the daily counter,
 * all in one transaction. The diner's browser only says what they want.
 *
 * Writes the order where the apps read it today (customers/{phone}.pastOrders)
 * and also as Restaurant/{rid}/orders/{orderId} (see
 * scripts/migrations/copy-orders-to-documents.js).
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

/** DDMMYY in India time, as the apps' displayOrderIdGenerator uses. */
function dateKeyIST(ms) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  return { key: `${get('day')}${get('month')}${get('year')}`, iso: new Date(ms).toISOString().slice(0, 10) };
}

const round2 = (n) => Math.round(n * 100) / 100;

function cleanRequest({ rid, items, paymentMethod, tableNo }, methods) {
  if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
  if (!methods.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');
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
    const method = request.paymentMethod;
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
        items: priced.map(({ name, price, quantity, instructions, selectedOptions }) => ({
          name, price, quantity, instructions, ...(selectedOptions.length ? { selectedOptions } : {}),
        })),
        subtotal: bill.itemsSubtotal,
        taxes,
        total: bill.total,
        platformFee: bill.platformFee,
        restaurantAmount: bill.restaurantAmount,
        bill: {
          lines: bill.lines,
          currency: bill.currency,
          paymentMethod: bill.paymentMethod,
          platformFee: bill.platformFee,
          restaurantAmount: bill.restaurantAmount,
          total: bill.total,
        },
        paymentMethod: method,
        status: 'Pending',
        tableNo: table,
        time: createdAt,
        createdAt,
        createdAtMs: t,
        paymentStatus: 'unpaid',
        verificationCode,
        OnlinePayMethod: '',
        placedBy: 'server',
      };
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      tx.set(counterRef, { count: seq, date: iso, lastUpdated: createdAt }, { merge: true });
      tx.set(customerRef, { phone, pastOrders: [...pastOrders, saved], lastOrderAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.set(rest.collection('orders').doc(id), { ...saved, phone, source: 'customer', copiedFrom: 'placeOrder' });
      return saved;
    });
    return { order };
  }

  return { placeOrder };
}

module.exports = { createOrderService, OrderError, dateKeyIST, cleanRequest };
