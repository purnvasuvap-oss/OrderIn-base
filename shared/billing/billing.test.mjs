import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBill, normalizeBillingConfig, DEFAULT_BILLING_CONFIG, normalizeInvoiceConfig, financialYear, formatInvoiceNo } from './billing.mjs';

const items = [
  { name: 'Dosa', price: '120', quantity: 2 },
  { name: 'Lassi', price: 59.5, quantity: 1 },
]; // 299.50

const amounts = (bill) => Object.fromEntries(bill.lines.map((l) => [l.code, l.amount]));
const sumLines = (bill) =>
  Math.round(bill.lines.filter((l) => l.code !== 'total').reduce((s, l) => s + l.amount * 100, 0));

test('default: 5% platform fee on every payment method, nothing else invented', () => {
  for (const method of ['Online', 'Card']) {
    const b = computeBill(items, DEFAULT_BILLING_CONFIG, { paymentMethod: method });
    assert.deepEqual(amounts(b), { items: 299.5, platform_fee: 14.98, total: 314.48 });
    assert.equal(b.restaurantAmount, 299.5);
  }
});

test('cash in INR rounds the total to the nearest rupee, 50 paise up', () => {
  const down = computeBill(items, {}, { paymentMethod: 'Cash' }); // 314.48 -> 314
  assert.equal(down.total, 314);
  assert.equal(down.roundOff, -0.48);
  const up = computeBill([{ price: 100.1, quantity: 1 }], {}, { paymentMethod: 'Cash' }); // 105.11 -> 105
  assert.equal(up.total, 105);
  const half = computeBill([{ price: 10, quantity: 1 }], { platformFee: { value: 5 } }, { paymentMethod: 'Cash' }); // 10.50 -> 11
  assert.equal(half.total, 11);
});

test('cash in other currencies keeps cents', () => {
  const b = computeBill(items, { currency: 'USD', locale: 'en-US' }, { paymentMethod: 'Cash' });
  assert.equal(b.roundOff, 0);
  assert.equal(b.total, 314.48);
});

test('staff and POS orders carry the platform fee too, on every method (TODO B4)', () => {
  for (const source of ['staff', 'pos']) {
    for (const paymentMethod of ['Online', 'Cash', 'Card', null]) {
      const b = computeBill(items, {}, { paymentMethod, source });
      assert.ok(b.platformFee > 0, `${source} ${paymentMethod}`);
      assert.equal(b.platformFee, computeBill(items, {}, { paymentMethod }).platformFee);
    }
  }
});

test('an admin can switch the fee off for staff and POS orders only', () => {
  const cfg = { platformFee: { staffOrders: false } };
  assert.equal(computeBill(items, cfg, { paymentMethod: 'Cash', source: 'staff' }).platformFee, 0);
  assert.equal(computeBill(items, cfg, { paymentMethod: 'Cash', source: 'staff' }).total, 300); // 299.50 rounded for cash
  assert.equal(computeBill(items, cfg, { paymentMethod: 'Card', source: 'pos' }).platformFee, 0);
  assert.ok(computeBill(items, cfg, { paymentMethod: 'Cash', source: 'customer' }).platformFee > 0);
});

test('fee with GST on top on every method: online 105.90, card 105.90, cash 106', () => {
  const cfg = { platformFee: { tax: { label: 'GST', rate: 18, included: false } } };
  const one = [{ name: 'Thali', price: 100, quantity: 1 }];
  assert.equal(computeBill(one, cfg, { paymentMethod: 'Online' }).total, 105.9);
  assert.equal(computeBill(one, cfg, { paymentMethod: 'Card', source: 'staff' }).total, 105.9);
  const cash = computeBill(one, cfg, { paymentMethod: 'Cash', source: 'pos' });
  assert.equal(cash.total, 106);
  assert.equal(cash.platformFee, 5.9);
  assert.equal(cash.platformFeeTax, 0.9);
  assert.ok(!cash.lines.some((l) => l.code === 'platform_fee' && /GST/.test(l.label)), 'the fee line is never called GST');
});

test('restaurant charges, per-dish charges and CGST/SGST', () => {
  const cfg = {
    taxes: [{ code: 'CGST', label: 'CGST', rate: 2.5 }, { code: 'SGST', label: 'SGST', rate: 2.5 }],
    charges: [
      { id: 'pack', label: 'Packaging', type: 'flat', value: 10, taxable: true },
      { id: 'svc', label: 'Service charge', type: 'percent', value: 10 },
      { id: 'off', label: 'Disabled', type: 'flat', value: 99, enabled: false },
    ],
    platformFee: { value: 2 },
  };
  const withDish = [
    { name: 'Biryani', price: 200, quantity: 2, extraCharges: [{ label: 'Container', amount: 5, taxable: true }] },
  ];
  const b = computeBill(withDish, cfg, { paymentMethod: 'Online' });
  assert.deepEqual(amounts(b), {
    items: 400,
    dish_charge: 10, // 2 x 5
    'charge:pack': 10,
    'charge:svc': 40,
    'tax:CGST': 10.5, // 2.5% of (400 + 10 + 10)
    'tax:SGST': 10.5,
    platform_fee: 8,
    total: 489,
  });
  assert.equal(b.lines.find((l) => l.code === 'tax:CGST').label, 'CGST 2.5%');
  assert.equal(b.restaurantAmount, 481);
});

test('a charge limited to some methods only shows for them', () => {
  const cfg = { charges: [{ id: 'cardfee', label: 'Card surcharge', type: 'percent', value: 1, appliesTo: ['Card'] }] };
  assert.equal(computeBill(items, cfg, { paymentMethod: 'Card' }).charges, 3);
  assert.equal(computeBill(items, cfg, { paymentMethod: 'Online' }).charges, 0);
});

test('flat platform fee, disabled platform fee, real discount', () => {
  assert.equal(computeBill(items, { platformFee: { mode: 'flat', value: 7 } }, { paymentMethod: 'Online' }).platformFee, 7);
  assert.equal(computeBill(items, { platformFee: { enabled: false } }, { paymentMethod: 'Online' }).total, 299.5);
  const d = computeBill(items, {}, { paymentMethod: 'Online', discount: 49.5 });
  assert.deepEqual(amounts(d), { items: 299.5, discount: -49.5, platform_fee: 12.5, total: 262.5 });
});

test('option prices are included; effectivePrice is trusted as-is', () => {
  const b = computeBill(
    [
      { price: 100, quantity: 1, selectedOptions: [{ price: 20 }] },
      { price: 100, effectivePrice: 130, quantity: 2 },
    ],
    { platformFee: { enabled: false } },
  );
  assert.equal(b.itemsSubtotal, 380);
});

test('a plain subtotal still works for older callers', () => {
  assert.equal(computeBill(500, {}, { paymentMethod: 'Online' }).total, 525);
});

test('lines always add up to the total (no float drift)', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i += 1) {
    const its = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => ({
      price: Math.round(rnd() * 50000) / 100,
      quantity: 1 + Math.floor(rnd() * 4),
      extraCharges: rnd() > 0.5 ? [{ label: 'Box', amount: Math.round(rnd() * 1000) / 100, taxable: rnd() > 0.5 }] : [],
    }));
    const cfg = {
      taxes: [{ code: 'CGST', label: 'CGST', rate: 2.5 }, { code: 'SGST', label: 'SGST', rate: 2.5 }],
      charges: [{ id: 's', label: 'Service', type: 'percent', value: Math.round(rnd() * 150) / 10 }],
      platformFee: { value: Math.round(rnd() * 100) / 10 },
    };
    for (const m of ['Online', 'Cash', 'Card']) {
      const b = computeBill(its, cfg, { paymentMethod: m });
      assert.equal(sumLines(b), b.totalMinor);
      if (m === 'Cash') assert.equal(b.totalMinor % 100, 0);
    }
  }
});

test('normalize drops broken entries', () => {
  const c = normalizeBillingConfig({ taxes: [null, { rate: 0 }, { code: 'VAT', rate: '20' }], charges: [{ value: 5 }] });
  assert.deepEqual(c.taxes, [{ code: 'VAT', label: 'VAT', rate: 20 }]);
  assert.deepEqual(c.charges, []);
});

test('tax on the platform fee: off by default, shown inside the fee or added on top', () => {
  const items = [{ price: 200, quantity: 1 }];
  const plain = computeBill(items, {}, { paymentMethod: 'Online' });
  assert.equal(plain.platformFeeTax, 0);
  assert.equal(plain.lines.find((l) => l.code === 'platform_fee').label, 'Platform charge');

  const incl = computeBill(items, { platformFee: { value: 5, tax: { label: 'GST', rate: 18 } } }, { paymentMethod: 'Online' });
  assert.equal(incl.platformFee, 10);
  assert.equal(incl.total, 210); // same amount, just explained
  assert.equal(incl.platformFeeTax, 1.53); // 10 - 10/1.18
  assert.match(incl.lines.find((l) => l.code === 'platform_fee').label, /incl\. GST 18% .*1\.53/);

  const added = computeBill(items, { platformFee: { value: 5, tax: { label: 'VAT', rate: 20, included: false } } }, { paymentMethod: 'Card' });
  assert.equal(added.platformFeeTax, 2);
  assert.equal(added.platformFee, 12);
  assert.equal(added.total, 212);
  assert.equal(added.restaurantAmount, 200);
  assert.equal(added.lines.find((l) => l.code === 'platform_fee_tax').label, 'VAT 20% on Platform charge');
});

test('the fee is an open platform charge, never called a tax or a payment fee', () => {
  const label = (l) => computeBill([{ price: 100, quantity: 1 }], { platformFee: { value: 5, label: l } }, { paymentMethod: 'Cash' })
    .lines.find((x) => x.code === 'platform_fee').label;
  for (const bad of ['GST', 'CGST 9%', 'SGST', 'VAT', 'Taxes', 'Razorpay fee', 'Payment fee', 'Gateway charges', '', null]) {
    assert.equal(label(bad), 'Platform charge', String(bad));
  }
  assert.equal(label('Platform fee'), 'Platform fee');
  assert.equal(label('Service charges'), 'Service charges');
  assert.equal(label('Convenience charges'), 'Convenience charges');
});

test('the fee applies to cash and card too; cash rounds to the rupee', () => {
  const items = [{ price: 99.3, quantity: 1 }];
  const cash = computeBill(items, { platformFee: { value: 5 } }, { paymentMethod: 'Cash' });
  const card = computeBill(items, { platformFee: { value: 5 } }, { paymentMethod: 'Card' });
  assert.ok(cash.platformFee > 0 && card.platformFee > 0);
  assert.equal(cash.total, Math.round(cash.total));
});

test('invoice details are off unless enabled (TODO F1)', () => {
  assert.equal(normalizeBillingConfig({}).invoice, null);
  assert.equal(normalizeInvoiceConfig({ prefix: 'ABC' }), null);
  const inv = normalizeInvoiceConfig({ enabled: true, prefix: 'bad prefix!', fyStartMonth: 13, timeZone: 'Nowhere/City' });
  assert.equal(inv.prefix, 'INV');
  assert.equal(inv.fyStartMonth, 4);
  assert.equal(inv.timeZone, 'UTC');
  assert.equal(inv.taxIdLabel, 'Tax ID');
  assert.deepEqual(inv.splitLabels, ['CGST', 'SGST']);
});

test('financial year: April start in India time, or the calendar year', () => {
  const india = normalizeInvoiceConfig({ enabled: true });
  // 31 Mar 2027 20:00 UTC is 1 Apr 2027 01:30 in India: the new year.
  assert.equal(financialYear(Date.UTC(2027, 2, 31, 20, 0), india), '27-28');
  assert.equal(financialYear(Date.UTC(2027, 2, 31, 10, 0), india), '26-27');
  assert.equal(financialYear(Date.UTC(2026, 11, 7), india), '26-27');
  const calendar = normalizeInvoiceConfig({ enabled: true, fyStartMonth: 1, timeZone: 'UTC' });
  assert.equal(financialYear(Date.UTC(2026, 11, 31, 23), calendar), '2026');
});

test('invoice numbers fit India\'s 16-character limit', () => {
  const no = formatInvoiceNo('ABCD', '26-27', 99999);
  assert.equal(no, 'ABCD/26-27/99999');
  assert.ok(no.length <= 16);
  assert.equal(formatInvoiceNo('INV', '2026', 7), 'INV/2026/00007');
});

test('split tax: GST 5% shows as CGST 2.5% + SGST 2.5%, exact to the paisa', () => {
  const cfg = { taxes: [{ code: 'GST', label: 'GST', rate: 5 }], platformFee: { enabled: false }, invoice: { enabled: true, splitTax: true } };
  const bill = computeBill([{ price: 100.1, quantity: 1 }], cfg, { paymentMethod: 'Card' });
  const taxLines = bill.lines.filter((l) => l.code.startsWith('tax:'));
  assert.deepEqual(taxLines.map((l) => l.label), ['CGST 2.5%', 'SGST 2.5%']);
  assert.equal(Math.round((taxLines[0].amount + taxLines[1].amount) * 100), Math.round(bill.taxes * 100));
  assert.equal(bill.taxes, 5.01);
  const plain = computeBill([{ price: 100.1, quantity: 1 }], { ...cfg, invoice: null }, { paymentMethod: 'Card' });
  assert.equal(plain.total, bill.total);
});
