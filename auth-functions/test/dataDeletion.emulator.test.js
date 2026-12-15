'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';

let db;
let service;
let deleted;
const PHONE = '+919811122233';
const { createDataDeletionService } = require('../src/dataDeletion');
const { AuthError } = require('../src/service');

test.before(async () => {
  if (skip) return;
  const admin = require('firebase-admin');
  const app = admin.apps.find((a) => a.name === 'deletion') || admin.initializeApp({ projectId: 'demo-orderin' }, 'deletion');
  db = app.firestore();
  deleted = [];
  const authAdmin = {
    getUserByPhoneNumber: async (p) => {
      if (p !== PHONE) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' });
      return { uid: 'diner-1' };
    },
    deleteUser: async (uid) => { deleted.push(uid); },
  };
  service = createDataDeletionService({ db, authAdmin, AuthError, now: () => Date.parse('2026-12-07T10:00:00Z') });
  await db.recursiveDelete(db.collection('dataDeletionRequests'));
  for (const rid of ['del_r1', 'del_r2']) await db.recursiveDelete(db.collection('Restaurant').doc(rid));
  const r1 = db.collection('Restaurant').doc('del_r1');
  await r1.set({ Restaurant_name: 'One' });
  await r1.collection('customers').doc(PHONE).set({ username: 'Asha', pastOrders: [{ id: 'O1' }], review: { stars: 5 } });
  await r1.collection('customers').doc('+919800000000').set({ username: 'Other' });
  await r1.collection('orders').doc('O1').set({ phone: PHONE, username: 'Asha', customerNames: ['Asha'], total: 100 });
  // An order copied by copy-orders-to-documents.js: the number is in phoneNumber.
  await r1.collection('orders').doc('OLD1').set({ phoneNumber: PHONE, username: 'Asha', migratedFrom: { collection: 'customers', phone: PHONE, index: 0 }, total: 70 });
  await db.collection('razorpaySettlementQueue').doc('pay_DELTEST01').set({ customerPhone: PHONE, orderId: 'O1', status: 'pending' });
  await db.collection('razorpaySettlementQueue').doc('pay_DELTEST02').set({ customerPhone: '+919800000000', orderId: 'O2', status: 'pending' });
  await r1.collection('orders').doc('O2').set({ phone: '+919800000000', username: 'Other', total: 50 });
  await r1.collection('serviceRequests').doc('T1_waiter').set({ phone: PHONE, status: 'open' });
  const r2 = db.collection('Restaurant').doc('del_r2');
  await r2.set({ Restaurant_name: 'Two' });
  await r2.collection('customers').doc(PHONE).set({ username: 'Asha' });
});

const diner = { uid: 'diner-1', phone_number: PHONE };
const admin = { uid: 'a1', admin: true, email: 'owner@example.com' };

test('a diner asks once; asking again keeps the same request (TODO F3)', { skip }, async () => {
  await assert.rejects(service.requestDataDeletion({ caller: { uid: 'x' }, rid: 'del_r1' }), (e) => e.code === 'unauthenticated');
  const first = await service.requestDataDeletion({ caller: diner, rid: 'del_r1', reason: 'moving away' });
  assert.equal(first.status, 'pending');
  const again = await service.requestDataDeletion({ caller: diner, rid: 'del_r1' });
  assert.equal(again.requestedAt, first.requestedAt);
  await assert.rejects(service.adminListDeletionRequests({ caller: diner }), (e) => e.code === 'permission-denied');
  const list = await service.adminListDeletionRequests({ caller: admin });
  assert.equal(list.requests.length, 1);
  assert.equal(list.requests[0].phone, PHONE);
});

test('an admin carries it out: records and account gone, bills kept without the name', { skip }, async () => {
  await assert.rejects(service.adminProcessDeletion({ caller: diner, requestId: '919811122233' }), (e) => e.code === 'permission-denied');
  const { status, result } = await service.adminProcessDeletion({ caller: admin, requestId: '919811122233' });
  assert.equal(status, 'done');
  assert.deepEqual(result, { customerRecords: 2, ordersAnonymised: 2, serviceRequests: 1, settlementRecords: 1, authAccount: true });
  const r1 = db.collection('Restaurant').doc('del_r1');
  assert.equal((await r1.collection('customers').doc(PHONE).get()).exists, false);
  assert.equal((await db.collection('Restaurant').doc('del_r2').collection('customers').doc(PHONE).get()).exists, false);
  const o1 = (await r1.collection('orders').doc('O1').get()).data();
  assert.equal(o1.total, 100);
  assert.equal(o1.phone, 'deleted');
  assert.equal(o1.username, 'Deleted customer');
  assert.deepEqual(o1.customerNames, []);
  const old1 = (await r1.collection('orders').doc('OLD1').get()).data();
  assert.equal(old1.phoneNumber, null);
  assert.equal(old1.migratedFrom.phone, null);
  assert.equal(old1.total, 70);
  assert.equal((await db.doc('razorpaySettlementQueue/pay_DELTEST01').get()).data().customerPhone, null);
  assert.equal((await db.doc('razorpaySettlementQueue/pay_DELTEST02').get()).data().customerPhone, '+919800000000');
  // Other diners untouched.
  assert.equal((await r1.collection('orders').doc('O2').get()).data().username, 'Other');
  assert.equal((await r1.collection('customers').doc('+919800000000').get()).exists, true);
  assert.equal((await r1.collection('serviceRequests').doc('T1_waiter').get()).exists, false);
  assert.deepEqual(deleted, ['diner-1']);
  // The record keeps only the last 4 digits.
  const saved = (await db.collection('dataDeletionRequests').doc('919811122233').get()).data();
  assert.equal(saved.phone, null);
  assert.equal(saved.phoneMasked, '••••2233');
  assert.equal((await service.adminListDeletionRequests({ caller: admin })).requests[0].phone, '••••2233');
  // Running it again does nothing more.
  assert.equal((await service.adminProcessDeletion({ caller: admin, requestId: '919811122233' })).status, 'done');
  assert.deepEqual(deleted, ['diner-1']);
});
