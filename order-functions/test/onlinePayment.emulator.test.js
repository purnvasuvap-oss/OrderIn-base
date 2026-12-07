'use strict';
/** Runs against the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST). */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `online_test_${process.pid}`;
const NO_ACC = `online_noacc_${process.pid}`;
const PHONE = '+919800000001';
const SECRET = 'test-secret-not-real';
const sign = (o, p) => crypto.createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');
let db; let service; let payment; const created = [];

const serverOrder = (id, total, extra = {}) => ({
  id, phone: PHONE, placedBy: 'server', total, restaurantAmount: total - 10,
  paymentStatus: 'unpaid', paymentMethod: 'Online',
  bill: { total, restaurantAmount: total - 10, currency: 'INR' }, ...extra,
});

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const { createOnlinePaymentService } = require('../src/onlinePayment');
  let n = 0;
  service = createOnlinePaymentService({
    db, keySecret: () => SECRET, keyId: () => 'rzp_test_public', webhookSecret: () => 'whsec-test',
    razorpay: {
      createOrder: async (body) => { created.push(body); n += 1; return { id: `order_AAAAAA${n}${n}` }; },
      fetchPayment: async () => {
        if (payment === 'down') throw new (require('../src/errors').OrderError)('unavailable', 'Could not reach Razorpay. Please try again.');
        return payment;
      },
    },
    now: () => Date.parse('2026-12-06T06:30:00Z'),
  });
  const r = db.collection('Restaurant').doc(RID);
  await r.set({ Restaurant_name: 'Test Diner' });
  await r.collection('private').doc('payments').set({ routeAccountId: 'acc_TESTLINKED01' });
  await r.collection('orders').doc('ORD-1').set(serverOrder('ORD-1', 220));
  await r.collection('orders').doc('ORD-2').set(serverOrder('ORD-2', 99.5));
  await r.collection('orders').doc('ORD-PAID').set(serverOrder('ORD-PAID', 50, { paymentStatus: 'paid' }));
  await r.collection('orders').doc('ORD-BROWSER').set({ ...serverOrder('ORD-BROWSER', 50), placedBy: null });
  // The diner's own copy says ₹1: it must not matter.
  await r.collection('customers').doc(PHONE).set({
    pastOrders: [{ id: 'ORD-1', total: 1, paymentStatus: 'unpaid' }, { id: 'ORD-2', total: 1, paymentStatus: 'unpaid' }],
  });
  await db.collection('Restaurant').doc(NO_ACC).collection('orders').doc('ORD-1').set(serverOrder('ORD-1', 220));
});

test.after(async () => {
  if (skip) return;
  await db.recursiveDelete(db.collection('Restaurant').doc(RID));
  await db.recursiveDelete(db.collection('Restaurant').doc(NO_ACC));
  await db.recursiveDelete(db.collection('webhookEvents'));
  await Promise.all(['pay_BBBBBBBB', 'pay_DDDDDDDD', 'pay_WWWWWWWW', 'pay_LATELATE1', 'pay_LATELATE2'].map((p) => db.collection('paymentsUsed').doc(p).delete()));
});

test('the Razorpay order is made from the server bill, with the Route split', { skip }, async () => {
  // Anything else the browser sends (amount, phone, account) is ignored.
  const r = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-1', amount: 1, routeAccountId: 'acc_EVILEVIL01', phone: '1' });
  assert.deepEqual(r, { razorpayOrderId: 'order_AAAAAA11', amount: 22000, currency: 'INR', keyId: 'rzp_test_public', restaurantName: 'Test Diner' });
  const body = created.at(-1);
  assert.equal(body.amount, 22000);
  assert.deepEqual(body.notes, { rid: RID, orderId: 'ORD-1' });
  assert.equal(body.transfers[0].account, 'acc_TESTLINKED01');
  assert.equal(body.transfers[0].amount, 21000);
  assert.ok(!JSON.stringify(body).includes(PHONE));
  // Asking again returns the same Razorpay order.
  assert.equal((await service.createPaymentOrder({ rid: RID, orderId: 'ORD-1' })).razorpayOrderId, 'order_AAAAAA11');
  assert.equal(created.length, 1);
});

test('no payout account, paid, unknown or browser-made orders are refused', { skip }, async () => {
  await assert.rejects(service.createPaymentOrder({ rid: NO_ACC, orderId: 'ORD-1' }), { message: /not set up for this restaurant/ });
  await assert.rejects(service.createPaymentOrder({ rid: RID, orderId: 'ORD-PAID' }), { message: /already paid/ });
  await assert.rejects(service.createPaymentOrder({ rid: RID, orderId: 'nope' }), { code: 'not-found' });
  await assert.rejects(service.createPaymentOrder({ rid: RID, orderId: 'ORD-BROWSER' }), { code: 'not-found' });
  await assert.rejects(service.createPaymentOrder({ rid: 'a/b', orderId: 'ORD-1' }), { code: 'invalid-argument' });
});

const req = (over = {}) => ({
  rid: RID, orderId: 'ORD-1',
  razorpay_order_id: 'order_AAAAAA11', razorpay_payment_id: 'pay_BBBBBBBB',
  razorpay_signature: sign('order_AAAAAA11', 'pay_BBBBBBBB'), ...over,
});
const good = () => ({
  id: 'pay_BBBBBBBB', order_id: 'order_AAAAAA11', status: 'captured', amount: 22000, currency: 'INR',
  method: 'upi', notes: { rid: RID, orderId: 'ORD-1' },
});

test('a forged signature, or any mismatch with what the server created, is refused', { skip }, async () => {
  payment = good();
  await assert.rejects(service.confirmOnlinePayment(req({ razorpay_signature: 'a'.repeat(64) })), { code: 'permission-denied' });
  await assert.rejects(service.confirmOnlinePayment(req({ razorpay_signature: 'not-hex' })), { code: 'invalid-argument' });
  for (const bad of [
    { order_id: 'order_CCCCCCCC' },
    { amount: 100 }, // the diner's ₹1 copy, or any other amount
    { currency: 'USD' },
    { notes: { rid: 'other', orderId: 'ORD-1' } },
    { notes: { rid: RID, orderId: 'ORD-2' } },
  ]) {
    payment = { ...good(), ...bad };
    await assert.rejects(service.confirmOnlinePayment(req()), { code: 'permission-denied' }, JSON.stringify(bad));
  }
  payment = { ...good(), status: 'authorized' };
  await assert.rejects(service.confirmOnlinePayment(req()), { code: 'failed-precondition' });
  // A signed Razorpay order the server did not make for this order.
  await assert.rejects(service.confirmOnlinePayment(req({
    razorpay_order_id: 'order_ZZZZZZZZ', razorpay_signature: sign('order_ZZZZZZZZ', 'pay_BBBBBBBB'),
  })), { message: /not for this order/ });
  assert.equal((await db.doc(`Restaurant/${RID}/orders/ORD-1`).get()).data().paymentStatus, 'unpaid');
});

test('a real payment marks the order paid, once, and cannot pay another order', { skip }, async () => {
  payment = good();
  const { order } = await service.confirmOnlinePayment(req());
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.OnlinePayMethod, 'UPI');
  assert.equal(order.razorpayAmount, 220);
  assert.equal(order.phone, undefined);
  assert.equal((await db.doc(`Restaurant/${RID}/orders/ORD-1`).get()).data().paymentStatus, 'paid');
  const copy = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data().pastOrders[0];
  assert.equal(copy.paymentStatus, 'paid');
  assert.deepEqual((await db.doc('paymentsUsed/pay_BBBBBBBB').get()).data().orderId, 'ORD-1');
  // Again: fine.
  assert.equal((await service.confirmOnlinePayment(req())).order.paymentStatus, 'paid');

  // The same payment used for ORD-2 (whose Razorpay order the server also made).
  const r2 = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-2' });
  await assert.rejects(service.confirmOnlinePayment(req({
    orderId: 'ORD-2', razorpay_order_id: r2.razorpayOrderId, razorpay_signature: sign(r2.razorpayOrderId, 'pay_BBBBBBBB'),
  })), { code: 'permission-denied' });
  // A paid order cannot start a new payment.
  await assert.rejects(service.createPaymentOrder({ rid: RID, orderId: 'ORD-1' }), { message: /already paid/ });
});

test('only an admin sets or reads a payout account, and it must look right', { skip }, async () => {
  const admin = { admin: true, email: 'owner@example.com' };
  for (const caller of [null, { phone_number: PHONE }, { staff: true, rid: RID }]) {
    await assert.rejects(service.setRouteAccount({ caller, rid: NO_ACC, routeAccountId: 'acc_NEWLINKED01' }), { code: 'permission-denied' });
    await assert.rejects(service.getRouteAccount({ caller, rid: RID }), { code: 'permission-denied' });
  }
  await assert.rejects(service.setRouteAccount({ caller: admin, rid: NO_ACC, routeAccountId: 'bank 1234' }), { code: 'invalid-argument' });
  assert.equal((await service.getRouteAccount({ caller: admin, rid: RID })).routeAccountId, 'acc_TESTLINKED01');
  await service.setRouteAccount({ caller: admin, rid: NO_ACC, routeAccountId: 'acc_NEWLINKED01', name: 'Branch' });
  const saved = (await db.doc(`Restaurant/${NO_ACC}/private/payments`).get()).data();
  assert.equal(saved.routeAccountId, 'acc_NEWLINKED01');
  assert.equal(saved.updatedBy, 'owner@example.com');
  // Removing it stops online payment again.
  await service.setRouteAccount({ caller: admin, rid: NO_ACC, routeAccountId: '' });
  await assert.rejects(service.createPaymentOrder({ rid: NO_ACC, orderId: 'ORD-1' }), { message: /not set up/ });
});

test('money for an order cancelled meanwhile is recorded and flagged for refund, never marked paid', { skip }, async () => {
  const r = db.collection('Restaurant').doc(RID).collection('orders');
  await r.doc('ORD-C').set(serverOrder('ORD-C', 220));
  const made = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-C' });
  await r.doc('ORD-C').update({ status: 'Cancelled' }); // e.g. staff cancelled it while the diner paid
  payment = { ...good(), id: 'pay_DDDDDDDD', order_id: made.razorpayOrderId, notes: { rid: RID, orderId: 'ORD-C' } };
  const proof = { rid: RID, orderId: 'ORD-C', razorpay_order_id: made.razorpayOrderId, razorpay_payment_id: 'pay_DDDDDDDD',
    razorpay_signature: sign(made.razorpayOrderId, 'pay_DDDDDDDD') };
  await assert.rejects(service.confirmOnlinePayment(proof), { message: /refunded/ });
  const saved = (await r.doc('ORD-C').get()).data();
  assert.equal(saved.status, 'Cancelled');
  assert.equal(saved.paymentStatus, 'refund_due');
  assert.equal(saved.needsRefund, true);
  assert.equal(saved.razorpayPaymentId, 'pay_DDDDDDDD');
  assert.equal((await db.doc('paymentsUsed/pay_DDDDDDDD').get()).data().needsRefund, true);
  // Asking again changes nothing.
  await assert.rejects(service.confirmOnlinePayment(proof), { message: /refunded/ });
});

test('webhook: marks the order paid when the diner closed the page; signed, once per event', { skip }, async () => {
  const r = db.collection('Restaurant').doc(RID).collection('orders');
  await r.doc('ORD-W').set(serverOrder('ORD-W', 150));
  const made = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-W' });
  payment = { id: 'pay_WWWWWWWW', order_id: made.razorpayOrderId, status: 'captured', amount: 15000, currency: 'INR',
    method: 'card', notes: { rid: RID, orderId: 'ORD-W' } };
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
  const whSign = (b) => crypto.createHmac('sha256', 'whsec-test').update(b).digest('hex');

  assert.equal((await service.handleWebhook({ rawBody: body, signature: 'f'.repeat(64), eventId: 'evt_1' })).status, 400);
  assert.equal((await r.doc('ORD-W').get()).data().paymentStatus, 'unpaid');

  const ok = await service.handleWebhook({ rawBody: body, signature: whSign(body), eventId: 'evt_1' });
  assert.deepEqual(ok, { status: 200, result: 'paid' });
  const saved = (await r.doc('ORD-W').get()).data();
  assert.equal(saved.paymentStatus, 'paid');
  assert.equal(saved.OnlinePayMethod, 'Card');
  assert.equal((await db.doc('razorpaySettlementQueue/pay_WWWWWWWW').get()).data().orderId, 'ORD-W');
  // The same event again is skipped; the pay page confirming too is fine.
  assert.equal((await service.handleWebhook({ rawBody: body, signature: whSign(body), eventId: 'evt_1' })).result, 'already handled');
  const proof = { rid: RID, orderId: 'ORD-W', razorpay_order_id: made.razorpayOrderId, razorpay_payment_id: 'pay_WWWWWWWW',
    razorpay_signature: sign(made.razorpayOrderId, 'pay_WWWWWWWW') };
  assert.equal((await service.confirmOnlinePayment(proof)).order.paymentStatus, 'paid');

  // A tampered amount in a correctly signed event still has to match what Razorpay reports.
  await r.doc('ORD-X').set(serverOrder('ORD-X', 999));
  const madeX = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-X' });
  payment = { ...payment, id: 'pay_XXXXXXXX', order_id: madeX.razorpayOrderId, amount: 100, notes: { rid: RID, orderId: 'ORD-X' } };
  const bodyX = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: payment } } });
  const res = await service.handleWebhook({ rawBody: bodyX, signature: whSign(bodyX), eventId: 'evt_2' });
  assert.match(res.result, /permission-denied/);
  assert.equal((await r.doc('ORD-X').get()).data().paymentStatus, 'unpaid');
  // Other events are ignored.
  const other = JSON.stringify({ event: 'refund.created', payload: {} });
  // (refund.processed and payment.failed are handled: see the next test.)
  assert.equal((await service.handleWebhook({ rawBody: other, signature: whSign(other), eventId: 'evt_3' })).result, 'ignored refund.created');
});

test('webhook: payment.failed is noted on the unpaid order; refund.processed is recorded once (TODO F4)', { skip }, async () => {
  const whSign = (b) => crypto.createHmac('sha256', 'whsec-test').update(b).digest('hex');
  const send = (obj, id) => { const b = JSON.stringify(obj); return service.handleWebhook({ rawBody: b, signature: whSign(b), eventId: id }); };
  const r = db.collection('Restaurant').doc(RID).collection('orders');
  await r.doc('ORD-F').set(serverOrder('ORD-F', 120));
  const failed = { id: 'pay_FFFFFFFF', status: 'failed', error_code: 'BAD_REQUEST_ERROR', error_description: 'Card declined by bank',
    notes: { rid: RID, orderId: 'ORD-F' } };
  assert.equal((await send({ event: 'payment.failed', payload: { payment: { entity: failed } } }, 'evt_f1')).result, 'failure noted');
  const f = (await r.doc('ORD-F').get()).data();
  assert.equal(f.paymentStatus, 'unpaid');
  assert.equal(f.lastPaymentFailure.reason, 'Card declined by bank');

  // A duplicate payment waiting for a refund.
  await r.doc('ORD-R').set({ ...serverOrder('ORD-R', 100), paymentStatus: 'paid', needsRefund: true,
    duplicatePayment: { razorpayPaymentId: 'pay_RRRRRRRR', amount: 100 } });
  await db.doc('paymentsUsed/pay_RRRRRRRR').set({ rid: RID, orderId: 'ORD-R', amount: 10000, needsRefund: true });
  const part = { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_RRRRRRRR', amount: 4000 } } } };
  assert.equal((await send(part, 'evt_r1')).result, 'refund recorded (part)');
  assert.equal((await send(part, 'evt_r1')).result, 'already handled');
  // Same refund in a new event id: still recorded once.
  assert.equal((await send(part, 'evt_r1b')).result, 'already recorded');
  assert.equal((await r.doc('ORD-R').get()).data().needsRefund, true);
  const rest = { event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_2', payment_id: 'pay_RRRRRRRR', amount: 6000 } } } };
  assert.equal((await send(rest, 'evt_r2')).result, 'refund recorded (full)');
  const o = (await r.doc('ORD-R').get()).data();
  assert.equal(o.needsRefund, false);
  assert.equal(o.refundedAmount, 100);
  assert.equal(o.refunds.length, 2);
  assert.equal((await db.doc('paymentsUsed/pay_RRRRRRRR').get()).data().needsRefund, false);
  assert.equal((await db.doc('webhookEvents/evt_r2').get()).data().status, 'done');
});

test('webhook: two deliveries of one event at the same moment run it once', { skip }, async () => {
  const whSign = (b) => crypto.createHmac('sha256', 'whsec-test').update(b).digest('hex');
  await db.doc('paymentsUsed/pay_SSSSSSSS').set({ rid: RID, orderId: 'ORD-S', amount: 5000, needsRefund: true });
  await db.collection('Restaurant').doc(RID).collection('orders').doc('ORD-S').set({ ...serverOrder('ORD-S', 50), paymentStatus: 'paid' });
  const b = JSON.stringify({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_s', payment_id: 'pay_SSSSSSSS', amount: 1000 } } } });
  const results = await Promise.all([1, 2, 3].map(() => service.handleWebhook({ rawBody: b, signature: whSign(b), eventId: 'evt_same' })));
  assert.equal(results.filter((x) => x.result === 'already handled').length, 2);
  const o = (await db.collection('Restaurant').doc(RID).collection('orders').doc('ORD-S').get()).data();
  assert.equal(o.refunds.length, 1);
});

test('webhook: passing problems are retried by Razorpay (500), permanent refusals are not', { skip }, async () => {
  const whSign = (b) => crypto.createHmac('sha256', 'whsec-test').update(b).digest('hex');
  const r = db.collection('Restaurant').doc(RID).collection('orders');
  await r.doc('ORD-R').set(serverOrder('ORD-R', 120));
  const made = await service.createPaymentOrder({ rid: RID, orderId: 'ORD-R' });
  const entity = { id: 'pay_RRRRRRRR', order_id: made.razorpayOrderId, amount: 12000, currency: 'INR', method: 'upi', notes: { rid: RID, orderId: 'ORD-R' } };
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity } } });
  const send = () => service.handleWebhook({ rawBody: body, signature: whSign(body), eventId: 'evt_retry' });

  // Not captured yet: 500, and the event is not marked handled.
  payment = { ...entity, status: 'authorized' };
  assert.equal((await send()).status, 500);
  assert.equal((await db.doc('webhookEvents/evt_retry').get()).exists, false);
  assert.equal((await r.doc('ORD-R').get()).data().paymentStatus, 'unpaid');

  // Razorpay unreachable: 500.
  payment = 'down';
  assert.equal((await send()).status, 500);
  assert.equal((await db.doc('webhookEvents/evt_retry').get()).exists, false);

  payment = null;
  const NOW_SEC = Date.parse('2026-12-06T06:30:00Z') / 1000;
  const missing = (createdAt) => JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { ...entity, created_at: createdAt, notes: { rid: RID, orderId: 'ORD-MISSING' } } } } });
  // The order isn't saved yet, payment a minute old: 500, Razorpay retries.
  const down = missing(NOW_SEC - 60);
  assert.equal((await service.handleWebhook({ rawBody: down, signature: whSign(down), eventId: 'evt_missing' })).status, 500);
  assert.equal((await db.doc('webhookEvents/evt_missing').get()).exists, false);
  // Still missing an hour after the payment (deleted, or not ours): recorded, 200, no more retries (N3).
  const old = missing(NOW_SEC - 3600);
  const gaveUp = await service.handleWebhook({ rawBody: old, signature: whSign(old), eventId: 'evt_missing_old' });
  assert.equal(gaveUp.status, 200);
  assert.match(gaveUp.result, /^not-found/);
  assert.equal((await db.doc('webhookEvents/evt_missing_old').get()).data().status, 'done');
  // No time on the payment at all: treated as old.
  const undated = missing(undefined);
  assert.equal((await service.handleWebhook({ rawBody: undated, signature: whSign(undated), eventId: 'evt_missing_undated' })).status, 200);

  // Razorpay's retry after the capture: paid.
  payment = { ...entity, status: 'captured' };
  assert.deepEqual(await send(), { status: 200, result: 'paid' });
  assert.equal((await r.doc('ORD-R').get()).data().paymentStatus, 'paid');
  assert.equal((await db.doc('webhookEvents/evt_retry').get()).data().status, 'done');
  await db.doc('paymentsUsed/pay_RRRRRRRR').delete();
});

test('a genuine payment for an old bill is recorded for a refund, never refused silently (Fix 8)', { skip }, async () => {
  const ref = db.doc(`Restaurant/${RID}/orders/ORD-LATE`);
  // The diner started paying ₹300 online, then switched to cash (bill now ₹310).
  await ref.set(serverOrder('ORD-LATE', 310, {
    paymentMethod: 'Cash', razorpayOrderId: null, razorpayAmountMinor: null, razorpayCurrency: 'INR',
    previousRazorpayOrders: [{ id: 'order_OLDOLD01', amountMinor: 30000 }],
  }));
  const late = (p) => ({
    rid: RID, orderId: 'ORD-LATE', razorpay_order_id: 'order_OLDOLD01', razorpay_payment_id: p,
    razorpay_signature: sign('order_OLDOLD01', p),
  });
  payment = { id: 'pay_LATELATE1', order_id: 'order_OLDOLD01', status: 'captured', amount: 30000, currency: 'INR', method: 'upi', notes: { rid: RID, orderId: 'ORD-LATE' } };
  // A wrong amount for the old Razorpay order is still not genuine.
  payment = { ...payment, amount: 100 };
  await assert.rejects(service.confirmOnlinePayment(late('pay_LATELATE1')), { code: 'permission-denied' });
  payment = { ...payment, amount: 30000 };
  await assert.rejects(service.confirmOnlinePayment(late('pay_LATELATE1')), { code: 'failed-precondition', message: /will be refunded/ });
  let doc = (await ref.get()).data();
  assert.equal(doc.paymentStatus, 'unpaid');
  assert.equal(doc.needsRefund, true);
  assert.deepEqual(doc.mismatchedPayments, [{
    razorpayPaymentId: 'pay_LATELATE1', razorpayOrderId: 'order_OLDOLD01', amount: 300, billTotal: 310, at: '2026-12-06T06:30:00.000Z', reason: 'bill_changed',
  }]);
  const used = (await db.doc('paymentsUsed/pay_LATELATE1').get()).data();
  assert.equal(used.needsRefund, true);
  assert.equal(used.orderId, 'ORD-LATE');
  // Asked again (webhook after the pay page): same answer, nothing new written.
  await assert.rejects(service.confirmOnlinePayment(late('pay_LATELATE1')), { message: /will be refunded/ });

  // The current Razorpay order, but the bill changed since it was made.
  await ref.set({ razorpayOrderId: 'order_CURCUR01', razorpayAmountMinor: 30000, paymentMethod: 'Online' }, { merge: true });
  payment = { ...payment, id: 'pay_LATELATE2', order_id: 'order_CURCUR01' };
  await assert.rejects(service.confirmOnlinePayment({
    rid: RID, orderId: 'ORD-LATE', razorpay_order_id: 'order_CURCUR01', razorpay_payment_id: 'pay_LATELATE2',
    razorpay_signature: sign('order_CURCUR01', 'pay_LATELATE2'),
  }), { message: /will be refunded/ });
  doc = (await ref.get()).data();
  assert.equal(doc.paymentStatus, 'unpaid');
  assert.deepEqual(doc.mismatchedPayments.map((m) => m.razorpayPaymentId), ['pay_LATELATE1', 'pay_LATELATE2']);
  assert.equal((await db.doc('paymentsUsed/pay_LATELATE2').get()).data().needsRefund, true);
});
