'use strict';
/** Combos in placeOrder. Runs against the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST). */
const test = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';
const RID = `combo_test_${process.pid}`;
const PHONE = '+919800000011';
const diner = { phone_number: PHONE };
let admin; let db; let service; let rest;

const PARTY = {
  name: 'Party Combo',
  active: true,
  slots: [
    { id: 'main', type: 'fixed', itemId: 'pizza', quantity: 1 },
    { id: 'side', type: 'fixed', itemId: 'garlic', quantity: 1 },
    { id: 'drinks', type: 'choice', label: 'Drinks', pick: 2, options: [{ itemId: 'coke' }, { itemId: 'mojito' }, { itemId: 'lassi' }] },
  ],
  discount: { type: 'flat', value: 137 },
};
const PICKS = [{ slotId: 'drinks', itemId: 'mojito' }, { slotId: 'drinks', itemId: 'coke' }];

test.before(async () => {
  if (skip) return;
  admin = require('firebase-admin');
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin' });
  db = admin.firestore();
  const engine = await import('../src/billingEngine.mjs');
  const combo = await import('../src/combo.mjs');
  const { createOrderService } = require('../src/placeOrder');
  service = createOrderService({
    db, FieldValue: admin.firestore.FieldValue, engine, combo,
    now: () => Date.parse('2026-12-08T06:30:00Z'), randomCode: () => '0420',
  });
  rest = db.collection('Restaurant').doc(RID);
  await rest.set({ name: 'T', status: 'Active' });
  // The live fee rule: 5% platform charge with 18% GST on top, no restaurant taxes.
  await rest.collection('settings').doc('billing').set({
    taxes: [],
    platformFee: { enabled: true, mode: 'percent', value: 5, tax: { label: 'GST', rate: 18, included: false } },
  });
  await rest.collection('settings').doc('discounts').set({ combosEnabled: true });
  const menu = {
    pizza: { name: 'Margherita', price: 399 },
    garlic: { name: 'Garlic bread', price: 149 },
    coke: { name: 'Coke', price: 129 },
    mojito: { name: 'Mojito', price: 159 },
    lassi: { name: 'Lassi', price: 129 },
    dosa: { name: 'Dosa', price: 80 },
  };
  for (const [id, data] of Object.entries(menu)) await rest.collection('menu').doc(id).set(data);
  await rest.collection('combos').doc('party').set(PARTY);
  await rest.collection('combos').doc('old').set({ ...PARTY, name: 'Old Combo', active: false });
});

test.after(async () => {
  if (!skip) await db.recursiveDelete(db.collection('Restaurant').doc(RID));
});

const comboLine = (over = {}) => ({ kind: 'combo', id: 'party', quantity: 1, picks: PICKS, ...over });
const req = (over = {}) => ({
  caller: diner, rid: RID, paymentMethod: 'Online', tableNo: '4', clientCaps: ['combos'], items: [comboLine()], ...over,
});
const refused = async (request, re) => {
  await assert.rejects(service.placeOrder(request), (err) => {
    assert.equal(err.code, 'failed-precondition');
    assert.match(err.message, re);
    return true;
  });
};

test('a combo is priced by the server: a price in the request is ignored', { skip }, async () => {
  const { order } = await service.placeOrder(req({ items: [comboLine({ price: 1, effectivePrice: 1 })] }));
  const line = order.items[0];
  assert.equal(line.kind, 'combo');
  assert.equal(line.name, 'Party Combo');
  assert.equal(line.price, 699);
  assert.equal(line.combo.originalUnit, 836);
  assert.equal(line.combo.discountUnit, 137);
  assert.equal(line.combo.discountLabel, '₹137 off');
  assert.deepEqual(line.combo.items.map((i) => i.name), ['Margherita', 'Garlic bread', 'Mojito', 'Coke']);
  // Online: 699 + 5% (34.95) + 18% GST on it (6.29) = 740.24.
  assert.equal(order.total, 740.24);
  assert.equal(order.platformFee, 41.24);
  assert.equal(order.restaurantAmount, 699);
  assert.equal(order.comboSavings, 137);
  const doc = (await rest.collection('orders').doc(order.id).get()).data();
  assert.equal(doc.comboSavings, 137);
  assert.equal(doc.items[0].combo.comboId, 'party');
});

test('cash rounds the same combo bill to 740', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: 'Cash' }));
  assert.equal(order.total, 740);
});

test('a combo and a normal dish in one order', { skip }, async () => {
  const { order } = await service.placeOrder(req({
    items: [{ id: 'dosa', quantity: 2, price: 1 }, comboLine({ quantity: 2 })],
  }));
  assert.deepEqual(order.items.map((i) => [i.id, i.kind || 'dish', i.price, i.quantity]), [['dosa', 'dish', 80, 2], ['party', 'combo', 699, 2]]);
  assert.equal(order.subtotal, 160 + 1398);
  assert.equal(order.comboSavings, 274);
});

test('refused: combos off, combo off, out of stock, old app, wrong picks', { skip }, async () => {
  await rest.collection('settings').doc('discounts').set({ combosEnabled: false });
  await refused(req(), /Combos are not available/);
  await rest.collection('settings').doc('discounts').set({ combosEnabled: true });

  await refused(req({ items: [comboLine({ id: 'old' })] }), /Old Combo is not available/);
  await refused(req({ items: [comboLine({ id: 'missing' })] }), /not available/);

  await rest.collection('menu').doc('garlic').update({ availability: 'Sold out' });
  await refused(req(), /Garlic bread in Party Combo is out of stock\. Please remove the combo or pick again\./);
  await rest.collection('menu').doc('garlic').update({ availability: 'yes' });

  await refused(req({ clientCaps: undefined }), /Please refresh the app to order combos\./);
  await refused(req({ clientCaps: ['tabs'] }), /Please refresh the app to order combos\./);

  await refused(req({ items: [comboLine({ picks: [PICKS[0]] })] }), /Pick 2 for "Drinks"/);
  await refused(req({ items: [comboLine({ picks: [PICKS[0], { slotId: 'drinks', itemId: 'dosa' }] })] }), /not a choice/);
  await refused(req({ items: [comboLine({ picks: [PICKS[0], PICKS[0]] })] }), /different dishes/);
  // And nothing was saved by the refusals.
  const before = (await rest.collection('orders').get()).size;
  await refused(req({ clientCaps: [] }), /refresh/);
  assert.equal((await rest.collection('orders').get()).size, before);
});

test('combo line limits are checked before anything is read', { skip }, async () => {
  await assert.rejects(service.placeOrder(req({ items: [comboLine({ quantity: 21 })] })), /quantities/);
  await assert.rejects(service.placeOrder(req({ items: [comboLine({ picks: Array(31).fill(PICKS[0]) })] })), /Too many choices/);
});

test('Olive-style payment change re-bills the saved combo price', { skip }, async () => {
  const { order } = await service.placeOrder(req({ paymentMethod: null, confirmFirst: true }));
  await rest.collection('orders').doc(order.id).set({ awaitingConfirmation: false, status: 'Confirmed' }, { merge: true });
  const c = await db.doc(`Restaurant/${RID}/customers/${PHONE}`).get();
  const past = c.data().pastOrders.map((o) => (o.id === order.id ? { ...o, awaitingConfirmation: false, status: 'Confirmed' } : o));
  await db.doc(`Restaurant/${RID}/customers/${PHONE}`).set({ pastOrders: past }, { merge: true });
  const { order: paid } = await service.choosePayment({ caller: diner, rid: RID, orderId: order.id, paymentMethod: 'Online' });
  assert.equal(paid.total, 740.24);
});
