'use strict';
/**
 * Platform charge on every order (TODO B4). Runs against the Firestore
 * emulator (skipped without FIRESTORE_EMULATOR_HOST).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `dues_test_${process.pid}`;
const RID_X = `dues_deduct_${process.pid}`;
const PHONE = '+919800000077';
const SECRET = 'test-secret-not-real';
const NOW = Date.parse('2026-12-06T06:30:00Z');
const sign = (o, p) => crypto.createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');
const diner = { phone_number: PHONE };
const staff = { staff: true, rid: RID, uid: 'staff-1', username: 'cashier' };
const otherStaff = { staff: true, rid: 'someone_else', uid: 'staff-2' };
const adminCaller = { admin: true, email: 'admin@example.com' };

let db; let FieldValue; let orders; let pay; let duesSvc; let payment; const created = [];
const owed = async (rid, orderId) => (await db.collection('platformDues').doc(`${rid}_${orderId}`).get());

const captured = (rzpOrderId, paymentId, rid, orderId, amount) => ({
  id: paymentId, order_id: rzpOrderId, amount, currency: 'INR', status: 'captured', method: 'upi', notes: { rid, orderId },
});

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  FieldValue = admin.firestore.FieldValue;
  const engine = await import('../src/billingEngine.mjs');
  const { createOrderService } = require('../src/placeOrder');
  const { createOnlinePaymentService } = require('../src/onlinePayment');
  const { createPlatformDuesService } = require('../src/platformDues');
  orders = createOrderService({ db, FieldValue, engine, now: () => NOW, randomCode: () => '1234' });
  let n = 0;
  pay = createOnlinePaymentService({
    db, keySecret: () => SECRET, keyId: () => 'rzp_test_public',
    razorpay: {
      createOrder: async (body) => { created.push(body); n += 1; return { id: `order_DUES${n}${n}AAAA` }; },
      fetchPayment: async () => payment,
    },
    now: () => NOW,
  });
  duesSvc = createPlatformDuesService({ db, now: () => NOW });

  for (const rid of [RID, RID_X]) {
    const r = db.collection('Restaurant').doc(rid);
    await r.set({ Restaurant_name: rid === RID ? 'Dues Diner' : 'Deduct Diner', status: 'Active' });
    // ₹100 food -> 5% platform charge (5.00) + 18% GST on it (0.90), on top.
    await r.collection('settings').doc('billing').set({
      platformFee: { enabled: true, mode: 'percent', value: 5, label: 'Platform charge', tax: { label: 'GST', rate: 18, included: false } },
    });
    await r.collection('menu').doc('thali').set({ name: 'Thali', price: 100 });
    await r.collection('private').doc('payments').set({ routeAccountId: 'acc_TESTLINKED01', deductDuesFromTransfers: rid === RID_X });
  }
});

test.after(async () => {
  if (skip) return;
  for (const rid of [RID, RID_X]) await db.recursiveDelete(db.collection('Restaurant').doc(rid));
  for (const col of ['platformDues', 'platformSettlements']) {
    const snap = await db.collection(col).where('rid', 'in', [RID, RID_X]).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
  const used = await db.collection('paymentsUsed').where('rid', 'in', [RID, RID_X]).get();
  await Promise.all(used.docs.map((d) => d.ref.delete()));
  const queue = await db.collection('razorpaySettlementQueue').where('restaurantId', 'in', [RID, RID_X]).get();
  await Promise.all(queue.docs.map((d) => d.ref.delete()));
});

const placeDiner = (paymentMethod, rid = RID) => orders.placeOrder({ caller: diner, rid, paymentMethod, tableNo: '3', items: [{ id: 'thali', quantity: 1 }] });

test('card at the counter (diner code): the restaurant owes the charge, written once', { skip }, async () => {
  const { order } = await placeDiner('Card');
  assert.equal(order.total, 105.9);
  assert.equal(order.platformFee, 5.9);
  await orders.confirmCounterCode({ caller: diner, rid: RID, orderId: order.id, code: '1234' });
  const line = (await owed(RID, order.id)).data();
  assert.deepEqual(
    { method: line.method, source: line.source, fee: line.fee, feeTax: line.feeTax, amount: line.amount, total: line.total, status: line.status, month: line.month },
    { method: 'Card', source: 'customer', fee: 5, feeTax: 0.9, amount: 5.9, total: 105.9, status: 'owed', month: '2026-12' },
  );
  // Confirming again changes nothing.
  await orders.confirmCounterCode({ caller: diner, rid: RID, orderId: order.id, code: '1234' });
  assert.equal((await owed(RID, order.id)).data().createdAtMs, line.createdAtMs);
});

test('staff counter order: priced on the server with the charge; staff mark it paid in cash', { skip }, async () => {
  const req = { rid: RID, tableNo: '2', phone: '98765 43210', customerName: 'Ravi', items: [{ id: 'thali', quantity: 1, price: 1 }] };
  await assert.rejects(orders.placeStaffOrder({ ...req, caller: diner }), { code: 'permission-denied' });
  await assert.rejects(orders.placeStaffOrder({ ...req, caller: otherStaff }), { code: 'permission-denied' });
  const { order } = await orders.placeStaffOrder({ ...req, caller: staff });
  assert.equal(order.items[0].price, 100); // not the 1 the browser sent
  assert.equal(order.platformFee, 5.9);
  assert.equal(order.isManualOrder, true);
  assert.equal(order.counterCode, undefined);
  const doc = (await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data();
  assert.equal(doc.source, 'staff');
  assert.equal(doc.phone, '9876543210');

  await assert.rejects(orders.markOrderPaid({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Cash' }), { code: 'permission-denied' });
  await assert.rejects(orders.markOrderPaid({ caller: staff, rid: RID, orderId: order.id, paymentMethod: 'Online' }), { code: 'invalid-argument' });
  const paid = await orders.markOrderPaid({ caller: staff, rid: RID, orderId: order.id, paymentMethod: 'Cash' });
  assert.equal(paid.order.paymentStatus, 'paid');
  assert.equal(paid.order.total, 106); // billed again for cash: 105.90 rounds to 106
  assert.equal(paid.order.markedPaidBy, 'cashier');
  const line = (await owed(RID, order.id)).data();
  assert.equal(line.amount, 5.9);
  assert.equal(line.source, 'staff');
  assert.equal(line.method, 'Cash');
  // Marking it again is harmless and owes nothing more.
  await orders.markOrderPaid({ caller: staff, rid: RID, orderId: order.id, paymentMethod: 'Cash' });
  assert.equal((await owed(RID, order.id)).data().createdAtMs, line.createdAtMs);
});

test('online: OrderIn\'s share is collected through Route, no dues line', { skip }, async () => {
  const { order } = await placeDiner('Online');
  const { razorpayOrderId } = await pay.createPaymentOrder({ rid: RID, orderId: order.id });
  payment = captured(razorpayOrderId, 'pay_DUESONLINE1', RID, order.id, 10590);
  await pay.confirmOnlinePayment({ rid: RID, orderId: order.id, razorpay_order_id: razorpayOrderId, razorpay_payment_id: 'pay_DUESONLINE1', razorpay_signature: sign(razorpayOrderId, 'pay_DUESONLINE1') });
  const doc = (await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data();
  assert.equal(doc.paymentStatus, 'paid');
  assert.equal(doc.platformFeeCollected, 5.9);
  assert.equal(doc.platformFeeMonth, '2026-12');
  assert.equal((await owed(RID, order.id)).exists, false);
});

test('paid at the counter and then online too: the online payment is flagged for refund', { skip }, async () => {
  const { order } = await placeDiner('Online');
  const { razorpayOrderId } = await pay.createPaymentOrder({ rid: RID, orderId: order.id });
  await orders.markOrderPaid({ caller: staff, rid: RID, orderId: order.id, paymentMethod: 'Cash' });
  payment = captured(razorpayOrderId, 'pay_DUESTWICE1', RID, order.id, 10590);
  await assert.rejects(
    pay.confirmOnlinePayment({ rid: RID, orderId: order.id, razorpay_order_id: razorpayOrderId, razorpay_payment_id: 'pay_DUESTWICE1', razorpay_signature: sign(razorpayOrderId, 'pay_DUESTWICE1') }),
    { message: /will be refunded/ },
  );
  const doc = (await db.doc(`Restaurant/${RID}/orders/${order.id}`).get()).data();
  assert.equal(doc.paymentStatus, 'paid');
  assert.equal(doc.paidVia, 'staff');
  assert.equal(doc.needsRefund, true);
  assert.equal(doc.duplicatePayment.razorpayPaymentId, 'pay_DUESTWICE1');
  assert.equal((await db.collection('paymentsUsed').doc('pay_DUESTWICE1').get()).data().needsRefund, true);
});

test('POS order: the server works out the charge itself and records it once', { skip }, async () => {
  const ref = db.doc(`Restaurant/${RID}/orders/pos_1`);
  const posOrder = {
    source: 'pos', paymentStatus: 'paid', items: [{ name: 'Thali', price: 100, qty: 2 }], discount: 0,
    total: 200, platformFee: 0, payments: [{ method: 'cash', amount: 200 }],
  };
  await ref.set(posOrder);
  assert.deepEqual(await orders.recordPosDues({ rid: RID, orderId: 'pos_1', after: posOrder }).then(({ written, reason }) => ({ written, reason })), { written: true, reason: 'written' });
  const line = (await owed(RID, 'pos_1')).data();
  assert.equal(line.amount, 11.8); // 5% of 200 = 10, + 18% GST = 1.80; the POS's own "0" is ignored
  assert.equal(line.source, 'pos');
  assert.equal(line.method, 'Cash');
  assert.deepEqual(await orders.recordPosDues({ rid: RID, orderId: 'pos_1', after: posOrder }).then(({ written, reason }) => ({ written, reason })), { written: false, reason: 'already-recorded' });
  assert.equal((await orders.recordPosDues({ rid: RID, orderId: 'x', after: { ...posOrder, source: 'customer' } })).reason, 'not-pos');
  assert.equal((await orders.recordPosDues({ rid: RID, orderId: 'x', after: { ...posOrder, paymentStatus: 'pending' } })).reason, 'not-paid');
  // 1 × ₹40 Cash, 5% fee with 18% GST on top (the live setting): ₹2 + ₹0.36 = ₹2.36, written once.
  const RID40 = `${RID}_pos40`;
  await db.doc(`Restaurant/${RID40}/settings/billing`).set({ platformFee: { enabled: true, mode: 'percent', value: 5, staffOrders: true, tax: { label: 'GST', rate: 18, included: false } } });
  const pos40 = { source: 'pos', paymentStatus: 'paid', items: [{ name: 'Tea', price: 40, qty: 1 }], payments: [{ method: 'cash' }], total: 47.16 };
  assert.deepEqual(await orders.recordPosDues({ rid: RID40, orderId: 'pos_40', after: pos40 }), { written: true, reason: 'written', fee: 2.36, feeTax: 0.36, method: 'Cash' });
  assert.equal((await owed(RID40, 'pos_40')).data().amount, 2.36);
  assert.equal((await orders.recordPosDues({ rid: RID40, orderId: 'pos_40', after: pos40 })).written, false);
  assert.equal((await db.collection('platformDues').where('rid', '==', RID40).get()).size, 1);
});

test('ledger: collected online vs owed; "Mark settled" clears the balance once', { skip }, async () => {
  await assert.rejects(duesSvc.platformLedger({ caller: staff, month: '2026-12' }), { code: 'permission-denied' });
  const owedLines = (await db.collection('platformDues').where('rid', '==', RID).get()).docs.map((d) => d.data().amount);
  const owedTotal = Math.round(owedLines.reduce((a, b) => a + b, 0) * 100) / 100;
  assert.equal(owedLines.length, 4); // card (code), staff cash, paid-twice cash, POS

  const before = (await duesSvc.platformLedger({ caller: adminCaller, month: '2026-12' })).rows.find((r) => r.rid === RID);
  assert.equal(before.collected, 5.9);
  assert.equal(before.collectedOrders, 1);
  assert.equal(before.owed, owedTotal);
  assert.equal(before.settled, 0);
  assert.equal(before.balance, owedTotal);

  const done = await duesSvc.settlePlatformDues({ caller: adminCaller, rid: RID, month: '2026-12', note: 'UPI ref 123' });
  assert.equal(done.amount, owedTotal);
  assert.equal(done.count, 4);
  const settlement = (await db.collection('platformSettlements').doc(done.settlementId).get()).data();
  assert.equal(settlement.method, 'manual');
  assert.equal(settlement.note, 'UPI ref 123');

  const after = (await duesSvc.platformLedger({ caller: adminCaller, month: '2026-12' })).rows.find((r) => r.rid === RID);
  assert.equal(after.settled, owedTotal);
  assert.equal(after.balance, 0);
  await assert.rejects(duesSvc.settlePlatformDues({ caller: adminCaller, rid: RID, month: '2026-12' }), { message: /Nothing is owed/ });
});

test('monthly statement: one line per order, the charge and its tax in their own columns', { skip }, async () => {
  const s = await duesSvc.platformDuesStatement({ caller: adminCaller, rid: RID, month: '2026-12' });
  assert.equal(s.restaurantName, 'Dues Diner');
  assert.equal(s.lines.length, 4);
  assert.match(s.csv, /^Statement,Platform charge owed to OrderIn\n/);
  assert.match(s.csv, /\nDate,Order,Paid by,Order total,Platform charge,GST on Platform charge,Amount owed,Status\n/);
  assert.match(s.csv, /,pos_1,Cash,200\.00,10\.00,1\.80,11\.80,settled\n/);
  await assert.rejects(duesSvc.platformDuesStatement({ caller: adminCaller, rid: RID, month: 'December' }), { code: 'invalid-argument' });
});

test('optional: online payouts keep back unsettled dues, never below ₹1, and settle them', { skip }, async () => {
  for (const [id, amount, ms] of [['a', 5, 1], ['b', 3, 2], ['c', 200, 3]]) {
    await db.collection('platformDues').doc(`${RID_X}_old_${id}`).set({
      rid: RID_X, orderId: `old_${id}`, amount, fee: amount, feeTax: 0, total: amount * 20, method: 'Cash', status: 'owed', month: '2026-11', createdAtMs: ms,
    });
  }
  const { order } = await placeDiner('Online', RID_X);
  const { razorpayOrderId } = await pay.createPaymentOrder({ rid: RID_X, orderId: order.id });
  const body = created.at(-1);
  // Restaurant's share 100.00; lines of 5 and 3 fit (the 200 one does not): 92.00 goes out.
  assert.equal(body.transfers[0].amount, 9200);
  let doc = (await db.doc(`Restaurant/${RID_X}/orders/${order.id}`).get()).data();
  assert.equal(doc.duesDeducted, 8);
  assert.equal(doc.restaurantTransfer, 92);
  assert.equal((await owed(RID_X, 'old_a')).data().status, 'reserved');
  assert.equal((await owed(RID_X, 'old_c')).data().status, 'owed');

  payment = captured(razorpayOrderId, 'pay_DUESDEDUCT1', RID_X, order.id, 10590);
  await pay.confirmOnlinePayment({ rid: RID_X, orderId: order.id, razorpay_order_id: razorpayOrderId, razorpay_payment_id: 'pay_DUESDEDUCT1', razorpay_signature: sign(razorpayOrderId, 'pay_DUESDEDUCT1') });
  assert.equal((await owed(RID_X, 'old_a')).data().status, 'settled');
  assert.equal((await owed(RID_X, 'old_b')).data().status, 'settled');
  const settlement = (await db.collection('platformSettlements').doc('route_pay_DUESDEDUCT1').get()).data();
  assert.equal(settlement.method, 'route_deduction');
  assert.equal(settlement.amount, 8);
  const ledger = (await duesSvc.platformLedger({ caller: adminCaller, month: '2026-11' })).rows.find((r) => r.rid === RID_X);
  assert.equal(ledger.settled, 8);
  assert.equal(ledger.balance, 200);
  doc = (await db.doc(`Restaurant/${RID_X}/orders/${order.id}`).get()).data();
  assert.equal(doc.platformFeeCollected, 5.9);
});
