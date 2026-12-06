'use strict';
/** Runs against the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST). */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `online_test_${process.pid}`;
const PHONE = '+919800000001';
const SECRET = 'test-secret-not-real';
const sign = (o, p) => crypto.createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');
let db; let service; let payment;

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const { createOnlinePaymentService } = require('../src/onlinePayment');
  service = createOnlinePaymentService({
    db, keySecret: () => SECRET, fetchPayment: async () => payment, now: () => Date.parse('2026-12-06T06:30:00Z'),
  });
  await db.doc(`Restaurant/${RID}/customers/${PHONE}`).set({
    pastOrders: [
      { id: 'ORD-1', total: 220, paymentStatus: 'unpaid', paymentMethod: 'Online' },
      { id: 'ORD-2', total: 99.5, paymentStatus: 'unpaid', paymentMethod: 'Online' },
    ],
  });
});

test.after(async () => {
  if (!skip) await db.recursiveDelete(db.collection('Restaurant').doc(RID));
});

const req = (over = {}) => ({
  rid: RID, orderId: 'ORD-1', phone: PHONE,
  razorpay_order_id: 'order_AAAAAAAA', razorpay_payment_id: 'pay_BBBBBBBB',
  razorpay_signature: sign('order_AAAAAAAA', 'pay_BBBBBBBB'), ...over,
});

test('a forged signature or a payment for another Razorpay order is refused', { skip }, async () => {
  payment = { id: 'pay_BBBBBBBB', order_id: 'order_AAAAAAAA', status: 'captured', amount: 22000, method: 'upi' };
  await assert.rejects(service.confirmOnlinePayment(req({ razorpay_signature: 'a'.repeat(64) })), { code: 'permission-denied' });
  await assert.rejects(service.confirmOnlinePayment(req({ razorpay_signature: 'not-hex' })), { code: 'invalid-argument' });
  payment = { ...payment, order_id: 'order_CCCCCCCC' };
  await assert.rejects(service.confirmOnlinePayment(req()), { code: 'permission-denied' });
  payment = { ...payment, order_id: 'order_AAAAAAAA', status: 'failed' };
  await assert.rejects(service.confirmOnlinePayment(req()), { code: 'failed-precondition' });
});

test('the amount must match the order total', { skip }, async () => {
  payment = { id: 'pay_BBBBBBBB', order_id: 'order_AAAAAAAA', status: 'captured', amount: 100, method: 'upi' };
  await assert.rejects(service.confirmOnlinePayment(req()), { message: /does not match/ });
  const customer = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data();
  assert.equal(customer.pastOrders[0].paymentStatus, 'unpaid');
});

test('a real payment marks the order paid, once', { skip }, async () => {
  payment = { id: 'pay_BBBBBBBB', order_id: 'order_AAAAAAAA', status: 'captured', amount: 22000, currency: 'INR', method: 'upi' };
  const { order } = await service.confirmOnlinePayment(req());
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.OnlinePayMethod, 'UPI');
  assert.equal(order.razorpayAmount, 220);
  assert.equal((await db.doc(`Restaurant/${RID}/orders/ORD-1`).get()).data().paymentStatus, 'paid');
  // Again: fine. The same payment for another order: refused.
  assert.equal((await service.confirmOnlinePayment(req())).order.paymentStatus, 'paid');
  await assert.rejects(service.confirmOnlinePayment(req({ orderId: 'ORD-2' })), { message: /already used/ });
});
