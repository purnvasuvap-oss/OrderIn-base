import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCombo, priceCombo, comboAvailability, previewCombo, picksKey, comboDiscountMinor, ComboError,
} from './combo.mjs';

// ₹399 + ₹149 + ₹159 + ₹129 = ₹836 for the example picks.
const menu = () => ({
  pizza: { name: 'Margherita', price: 399, customizations: [{ label: 'Crust', options: [{ name: 'Thin', price: 0 }, { name: 'Cheese burst', price: 60 }] }] },
  garlic: { name: 'Garlic bread', price: 149 },
  coke: { name: 'Coke', price: 129 },
  mojito: { name: 'Mojito', price: 159 },
  lassi: { name: 'Lassi', price: 129 },
});
const combo = (discount = { type: 'flat', value: 137 }) => ({
  name: 'Party Combo',
  active: true,
  slots: [
    { id: 'main', type: 'fixed', itemId: 'pizza', quantity: 1 },
    { id: 'side', type: 'fixed', itemId: 'garlic', quantity: 1 },
    { id: 'drinks', type: 'choice', label: 'Drinks', pick: 2, options: [{ itemId: 'coke' }, { itemId: 'mojito' }, { itemId: 'lassi' }] },
  ],
  discount,
});
const picks = [{ slotId: 'drinks', itemId: 'mojito' }, { slotId: 'drinks', itemId: 'coke' }];
const code = (fn) => { try { fn(); } catch (e) { return e instanceof ComboError ? e.code : `not a ComboError: ${e.message}`; } return 'no error'; };

test('flat ₹137 off ₹836 makes ₹699', () => {
  const r = priceCombo(combo(), picks, menu());
  assert.equal(r.originalMinor, 83600);
  assert.equal(r.discountMinor, 13700);
  assert.equal(r.priceMinor, 69900);
  assert.deepEqual(r.items.map((i) => [i.slotId, i.itemId, i.quantity, i.unitPrice]), [
    ['main', 'pizza', 1, 399], ['side', 'garlic', 1, 149], ['drinks', 'mojito', 1, 159], ['drinks', 'coke', 1, 129],
  ]);
});

test('15% off ₹836 makes ₹710.60', () => {
  const r = priceCombo(combo({ type: 'percent', value: 15 }), picks, menu());
  assert.equal(r.discountMinor, 12540);
  assert.equal(r.priceMinor, 71060);
});

test('a flat discount bigger than the total leaves ₹1', () => {
  const r = priceCombo(combo({ type: 'flat', value: 5000 }), picks, menu());
  assert.equal(r.priceMinor, 100);
  assert.equal(r.discountMinor, 83500);
  assert.equal(comboDiscountMinor({ type: 'flat', value: 5000 }, 83600), 83500);
});

test('a running expiry offer on a sub-dish is ignored: the regular price counts', () => {
  const m = menu();
  m.mojito = { name: 'Mojito', price: 99, offer: { originalPrice: 159, offerPrice: 99, active: true, endsAt: Date.now() + 3600e3 } };
  assert.equal(priceCombo(combo(), picks, m).priceMinor, 69900);
  // An ended offer that left the offer price behind also counts as the regular price.
  m.mojito.offer.endsAt = Date.now() - 1000;
  assert.equal(priceCombo(combo(), picks, m).originalMinor, 83600);
});

test('with real offers turned off there is no combo discount', () => {
  const r = priceCombo(combo(), picks, menu(), { realOffersEnabled: false });
  assert.equal(r.discountMinor, 0);
  assert.equal(r.priceMinor, 83600);
});

test('wrong number of picks is refused', () => {
  assert.equal(code(() => priceCombo(combo(), [picks[0]], menu())), 'combo-picks');
  assert.equal(code(() => priceCombo(combo(), [...picks, { slotId: 'drinks', itemId: 'lassi' }], menu())), 'combo-picks');
});

test('a pick that is not a choice of its part is refused', () => {
  assert.equal(code(() => priceCombo(combo(), [picks[0], { slotId: 'drinks', itemId: 'garlic' }], menu())), 'combo-picks');
  assert.equal(code(() => priceCombo(combo(), [...picks, { slotId: 'nope', itemId: 'coke' }], menu())), 'combo-picks');
});

test('a repeat is refused unless the part allows it', () => {
  const twice = [{ slotId: 'drinks', itemId: 'coke' }, { slotId: 'drinks', itemId: 'coke' }];
  assert.equal(code(() => priceCombo(combo(), twice, menu())), 'combo-picks');
  const c = combo();
  c.slots[2].allowRepeat = true;
  assert.equal(priceCombo(c, twice, menu()).originalMinor, 39900 + 14900 + 12900 * 2);
});

test('locked options: filled in when empty, refused when changed', () => {
  const c = combo();
  c.slots[2] = { id: 'pizzas', type: 'choice', label: 'Pizza', pick: 1, options: [{ itemId: 'pizza', lockedOptions: [{ group: 'Crust', label: 'Cheese burst' }] }] };
  const r = priceCombo(c, [{ slotId: 'pizzas', itemId: 'pizza' }], menu());
  const sub = r.items.find((i) => i.slotId === 'pizzas');
  assert.deepEqual(sub.selectedOptions.map((o) => o.label), ['Cheese burst']);
  assert.equal(sub.unitPrice, 459);
  assert.equal(code(() => priceCombo(c, [{ slotId: 'pizzas', itemId: 'pizza', selectedOptions: [{ group: 'Crust', label: 'Thin' }] }], menu())), 'combo-options');
  // An option the dish does not offer.
  assert.equal(code(() => priceCombo(combo(), [...picks, { slotId: 'main', selectedOptions: [{ group: 'Crust', label: 'Gold leaf' }] }], menu())), 'combo-options');
});

test('an out-of-stock sub-dish fails the whole combo, naming the dish', () => {
  const m = menu();
  m.garlic.availability = 'Sold out';
  let err;
  try { priceCombo(combo(), picks, m); } catch (e) { err = e; }
  assert.equal(err.code, 'combo-unavailable');
  assert.equal(err.dish, 'Garlic bread');
  assert.match(err.message, /Garlic bread in Party Combo is out of stock/);
  assert.deepEqual(comboAvailability(combo(), m), { available: false, reason: 'Garlic bread is out of stock.' });
  assert.deepEqual(comboAvailability(combo(), menu()), { available: true });
  // Choices: two of three drinks out leaves too few to pick 2.
  const m2 = menu();
  m2.coke.status = 'unavailable';
  m2.lassi.status = 'no';
  assert.equal(comboAvailability(combo(), m2).available, false);
  assert.equal(comboAvailability({ ...combo(), active: false }, menu()).available, false);
});

test('an upcharge is added to the price', () => {
  const c = combo();
  c.slots[2].options[1].upcharge = 30;
  const r = priceCombo(c, picks, menu());
  assert.equal(r.originalMinor, 83600 + 3000);
  assert.equal(r.priceMinor, 83600 + 3000 - 13700);
});

test('validateCombo accepts the example and rejects bad combos', () => {
  assert.equal(validateCombo(combo(), menu()), null);
  assert.match(validateCombo(combo({ type: 'percent', value: 0 }), menu()), /1 to 90/);
  assert.match(validateCombo(combo({ type: 'percent', value: 95 }), menu()), /1 to 90/);
  assert.match(validateCombo(combo({ type: 'flat', value: 0 }), menu()), /more than 0/);
  const eleven = combo();
  eleven.slots = Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, type: 'fixed', itemId: 'coke', quantity: 1 }));
  assert.match(validateCombo(eleven, menu()), /1 to 10 parts/);
  const unknown = combo();
  unknown.slots[0].itemId = 'ghost';
  assert.match(validateCombo(unknown, menu()), /not on the menu/);
  const one = combo();
  one.slots = [{ id: 'a', type: 'fixed', itemId: 'coke', quantity: 1 }];
  assert.match(validateCombo(one, menu()), /at least 2 dishes/);
  const toMany = combo();
  toMany.slots[2].pick = 4;
  assert.match(validateCombo(toMany, menu()), /fewer dishes than the number to pick/);
  toMany.slots[2].allowRepeat = true;
  assert.equal(validateCombo(toMany, menu()), null);
  const badPick = combo();
  badPick.slots[2].pick = 11;
  assert.match(validateCombo(badPick, menu()), /1 to 10/);
  const badQty = combo();
  badQty.slots[0].quantity = 0;
  assert.match(validateCombo(badQty, menu()), /quantity/);
});

test('the preview uses the highest-priced choices and ignores stock', () => {
  const m = menu();
  m.mojito.availability = 'soldout';
  const p = previewCombo(combo(), m);
  assert.equal(p.originalMinor, 39900 + 14900 + 15900 + 12900);
  assert.equal(p.priceMinor, 69900);
});

test('picksKey is the same whatever the order of the picks', () => {
  assert.equal(picksKey(picks), picksKey([...picks].reverse()));
  assert.notEqual(picksKey(picks), picksKey([{ slotId: 'drinks', itemId: 'lassi' }, picks[1]]));
});
