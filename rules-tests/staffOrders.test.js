'use strict';
/**
 * Staff order writes (TODO F2): shared/staff/orderSource.js mutateOrder,
 * run as signed-in staff under the real rules. Changes the order document
 * and the diner's copy together. Needs the Firestore emulator.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const R1 = 'orderin_restaurant_1';
const PHONE = '+919800000001';
let env; let source; let staffFirestore;

test.before(async () => {
  if (skip) return;
  // The shared module imports "firebase/firestore": load it from a folder
  // that resolves to this package's copy of firebase.
  const dir = path.join(__dirname, 'node_modules', '.orderin-shared');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'shared', 'staff', 'orderSource.js'), path.join(dir, 'orderSource.mjs'));
  source = await import(path.join(dir, 'orderSource.mjs'));
  const rut = require('@firebase/rules-unit-testing');
  const [host, port] = HOST.split(':');
  env = await rut.initializeTestEnvironment({
    projectId: 'demo-orderin-staff-orders',
    firestore: { host, port: Number(port), rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') },
  });
  await env.clearFirestore();
  // The app code uses the modular SDK: a client signed in as R1's staff.
  const { initializeApp } = await import('firebase/app');
  const { getFirestore, connectFirestoreEmulator } = await import('firebase/firestore');
  const app = initializeApp({ projectId: 'demo-orderin-staff-orders', apiKey: 'demo' }, 'staff-orders-test');
  staffFirestore = getFirestore(app);
  connectFirestoreEmulator(staffFirestore, host, Number(port), {
    mockUserToken: { sub: 'staff_r1', user_id: 'staff_r1', staff: true, rid: R1, role: 'mainLogin' },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`Restaurant/${R1}`).set({ name: 'R1' });
    await db.doc(`Restaurant/${R1}/orders/ORD-1`).set({
      id: 'ORD-1', phone: PHONE, placedBy: 'server', status: 'Pending', total: 105, paymentStatus: 'unpaid', customerNames: ['Asha'],
    });
    await db.doc(`Restaurant/${R1}/orders/pos_1`).set({ source: 'pos', status: 'Pending', total: 50 });
    await db.doc(`Restaurant/${R1}/customers/${PHONE}`).set({
      names: ['Asha'],
      pastOrders: [{ id: 'OLD-1', status: 'Pending', total: 10 }, { id: 'ORD-1', status: 'Pending', total: 105 }],
    });
  });
});

test.after(async () => {
  if (staffFirestore) await (await import('firebase/firestore')).terminate(staffFirestore);
  if (env) await env.cleanup();
});

const staffDb = () => staffFirestore;
const read = async (p) => {
  let data;
  await env.withSecurityRulesDisabled(async (ctx) => { data = (await ctx.firestore().doc(p).get()).data(); });
  return data;
};

test('staff read orders from orders/, grouped per diner', { skip }, async () => {
  const snap = await source.getOrdersByCustomer(source.restaurantRefFor(staffDb(), R1));
  const asha = snap.docs.find((d) => d.id === PHONE).data();
  assert.deepEqual(asha.names, ['Asha']);
  assert.deepEqual(asha.pastOrders.map((o) => o.id), ['ORD-1']); // OLD-1 is only in pastOrders: run the copy script
  assert.ok(snap.docs.find((d) => d.id === 'walk-in'));
});

test('a status change updates the order document and the diner\'s copy', { skip }, async () => {
  const out = await source.mutateOrder(staffDb(), R1, PHONE, 'ORD-1', (o) => { o.status = 'Preparing'; });
  assert.equal(out.status, 'Preparing');
  assert.equal((await read(`Restaurant/${R1}/orders/ORD-1`)).status, 'Preparing');
  const past = (await read(`Restaurant/${R1}/customers/${PHONE}`)).pastOrders;
  assert.equal(past[1].status, 'Preparing');
  assert.equal(past[0].status, 'Pending');
});

test('staff can never mark a server order paid this way (rules)', { skip }, async () => {
  await assert.rejects(source.mutateOrder(staffDb(), R1, PHONE, 'ORD-1', (o) => { o.paymentStatus = 'paid'; }), { code: 'permission-denied' });
  assert.equal((await read(`Restaurant/${R1}/orders/ORD-1`)).paymentStatus, 'unpaid');
});

test('POS and walk-in orders: only the order document changes', { skip }, async () => {
  await source.mutateOrder(staffDb(), R1, 'walk-in', 'pos_1', (o) => { o.status = 'Ready'; });
  assert.equal((await read(`Restaurant/${R1}/orders/pos_1`)).status, 'Ready');
});

test('an order only in pastOrders gets its own document on the first change', { skip }, async () => {
  await source.mutateOrder(staffDb(), R1, PHONE, 'OLD-1', (o) => { o.status = 'Served'; });
  const created = await read(`Restaurant/${R1}/orders/OLD-1`);
  assert.equal(created.status, 'Served');
  assert.equal(created.phone, PHONE);
  assert.equal((await read(`Restaurant/${R1}/customers/${PHONE}`)).pastOrders[0].status, 'Served');
});

test('unknown order: an error, nothing written', { skip }, async () => {
  await assert.rejects(source.mutateOrder(staffDb(), R1, PHONE, 'NOPE', () => {}), /Order not found/);
});
