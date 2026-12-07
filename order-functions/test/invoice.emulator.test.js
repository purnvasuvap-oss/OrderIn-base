'use strict';
/** Tax invoice numbers (TODO F1). Runs against the Firestore emulator. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `invoice_test_${process.pid}`;
const OFF = `invoice_off_${process.pid}`;
const PHONE = '+919800000021';
const SECRET = 'test-secret-not-real';
const NOW = Date.parse('2026-12-07T06:30:00Z');
const sign = (o, p) => crypto.createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');
const diner = { phone_number: PHONE };
const staff = { staff: true, rid: RID, username: 'cashier' };
let db; let orders; let pay; let payment; let n = 0;

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const engine = await import('../src/billingEngine.mjs');
  const { createOrderService } = require('../src/placeOrder');
  const { createOnlinePaymentService } = require('../src/onlinePayment');
  orders = createOrderService({ db, FieldValue: admin.firestore.FieldValue, engine, now: () => NOW, randomCode: () => '4321' });
  pay = createOnlinePaymentService({
    db, keySecret: () => SECRET, keyId: () => 'rzp_test_public', engine,
    razorpay: { createOrder: async () => { n += 1; return { id: `order_INV${n}${n}AAAA` }; }, fetchPayment: async () => payment },
    now: () => NOW,
  });
  for (const rid of [RID, OFF]) {
    const r = db.collection('Restaurant').doc(rid);
    await r.set({ Restaurant_name: 'Invoice Diner', status: 'Active' });
    await r.collection('settings').doc('billing').set({
      taxes: [{ code: 'GST', label: 'GST', rate: 5 }],
      platformFee: { enabled: false },
      ...(rid === RID ? {
        invoice: {
          enabled: true, prefix: 'SH', legalName: 'Spice Hut Pvt Ltd', taxIdLabel: 'GSTIN', taxId: '36ABCDE1234F1Z5',
          licenceLabel: 'FSSAI', licence: '13612345000123', codeLabel: 'SAC', code: '996331', splitTax: true,
        },
      } : {}),
    });
    await r.collection('menu').doc('thali').set({ name: 'Thali', price: 100 });
    await r.collection('private').doc('payments').set({ routeAccountId: 'acc_TESTLINKED01' });
  }
});

test.after(async () => {
  if (skip) return;
  await db.recursiveDelete(db.collection('Restaurant').doc(RID));
  await db.recursiveDelete(db.collection('Restaurant').doc(OFF));
  await Promise.all(['pay_INVOICE0001'].map((p) => db.collection('paymentsUsed').doc(p).delete()));
});

const place = (paymentMethod, rid = RID) => orders.placeOrder({ caller: diner, rid, paymentMethod, tableNo: '2', items: [{ id: 'thali', quantity: 1 }] });
const counter = async () => (await db.doc(`Restaurant/${RID}/invoiceCounters/26-27`).get()).data();

test('counter code, staff and online payments get invoice numbers 1, 2, 3 with no gaps', { skip }, async () => {
  const card = (await place('Card')).order;
  assert.equal(card.invoice, undefined); // not paid yet: no number
  assert.deepEqual(card.bill.lines.filter((l) => l.code.startsWith('tax:')).map((l) => [l.label, l.amount]), [['CGST 2.5%', 2.5], ['SGST 2.5%', 2.5]]);

  // A wrong code uses no number.
  await assert.rejects(orders.confirmCounterCode({ caller: diner, rid: RID, orderId: card.id, code: '0000' }));
  assert.equal(await counter(), undefined);

  const first = await orders.confirmCounterCode({ caller: diner, rid: RID, orderId: card.id, code: '4321' });
  assert.equal(first.order.invoice.no, 'SH/26-27/00001');
  assert.equal(first.order.invoice.taxId, '36ABCDE1234F1Z5');
  assert.equal(first.order.invoice.licenceLabel, 'FSSAI');
  assert.equal(first.order.invoice.code, '996331');
  // The diner's own copy carries it too.
  const mine = (await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get()).data().pastOrders.find((o) => o.id === card.id);
  assert.equal(mine.invoice.no, 'SH/26-27/00001');

  const cash = (await place('Cash')).order;
  const second = await orders.markOrderPaid({ caller: staff, rid: RID, orderId: cash.id, paymentMethod: 'Cash' });
  assert.equal(second.order.invoice.no, 'SH/26-27/00002');
  // Marking it paid again keeps its number and takes no new one.
  const again = await orders.markOrderPaid({ caller: staff, rid: RID, orderId: cash.id, paymentMethod: 'Cash' });
  assert.equal(again.order.invoice.no, 'SH/26-27/00002');
  assert.equal((await counter()).next, 3);

  const online = (await place('Online')).order;
  const { razorpayOrderId, amount } = await pay.createPaymentOrder({ rid: RID, orderId: online.id });
  payment = { id: 'pay_INVOICE0001', order_id: razorpayOrderId, amount, currency: 'INR', status: 'captured', method: 'upi', notes: { rid: RID, orderId: online.id } };
  const third = await pay.confirmOnlinePayment({
    rid: RID, orderId: online.id, razorpay_order_id: razorpayOrderId, razorpay_payment_id: 'pay_INVOICE0001', razorpay_signature: sign(razorpayOrderId, 'pay_INVOICE0001'),
  });
  assert.equal(third.order.invoice.no, 'SH/26-27/00003');
  assert.deepEqual(await counter(), { next: 4, fy: '26-27', updatedAt: (await counter()).updatedAt });
});

test('payments at the same moment never share a number', { skip }, async () => {
  const placed = [];
  for (let i = 0; i < 4; i += 1) placed.push((await place('Cash')).order);
  const paid = await Promise.all(placed.map((o) => orders.markOrderPaid({ caller: staff, rid: RID, orderId: o.id, paymentMethod: 'Cash' })));
  const seqs = paid.map((p) => p.order.invoice.seq).sort((a, b) => a - b);
  assert.deepEqual(seqs, [4, 5, 6, 7]);
});

test('invoices off: no number, no counter, taxes as configured', { skip }, async () => {
  const { order } = await orders.placeOrder({ caller: diner, rid: OFF, paymentMethod: 'Cash', tableNo: '2', items: [{ id: 'thali', quantity: 1 }] });
  const paid = await orders.markOrderPaid({ caller: { staff: true, rid: OFF }, rid: OFF, orderId: order.id, paymentMethod: 'Cash' });
  assert.equal(paid.order.invoice, undefined);
  assert.deepEqual(paid.order.bill.lines.filter((l) => l.code.startsWith('tax:')).map((l) => l.label), ['GST 5%']);
  assert.equal((await db.collection(`Restaurant/${OFF}/invoiceCounters`).get()).size, 0);
});
