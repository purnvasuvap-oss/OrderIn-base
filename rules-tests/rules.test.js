'use strict';
/**
 * Root firestore.rules: each restaurant's data is separate.
 * Needs the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST).
 */
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';

let env; let ok; let no;
const R1 = 'orderin_restaurant_1';
const R2 = 'orderin_restaurant_2';
const GREEN = 'orderin_restaurant_6';
const PHONE = '+919800000001';
const OTHER_PHONE = '+919800000002';

const as = ({ uid = 'u', ...claims }) => env.authenticatedContext(uid, claims).firestore();
const staff = (rid, role = 'mainLogin') => as({ uid: `staff_${rid}`, staff: true, rid, role });
const diner = (phone = PHONE) => as({ uid: `diner_${phone}`, phone_number: phone });
const adminUser = () => as({ uid: 'admin1', admin: true });
const anon = () => env.unauthenticatedContext().firestore();

test.before(async () => {
  if (skip) return;
  const rut = require('@firebase/rules-unit-testing');
  ok = rut.assertSucceeds;
  no = rut.assertFails;
  const [host, port] = HOST.split(':');
  env = await rut.initializeTestEnvironment({
    projectId: 'demo-orderin-rules',
    firestore: { host, port: Number(port), rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const rid of [R1, R2]) {
      await db.doc(`Restaurant/${rid}`).set({ name: rid, status: 'Active' });
      await db.doc(`Restaurant/${rid}/menu/dosa`).set({ name: 'Dosa', price: 80 });
      await db.doc(`Restaurant/${rid}/inventory/rice`).set({ quantity: 5, unit: 'kg' });
      await db.doc(`Restaurant/${rid}/settings/billing`).set({ taxes: [], platformFee: { percent: 5 } });
      await db.doc(`Restaurant/${rid}/customers/${PHONE}`).set({ phone: PHONE, pastOrders: [] });
      await db.doc(`Restaurant/${rid}/secureCredentials/login__mainLogin__owner`).set({ hash: 'scrypt$x' });
      await db.doc(`Restaurant/${rid}/accessControl/roles/mainLogin/owner`).set({ password: 'old' });
      await db.doc(`Restaurant/${rid}/orders/o1`).set({ phone: PHONE, total: 100 });
      await db.doc(`Restaurant/${rid}/private/bank`).set({ account: '00011122233', IFSC: 'HDFC0000123' });
    }
    await db.doc(`Restaurant/${GREEN}`).set({ name: 'Green' });
    await db.doc(`Restaurant/${GREEN}/payrollConfig/settings`).set({ x: 1 });
    await db.doc(`Restaurant/${GREEN}/attendance/2026-12-06_s1`).set({ staffId: 's1', dateKey: '2026-12-06' });
    await db.doc('aggregatorOutlets/swiggy_1').set({ restaurantId: R1 });
  });
});

test.after(async () => {
  if (env) await env.cleanup();
});

test('anyone can read a restaurant, its menu and charges', { skip }, async () => {
  await ok(anon().doc(`Restaurant/${R1}`).get());
  await ok(anon().doc(`Restaurant/${R1}/menu/dosa`).get());
  await ok(anon().collection(`Restaurant/${R1}/menu`).get());
  await ok(anon().doc(`Restaurant/${R1}/settings/billing`).get());
  await no(anon().doc(`Restaurant/${R1}/menu/dosa`).set({ price: 1 }));
  await no(anon().doc(`Restaurant/${R1}`).update({ status: 'Active' }));
});

test('staff reach only their own restaurant', { skip }, async () => {
  await ok(staff(R1).doc(`Restaurant/${R1}/inventory/rice`).get());
  await ok(staff(R1).doc(`Restaurant/${R1}/inventory/rice`).update({ quantity: 4 }));
  await ok(staff(R1).doc(`Restaurant/${R1}/menu/dosa`).update({ price: 90 }));
  await ok(staff(R1).collection(`Restaurant/${R1}/customers`).get());
  await ok(staff(R1).doc(`Restaurant/${R1}`).update({ acceptingOrders: true }));
  await no(staff(R1).doc(`Restaurant/${R2}/inventory/rice`).get());
  await no(staff(R1).doc(`Restaurant/${R2}/menu/dosa`).update({ price: 1 }));
  await no(staff(R1).collection(`Restaurant/${R2}/customers`).get());
  await no(staff(R1).doc(`Restaurant/${R2}`).update({ status: 'Off' }));
  await no(staff(R1).doc('Restaurant/new_one').set({ name: 'x' }));
  await no(anon().doc(`Restaurant/${R1}/inventory/rice`).get());
});

test('credentials are never readable by any browser', { skip }, async () => {
  for (const db of [staff(R1), adminUser(), diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/secureCredentials/login__mainLogin__owner`).get());
    await no(db.doc(`Restaurant/${R1}/accessControl/roles/mainLogin/owner`).get());
    await no(db.collection(`Restaurant/${R1}/accessControl/roles/mainLogin`).get());
    await no(db.doc(`Restaurant/${R1}/accessControl/roles/mainLogin/owner`).set({ password: 'x' }));
    await no(db.doc('authAttempts/abc').get());
    await no(db.doc('rateLimits/abc').get());
    await no(db.doc('rateLimits/abc').set({ count: 0 }));
  }
});

test('bank details: admins only', { skip }, async () => {
  await ok(adminUser().doc(`Restaurant/${R1}/private/bank`).get());
  await ok(adminUser().doc(`Restaurant/${R1}/private/bank`).set({ account: '1', IFSC: 'X' }));
  for (const db of [staff(R1), diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/private/bank`).get());
    await no(db.doc(`Restaurant/${R1}/private/bank`).set({ account: 'mine' }));
  }
});

test('counter codes: staff read them, no browser writes them, diners never see them', { skip }, async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`Restaurant/${R1}/counterCodes/o1`).set({ code: '0420', phone: PHONE }));
  await ok(staff(R1).doc(`Restaurant/${R1}/counterCodes/o1`).get());
  await no(staff(R2).doc(`Restaurant/${R1}/counterCodes/o1`).get());
  await no(staff(R1).doc(`Restaurant/${R1}/counterCodes/o1`).set({ code: '1111' }));
  for (const db of [diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/counterCodes/o1`).get());
    await no(db.doc(`Restaurant/${R1}/counterCodes/o2`).set({ code: '1111', phone: PHONE }));
  }
});

test('invoice counters (TODO F1): staff read, only the server writes', { skip }, async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`Restaurant/${R1}/invoiceCounters/26-27`).set({ next: 5 }));
  await ok(staff(R1).doc(`Restaurant/${R1}/invoiceCounters/26-27`).get());
  await no(staff(R1).doc(`Restaurant/${R1}/invoiceCounters/26-27`).set({ next: 1 }));
  await no(staff(R2).doc(`Restaurant/${R1}/invoiceCounters/26-27`).get());
  for (const db of [diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/invoiceCounters/26-27`).get());
    await no(db.doc(`Restaurant/${R1}/invoiceCounters/26-27`).set({ next: 1 }));
  }
});

test('used Razorpay payments: server only', { skip }, async () => {
  for (const db of [adminUser(), staff(R1), diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/razorpayPayments/pay_1`).get());
    await no(db.doc(`Restaurant/${R1}/razorpayPayments/pay_1`).set({ orderId: 'o1' }));
  }
});

test('only an admin sets the platform fee', { skip }, async () => {
  await ok(staff(R1).doc(`Restaurant/${R1}/settings/billing`).update({ taxes: [{ name: 'GST', percent: 5 }] }));
  await no(staff(R1).doc(`Restaurant/${R1}/settings/billing`).update({ platformFee: { percent: 0 } }));
  await no(staff(R1).doc(`Restaurant/${R1}/settings/other`).set({ platformFee: { percent: 0 } }));
  await ok(adminUser().doc(`Restaurant/${R1}/settings/billing`).update({ platformFee: { percent: 4 } }));
  await ok(adminUser().doc('Restaurant/new_one').set({ name: 'New' }));
  await ok(adminUser().doc(`Restaurant/${R2}/inventory/rice`).get());
});

test('discount switches: public read, only that restaurant\'s staff or an admin write', { skip }, async () => {
  await ok(anon().doc(`Restaurant/${R1}/settings/discounts`).get());
  await ok(staff(R1).doc(`Restaurant/${R1}/settings/discounts`).set({ realOffersEnabled: false, shownDiscountEnabled: true, shownDiscountDefaultPercent: 25 }));
  await no(staff(R2).doc(`Restaurant/${R1}/settings/discounts`).set({ shownDiscountEnabled: true }));
  await no(diner().doc(`Restaurant/${R1}/settings/discounts`).set({ shownDiscountEnabled: true }));
  await no(anon().doc(`Restaurant/${R1}/settings/discounts`).set({ shownDiscountEnabled: true }));
  await ok(adminUser().doc(`Restaurant/${R1}/settings/discounts`).set({ realOffersEnabled: true }, { merge: true }));
});

test('diners reach only their own record and orders', { skip }, async () => {
  await ok(diner().doc(`Restaurant/${R1}/customers/${PHONE}`).get());
  await ok(diner().doc(`Restaurant/${R1}/customers/${PHONE}`).update({ names: ['A'] }));
  await no(diner().doc(`Restaurant/${R1}/customers/${OTHER_PHONE}`).get());
  await no(diner(OTHER_PHONE).doc(`Restaurant/${R1}/customers/${PHONE}`).update({ pastOrders: [] }));
  await no(anon().doc(`Restaurant/${R1}/customers/${PHONE}`).get());
  await no(diner().doc(`Restaurant/${R1}/inventory/rice`).get());

  await ok(diner().doc(`Restaurant/${R1}/orders/o1`).get());
  await no(diner(OTHER_PHONE).doc(`Restaurant/${R1}/orders/o1`).get());
  // Orders are written by the server only: a diner cannot make or change one.
  await no(diner().doc(`Restaurant/${R1}/orders/o2`).set({ phone: PHONE, total: 50 }));
  await no(diner().doc(`Restaurant/${R1}/orders/o3`).set({ phone: OTHER_PHONE, total: 50 }));
  await no(diner().doc(`Restaurant/${R1}/orders/o1`).update({ paymentStatus: 'paid' }));
  await ok(staff(R1).doc(`Restaurant/${R1}/orders/o1`).update({ paymentStatus: 'paid' }));
});

test('diners change only their profile: never totals, past orders or "paid"', { skip }, async () => {
  const mine = () => diner().doc(`Restaurant/${R1}/customers/${PHONE}`);
  await ok(mine().update({ likedItems: ['dosa'], names: ['A'], loginHistory: ['t'], updatedAt: 1 }));
  await ok(mine().update({ review: { stars: 5 }, feedback: [{ stars: 5 }] }));
  await no(mine().update({ pastOrders: [{ id: 'o1', total: 1, paymentStatus: 'paid' }] }));
  await no(mine().update({ lastOrderAt: 1 }));
  await no(mine().update({ verificationCode: '0000' }));
  // A new diner starts with no orders.
  const fresh = (pastOrders) => diner(OTHER_PHONE).doc(`Restaurant/${R2}/customers/${OTHER_PHONE}`)
    .set({ phone: OTHER_PHONE, names: ['B'], loginHistory: [], likedItems: [], feedback: [], pastOrders });
  await no(fresh([{ id: 'o9', total: 1, paymentStatus: 'paid' }]));
  await ok(fresh([]));
  // Staff still manage diners' records.
  await ok(staff(R1).doc(`Restaurant/${R1}/customers/${PHONE}`).update({ pastOrders: [] }));
});

test('platform dues, settlements and rename aliases: server only (TODO B4)', { skip }, async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc(`platformDues/${R1}_o1`).set({ rid: R1, amount: 5.9, status: 'owed' });
    await ctx.firestore().doc('platformSettlements/s1').set({ rid: R1, amount: 5.9 });
    await ctx.firestore().doc('restaurantAliases/orderin_restaurant_6').set({ previousIds: ['x'] });
  });
  for (const db of [adminUser(), staff(R1), diner(), anon()]) {
    await no(db.doc(`platformDues/${R1}_o1`).get());
    await no(db.doc(`platformDues/${R1}_o1`).update({ status: 'settled' }));
    await no(db.doc(`platformDues/${R1}_o2`).set({ rid: R1, amount: 0 }));
    await no(db.doc('platformSettlements/s1').get());
    await no(db.doc('platformSettlements/s2').set({ rid: R1, amount: 100 }));
    await no(db.doc('restaurantAliases/orderin_restaurant_6').get());
  }
});

test('server-placed orders: staff move them along but never mark them paid (TODO B4)', { skip }, async () => {
  const path = `Restaurant/${R1}/orders/ORD-SRV`;
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(path).set({
    placedBy: 'server', paymentStatus: 'unpaid', total: 105.9, platformFee: 5.9, status: 'Pending', phone: '+919800000001',
  }));
  await ok(staff(R1).doc(path).update({ status: 'Preparing' }));
  await no(staff(R1).doc(path).update({ paymentStatus: 'paid' }));
  await no(staff(R1).doc(path).update({ platformFee: 0 }));
  await no(staff(R1).doc(path).update({ total: 1 }));
  await no(staff(R1).doc(path).update({ placedBy: 'staff' }));
  await no(staff(R1).doc(path).update({ invoice: { no: 'X/26-27/00001' } }));
  // Fix 7: the other payment fields the admin ledger reads are the server's too.
  for (const field of ['platformFeeTax', 'PaymentMethod', 'paymentTimestamp', 'razorpayStatus', 'razorpayMethod',
    'razorpayCurrency', 'OnlinePayMethod', 'refundReason', 'platformFeeCollectedAt', 'paymentReceivedAt',
    'refunds', 'refundedAmount', 'lastPaymentFailure', 'markedPaidBy', 'previousRazorpayOrders', 'mismatchedPayments', 'comboSavings']) {
    await no(staff(R1).doc(path).update({ [field]: 'x' }), field);
  }
  await no(staff(R1).doc(path).delete());
  await no(staff(R1).doc(`Restaurant/${R1}/orders/FAKE`).set({ placedBy: 'server', paymentStatus: 'paid' }));
  await no(staff(R2).doc(path).update({ status: 'Served' }));
  await ok(adminUser().doc(path).update({ paymentStatus: 'refunded' }));
  // The POS writes its own orders, paid at the till, as before.
  await ok(staff(R1).doc(`Restaurant/${R1}/orders/pos_1`).set({ source: 'pos', paymentStatus: 'paid', total: 200 }));
  await ok(staff(R1).doc(`Restaurant/${R1}/orders/pos_1`).update({ status: 'completed' }));
});

test('Razorpay payout accounts and used payments: server only', { skip }, async () => {
  await env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(`Restaurant/${R1}/private/payments`).set({ routeAccountId: 'acc_X' }));
  for (const db of [adminUser(), staff(R1), diner(), anon()]) {
    await no(db.doc(`Restaurant/${R1}/private/payments`).get());
    await no(db.doc(`Restaurant/${R1}/private/payments`).set({ routeAccountId: 'acc_EVIL' }));
    await no(db.doc('paymentsUsed/pay_1').get());
    await no(db.doc('paymentsUsed/pay_1').set({ orderId: 'o1' }));
  }
  await ok(adminUser().doc(`Restaurant/${R1}/private/bank`).get());
});

test('order numbers: a diner can only take the next one', { skip }, async () => {
  const ref = (db) => db.doc(`Restaurant/${R1}/dailyOrderCounters/061226`);
  await no(ref(anon()).set({ count: 1, date: '2026-12-06', lastUpdated: 'x' }));
  await ok(ref(diner()).set({ count: 1, date: '2026-12-06', lastUpdated: 'x' }));
  await ok(ref(diner()).set({ count: 2, date: '2026-12-06', lastUpdated: 'y' }));
  await no(ref(diner()).set({ count: 9, date: '2026-12-06', lastUpdated: 'z' }));
  await no(ref(diner()).set({ count: 3, date: '2026-12-06', lastUpdated: 'z', hack: true }));
  await ok(ref(staff(R1)).set({ count: 0 }));
});

test('table requests: diners open, staff close', { skip }, async () => {
  const ref = (db) => db.doc(`Restaurant/${R1}/serviceRequests/T4_waiter`);
  const open = { table: '4', type: 'waiter', label: 'Call waiter', phone: PHONE, note: '', status: 'open' };
  await no(ref(anon()).set(open));
  await no(ref(diner()).set({ ...open, phone: OTHER_PHONE }));
  await ok(ref(diner()).set(open));
  await no(ref(diner()).update({ status: 'done' }));
  await no(ref(staff(R2)).update({ status: 'open' }));
  // TODO D6: a diner reads only their own requests, never another number's.
  await ok(ref(diner()).get());
  await no(ref(as({ uid: 'other', phone_number: OTHER_PHONE })).get());
  await no(anon().doc(`Restaurant/${R1}/serviceRequests/T4_waiter`).get());
  await no(diner().collection(`Restaurant/${R1}/serviceRequests`).get());
  await ok(diner().collection(`Restaurant/${R1}/serviceRequests`).where('phone', '==', PHONE).get());
  await ok(staff(R1).collection(`Restaurant/${R1}/serviceRequests`).get());
  // Fix 6: another diner can't overwrite an open request...
  await ok(ref(diner()).set(open));
  const other = () => as({ uid: 'other', phone_number: OTHER_PHONE });
  await no(ref(other()).set({ ...open, phone: OTHER_PHONE, note: 'mine now' }));
  await ok(ref(staff(R1)).update({ status: 'done' }));
  // ...but can open it again once staff closed it.
  await ok(ref(other()).set({ ...open, phone: OTHER_PHONE }));
});

test('Green payroll login counts as Green staff; Green rules are unchanged', { skip }, async () => {
  const payroll = as({ uid: 'payroll_x', payrollAccess: true, payrollRole: 'admin', restaurantId: GREEN });
  await ok(payroll.doc(`Restaurant/${GREEN}/menu/x`).set({ name: 'x' }));
  await no(payroll.doc(`Restaurant/${R1}/inventory/rice`).get());
  // Payroll paths stay open exactly as before (payroll is not changed here).
  await ok(anon().doc(`Restaurant/${GREEN}/payrollConfig/settings`).get());
  // Attendance keeps its own checks: staff cannot write around them.
  await no(staff(GREEN).doc(`Restaurant/${GREEN}/attendance/2026-12-06_s1`).update({ clockInAt: new Date() }));
  await ok(anon().doc(`Restaurant/${GREEN}/attendance/2026-12-06_s1`).get());
});

test('aggregator outlets: staff read their own links only', { skip }, async () => {
  await ok(staff(R1).doc('aggregatorOutlets/swiggy_1').get());
  await no(staff(R2).doc('aggregatorOutlets/swiggy_1').get());
  await no(staff(R1).doc('aggregatorOutlets/swiggy_1').update({ restaurantId: R2 }));
  await ok(staff(R1).collection('aggregatorOutlets').where('restaurantId', '==', R1).get());
});

test('adding or removing dishes needs the Menu section passcode (TODO D4)', { skip }, async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const unlocked = as({ uid: 'staff_menu', staff: true, rid: R1, role: 'mainLogin', sections: { menuAccess: nowSec + 600 } });
  const expired = as({ uid: 'staff_old', staff: true, rid: R1, role: 'mainLogin', sections: { menuAccess: nowSec - 1 } });
  const other = as({ uid: 'staff_fin', staff: true, rid: R1, role: 'mainLogin', sections: { FinanceAccess: nowSec + 600 } });
  await no(staff(R1).doc(`Restaurant/${R1}/menu/new1`).set({ name: 'x' }));
  await no(expired.doc(`Restaurant/${R1}/menu/new1`).set({ name: 'x' }));
  await no(other.doc(`Restaurant/${R1}/menu/new1`).set({ name: 'x' }));
  await ok(unlocked.doc(`Restaurant/${R1}/menu/new1`).set({ name: 'x' }));
  // Edits (stock, price) stay open to staff: orders and offers make them.
  await ok(staff(R1).doc(`Restaurant/${R1}/menu/new1`).update({ stock: 3 }));
  await no(staff(R1).doc(`Restaurant/${R1}/menu/new1`).delete());
  await ok(unlocked.doc(`Restaurant/${R1}/menu/new1`).delete());
  await ok(adminUser().doc(`Restaurant/${R1}/menu/new2`).set({ name: 'y' }));
  // Another restaurant's unlock does not count.
  const elsewhere = as({ uid: 'staff_r2', staff: true, rid: R2, role: 'mainLogin', sections: { menuAccess: nowSec + 600 } });
  await no(elsewhere.doc(`Restaurant/${R1}/menu/new3`).set({ name: 'z' }));
});

test('Green works under the live misspelled ID too (orderin_restuarant_6)', { skip }, async () => {
  const OLD = 'orderin_restuarant_6';
  // Payroll paths stay open as before, under either spelling.
  await ok(anon().doc(`Restaurant/${OLD}/payrollConfig/settings`).get());
  await ok(anon().doc(`Restaurant/${OLD}/staff/s1`).get());
  // Attendance keeps its checks: reads open, no unchecked writes.
  await ok(anon().doc(`Restaurant/${OLD}/attendance/2026-12-06_s1`).get());
  await no(staff(OLD).doc(`Restaurant/${OLD}/attendance/2026-12-06_s1`).set({ clockInAt: new Date() }));
  await no(anon().doc(`Restaurant/${OLD}/attendanceConfig/settings`).set({ lat: 999 }));
  // Other restaurants get none of Green's open paths.
  await no(anon().doc(`Restaurant/${R1}/payrollConfig/settings`).get());
  await no(anon().doc(`Restaurant/${R1}/attendance/x`).get());
});

test('data deletion requests and webhook events: server only (TODO F3, F4)', { skip }, async () => {
  for (const path of ['dataDeletionRequests/919800000001', 'webhookEvents/evt_1']) {
    await no(diner().doc(path).get());
    await no(diner().doc(path).set({ status: 'pending' }));
    await no(staff(R1).doc(path).get());
    await no(adminUser().doc(path).set({ status: 'done' }));
  }
});

test('combos: anyone reads; only Menu-unlocked staff of the restaurant and admins write', { skip }, async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const combo = { name: 'Party', active: true, slots: [{ id: 'a', type: 'fixed', itemId: 'x', quantity: 2 }], discount: { type: 'flat', value: 137 } };
  const ref = `Restaurant/${R1}/combos/party`;
  const unlocked = as({ uid: 'staff_menu_c', staff: true, rid: R1, role: 'mainLogin', sections: { menuAccess: nowSec + 600 } });
  const elsewhere = as({ uid: 'staff_r2_c', staff: true, rid: R2, role: 'mainLogin', sections: { menuAccess: nowSec + 600 } });
  await no(diner().doc(ref).set(combo));
  await no(staff(R1).doc(ref).set(combo));
  await no(elsewhere.doc(ref).set(combo));
  await ok(unlocked.doc(ref).set(combo));
  await ok(anon().doc(ref).get());
  await ok(diner().doc(ref).get());
  await no(staff(R1).doc(ref).update({ name: 'Changed' }));
  await no(staff(R1).doc(ref).delete());
  await ok(unlocked.doc(ref).update({ name: 'Changed' }));
  // Shape checks.
  await no(unlocked.doc(ref).update({ discount: { type: 'percent', value: 91 } }));
  await no(unlocked.doc(ref).update({ discount: { type: 'percent', value: 0 } }));
  await no(unlocked.doc(ref).update({ discount: { type: 'flat', value: 0 } }));
  await no(unlocked.doc(ref).update({ discount: { type: 'free', value: 10 } }));
  await no(unlocked.doc(ref).update({ slots: [] }));
  await no(unlocked.doc(ref).update({ slots: Array(11).fill({ id: 'a' }) }));
  await ok(unlocked.doc(ref).update({ discount: { type: 'percent', value: 90 } }));
  await ok(adminUser().doc(`Restaurant/${R1}/combos/two`).set(combo));
  await ok(unlocked.doc(ref).delete());
  await ok(adminUser().doc(`Restaurant/${R1}/combos/two`).delete());
});
