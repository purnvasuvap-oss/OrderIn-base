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
 *
 * Staff (TODO B4): placeStaffOrder prices a counter ("manual") order the same
 * way, and markOrderPaid is how staff mark a Cash/Card order paid. Whenever a
 * Cash/Card order becomes paid, the platform charge the restaurant collected
 * is written to platformDues (see platformDues.js), once per order.
 */

const crypto = require('crypto');
const { currentPrice, resolveOptions, isUnavailable } = require('./pricing');
const { OrderError } = require('./errors');
const { RateLimitError, limitFromEnv, waitText } = require('./rateLimit');

// Diner order limits (TODO C5), per 10 minutes. From the functions' .env;
// 0 turns a limit off. Staff and POS orders are never limited.
const ORDER_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const orderLimits = (env = process.env) => ({
  perPhone: limitFromEnv(env, 'ORDERS_PER_PHONE_10MIN', 8),
  perTable: limitFromEnv(env, 'ORDERS_PER_TABLE_10MIN', 15),
});
const dues = require('./platformDues');
const { prepareInvoice, readBillingConfig } = require('./invoice');
const tabs = require('./tabs');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
/** A repeated Checkout with the same clientRequestId within this time returns the first order. */
const REQUEST_ID_WINDOW_MS = 10 * 60 * 1000;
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
const itemForOrder = ({ id, name, price, quantity, instructions, selectedOptions, extraCharges, kind, combo }) => ({
  id,
  name,
  price,
  effectivePrice: price,
  quantity,
  instructions,
  ...(kind ? { kind } : {}),
  ...(combo ? { combo } : {}),
  ...(selectedOptions.length
    ? {
      selectedOptions,
      // The shape the Olive staff app reads.
      customizations: selectedOptions.map((o) => ({ label: o.group, option: o.label, price: o.price })),
    }
    : {}),
  ...(extraCharges.length ? { extraCharges } : {}),
});

const MAX_COMBO_QTY = 20;
const MAX_PICKS = 30;
const CLIENT_CAPS = ['combos', 'tabs'];

/** A combo line: which combo, how many, and the diner's picks. Never a price. */
function cleanComboLine(it) {
  const id = String(it?.id ?? '');
  const quantity = Number(it?.quantity);
  if (!id || id.includes('/') || id.length > 200) throw new OrderError('invalid-argument', 'A combo in your cart is not on the menu.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_COMBO_QTY) {
    throw new OrderError('invalid-argument', 'Check the quantities in your cart.');
  }
  const picks = Array.isArray(it?.picks) ? it.picks : [];
  if (picks.length > MAX_PICKS) throw new OrderError('invalid-argument', 'Too many choices in one combo.');
  return {
    kind: 'combo',
    id,
    quantity,
    instructions: String(it?.instructions ?? '').slice(0, 200),
    picks: picks.map((p) => ({
      slotId: String(p?.slotId ?? '').slice(0, 60),
      itemId: String(p?.itemId ?? '').slice(0, 200),
      selectedOptions: Array.isArray(p?.selectedOptions) ? p.selectedOptions.slice(0, 10) : [],
    })),
  };
}

function cleanRequest({ rid, items, paymentMethod, tableNo, confirmFirst, clientCaps, sessionId, clientRequestId }, methods) {
  if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
  // One id per Checkout attempt, so a second tap or a retry gives back the same order.
  const requestId = clientRequestId == null || clientRequestId === '' ? null : String(clientRequestId);
  if (requestId != null && !REQUEST_ID_RE.test(requestId)) throw new OrderError('invalid-argument', 'Please try Checkout again.');
  // A round on a table tab (post-paid) has no payment method: the tab is paid at the end.
  const sid = sessionId == null || sessionId === '' ? null : String(sessionId);
  if (sid != null && !/^[A-Za-z0-9_-]{1,100}$/.test(sid)) throw new OrderError('invalid-argument', 'Unknown table tab.');
  // confirmFirst (Olive): staff confirm the order before the diner picks how to pay.
  const noMethodYet = (confirmFirst === true || sid != null) && (paymentMethod == null || paymentMethod === '');
  if (!noMethodYet && !methods.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');
  const table = String(tableNo ?? '1').trim() || '1';
  if (!TABLE_RE.test(table)) throw new OrderError('invalid-argument', 'Unknown table.');
  if (!Array.isArray(items) || items.length === 0) throw new OrderError('invalid-argument', 'Your cart is empty.');
  if (items.length > MAX_LINES) throw new OrderError('invalid-argument', 'Too many dishes in one order.');
  const lines = items.map((it) => {
    if (it?.kind === 'combo') return cleanComboLine(it);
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
  const caps = Array.isArray(clientCaps) ? CLIENT_CAPS.filter((c) => clientCaps.includes(c)) : [];
  return { rid, table, lines, caps, sessionId: sid, requestId };
}

/**
 * @param deps.db          firebase-admin Firestore
 * @param deps.FieldValue  admin.firestore.FieldValue
 * @param deps.engine      the billing engine module (billingEngine.mjs)
 * @param deps.now         () => ms
 * @param deps.limiter     rateLimit.js limiter for diner orders (TODO C5); null = no limits
 * @param deps.limits      orderLimits()
 */
function createOrderService({
  db, FieldValue, engine, now = () => Date.now(), randomCode = () => String(crypto.randomInt(0, 10000)).padStart(4, '0'),
  limiter = null, limits = orderLimits(), combo = null,
}) {
  async function placeOrder({ caller, ...request }) {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again to place your order.');
    return createServerOrder({ request, phone, source: 'customer' });
  }

  /**
   * Staff take an order at the counter ("Manual order"). Priced on the server
   * exactly like a diner's order, and the platform charge applies too (unless
   * an admin turned it off for staff orders). No counter code: staff mark it
   * paid themselves with markOrderPaid.
   */
  async function placeStaffOrder({ caller, ...request }) {
    const rid = String(request.rid || '');
    requireStaff(caller, rid);
    const phone = String(request.phone ?? '').replace(/[^\d+]/g, '');
    if (!/^\+?\d{6,15}$/.test(phone)) throw new OrderError('invalid-argument', 'Enter the customer\'s phone number.');
    const customerName = String(request.customerName ?? '').trim().slice(0, 80);
    if (!customerName) throw new OrderError('invalid-argument', 'Enter the customer\'s name.');
    return createServerOrder({ request: { ...request, confirmFirst: false }, phone, source: 'staff', customerName, staff: caller, allowNoMethod: true });
  }

  /** Caps diner orders per phone and per table (TODO C5). Staff orders are not limited. */
  async function limitDinerOrders(rid, table, phone) {
    if (!limiter) return;
    try {
      await limiter.take([
        { key: `order|phone|${phone}`, limit: limits.perPhone, windowMs: ORDER_LIMIT_WINDOW_MS },
        { key: `order|table|${rid}|${table}`, limit: limits.perTable, windowMs: ORDER_LIMIT_WINDOW_MS },
      ]);
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
      throw new OrderError('resource-exhausted', `Too many orders in a short time. Please try again in ${waitText(err.retryAfterMs)}, or ask the staff.`);
    }
  }

  /**
   * Loads the combos in the order and every dish they can contain. Refuses
   * when combos are off, a combo is missing or off, or the app is too old to
   * know combos (it would show a wrong price).
   */
  async function loadCombos({ rest, comboIds, comboSnaps, comboLines, discounts, caps }) {
    if (!caps.includes('combos')) {
      throw new OrderError('failed-precondition', 'Please refresh the app to order combos.');
    }
    if (discounts.combosEnabled !== true) {
      throw new OrderError('failed-precondition', 'Combos are not available right now. Please remove the combo from your cart.');
    }
    if (!combo) throw new Error('combo module not loaded');
    const byId = new Map();
    comboIds.forEach((id, i) => {
      const snap = comboSnaps[i];
      const data = snap.exists ? snap.data() || {} : null;
      if (!data || data.active === false) {
        throw new OrderError('failed-precondition', `${data?.name || 'A combo in your cart'} is not available right now. Please remove it.`);
      }
      byId.set(id, data);
    });
    const itemIds = new Set();
    for (const data of byId.values()) {
      for (const slot of Array.isArray(data.slots) ? data.slots : []) {
        if (slot?.itemId) itemIds.add(String(slot.itemId));
        for (const o of Array.isArray(slot?.options) ? slot.options : []) if (o?.itemId) itemIds.add(String(o.itemId));
      }
    }
    for (const l of comboLines) for (const p of l.picks) if (p.itemId && !p.itemId.includes('/')) itemIds.add(p.itemId);
    const ids = [...itemIds].filter((id) => id && !id.includes('/'));
    const snaps = ids.length ? await db.getAll(...ids.map((id) => rest.collection('menu').doc(id))) : [];
    const menuById = {};
    snaps.forEach((snap, i) => { if (snap.exists) menuById[ids[i]] = snap.data() || {}; });
    return { byId, menuById };
  }

  /** One combo line, priced by combo.mjs, saved as ONE order line. */
  function priceComboLine(line, { byId, menuById }, realOffersEnabled) {
    const data = byId.get(line.id);
    const name = String(data.name || 'Combo');
    let result;
    try {
      result = combo.priceCombo(data, line.picks, menuById, { realOffersEnabled });
    } catch (err) {
      if (err?.code === 'combo-unavailable') {
        throw new OrderError('failed-precondition', `${err.dish || 'A dish'} in ${name} is out of stock. Please remove the combo or pick again.`);
      }
      if (err?.code === 'combo-picks') throw new OrderError('failed-precondition', `${err.message} Please open the combo and pick again.`);
      if (err?.code === 'combo-options') throw new OrderError('failed-precondition', `${err.message} Please pick again.`);
      throw err;
    }
    const price = result.priceMinor / 100;
    return {
      id: line.id,
      kind: 'combo',
      name,
      price,
      effectivePrice: price,
      quantity: line.quantity,
      instructions: line.instructions,
      selectedOptions: [],
      extraCharges: [],
      combo: {
        comboId: line.id,
        originalUnit: result.originalMinor / 100,
        discountUnit: result.discountMinor / 100,
        discountLabel: combo.discountLabel(data.discount),
        items: result.items,
      },
    };
  }

  async function createServerOrder({ request, phone, source, customerName = '', staff = null, allowNoMethod = false }) {
    const { rid, table, lines, caps, sessionId, requestId } = cleanRequest({
      ...request, confirmFirst: request.confirmFirst === true || allowNoMethod, sessionId: source === 'customer' ? request.sessionId : null,
    }, engine.PAYMENT_METHODS);
    const onTab = sessionId != null;
    const confirmFirst = source === 'customer' && !onTab && request.confirmFirst === true;
    if (source === 'customer') await limitDinerOrders(rid, table, phone);
    const method = !onTab && engine.PAYMENT_METHODS.includes(request.paymentMethod) ? request.paymentMethod : null;
    const t = now();

    const rest = db.collection('Restaurant').doc(rid);
    const dishLines = lines.filter((l) => l.kind !== 'combo');
    const comboLines = lines.filter((l) => l.kind === 'combo');
    const comboIds = [...new Set(comboLines.map((l) => l.id))];
    const [restSnap, billingSnap, discountsSnap, diningSnap, ...docSnaps] = await db.getAll(
      rest,
      rest.collection('settings').doc('billing'),
      rest.collection('settings').doc('discounts'),
      rest.collection('settings').doc('dining'),
      ...dishLines.map((l) => rest.collection('menu').doc(l.id)),
      ...comboIds.map((id) => rest.collection('combos').doc(id)),
    );
    const menuSnaps = docSnaps.slice(0, dishLines.length);
    const comboSnaps = docSnaps.slice(dishLines.length);
    if (!restSnap.exists) throw new OrderError('not-found', 'Unknown restaurant.');
    const r = restSnap.data() || {};
    if (String(r.status || 'Active') === 'Off' || r.acceptingOrders === false) {
      throw new OrderError('failed-precondition', 'The restaurant is not taking orders right now.');
    }

    // Post-paid tables (tabs.js): the server decides the table's mode. An app
    // that does not know tabs, or an order without the tab, is refused at a
    // post-paid table; a tab order when post-paid is off is refused too.
    const dining = tabs.readDining(diningSnap.exists ? diningSnap.data() : null);
    if (source === 'customer') {
      if (onTab && !caps.includes('tabs')) throw new OrderError('failed-precondition', 'Please refresh the app to order at this table.');
      if (onTab && !dining.postpaidAllowed) throw new OrderError('failed-precondition', 'Pay-later is off at this restaurant now. Please refresh the app.');
      if (!onTab && tabs.tableMode(dining, table) === 'postpaid') throw new OrderError('failed-precondition', 'Please refresh the app to order at this table.');
    }

    // Real offers are charged only while the restaurant has them on (default on).
    const discounts = discountsSnap.exists ? discountsSnap.data() || {} : {};
    const realOffersEnabled = discounts.realOffersEnabled !== false;
    const combosById = comboLines.length
      ? await loadCombos({ rest, comboIds, comboSnaps, comboLines, discounts, caps })
      : null;
    const pricedDishes = dishLines.map((line, i) => {
      const snap = menuSnaps[i];
      if (!snap.exists) throw new OrderError('failed-precondition', 'A dish in your cart is no longer on the menu.');
      const item = snap.data() || {};
      if (isUnavailable(item)) throw new OrderError('failed-precondition', `${item.name || 'A dish'} is not available right now.`);
      const options = resolveOptions(item, line.selectedOptions);
      if (!options) throw new OrderError('failed-precondition', `An option for ${item.name || 'a dish'} has changed. Please add it again.`);
      const unit = round2(currentPrice(item, t, { realOffersEnabled }) + options.reduce((s, o) => s + o.price, 0));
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
    const pricedCombos = comboLines.map((line) => priceComboLine(line, combosById, realOffersEnabled));
    // Lines keep the order the diner put them in.
    const queue = { combo: [...pricedCombos], dish: [...pricedDishes] };
    const priced = lines.map((line) => queue[line.kind === 'combo' ? 'combo' : 'dish'].shift());
    const comboSavings = round2(pricedCombos.reduce((s, l) => s + l.combo.discountUnit * l.quantity, 0));

    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const bill = engine.computeBill(priced, config, { paymentMethod: method, source });
    const taxes = round2(bill.total - bill.itemsSubtotal);
    // Diners confirm Cash/Card with a counter code; staff mark their own orders paid.
    const verificationCode = source === 'customer' && !onTab && (method === 'Cash' || method === 'Card') ? randomCode() : null;
    const { key: dateKey, iso } = dateKeyIST(t);
    const createdAt = new Date(t).toISOString();

    const counterRef = rest.collection('dailyOrderCounters').doc(dateKey);
    const customerRef = rest.collection('customers').doc(phone);
    const sessionRef = onTab ? rest.collection('tableSessions').doc(sessionId) : null;

    const order = await db.runTransaction(async (tx) => {
      const [counterSnap, customerSnap, sessionSnap] = await Promise.all([
        tx.get(counterRef), tx.get(customerRef), sessionRef ? tx.get(sessionRef) : null,
      ]);
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      // The same Checkout sent twice (a double tap, or a retry after a slow
      // reply): give back the order the first one made.
      if (requestId && source === 'customer') {
        const same = pastOrders.find((o) => o && o.clientRequestId === requestId && t - (Number(o.createdAtMs) || 0) < REQUEST_ID_WINDOW_MS);
        if (same) return { ...same, repeated: true };
      }
      const seq = (counterSnap.exists ? Number(counterSnap.data().count) || 0 : 0) + 1;
      const id = `ORD-${dateKey}${seq}`;
      const tab = onTab ? tabRound(sessionSnap, phone, bill, dining) : null;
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
        tableNo: tab ? tab.tableNo : table,
        time: createdAt,
        createdAt,
        createdAtMs: t,
        paymentStatus: tab ? 'on_tab' : 'unpaid',
        ...(tab ? {
          payTiming: 'postpaid',
          sessionId,
          round: tab.round,
          orderedByName: tab.orderedByName,
          ...(tab.hold ? { tabHold: tab.hold } : {}),
        } : {}),
        verificationCode: null,
        ...(verificationCode ? { counterCode: 'server' } : {}),
        OnlinePayMethod: '',
        placedBy: 'server',
        ...(pricedCombos.length ? { comboSavings } : {}),
        ...(confirmFirst ? { awaitingConfirmation: true } : {}),
        ...(requestId && source === 'customer' ? { clientRequestId: requestId } : {}),
        ...(source === 'staff' ? {
          isManualOrder: true,
          username: customerName,
          phoneNumber: phone,
          placedByStaff: String(staff?.username || staff?.uid || 'staff'),
        } : {}),
      };
      tx.set(counterRef, { count: seq, date: iso, lastUpdated: createdAt }, { merge: true });
      tx.set(customerRef, {
        phone,
        pastOrders: [...pastOrders, saved],
        lastOrderAt: FieldValue.serverTimestamp(),
        ...(customerName ? { username: customerName, names: FieldValue.arrayUnion(customerName) } : {}),
      }, { merge: true });
      // The diner's names on the order document, for staff screens (TODO F2).
      const known = customerSnap.exists && Array.isArray(customerSnap.data().names) ? customerSnap.data().names.map(String) : [];
      const customerNames = customerName && !known.includes(customerName) ? [...known, customerName] : known;
      tx.set(rest.collection('orders').doc(id), {
        ...saved, phone, source, copiedFrom: 'placeOrder', ...(customerNames.length ? { customerNames: customerNames.slice(-5) } : {}),
      });
      if (verificationCode) tx.set(rest.collection('counterCodes').doc(id), codeRecord(verificationCode, phone, t));
      if (tab) {
        // The tab's totals move in the same transaction as the round.
        const s = sessionSnap.data();
        tx.update(sessionRef, {
          rounds: tab.round,
          openAmount: round2((Number(s.openAmount) || 0) + bill.itemsSubtotal),
          orderIds: [...(Array.isArray(s.orderIds) ? s.orderIds : []), id],
          heldOrderIds: tab.hold ? [...(Array.isArray(s.heldOrderIds) ? s.heldOrderIds : []), id] : (s.heldOrderIds || []),
          lastActivityAtMs: t,
          ...(tab.hold ? { alert: tab.hold === 'first_order' ? 'first_order' : 'over_limit' } : {}),
        });
        tx.set(sessionRef.collection('events').doc(), {
          type: 'round', by: phone, at: createdAt, atMs: t, orderId: id, round: tab.round, amount: bill.itemsSubtotal, hold: tab.hold || null,
        });
      }
      return saved;
    });
    return { order };
  }

  /**
   * Inside placeOrder's transaction: may this diner add a round to this tab?
   * The first round waits for staff when the tab is not approved yet; a round
   * that takes the tab over maxOpenAmount (items at their saved prices, combos
   * at the combo price) waits for approveRound.
   */
  function tabRound(snap, phone, bill, dining) {
    if (!snap || !snap.exists) throw new OrderError('failed-precondition', 'Your table tab has closed. Please scan the code on your table again.');
    const s = snap.data();
    if (!(Array.isArray(s.members) ? s.members : []).includes(phone)) throw new OrderError('permission-denied', 'You are not on this table\'s tab. Please scan the code on your table.');
    if (s.status === 'billed') throw new OrderError('failed-precondition', 'Your bill is ready, so the tab is closed for new orders. Please ask the staff.');
    if (!tabs.ORDERING.includes(s.status)) throw new OrderError('failed-precondition', 'Your table tab has closed. Please scan the code on your table again.');
    const limit = Number(dining.postpaid.maxOpenAmount) || 0;
    const over = limit > 0 && (Number(s.openAmount) || 0) + bill.itemsSubtotal > limit;
    const hold = s.approved !== true ? 'first_order' : (over ? 'over_limit' : null);
    return {
      tableNo: String(s.tableNo || ''),
      round: (Number(s.rounds) || 0) + 1,
      orderedByName: String((s.memberNames || {})[phone] || 'Guest'),
      hold,
    };
  }

  /**
   * Reads an order the server placed. The source of truth is
   * Restaurant/{rid}/orders/{orderId}, which only the server and staff can
   * write; the copy in customers/{phone}.pastOrders is kept in step for the
   * screens that still read it, but nothing about money is taken from it.
   */
  async function readServerOrder(tx, rest, phone, id) {
    const orderRef = rest.collection('orders').doc(id);
    const customerRef = rest.collection('customers').doc(phone);
    const [orderSnap, customerSnap] = await Promise.all([tx.get(orderRef), tx.get(customerRef)]);
    if (!orderSnap.exists || orderSnap.data().phone !== phone) return null;
    const order = orderSnap.data();
    if (order.placedBy !== 'server') return { notServer: true };
    const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
    const index = pastOrders.findIndex((o) => String(o?.id) === id);
    return { orderRef, customerRef, order, pastOrders, index };
  }

  /** Writes the same change to the order and to the diner's copy. */
  function writeBoth(tx, found, fields) {
    tx.set(found.orderRef, fields, { merge: true });
    const { phone: _p, source: _s, copiedFrom: _c, ...base } = found.order;
    const next = [...found.pastOrders];
    if (found.index >= 0) next[found.index] = { ...found.pastOrders[found.index], ...fields };
    else next.push({ ...base, ...fields });
    tx.set(found.customerRef, { pastOrders: next }, { merge: true });
    return { ...base, ...fields };
  }

  /** This restaurant's signed-in staff (auth-functions claims) or an OrderIn admin. */
  const requireStaff = (caller, rid) => {
    if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    const ok = caller && (caller.admin === true || (caller.staff === true && caller.rid === rid));
    if (!ok) throw new OrderError('permission-denied', 'Please log in as this restaurant\'s staff.');
  };

  const checkIds = (caller, rid, orderId) => {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again.');
    if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    const id = String(orderId || '');
    if (!id || id.includes('/') || id.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');
    return { phone, id };
  };

  /**
   * Olive's second step: the diner picks how to pay for an order staff have
   * confirmed. The bill is worked out again from the saved (server-priced)
   * lines for that payment method; nothing the browser says about money is used.
   */
  async function choosePayment({ caller, rid, orderId, paymentMethod }) {
    const { phone, id } = checkIds(caller, rid, orderId);
    if (!engine.PAYMENT_METHODS.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');

    const rest = db.collection('Restaurant').doc(rid);
    const billingSnap = await rest.collection('settings').doc('billing').get();
    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const verificationCode = paymentMethod === 'Cash' || paymentMethod === 'Card' ? randomCode() : null;

    const order = await db.runTransaction(async (tx) => {
      const found = await readServerOrder(tx, rest, phone, id);
      if (!found) throw new OrderError('not-found', 'We could not find that order.');
      if (found.notServer) throw new OrderError('failed-precondition', 'This order was not priced by the server.');
      if (found.order.paymentStatus === 'on_tab') throw new OrderError('failed-precondition', 'This order is on your table tab. Pay for it with the tab\'s bill.');
      if (String(found.order.paymentStatus || 'unpaid') !== 'unpaid') throw new OrderError('failed-precondition', 'This order is already paid.');
      if (String(found.order.status || '') === 'Cancelled') throw new OrderError('failed-precondition', 'This order was cancelled.');
      // Confirm-first orders are paid for only after staff accept them.
      if (found.order.awaitingConfirmation === true) throw new OrderError('failed-precondition', 'Waiting for the restaurant to accept your order.');
      const bill = engine.computeBill(found.order.items || [], config, { paymentMethod, source: 'customer' });
      const codeRef = rest.collection('counterCodes').doc(id);
      // The bill changes with the method, so any Razorpay order made for the
      // old bill is retired (Fix 8). It is kept on the order so a payment the
      // diner already made against it is still recognised and refunded.
      const oldRzp = found.order.razorpayOrderId
        ? { razorpayOrderId: null, razorpayAmountMinor: null, previousRazorpayOrders: [
          ...(Array.isArray(found.order.previousRazorpayOrders) ? found.order.previousRazorpayOrders : []),
          { id: found.order.razorpayOrderId, amountMinor: found.order.razorpayAmountMinor ?? null },
        ].slice(-10) }
        : {};
      const updated = writeBoth(tx, found, {
        ...oldRzp,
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
      });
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
    const { phone, id } = checkIds(caller, rid, orderId);
    const entered = String(code ?? '').replace(/\D/g, '');
    if (entered.length !== 4) throw new OrderError('invalid-argument', 'Enter the 4-digit code from the counter.');

    const rest = db.collection('Restaurant').doc(rid);
    const codeRef = rest.collection('counterCodes').doc(id);
    const t = now();

    const owedRef = dues.duesRef(db, rid, id);
    const config = await readBillingConfig(rest, engine);
    const outcome = await db.runTransaction(async (tx) => {
      const [codeSnap, owedSnap] = await Promise.all([tx.get(codeRef), tx.get(owedRef)]);
      const found = await readServerOrder(tx, rest, phone, id);
      const invoice = await prepareInvoice(tx, rest, config, engine, t);
      if (!found || found.notServer) return { error: 'not-found' };
      if (String(found.order.paymentStatus || 'unpaid') === 'paid') { const { phone: _p, source: _s, copiedFrom: _c, ...paid } = found.order; return { order: paid }; }
      // Never paid AND cancelled.
      if (String(found.order.status || '') === 'Cancelled') return { error: 'cancelled' };
      if (!codeSnap.exists) return { error: 'no-code' };
      const record = codeSnap.data();
      if (record.phone !== phone) return { error: 'not-found' };
      if (record.expiresAt?.toMillis?.() < t) return { error: 'expired' };
      if ((record.tries || 0) >= MAX_CODE_TRIES) return { error: 'locked' };
      if (!crypto.timingSafeEqual(Buffer.from(String(record.code).padStart(4, '0')), Buffer.from(entered))) {
        tx.update(codeRef, { tries: (record.tries || 0) + 1 });
        return { error: 'wrong', left: MAX_CODE_TRIES - (record.tries || 0) - 1 };
      }
      const order = writeBoth(tx, found, {
        paymentStatus: 'paid', paidAt: new Date(t).toISOString(), paidVia: 'counter-code', ...invoice.assign(found.order),
      });
      tx.delete(codeRef);
      // The restaurant took the money: it owes OrderIn the platform charge.
      dues.writeDuesOnce(tx, owedRef, owedSnap, dues.duesRecord({
        rid, orderId: id, order, method: found.order.paymentMethod, source: found.order.source || 'customer', at: t,
      }));
      return { order };
    });

    switch (outcome.error) {
      case undefined: return { order: outcome.order };
      case 'not-found': throw new OrderError('not-found', 'We could not find that order.');
      case 'cancelled': throw new OrderError('failed-precondition', 'This order was cancelled. Please order again.');
      case 'no-code': throw new OrderError('failed-precondition', 'This order has no counter code. Please ask the staff.');
      case 'expired': throw new OrderError('deadline-exceeded', 'This code has expired. Please ask the staff.');
      case 'locked': throw new OrderError('resource-exhausted', 'Too many wrong tries. Please ask the staff to mark your order paid.');
      default: throw new OrderError('permission-denied',
        outcome.left > 0 ? `That code is not right. ${outcome.left} ${outcome.left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Please ask the staff to mark your order paid.');
    }
  }

  /**
   * The diner backs out before paying: that one unpaid order is cancelled.
   * The order id is required, so an old app can't cancel the diner's other
   * orders (for example one at another table). The order record is kept, marked Cancelled, for the
   * restaurant's history; it leaves the diner's list and its code is removed.
   */
  async function cancelUnpaidOrders({ caller, rid, orderId = null }) {
    const phone = caller?.phone_number;
    if (!phone) throw new OrderError('unauthenticated', 'Please log in again.');
    if (!RID_RE.test(String(rid || ''))) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    const only = orderId == null || orderId === '' ? null : String(orderId);
    if (only == null || only.includes('/') || only.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');

    const rest = db.collection('Restaurant').doc(rid);
    const customerRef = rest.collection('customers').doc(phone);
    const t = now();
    const cancelled = await db.runTransaction(async (tx) => {
      const customerSnap = await tx.get(customerRef);
      const pastOrders = customerSnap.exists && Array.isArray(customerSnap.data().pastOrders) ? customerSnap.data().pastOrders : [];
      // Never a round on a table tab (paymentStatus 'on_tab', sessionId): it is
      // paid with the tab's bill, and only staff take it off the tab.
      const onTab = (o) => o?.paymentStatus === 'on_tab' || Boolean(o?.sessionId);
      const isTarget = (o) => !onTab(o) && String(o?.paymentStatus || 'unpaid') === 'unpaid' && o?.placedBy === 'server'
        && String(o.id) === only;
      const targets = pastOrders.filter(isTarget);
      if (!targets.length) return { done: [], kept: [] };
      const orderRefs = targets.map((o) => rest.collection('orders').doc(String(o.id)));
      const orderSnaps = await Promise.all(orderRefs.map((r) => tx.get(r)));
      const at = new Date(t).toISOString();
      const done = [];
      const kept = [];
      orderSnaps.forEach((snap, i) => {
        // Only if the real record agrees it is unpaid and theirs.
        if (snap.exists && (snap.data().phone !== phone || onTab(snap.data()) || String(snap.data().paymentStatus || 'unpaid') !== 'unpaid')) return;
        // An online payment may already be in progress for it (the Razorpay
        // order exists): keep it, so it can never end up paid AND cancelled.
        if (snap.exists && snap.data().razorpayOrderId) { kept.push(String(targets[i].id)); return; }
        if (snap.exists) tx.set(orderRefs[i], { status: 'Cancelled', cancelledAt: at, cancelledBy: 'diner' }, { merge: true });
        tx.delete(rest.collection('counterCodes').doc(String(targets[i].id)));
        done.push(String(targets[i].id));
      });
      tx.set(customerRef, { pastOrders: pastOrders.filter((o) => !done.includes(String(o?.id))) }, { merge: true });
      return { done, kept };
    });
    return { cancelled: cancelled.done, kept: cancelled.kept };
  }

  /**
   * Staff mark a Cash or Card order paid (the diner paid at the counter, or
   * it is a staff order). Only through this callable, never a browser write.
   * If the order was billed for another method, it is billed again for the
   * one used (cash rounds to the rupee). The platform charge the restaurant
   * collected goes to platformDues, once.
   */
  async function markOrderPaid({ caller, rid, orderId, paymentMethod }) {
    const r = String(rid || '');
    requireStaff(caller, r);
    const id = String(orderId || '');
    if (!id || id.includes('/') || id.length > 100) throw new OrderError('invalid-argument', 'Unknown order.');
    if (paymentMethod !== 'Cash' && paymentMethod !== 'Card') throw new OrderError('invalid-argument', 'Choose Cash or Card.');

    const rest = db.collection('Restaurant').doc(r);
    const orderRef = rest.collection('orders').doc(id);
    const owedRef = dues.duesRef(db, r, id);
    const billingSnap = await rest.collection('settings').doc('billing').get();
    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const t = now();

    const outcome = await db.runTransaction(async (tx) => {
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists || orderSnap.data().placedBy !== 'server') return { error: 'not-found' };
      const order = orderSnap.data();
      const customerRef = order.phone ? rest.collection('customers').doc(String(order.phone)) : null;
      const [customerSnap, owedSnap] = await Promise.all([customerRef ? tx.get(customerRef) : null, tx.get(owedRef)]);
      const invoice = await prepareInvoice(tx, rest, config, engine, t);
      const state = String(order.paymentStatus || 'unpaid');
      if (state === 'paid') return { order };
      if (state === 'on_tab' || order.sessionId) return { error: 'on-tab' };
      if (state !== 'unpaid') return { error: 'not-unpaid' };
      if (String(order.status || '') === 'Cancelled') return { error: 'cancelled' };

      const rebill = order.paymentMethod !== paymentMethod;
      const bill = rebill ? engine.computeBill(order.items || [], config, { paymentMethod, source: order.source === 'staff' ? 'staff' : 'customer' }) : null;
      const fields = {
        paymentMethod,
        paymentStatus: 'paid',
        paidAt: new Date(t).toISOString(),
        paidVia: 'staff',
        markedPaidBy: String(caller.username || caller.uid || 'staff'),
        verificationCode: null,
        counterCode: null,
        awaitingConfirmation: false,
        ...(bill ? {
          subtotal: bill.itemsSubtotal,
          taxes: round2(bill.total - bill.itemsSubtotal),
          total: bill.total,
          platformFee: bill.platformFee,
          restaurantAmount: bill.restaurantAmount,
          bill: billRecord(bill),
        } : {}),
        ...invoice.assign(order),
      };
      tx.set(orderRef, fields, { merge: true });
      if (customerSnap?.exists && Array.isArray(customerSnap.data().pastOrders)) {
        const list = customerSnap.data().pastOrders;
        const i = list.findIndex((o) => String(o?.id) === id);
        if (i >= 0) {
          const next = [...list];
          next[i] = { ...list[i], ...fields };
          tx.set(customerRef, { pastOrders: next }, { merge: true });
        }
      }
      tx.delete(rest.collection('counterCodes').doc(id));
      const updated = { ...order, ...fields };
      dues.writeDuesOnce(tx, owedRef, owedSnap, dues.duesRecord({ rid: r, orderId: id, order: updated, method: paymentMethod, source: order.source || 'customer', at: t }));
      return { order: updated };
    });

    switch (outcome.error) {
      case undefined: {
        const { phone: _p, copiedFrom: _c, ...order } = outcome.order;
        return { order };
      }
      case 'not-found': throw new OrderError('not-found', 'We could not find that order.');
      case 'cancelled': throw new OrderError('failed-precondition', 'This order was cancelled.');
      case 'on-tab': throw new OrderError('failed-precondition', 'This order is on a table tab. Settle it from the tab.');
      default: throw new OrderError('failed-precondition', 'This order cannot be marked paid (a refund is due on it).');
    }
  }

  /**
   * POS orders (written by the POS app with source 'pos'): when one is paid,
   * the server works out the platform charge from the restaurant's settings
   * (not from what the POS saved) and records it in platformDues, once.
   * Called by the posOrderDues Firestore trigger.
   */
  async function recordPosDues({ rid, orderId, after }) {
    if (!after || after.source !== 'pos') return { written: false, reason: 'not-pos' };
    // A round on a table tab: its dues are written once for the tab's bill.
    if (after.sessionId) return { written: false, reason: 'tab' };
    if (String(after.paymentStatus || '').toLowerCase() !== 'paid') return { written: false, reason: 'not-paid' };
    const rest = db.collection('Restaurant').doc(rid);
    const billingSnap = await rest.collection('settings').doc('billing').get();
    const config = engine.normalizeBillingConfig(billingSnap.exists ? billingSnap.data() : engine.DEFAULT_BILLING_CONFIG);
    const raw = String(after.payments?.[0]?.method || after.paymentMethod || '').trim().toLowerCase();
    const method = raw === 'cash' ? 'Cash' : raw === 'card' ? 'Card' : (raw ? raw.toUpperCase() : 'POS');
    const items = (Array.isArray(after.items) ? after.items : []).map((it) => ({
      name: String(it?.name || ''), price: Number(it?.price) || 0, quantity: Number(it?.qty ?? it?.quantity) || 0,
    }));
    const bill = engine.computeBill(items, config, {
      paymentMethod: method === 'Cash' || method === 'Card' ? method : null,
      source: 'pos',
      discount: Number(after.discount) || 0,
    });
    const t = now();
    const ref = dues.duesRef(db, rid, orderId);
    const written = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      return dues.writeDuesOnce(tx, ref, snap, dues.duesRecord({
        rid,
        orderId,
        order: { platformFee: bill.platformFee, platformFeeTax: bill.platformFeeTax, total: Number(after.total) || bill.total, bill: { currency: bill.currency } },
        method,
        source: 'pos',
        at: t,
      }));
    });
    return { written, reason: written ? 'written' : 'already-recorded', fee: bill.platformFee, feeTax: bill.platformFeeTax, method };
  }

  return { placeOrder, placeStaffOrder, choosePayment, confirmCounterCode, markOrderPaid, cancelUnpaidOrders, recordPosDues };
}

module.exports = { createOrderService, OrderError, dateKeyIST, cleanRequest };
