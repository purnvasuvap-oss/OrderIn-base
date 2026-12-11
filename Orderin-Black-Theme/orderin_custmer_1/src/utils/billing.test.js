// GENERATED from shared/customer/billing.test.js by scripts/sync-shared.js. Do not edit this copy.

import { calculateBilling, cashRoundingNote, setBillingConfigForTests, isBillingConfigLoaded } from './billing';

vi.mock('../firebaseConfig', () => ({ db: {} }));

const GST = {
  platformFee: { enabled: false },
  taxes: [{ id: 'gst', label: 'GST', rate: 5, enabled: true }],
};

describe('cashRoundingNote', () => {
  beforeEach(() => setBillingConfigForTests(GST));

  it('explains the cash round off before the order is placed', () => {
    const billing = calculateBilling([{ name: 'Tea', price: 80.69, quantity: 1 }], 'Cash');
    expect(billing.bill.roundOff).not.toBe(0);
    expect(cashRoundingNote(billing, 'Cash')).toMatch(/^Cash total rounded to ₹\d+ \(round off [+-]₹\d+\.\d{2}\)$/);
  });

  it('says nothing for card or when nothing is rounded', () => {
    const card = calculateBilling([{ name: 'Tea', price: 80.69, quantity: 1 }], 'Card');
    expect(cashRoundingNote(card, 'Card')).toBe('');
    setBillingConfigForTests({ platformFee: { enabled: false } });
    const even = calculateBilling([{ name: 'Tea', price: 80, quantity: 1 }], 'Cash');
    expect(cashRoundingNote(even, 'Cash')).toBe('');
  });
});

describe('loaded flag', () => {
  it('reports whether the real settings are known', () => {
    setBillingConfigForTests(GST, { loaded: false });
    expect(isBillingConfigLoaded()).toBe(false);
    setBillingConfigForTests(GST);
    expect(isBillingConfigLoaded()).toBe(true);
  });
});
