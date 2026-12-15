'use strict';
/** Post-paid table tabs (tabs.js + placeOrder + onlinePayment). Runs against the Firestore emulator. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `tabs_test_${process.pid}`;
const PREPAID = `tabs_prepaid_${process.pid}`;
const owner = { phone_number: '+919800000101' };
const friend = { phone_number: '+919800000102' };
const stranger = { phone_number: '+919800000103' };
const staff = { staff: true, rid: RID, username: 'manager' };
const WEBHOOK_SECRET = 'whsec-tabs-test';
const NOW = Date.parse('2026-12-08T13:30:00Z');

let db; let orders; let tabs; let payments; let payment; let clock = NOW;

const PARTY = {
  name: 'Party Combo',
  active: true,
  slots: [
    { id: 'main', type: 'fixed', itemId: 'pizza', quantity: 1 },
    { id: 'side', type: 'fixed', itemId: 'garlic', quantity: 1 },
    { id: 'drinks', type: 'choice', label: 'Drinks', pick: 2, options: [{ itemId: 'coke' }, { itemId: 'mojito' }] },
  ],
  discount: { type: 'flat', value: 137 },
};

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const engine = await import('../src/billingEngine.mjs');
  const combo = await import('../src/combo.mjs');
  const { createOrderService } = require('../src/placeOrder');
  const { createTabService } = require('../src/tabs');
  const { createOnlinePaymentService } = require('../src/onlinePayment');
  const now = () => clock;
  orders = createOrderService({ db, FieldValue: admin.firestore.FieldValue, engine, combo, now });
  tabs = createTabService({ db, FieldValue: admin.firestore.FieldValue, engine, now });
  let n = 0;
  payments = createOnlinePaymentService({
    db, keySecret: () => 'key-secret-test', keyId: () => 'rzp_test_public', webhookSecret: () => WEBHOOK_SECRET, engine, now,
    razorpay: {
      createOrder: async () => { n += 1; return { id: `order_TABTAB${n}${n}` }; },
      fetchPayment: async () => payment,
    },
  });

  for (const rid of [RID, PREPAID]) {
    const rest = db.collection('Restaurant').doc(rid);
    await rest.set({ Restaurant_name: 'Tab Test', status: 'Active' });
    // The live fee rule (5% + 18% GST on top) and a flat ₹20 service charge.
    await rest.collection('settings').doc('billing').set({
      taxes: [],
      charges: [{ id: 'svc', label: 'Service charge', type: 'flat', value: 20, enabled: true }],
      platformFee: { enabled: true, mode: 'percent', value: 5, tax: { label: 'GST', rate: 18, included: false } },
    });
    await rest.collection('settings').doc('discounts').set({ combosEnabled: true });
    await rest.collection('private').doc('payments').set({ routeAccountId: 'acc_TABSLINKED1' });
    const menu = {
      a400: { name: 'Thali', price: 400 },
      b250: { name: 'Biryani', price: 250 },
      c350: { name: 'Paneer', price: 350 },
      big: { name: 'Feast', price: 2900 },
      pizza: { name: 'Margherita', price: 399 },
      garlic: { name: 'Garlic bread', price: 149 },
      coke: { name: 'Coke', price: 129 },
      mojito: { name: 'Mojito', price: 159 },
    };
    for (const [id, data] of Object.entries(menu)) await rest.collection('menu').doc(id).set(data);
    await rest.collection('combos').doc('party').set(PARTY);
  }
  await db.collection('Restaurant').doc(RID).collection('settings').doc('dining').set({ mode: 'postpaid', postpaidAllowed: true });
  // Staff set post-paid, but no admin allowed it: the restaurant stays prepaid.
  await db.collection('Restaurant').doc(PREPAID).collection('settings').doc('dining').set({ mode: 'postpaid', postpaidAllowed: false });
});

test.after(async () => {
  if (skip) return;
  await db.recursiveDelete(db.collection('Restaurant').doc(RID));
  await db.recursiveDelete(db.collection('Restaurant').doc(PREPAID));
  const dues = await db.collection('platformDues').where('rid', '==', RID).get();
  await Promise.all(dues.docs.map((d) => d.ref.delete()));
  await db.collection('paymentsUsed').doc('pay_TABPAY0001').delete();
  await db.recursiveDelete(db.collection('webhookEvents'));
});

const keyFor = async (table, rid = RID) => (await tabs.getTableQrKeys({ caller: { ...staff, rid }, rid, tables: [table] })).keys[table];
const open = async (table, who = owner, name = 'Asha') => tabs.openOrJoinTable({ caller: who, rid: RID, tableNo: table, key: await keyFor(table), name });
const line = (id, quantity = 1) => ({ id, quantity });
const round = (who, sessionId, items, over = {}) => orders.placeOrder({
  caller: who, rid: RID, sessionId, tableNo: '1', clientCaps: ['combos', 'tabs'], items, ...over,
});
const orderDoc = async (id) => (await db.collection('Restaurant').doc(RID).collection('orders').doc(id).get()).data();
const tabDoc = async (sid) => (await db.collection('Restaurant').doc(RID).collection('tableSessions').doc(sid).get()).data();
/** An open, approved tab at `table` with the owner on it. */
const approvedTab = async (table) => {
  const { sessionId } = await open(table);
  await tabs.approveTab({ caller: staff, rid: RID, sessionId });
  return sessionId;
};

test('open, then join, then approve', { skip }, async () => {
  const opened = await open('1');
  assert.equal(opened.mode, 'postpaid');
  assert.equal(opened.status, 'member');
  assert.equal(opened.tab.isOwner, true);
  const sid = opened.sessionId;

  // A friend at the same table waits for the owner (joinApproval owner_or_staff).
  const waiting = await open('1', friend, 'Ravi');
  assert.deepEqual([waiting.status, waiting.sessionId], ['waiting', sid]);
  await assert.rejects(round(friend, sid, [line('a400')]), { code: 'permission-denied' });
  // Only the owner or staff can answer; another diner cannot.
  await assert.rejects(tabs.answerJoin({ caller: stranger, rid: RID, sessionId: sid, phone: friend.phone_number, accept: true }), { code: 'permission-denied' });
  await tabs.answerJoin({ caller: owner, rid: RID, sessionId: sid, phone: friend.phone_number, accept: true });
  const joined = await open('1', friend, 'Ravi');
  assert.equal(joined.status, 'member');
  assert.deepEqual(joined.tab.names, ['Asha', 'Ravi']);

  // The first round waits for staff (firstOrderApproval 'always').
  const { order } = await round(friend, sid, [line('a400')]);
  assert.equal(order.paymentStatus, 'on_tab');
  assert.equal(order.payTiming, 'postpaid');
  assert.equal(order.sessionId, sid);
  assert.equal(order.round, 1);
  assert.equal(order.orderedByName, 'Ravi');
  assert.equal(order.tabHold, 'first_order');
  assert.equal(order.paymentMethod, '');
  assert.ok(!order.counterCode);
  await assert.rejects(tabs.approveTab({ caller: owner, rid: RID, sessionId: sid }), { code: 'permission-denied' });
  const approved = await tabs.approveTab({ caller: staff, rid: RID, sessionId: sid });
  assert.deepEqual(approved.released, [order.id]);
  assert.equal((await orderDoc(order.id)).tabHold, null);
  // The diner's copy (what the staff order lists read) is released too.
  const copy = (await db.collection('Restaurant').doc(RID).collection('customers').doc(friend.phone_number).get()).data();
  assert.equal(copy.pastOrders.find((o) => o.id === order.id).tabHold, null);
  const tab = await tabDoc(sid);
  assert.equal(tab.approved, true);
  assert.equal(tab.rounds, 1);
  assert.equal(tab.openAmount, 400);
  assert.deepEqual(tab.orderIds, [order.id]);

  // Owner removes the friend; the friend's round stays on the tab.
  await tabs.removeMember({ caller: owner, rid: RID, sessionId: sid, phone: friend.phone_number });
  await assert.rejects(round(friend, sid, [line('b250')]), { code: 'permission-denied' });
  assert.equal((await tabDoc(sid)).openAmount, 400);
});

test('a wrong table key is refused', { skip }, async () => {
  await keyFor('2');
  await assert.rejects(
    tabs.openOrJoinTable({ caller: owner, rid: RID, tableNo: '2', key: 'not-the-key', name: 'A' }),
    { code: 'permission-denied', message: /not valid/ },
  );
  // A table that never had a key printed is refused too.
  await assert.rejects(tabs.openOrJoinTable({ caller: owner, rid: RID, tableNo: '99', key: '', name: 'A' }), { code: 'permission-denied' });
  // Only staff get the keys.
  await assert.rejects(tabs.getTableQrKeys({ caller: owner, rid: RID, tables: ['2'] }), { code: 'permission-denied' });
  await assert.rejects(tabs.getTableQrKeys({ caller: { staff: true, rid: 'other' }, rid: RID, tables: ['2'] }), { code: 'permission-denied' });
});

test('a non-member cannot order on, read or bill the tab', { skip }, async () => {
  const sid = await approvedTab('3');
  await assert.rejects(round(stranger, sid, [line('a400')]), { code: 'permission-denied' });
  await assert.rejects(tabs.requestBill({ caller: stranger, rid: RID, sessionId: sid }), { code: 'permission-denied' });
  await assert.rejects(tabs.createBill({ caller: stranger, rid: RID, sessionId: sid }), { code: 'permission-denied' });
  await assert.rejects(tabs.cancelTabRound({ caller: stranger, rid: RID, sessionId: sid, orderId: 'ORD-1' }), { code: 'not-found' });
});

test('an on_tab order is saved and cancelUnpaidOrders leaves it', { skip }, async () => {
  const sid = await approvedTab('4');
  const { order } = await round(owner, sid, [line('b250')]);
  assert.equal(order.paymentStatus, 'on_tab');
  assert.ok(!order.tabHold);
  const result = await orders.cancelUnpaidOrders({ caller: owner, rid: RID, orderId: order.id });
  assert.ok(!result.cancelled.includes(order.id));
  const saved = await orderDoc(order.id);
  assert.equal(saved.paymentStatus, 'on_tab');
  assert.notEqual(saved.status, 'Cancelled');
  // Nor can it be paid on its own, at the counter or by choosing a method.
  await assert.rejects(orders.markOrderPaid({ caller: staff, rid: RID, orderId: order.id, paymentMethod: 'Cash' }), { message: /table tab/ });
  await assert.rejects(orders.choosePayment({ caller: owner, rid: RID, orderId: order.id, paymentMethod: 'Cash' }), { message: /table tab/ });
  // A tab round never gets its own POS dues line: dues are per bill.
  const pos = await orders.recordPosDues({ rid: RID, orderId: 'POS-TAB-1', after: { source: 'pos', paymentStatus: 'paid', sessionId: sid, items: [{ name: 'x', price: 100, qty: 1 }] } });
  assert.deepEqual(pos, { written: false, reason: 'tab' });
});

test('the ₹3,000 limit needs approval', { skip }, async () => {
  const sid = await approvedTab('5');
  const first = await round(owner, sid, [line('a400')]);
  assert.ok(!first.order.tabHold);
  // 400 + 2900 > 3000: held until staff approve it.
  const second = await round(owner, sid, [line('big')]);
  assert.equal(second.order.tabHold, 'over_limit');
  assert.equal((await tabDoc(sid)).alert, 'over_limit');
  await assert.rejects(tabs.createBill({ caller: owner, rid: RID, sessionId: sid }), { message: /waiting for the staff/ });
  await tabs.approveRound({ caller: staff, rid: RID, sessionId: sid, orderId: second.order.id });
  assert.equal((await orderDoc(second.order.id)).tabHold, null);
  const { bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  assert.equal(bill.subtotal, 3300);
});

test('3 rounds (₹400 + ₹250 + ₹350) with a flat ₹20 service charge: one bill, the charge once, fee + GST once', { skip }, async () => {
  const sid = await approvedTab('6');
  for (const id of ['a400', 'b250', 'c350']) await round(owner, sid, [line(id)]);
  const tab = await tabDoc(sid);
  assert.equal(tab.rounds, 3);
  assert.equal(tab.openAmount, 1000);

  await tabs.requestBill({ caller: owner, rid: RID, sessionId: sid });
  assert.equal((await tabDoc(sid)).status, 'bill_requested');
  const { billId, bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid, paymentMethod: 'Online' });
  const codes = bill.bill.lines.map((l) => l.code);
  assert.equal(codes.filter((c) => c === 'charge:svc').length, 1);
  assert.equal(bill.bill.lines.find((l) => l.code === 'charge:svc').amount, 20);
  // Fee + GST once: 5% of ₹1,000 = ₹50, GST 18% = ₹9.
  assert.equal(codes.filter((c) => c === 'platform_fee').length, 1);
  assert.equal(codes.filter((c) => c === 'platform_fee_tax').length, 1);
  assert.equal(bill.platformFee, 59);
  assert.equal(bill.subtotal, 1000);
  assert.equal(bill.total, 1079);
  assert.equal(bill.restaurantAmount, 1020);
  assert.equal(bill.items.length, 3);
  assert.ok(!('phones' in bill));
  // The orders are locked with the bill, and the tab takes no new rounds.
  for (const id of tab.orderIds) assert.equal((await orderDoc(id)).billId, billId);
  await assert.rejects(round(owner, sid, [line('a400')]), { message: /bill is ready/ });
  // Asking again returns the same bill.
  assert.equal((await tabs.createBill({ caller: owner, rid: RID, sessionId: sid, paymentMethod: 'Online' })).billId, billId);
});

test('a combo on the tab bills at its saved price', { skip }, async () => {
  const sid = await approvedTab('7');
  const picks = [{ slotId: 'drinks', itemId: 'coke' }, { slotId: 'drinks', itemId: 'mojito' }];
  const { order } = await round(owner, sid, [{ kind: 'combo', id: 'party', quantity: 1, picks }]);
  assert.equal(order.items[0].price, 699);
  // The restaurant changes the combo afterwards: the tab keeps the price it was ordered at.
  await db.collection('Restaurant').doc(RID).collection('combos').doc('party').set({ ...PARTY, discount: { type: 'flat', value: 1 } });
  await db.collection('Restaurant').doc(RID).collection('menu').doc('pizza').set({ name: 'Margherita', price: 999 });
  const { bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  assert.equal(bill.items[0].kind, 'combo');
  assert.equal(bill.items[0].price, 699);
  assert.equal(bill.items[0].combo.items.length, 4);
  assert.equal(bill.subtotal, 699);
  assert.equal(bill.comboSavings, 137);
  await db.collection('Restaurant').doc(RID).collection('combos').doc('party').set(PARTY);
  await db.collection('Restaurant').doc(RID).collection('menu').doc('pizza').set({ name: 'Margherita', price: 399 });
});

test('a void takes a line off and replaces the bill', { skip }, async () => {
  const sid = await approvedTab('8');
  const { order } = await round(owner, sid, [line('a400'), line('b250')]);
  const first = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  await assert.rejects(tabs.cancelTabRound({ caller: owner, rid: RID, sessionId: sid, orderId: order.id, lineIndex: 1 }), { code: 'permission-denied' });
  await tabs.cancelTabRound({ caller: staff, rid: RID, sessionId: sid, orderId: order.id, lineIndex: 1, reason: 'sent back' });
  const copy = (await db.collection('Restaurant').doc(RID).collection('customers').doc(owner.phone_number).get()).data();
  assert.equal(copy.pastOrders.find((o) => o.id === order.id).items[1].voided, true);
  const tab = await tabDoc(sid);
  assert.equal(tab.status, 'open');
  assert.equal(tab.openAmount, 400);
  const second = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  assert.notEqual(second.billId, first.billId);
  assert.equal(second.bill.subtotal, 400);
});

const signBody = (body) => crypto.createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');

test('online payment with billId; the webhook replayed twice pays once', { skip }, async () => {
  const sid = await approvedTab('9');
  await tabs.answerJoin({ caller: staff, rid: RID, sessionId: sid, phone: friend.phone_number, accept: false });
  const r1 = await round(owner, sid, [line('a400')]);
  const r2 = await round(owner, sid, [line('b250'), line('c350')]);
  const { billId, bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid, paymentMethod: 'Online' });
  assert.equal(bill.total, 1079);

  const started = await payments.createPaymentOrder({ rid: RID, sessionId: sid, billId, amount: 1 });
  assert.equal(started.amount, 107900);
  // The same bill asks again: the same Razorpay order.
  assert.equal((await payments.createPaymentOrder({ rid: RID, sessionId: sid, billId })).razorpayOrderId, started.razorpayOrderId);

  payment = {
    id: 'pay_TABPAY0001', order_id: started.razorpayOrderId, amount: 107900, currency: 'INR', status: 'captured', method: 'upi',
    notes: { rid: RID, sessionId: sid, billId },
  };
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
  const first = await payments.handleWebhook({ rawBody: body, signature: signBody(body), eventId: 'evt_tab_1' });
  assert.deepEqual(first, { status: 200, result: 'paid' });
  // The same delivery again, and a second delivery with a new event ID.
  assert.equal((await payments.handleWebhook({ rawBody: body, signature: signBody(body), eventId: 'evt_tab_1' })).result, 'already handled');
  assert.equal((await payments.handleWebhook({ rawBody: body, signature: signBody(body), eventId: 'evt_tab_2' })).result, 'paid');

  const rest = db.collection('Restaurant').doc(RID);
  const paidBill = (await rest.collection('tableSessions').doc(sid).collection('bills').doc(billId).get()).data();
  assert.equal(paidBill.paymentStatus, 'paid');
  assert.equal(paidBill.razorpayPaymentId, 'pay_TABPAY0001');
  assert.equal(paidBill.platformFeeCollected, 59);
  for (const id of [r1.order.id, r2.order.id]) {
    const o = await orderDoc(id);
    assert.equal(o.paymentStatus, 'paid');
    assert.equal(o.settledBillId, billId);
  }
  const customer = (await rest.collection('customers').doc(owner.phone_number).get()).data();
  assert.equal(customer.pastOrders.find((o) => o.id === r1.order.id).paymentStatus, 'paid');
  assert.equal((await tabDoc(sid)).status, 'paid');
  const used = (await db.collection('paymentsUsed').doc('pay_TABPAY0001').get()).data();
  assert.deepEqual([used.billId, used.sessionId, used.amount], [billId, sid, 107900]);
  // No dues: OrderIn's share came through Route.
  assert.equal((await db.collection('platformDues').doc(`${RID}_${billId}`).get()).exists, false);

  // The pay page confirming afterwards gets the paid bill; nothing is paid twice.
  const sig = crypto.createHmac('sha256', 'key-secret-test').update(`${started.razorpayOrderId}|pay_TABPAY0001`).digest('hex');
  const confirmed = await payments.confirmOnlinePayment({
    rid: RID, sessionId: sid, billId, razorpay_order_id: started.razorpayOrderId, razorpay_payment_id: 'pay_TABPAY0001', razorpay_signature: sig,
  });
  assert.equal(confirmed.bill.paymentStatus, 'paid');
  // A payment for this bill cannot be claimed by an order, and vice versa.
  await assert.rejects(payments.createPaymentOrder({ rid: RID, sessionId: sid, billId }), { message: /already paid/ });
  await tabs.closeSession({ caller: staff, rid: RID, sessionId: sid });
  assert.equal((await tabDoc(sid)).status, 'closed');
});

test('markBillPaid Cash writes the dues once', { skip }, async () => {
  const sid = await approvedTab('10');
  await round(owner, sid, [line('a400')]);
  await round(owner, sid, [line('b250')]);
  await assert.rejects(tabs.markBillPaid({ caller: owner, rid: RID, sessionId: sid, paymentMethod: 'Cash' }), { code: 'permission-denied' });
  // No bill yet: markBillPaid makes one for Cash.
  const paid = await tabs.markBillPaid({ caller: staff, rid: RID, sessionId: sid, paymentMethod: 'Cash' });
  assert.equal(paid.bill.paymentStatus, 'paid');
  assert.equal(paid.bill.paymentMethod, 'Cash');
  // 650 + 20 + 32.50 + 5.85 = 708.35, cash rounds to 708.
  assert.equal(paid.bill.total, 708);
  const again = await tabs.markBillPaid({ caller: staff, rid: RID, sessionId: sid, billId: paid.billId, paymentMethod: 'Cash' });
  assert.equal(again.bill.paymentStatus, 'paid');
  const dues = await db.collection('platformDues').where('rid', '==', RID).get();
  const mine = dues.docs.filter((d) => d.data().billId === paid.billId);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, `${RID}_${paid.billId}`);
  assert.equal(mine[0].data().amount, 38.35);
  assert.equal(mine[0].data().sessionId, sid);
  const tab = await tabDoc(sid);
  assert.equal(tab.status, 'paid');
  for (const id of tab.orderIds) assert.equal((await orderDoc(id)).paymentStatus, 'paid');
});

test('an old app without "tabs", or an order without the tab, is refused at a post-paid table', { skip }, async () => {
  const sid = await approvedTab('11');
  await assert.rejects(round(owner, sid, [line('a400')], { clientCaps: ['combos'] }), { message: /refresh the app to order at this table/ });
  await assert.rejects(round(owner, sid, [line('a400')], { clientCaps: undefined }), { message: /refresh the app/ });
  // No sessionId at a post-paid table: an old app ordering the prepaid way.
  await assert.rejects(
    orders.placeOrder({ caller: owner, rid: RID, tableNo: '11', paymentMethod: 'Online', items: [line('a400')] }),
    { message: /refresh the app to order at this table/ },
  );
});

test('postpaidAllowed false behaves as prepaid', { skip }, async () => {
  const key = await keyFor('1', PREPAID);
  const r = await tabs.openOrJoinTable({ caller: owner, rid: PREPAID, tableNo: '1', key, name: 'A' });
  assert.deepEqual(r, { mode: 'prepaid', tableNo: '1' });
  const { order } = await orders.placeOrder({ caller: owner, rid: PREPAID, tableNo: '1', paymentMethod: 'Online', items: [line('a400')] });
  assert.equal(order.paymentStatus, 'unpaid');
  assert.ok(!order.sessionId);
  await assert.rejects(
    orders.placeOrder({ caller: owner, rid: PREPAID, tableNo: '1', sessionId: 'TS-1', clientCaps: ['tabs'], items: [line('a400')] }),
    { message: /Pay-later is off/ },
  );
});

test('walkout frees the table; the watcher marks ghost tabs abandoned', { skip }, async () => {
  const sid = await approvedTab('12');
  await round(owner, sid, [line('a400')]);
  await assert.rejects(tabs.closeSession({ caller: staff, rid: RID, sessionId: sid }), { message: /unpaid rounds/ });
  const w = await tabs.markWalkout({ caller: staff, rid: RID, sessionId: sid, note: 'left' });
  assert.deepEqual(w, { status: 'walkout', unpaid: 400 });
  // The next diner at table 12 gets a new tab.
  const next = await open('12', friend, 'Ravi');
  assert.notEqual(next.sessionId, sid);

  const ghost = (await open('13')).sessionId;
  clock = NOW + 3 * 60 * 60 * 1000;
  try {
    const summary = await tabs.runTabWatcher();
    assert.ok(summary.abandoned >= 1);
    assert.equal((await tabDoc(ghost)).status, 'abandoned');
  } finally {
    clock = NOW;
  }
});

test('a tab round cannot be paid online on its own; a normal order still can', { skip }, async () => {
  const sid = await approvedTab('14');
  const { order } = await round(owner, sid, [line('a400')]);
  await assert.rejects(payments.createPaymentOrder({ rid: RID, orderId: order.id }), { code: 'failed-precondition', message: /table tab/ });
  // A prepaid order elsewhere still gets its Razorpay order.
  const prepaid = await orders.placeOrder({ caller: owner, rid: PREPAID, tableNo: '2', paymentMethod: 'Online', items: [line('b250')] });
  const started = await payments.createPaymentOrder({ rid: PREPAID, orderId: prepaid.order.id });
  assert.ok(started.razorpayOrderId);
  assert.ok(started.amount > 0);
});

test('money for a single tab round (an old Razorpay order) is recorded for a refund, never marks it paid', { skip }, async () => {
  const sid = await approvedTab('15');
  const { order } = await round(owner, sid, [line('a400')]);
  const ref = db.collection('Restaurant').doc(RID).collection('orders').doc(order.id);
  await ref.set({ razorpayOrderId: 'order_OLDTAB01', razorpayAmountMinor: 42000, razorpayCurrency: 'INR' }, { merge: true });
  payment = {
    id: 'pay_TABSTRAY01', order_id: 'order_OLDTAB01', amount: 42000, currency: 'INR', status: 'captured', method: 'upi',
    notes: { rid: RID, orderId: order.id },
  };
  const sig = crypto.createHmac('sha256', 'key-secret-test').update('order_OLDTAB01|pay_TABSTRAY01').digest('hex');
  await assert.rejects(payments.confirmOnlinePayment({
    rid: RID, orderId: order.id, razorpay_order_id: 'order_OLDTAB01', razorpay_payment_id: 'pay_TABSTRAY01', razorpay_signature: sig,
  }), { message: /table tab.*refunded/ });
  const saved = await orderDoc(order.id);
  assert.equal(saved.paymentStatus, 'on_tab');
  assert.equal(saved.needsRefund, true);
  assert.equal(saved.mismatchedPayments[0].reason, 'on_tab');
  const used = (await db.collection('paymentsUsed').doc('pay_TABSTRAY01').get()).data();
  assert.deepEqual([used.needsRefund, used.reason], [true, 'on_tab']);
  await db.collection('paymentsUsed').doc('pay_TABSTRAY01').delete();
  // The round is billed once, in the tab's bill.
  const { bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  assert.equal(bill.subtotal, 400);
});

test('a round already paid on its own is left out of the tab bill', { skip }, async () => {
  const sid = await approvedTab('16');
  const r1 = await round(owner, sid, [line('a400')]);
  const r2 = await round(owner, sid, [line('b250')]);
  await db.collection('Restaurant').doc(RID).collection('orders').doc(r1.order.id).set({ paymentStatus: 'paid' }, { merge: true });
  const { bill } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid });
  assert.deepEqual(bill.orderIds, [r2.order.id]);
  assert.equal(bill.subtotal, 250);
});

test('an online payment blocks a new bill for 30 minutes, without waiting for the 2-hour watcher', { skip }, async () => {
  const sid = await approvedTab('17');
  await round(owner, sid, [line('a400')]);
  const { billId } = await tabs.createBill({ caller: owner, rid: RID, sessionId: sid, paymentMethod: 'Online' });
  await payments.createPaymentOrder({ rid: RID, sessionId: sid, billId });
  await assert.rejects(tabs.createBill({ caller: staff, rid: RID, sessionId: sid, paymentMethod: 'Cash' }), { message: /online payment has started/ });
  clock = NOW + 31 * 60 * 1000;
  try {
    const cash = await tabs.createBill({ caller: staff, rid: RID, sessionId: sid, paymentMethod: 'Cash' });
    assert.notEqual(cash.billId, billId);
    assert.equal(cash.bill.paymentMethod, 'Cash');
  } finally {
    clock = NOW;
  }
});
