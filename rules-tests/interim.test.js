'use strict';
/**
 * firestore.interim.rules (status doc Fixes 6 and 7): open as before for the
 * live anonymous staff apps and POS, closed for service-request takeovers and
 * browser changes to server money fields. Needs the Firestore emulator.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const R = 'orderin_restaurant_1';
let env; let rut;

test.before(async () => {
  if (skip) return;
  rut = require('@firebase/rules-unit-testing');
  const [host, port] = HOST.split(':');
  env = await rut.initializeTestEnvironment({
    projectId: 'demo-orderin-interim',
    firestore: { host, port: Number(port), rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.interim.rules'), 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`Restaurant/${R}/orders/SRV`).set({ placedBy: 'server', phone: '+919800000001', paymentStatus: 'unpaid', total: 105, status: 'Pending' });
    await db.doc(`Restaurant/${R}/orders/OLD`).set({ placedBy: 'browser', total: 50 });
    await db.doc(`Restaurant/${R}/serviceRequests/T1_waiter`).set({ phone: '+919800000001', status: 'open', table: 'T1' });
  });
});
test.after(async () => { if (env) await env.cleanup(); });

const anon = () => env.authenticatedContext('anon_staff', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const diner = (phone) => env.authenticatedContext(`d${phone.slice(-4)}`, { phone_number: phone }).firestore();
const nobody = () => env.unauthenticatedContext().firestore();

test('what the live staff apps and POS do stays open', { skip }, async () => {
  for (const db of [anon(), nobody()]) {
    await rut.assertSucceeds(db.doc(`Restaurant/${R}`).set({ name: 'x' }, { merge: true }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/customers/+919800000001`).set({ pastOrders: [] }, { merge: true }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/menu/dosa`).set({ price: 80 }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/users/u1`).get());
    await rut.assertSucceeds(db.doc('otherCollection/a/b/c').set({ x: 1 }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/orders/SRV`).get());
    // Non-money fields of a server order, and browser-made orders, as before.
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/orders/SRV`).update({ status: 'Preparing' }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/orders/OLD`).update({ total: 60 }));
  }
});

test('Fix 7: no browser changes a server order\'s money fields or forges one', { skip }, async () => {
  for (const db of [anon(), nobody(), diner('+919800000001')]) {
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/SRV`).update({ paymentStatus: 'paid' }));
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/SRV`).update({ total: 1 }));
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/SRV`).delete());
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/FAKE`).set({ placedBy: 'server', paymentStatus: 'paid' }));
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/OLD`).update({ placedBy: 'server' }));
  }
  const admin = env.authenticatedContext('admin', { admin: true }).firestore();
  await rut.assertSucceeds(admin.doc(`Restaurant/${R}/orders/SRV`).update({ refundReason: 'checked' }));
});

test('Fix 6: one diner cannot take over another diner\'s open request', { skip }, async () => {
  const other = diner('+919800000002');
  const ref = `Restaurant/${R}/serviceRequests/T1_waiter`;
  await rut.assertFails(other.doc(ref).set({ phone: '+919800000002', status: 'open', table: 'T1' }));
  await rut.assertFails(other.doc(ref).get());
  await rut.assertFails(anon().doc(ref).set({ phone: 'x', status: 'open' }));
  await rut.assertSucceeds(diner('+919800000001').doc(ref).set({ phone: '+919800000001', status: 'open', table: 'T1', at: 2 }));
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(ref).update({ status: 'done' }));
  await rut.assertSucceeds(other.doc(ref).set({ phone: '+919800000002', status: 'open', table: 'T1' }));
});

test('the live staff apps (anonymous sign-in) read open requests and only mark them done', { skip }, async () => {
  const ref = `Restaurant/${R}/serviceRequests/T5_water`;
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(ref).set({ phone: '+919800000003', status: 'open', table: 'T5' }));
  await rut.assertSucceeds(anon().doc(ref).get());
  await rut.assertSucceeds(anon().collection(`Restaurant/${R}/serviceRequests`).where('status', '==', 'open').get());
  await rut.assertFails(anon().doc(ref).update({ phone: '+919800000009' }));
  await rut.assertFails(anon().doc(ref).update({ table: 'T6' }));
  await rut.assertFails(anon().doc(ref).update({ status: 'done', table: 'T6' }));
  await rut.assertSucceeds(anon().doc(ref).update({ status: 'done', doneAt: 1 }));
  // Cannot reopen it (or open one) for someone else.
  await rut.assertFails(anon().doc(ref).update({ status: 'open' }));
  await rut.assertFails(anon().doc(ref).delete());
  // Signed out: still nothing.
  await rut.assertFails(nobody().doc(ref).get());
});

test('FINAL_CHECK N1: server-only data is closed to every browser', { skip }, async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(`Restaurant/${R}/private/payments`).set({ routeAccountId: 'acc_REAL' });
    await db.doc(`Restaurant/${R}/private/bank`).set({ ifsc: 'X' });
    await db.doc(`Restaurant/${R}/counterCodes/ORD-1`).set({ code: '0420' });
    await db.doc(`Restaurant/${R}/invoiceCounters/26-27`).set({ next: 5 });
    await db.doc(`Restaurant/${R}/secureCredentials/main`).set({ hash: 'h' });
    await db.doc(`Restaurant/${R}/settings/billing`).set({ platformFee: { enabled: true }, taxes: [] });
  });
  const paths = [
    `Restaurant/${R}/private/payments`, `Restaurant/${R}/private/bank`, `Restaurant/${R}/counterCodes/ORD-1`,
    `Restaurant/${R}/invoiceCounters/26-27`, `Restaurant/${R}/secureCredentials/main`,
    `Restaurant/${R}/razorpayPayments/p1`,
    'paymentsUsed/pay_1', 'platformDues/l1', 'platformSettlements/s1', 'rateLimits/r1', 'authAttempts/a1',
    'webhookEvents/e1', 'dataDeletionRequests/d1', 'razorpaySettlementQueue/q1', 'restaurantAliases/x',
  ];
  for (const db of [anon(), nobody(), diner('+919800000001')]) {
    for (const p of paths) {
      await rut.assertFails(db.doc(p).get(), p);
      await rut.assertFails(db.doc(p).set({ x: 1 }), p);
    }
    // Billing settings: still readable and editable, but not the platform charge.
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/settings/billing`).get());
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/settings/billing`).update({ taxes: [{ name: 'GST', rate: 5 }] }));
    await rut.assertFails(db.doc(`Restaurant/${R}/settings/billing`).update({ platformFee: { enabled: false } }));
    await rut.assertFails(db.doc(`Restaurant/${R}/settings/other`).set({ platformFee: { enabled: false } }));
    await rut.assertSucceeds(db.doc(`Restaurant/${R}/settings/staffConfig`).set({ shifts: 2 }));
  }
  const admin = env.authenticatedContext('admin', { admin: true }).firestore();
  await rut.assertSucceeds(admin.doc(`Restaurant/${R}/settings/billing`).update({ platformFee: { enabled: true, ratePercent: 5 } }));
  await rut.assertSucceeds(admin.doc(`Restaurant/${R}/private/bank`).get());
  await rut.assertFails(admin.doc(`Restaurant/${R}/private/payments`).set({ routeAccountId: 'acc_EVIL' }));
  await rut.assertSucceeds(admin.doc(`Restaurant/${R}/counterCodes/ORD-1`).get());
  await rut.assertFails(admin.doc(`Restaurant/${R}/counterCodes/ORD-1`).set({ code: '1' }));
  // What the live staff apps and POS use stays open.
  await rut.assertSucceeds(anon().doc(`Restaurant/${R}/accessControl/roles`).set({ x: 1 }));
  await rut.assertSucceeds(anon().doc(`Restaurant/${R}/users/u1`).set({ x: 1 }));
});

test('the restaurant\'s signed-in staff (staffSignIn) can work service requests and read counter codes', { skip }, async () => {
  const staff = env.authenticatedContext('staff_r1', { staff: true, rid: R, role: 'mainLogin' }).firestore();
  const otherStaff = env.authenticatedContext('staff_r2', { staff: true, rid: 'orderin_restaurant_2' }).firestore();
  const ref = `Restaurant/${R}/serviceRequests/T9_bill`;
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(ref).set({ phone: '+919800000001', status: 'open', table: 'T9' }));
  await rut.assertSucceeds(staff.doc(ref).get());
  await rut.assertSucceeds(staff.doc(ref).update({ status: 'done' }));
  await rut.assertFails(otherStaff.doc(ref).get());
  await rut.assertFails(otherStaff.doc(ref).update({ status: 'open' }));
  await rut.assertSucceeds(staff.doc(`Restaurant/${R}/counterCodes/ORD-1`).get());
  await rut.assertFails(otherStaff.doc(`Restaurant/${R}/counterCodes/ORD-1`).get());
  await rut.assertFails(staff.doc(`Restaurant/${R}/counterCodes/ORD-1`).set({ code: '1' }));
  await rut.assertFails(staff.doc(`Restaurant/${R}/private/payments`).get());
  // Staff still cannot change a server order's money fields (they use markOrderPaid).
  await rut.assertFails(staff.doc(`Restaurant/${R}/orders/SRV`).update({ paymentStatus: 'paid' }));
});

test('combos: public to read; anonymous staff and diners cannot write', { skip }, async () => {
  const combo = { name: 'Party', active: true, slots: [{ id: 'a', type: 'fixed', itemId: 'x', quantity: 2 }], discount: { type: 'flat', value: 137 } };
  const ref = `Restaurant/${R}/combos/party`;
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(ref).set(combo));
  for (const db of [anon(), nobody(), diner('+919800000001')]) {
    await rut.assertSucceeds(db.doc(ref).get());
    await rut.assertFails(db.doc(ref).set(combo));
    await rut.assertFails(db.doc(ref).update({ discount: { type: 'flat', value: 1 } }));
    await rut.assertFails(db.doc(ref).delete());
    await rut.assertFails(db.doc(`Restaurant/${R}/combos/new`).set(combo));
  }
  const admin = env.authenticatedContext('admin', { admin: true }).firestore();
  await rut.assertSucceeds(admin.doc(ref).update({ name: 'Renamed' }));
  await rut.assertFails(admin.doc(ref).update({ discount: { type: 'percent', value: 95 } }));
});

test('post-paid tabs are locked: no browser writes, no public read', { skip }, async () => {
  const P = '+919800000001';
  const tab = `Restaurant/${R}/tableSessions/TS-1`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc(tab).set({ tableNo: '1', status: 'open', members: [P] });
    await db.doc(`${tab}/bills/B1`).set({ total: 100 });
    await db.doc(`Restaurant/${R}/tableKeys/1`).set({ key: 'k' });
    await db.doc(`Restaurant/${R}/orders/TAB1`).set({ placedBy: 'server', sessionId: 'TS-1', paymentStatus: 'on_tab', items: [{ price: 699 }] });
  });
  const staff = env.authenticatedContext('staff_r1', { staff: true, rid: R }).firestore();
  // Members and signed-in staff read; anonymous staff, other diners and nobody do not.
  await rut.assertSucceeds(diner(P).doc(tab).get());
  await rut.assertSucceeds(diner(P).doc(`${tab}/bills/B1`).get());
  await rut.assertSucceeds(staff.doc(tab).get());
  await rut.assertSucceeds(staff.doc(`Restaurant/${R}/tableKeys/1`).get());
  for (const db of [anon(), nobody(), diner('+919800000009')]) {
    await rut.assertFails(db.doc(tab).get());
    await rut.assertFails(db.doc(`Restaurant/${R}/tableKeys/1`).get());
  }
  await rut.assertFails(diner(P).doc(`Restaurant/${R}/tableKeys/1`).get());
  for (const db of [anon(), diner(P), staff]) {
    await rut.assertFails(db.doc(tab).update({ status: 'paid' }));
    await rut.assertFails(db.doc(`${tab}/bills/B1`).set({ total: 1 }));
    await rut.assertFails(db.doc(`Restaurant/${R}/tableKeys/1`).set({ key: 'mine' }));
    // A tab round's lines and tab fields are the server's.
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/TAB1`).update({ items: [{ price: 1 }] }));
    await rut.assertFails(db.doc(`Restaurant/${R}/orders/TAB1`).update({ sessionId: null }));
  }
  await rut.assertSucceeds(anon().doc(`Restaurant/${R}/orders/TAB1`).update({ status: 'Preparing' }));
  // Only an admin allows post-paid tables.
  await rut.assertFails(anon().doc(`Restaurant/${R}/settings/dining`).set({ postpaidAllowed: true }));
  await rut.assertSucceeds(anon().doc(`Restaurant/${R}/settings/dining`).set({ mode: 'postpaid' }));
  await rut.assertFails(anon().doc(`Restaurant/${R}/settings/dining`).update({ postpaidAllowed: true }));
});
