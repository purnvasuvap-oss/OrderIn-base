'use strict';
/** Runs against the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST). */
const test = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `order_test_${process.pid}`;
const PHONE = '+919800000001';
const diner = { phone_number: PHONE };
let admin; let db; let service;

test.before(async () => {
  if (skip) return;
  admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const engine = await import('../src/billingEngine.mjs');
  const { createOrderService } = require('../src/placeOrder');
  service = createOrderService({
    db, FieldValue: admin.firestore.FieldValue, engine,
    now: () => Date.parse('2026-12-06T06:30:00Z'), randomCode: () => '0420',
  });
  const r = db.collection('Restaurant').doc(RID);
  await r.set({ name: 'T', status: 'Active' });
  await r.collection('settings').doc('billing').set({
    taxes: [{ code: 'GST', label: 'GST', rate: 5 }],
    platformFee: { enabled: true, mode: 'percent', value: 5 },
  });
  await r.collection('menu').doc('dosa').set({
    name: 'Dosa', price: '₹80',
    customizations: [{ id: 'size', label: 'Size', options: [{ name: 'Large', price: 20 }, 'Regular'] }],
  });
  await r.collection('menu').doc('tea').set({ name: 'Tea', price: '15', availability: 'sold out' });
});

test.after(async () => {
  if (!skip) await db.recursiveDelete(db.collection('Restaurant').doc(RID));
});

const req = (over = {}) => ({ caller: diner, rid: RID, paymentMethod: 'Card', tableNo: '4', items: [{ id: 'dosa', quantity: 2, price: 1 }], ...over });


/** What staff Accept writes to both copies of a confirm-first order. */
const staffAccepts = async (id) => {
  const r = db.collection('Restaurant').doc(RID);
  await r.collection('orders').doc(id).set({ awaitingConfirmation: false, status: 'Confirmed' }, { merge: true });
  const c = await r.collection('customers').doc(PHONE).get();
  const past = c.data().pastOrders.map((o) => (o.id === id ? { ...o, awaitingConfirmation: false, status: 'Confirmed' } : o));
  await r.collection('customers').doc(PHONE).set({ pastOrders: past }, { merge: true });
};
test('prices from the menu, bill from the engine, order saved in both places', { skip }, async () => {
  const { order } = await service.placeOrder(req({
    items: [{ id: 'dosa', quantity: 2, price: 1, effectivePrice: 1, selectedOptions: [{ group: 'Size', label: 'Large', price: 0 }] }],
  }));
  assert.equal(order.id, 'ORD-0612261');
  assert.equal(order.items[0].price, 100); // 80 + 20, not the 1 the browser sent
  assert.equal(order.subtotal, 200);
  assert.equal(order.total, 220); // + 5% GST (10) + 5% platform fee (10)
  assert.equal(order.platformFee, 10);
  assert.equal(order.restaurantAmount, 210);
  assert.equal(order.verificationCode, null); // never in the diner's records
  assert.equal(order.counterCode, 'server');
  assert.equal((await db.doc(`Restaurant/${RID}/counterCodes/ORD-0612261`).get()).data().code, '0420');
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.at(-1).id, 'ORD-0612261');
  const doc = (await db.doc(`Restaurant/${RID}/orders/ORD-0612261`).get()).data();
  assert.equal(doc.phone, PHONE);
  assert.equal(doc.customerNames, undefined); // no name known yet
  assert.equal(doc.total, 220);
});

test('order numbers count up', { skip }, async () => {
  await db.doc(`Restaurant/${RID}/customers/${PHONE}`).set({ names: ['Asha'] }, { merge: true });
  const { order } = await service.placeOrder(req({ paymentMethod: 'Online' }));
  // Staff screens read the diner's name from the order document (TODO F2).
  assert.deepEqual((await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data().customerNames, ['Asha']);
  assert.equal(order.id, 'ORD-0612262');
  assert.equal(order.verificationCode, null);
  assert.equal((await db.doc(`Restaurant/${RID}/counterCodes/ORD-0612262`).get()).exists, false);
});

test('cash in INR rounds to the rupee', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }] }));
  assert.equal(order.total, 88); // 80 + 4 + 4 = 88 exactly
  assert.equal(Number.isInteger(order.total), true);
});

test('refusals', { skip }, async () => {
  await assert.rejects(service.placeOrder(req({ caller: null })), { code: 'unauthenticated' });
  await assert.rejects(service.placeOrder(req({ items: [{ id: 'tea', quantity: 1 }] })), { code: 'failed-precondition' });
  await assert.rejects(service.placeOrder(req({ items: [{ id: 'nope', quantity: 1 }] })), { code: 'failed-precondition' });
  await assert.rejects(service.placeOrder(req({ items: [{ id: 'dosa', quantity: 1, selectedOptions: [{ group: 'Size', label: 'Free' }] }] })), { code: 'failed-precondition' });
  await db.doc(`Restaurant/${RID}`).update({ acceptingOrders: false });
  await assert.rejects(service.placeOrder(req()), { code: 'failed-precondition' });
  await db.doc(`Restaurant/${RID}`).update({ acceptingOrders: true });
});

test('Olive: order first, payment method after staff confirm', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: '', confirmFirst: true, items: [{ id: 'dosa', quantity: 1 }] }));
  assert.equal(order.awaitingConfirmation, true);
  assert.equal(order.paymentMethod, '');
  assert.equal(order.verificationCode, null);
  assert.equal(order.items[0].effectivePrice, 80);

  await assert.rejects(
    service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Cash' }),
    { code: 'failed-precondition', message: /Waiting for the restaurant/ },
  );
  await staffAccepts(order.id);
  const { order: paid } = await service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Cash', total: 1 });
  assert.equal(paid.id, order.id);
  assert.equal(paid.paymentMethod, 'Cash');
  assert.equal(paid.total, 88); // worked out again on the server; the browser's "total: 1" is ignored
  assert.equal(paid.verificationCode, null);
  assert.equal((await db.doc(`Restaurant/${RID}/counterCodes/${order.id}`).get()).data().code, '0420');
  assert.equal(paid.awaitingConfirmation, false);
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.find((o) => o.id === order.id).paymentMethod, 'Cash');
  const doc = (await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data();
  assert.equal(doc.total, 88);
});

test('changing the payment method retires the Razorpay order made for the old bill (Fix 8)', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: '', confirmFirst: true, items: [{ id: 'dosa', quantity: 1 }] }));
  await staffAccepts(order.id);
  await service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Online' });
  const ref = db.doc(`Restaurant/${RID}/orders/${order.id}`);
  await ref.update({ razorpayOrderId: 'order_OLDOLD01', razorpayAmountMinor: 9000 });
  await service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Cash' });
  const doc = (await ref.get()).data();
  assert.equal(doc.razorpayOrderId, null);
  assert.equal(doc.razorpayAmountMinor, null);
  assert.deepEqual(doc.previousRazorpayOrders, [{ id: 'order_OLDOLD01', amountMinor: 9000 }]);
});

test('choosePayment refusals', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: '', confirmFirst: true }));
  await staffAccepts(order.id);
  const pick = (over = {}) => service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Card', ...over });
  await assert.rejects(pick({ caller: null }), { code: 'unauthenticated' });
  await assert.rejects(pick({ paymentMethod: 'Gold' }), { code: 'invalid-argument' });
  await assert.rejects(pick({ orderId: 'ORD-nope' }), { code: 'not-found' });
  await assert.rejects(pick({ caller: { phone_number: '+919800000002' } }), { code: 'not-found' }); // someone else's order
  await assert.rejects(service.placeOrder(req({ paymentMethod: '' })), { code: 'invalid-argument' }); // only with confirmFirst
  // "Paid" in the diner's own copy means nothing; only the server's order record counts.
  await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get().then(async (s) => {
    const past = s.data().pastOrders.map((o) => (o.id === order.id ? { ...o, paymentStatus: 'paid' } : o));
    await s.ref.update({ pastOrders: past });
  });
  await pick();
  await db.doc(`Restaurant/${RID}/orders/${order.id}`).update({ paymentStatus: 'paid' });
  await assert.rejects(pick(), { code: 'failed-precondition' });
});

test('counter code: wrong tries are counted, the right code marks the order paid', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }] }));
  const confirm = (code, over = {}) => service.confirmCounterCode({ caller: diner, rid: RID, orderId: order.id, code, ...over });
  await assert.rejects(confirm('1234'), { code: 'permission-denied', message: /4 tries left/ });
  await assert.rejects(confirm('12'), { code: 'invalid-argument' });
  await assert.rejects(confirm('0420', { caller: { phone_number: '+919800000002' } }), { code: 'not-found' });
  const { order: paid } = await confirm('0420');
  assert.equal(paid.paymentStatus, 'paid');
  assert.equal(paid.paidVia, 'counter-code');
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.find((o) => o.id === order.id).paymentStatus, 'paid');
  assert.equal((await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data().paymentStatus, 'paid');
  assert.equal((await db.doc(`Restaurant/${RID}/counterCodes/${order.id}`).get()).exists, false);
  // Asking again is harmless.
  assert.equal((await confirm('0420')).order.paymentStatus, 'paid');
});

test('counter code locks after five wrong tries', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: 'Card', items: [{ id: 'dosa', quantity: 1 }] }));
  const confirm = (code) => service.confirmCounterCode({ caller: diner, rid: RID, orderId: order.id, code });
  for (let i = 0; i < 5; i += 1) await assert.rejects(confirm('9999'), { code: 'permission-denied' });
  await assert.rejects(confirm('0420'), { code: 'resource-exhausted' });
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.find((o) => o.id === order.id).paymentStatus, 'unpaid');
});

test('the diner editing their own copy changes nothing: the server record decides', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: '', confirmFirst: true, items: [{ id: 'dosa', quantity: 1 }] }));
  await staffAccepts(order.id);
  const ref = db.doc(`Restaurant/${RID}/customers/${PHONE}`);
  const past = (await ref.get()).data().pastOrders.map((o) => (o.id === order.id ? { ...o, total: 1, items: [{ id: 'dosa', price: 1, quantity: 1 }] } : o));
  await ref.update({ pastOrders: past });
  const { order: billed } = await service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Cash' });
  assert.equal(billed.total, 88); // from the server's own items, not the edited copy
});

test('backing out cancels unpaid orders on the server', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }] }));
  const { cancelled } = await service.cancelUnpaidOrders({ caller: diner, rid: RID, orderId: order.id });
  assert.deepEqual(cancelled, [order.id]);
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.some((o) => o.id === order.id), false);
  assert.equal((await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data().status, 'Cancelled');
  assert.equal((await db.doc(`Restaurant/${RID}/counterCodes/${order.id}`).get()).exists, false);
  // Paid orders are never cancelled.
  const { order: kept } = await service.placeOrder(req({ paymentMethod: 'Online', items: [{ id: 'dosa', quantity: 1 }] }));
  await db.doc(`Restaurant/${RID}/orders/${kept.id}`).update({ paymentStatus: 'paid' });
  const ref = db.doc(`Restaurant/${RID}/customers/${PHONE}`);
  await ref.update({ pastOrders: (await ref.get()).data().pastOrders.map((o) => (o.id === kept.id ? { ...o, paymentStatus: 'unpaid' } : o)) });
  assert.deepEqual((await service.cancelUnpaidOrders({ caller: diner, rid: RID, orderId: kept.id })).cancelled.includes(kept.id), false);
  // No order id: nothing is cancelled (an old app could otherwise cancel all of them).
  await assert.rejects(service.cancelUnpaidOrders({ caller: diner, rid: RID }), { code: 'invalid-argument' });
  await assert.rejects(service.cancelUnpaidOrders({ caller: diner, rid: RID, orderId: '' }), { code: 'invalid-argument' });
});

test('an order with a payment in progress is never cancelled; a cancelled order cannot be paid at the counter', { skip }, async () => {
  // Online: the Razorpay order exists, so backing out keeps it.
  const { order: online } = await service.placeOrder(req({ paymentMethod: 'Online', items: [{ id: 'dosa', quantity: 1 }] }));
  await db.doc(`Restaurant/${RID}/orders/${online.id}`).update({ razorpayOrderId: 'order_INFLIGHT1' });
  const r = await service.cancelUnpaidOrders({ caller: diner, rid: RID, orderId: online.id });
  assert.deepEqual(r, { cancelled: [], kept: [online.id] });
  assert.notEqual((await db.doc(`Restaurant/${RID}/orders/${online.id}`).get()).data().status, 'Cancelled');

  // Cash: cancelled, then the right code is typed: refused, stays unpaid.
  const { order: cash } = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }] }));
  await db.doc(`Restaurant/${RID}/orders/${cash.id}`).update({ status: 'Cancelled' });
  await assert.rejects(service.confirmCounterCode({ caller: diner, rid: RID, orderId: cash.id, code: '0420' }), { message: /cancelled/ });
  assert.equal((await db.doc(`Restaurant/${RID}/orders/${cash.id}`).get()).data().paymentStatus, 'unpaid');
  await assert.rejects(service.choosePayment({ caller: diner, rid: RID, orderId: cash.id, paymentMethod: 'Card' }), { message: /cancelled/ });
});

test('real offers switched off: the server charges the normal price', { skip }, async () => {
  const r = db.collection('Restaurant').doc(RID);
  const endsAt = new Date(Date.parse('2026-12-06T06:30:00Z') + 3600000);
  await r.collection('menu').doc('idli').set({ name: 'Idli', price: '40', offer: { originalPrice: 60, offerPrice: 40, endsAt } });
  const on = await service.placeOrder(req({ paymentMethod: 'Online', items: [{ id: 'idli', quantity: 1 }] }));
  assert.equal(on.order.items[0].price, 40);
  await r.collection('settings').doc('discounts').set({ realOffersEnabled: false });
  const off = await service.placeOrder(req({ paymentMethod: 'Online', items: [{ id: 'idli', quantity: 1 }] }));
  assert.equal(off.order.items[0].price, 60);
  await r.collection('settings').doc('discounts').delete();
});

test('diner orders are limited per phone and per table; staff orders are not (TODO C5)', { skip }, async () => {
  const engine = await import('../src/billingEngine.mjs');
  const { createOrderService } = require('../src/placeOrder');
  const { createRateLimiter } = require('../src/rateLimit');
  let clock = Date.parse('2026-12-06T08:00:00Z');
  const limited = createOrderService({
    db, FieldValue: admin.firestore.FieldValue, engine, now: () => clock, randomCode: () => '0420',
    limiter: createRateLimiter({ db, now: () => clock }), limits: { perPhone: 2, perTable: 3 },
  });
  const other = { phone_number: '+919800000002' };
  await limited.placeOrder(req({ tableNo: '9' }));
  await limited.placeOrder(req({ tableNo: '9' }));
  await assert.rejects(limited.placeOrder(req({ tableNo: '9' })), (e) => e.code === 'resource-exhausted' && /Too many orders/.test(e.message));
  await limited.placeOrder(req({ tableNo: '9', caller: other })); // third order at table 9
  await assert.rejects(limited.placeOrder(req({ tableNo: '9', caller: { phone_number: '+919800000003' } })), (e) => e.code === 'resource-exhausted');
  await limited.placeStaffOrder({ caller: { staff: true, rid: RID }, rid: RID, tableNo: '9', phone: '+919800000004', customerName: 'Walk-in', items: [{ id: 'dosa', quantity: 1 }] });
  clock += 10 * 60 * 1000;
  await limited.placeOrder(req({ tableNo: '9' }));
  await db.recursiveDelete(db.collection('rateLimits'));
});

test('the same Checkout sent twice makes one order (clientRequestId)', { skip }, async () => {
  const first = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }], clientRequestId: 'chk-0001-abcd' }));
  const again = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }], clientRequestId: 'chk-0001-abcd' }));
  assert.equal(again.order.id, first.order.id);
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders.filter((o) => o.clientRequestId === 'chk-0001-abcd').length, 1);
  // A new attempt (new id) is a new order; a malformed id is refused.
  const other = await service.placeOrder(req({ paymentMethod: 'Cash', items: [{ id: 'dosa', quantity: 1 }], clientRequestId: 'chk-0002-abcd' }));
  assert.notEqual(other.order.id, first.order.id);
  await assert.rejects(service.placeOrder(req({ clientRequestId: 'bad id!' })), { code: 'invalid-argument' });
});
