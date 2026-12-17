// GENERATED from shared/staff/billingSettingsModel.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { validateBillingSettings, applyPreset, cleanExtraCharges, blankInvoice, validateInvoice } from './billingSettingsModel';

describe('validateBillingSettings', () => {
  it('drops blank rows and normalises values', () => {
    const { errors, value } = validateBillingSettings({
      charges: [{ id: 'a', label: ' Packaging ', type: 'flat', value: '20', appliesTo: ['Online', 'Cash', 'Card'] }, { label: '', value: '' }],
      taxes: [{ label: 'CGST', rate: '2.5' }, { label: '', rate: '' }],
    });
    expect(errors).toEqual([]);
    expect(value.charges).toEqual([{ id: 'a', label: 'Packaging', type: 'flat', value: 20, taxable: false, enabled: true, appliesTo: 'all' }]);
    expect(value.taxes).toEqual([{ code: 'CGST', label: 'CGST', rate: 2.5, enabled: true }]);
  });

  it('reports missing names, bad amounts, percentages over 100 and duplicate taxes', () => {
    const { errors } = validateBillingSettings({
      charges: [{ label: '', value: '5' }, { label: 'Service', type: 'percent', value: '150' }, { label: 'Zero', value: '0' }],
      taxes: [{ label: 'GST', rate: '5' }, { label: 'gst', rate: '5' }, { label: 'Bad', rate: '200' }],
    });
    expect(errors.length).toBe(5);
  });

  it('requires at least one payment method when limited', () => {
    const { errors } = validateBillingSettings({ charges: [{ label: 'Card fee', value: '2', appliesTo: [] }] });
    expect(errors).toEqual(['Card fee: pick at least one payment method.']);
  });
});

describe('applyPreset', () => {
  it('replaces taxes with the same code instead of duplicating', () => {
    const once = applyPreset({ taxes: [], charges: [] }, 'gst5');
    const twice = applyPreset(once, 'gst18');
    expect(twice.taxes.map((t) => `${t.code}:${t.rate}`)).toEqual(['CGST:9', 'SGST:9']);
  });

  it('keeps the invoice details (quick-add used to drop them and crash the screen)', () => {
    const invoice = { ...blankInvoice(), enabled: true, prefix: 'INV' };
    for (const id of ['gst5', 'gst18', 'packaging', 'service']) {
      expect(applyPreset({ taxes: [], charges: [], invoice }, id).invoice).toBe(invoice);
    }
  });
});

describe('cleanExtraCharges', () => {
  it('keeps named, positive charges only', () => {
    expect(cleanExtraCharges([{ label: 'Box', amount: '15' }, { label: '', amount: 3 }, { label: 'Free', amount: 0 }]))
      .toEqual([{ label: 'Box', amount: 15, taxable: false }]);
  });
});

describe('invoice details (TODO F1)', () => {
  it('is off by default and saved without checks while off', () => {
    const { errors, value } = validateBillingSettings({ charges: [], taxes: [], invoice: blankInvoice() });
    expect(errors).toEqual([]);
    expect(value.invoice.enabled).toBe(false);
    expect(validateBillingSettings({ charges: [], taxes: [] }).value.invoice).toBeUndefined();
  });

  it('checks the prefix, the business name and an Indian GSTIN', () => {
    const { errors } = validateInvoice({ ...blankInvoice(), enabled: true, prefix: "TOO-LONG", taxId: '12345' });
    expect(errors).toHaveLength(3);
    const ok = validateInvoice({ ...blankInvoice(), enabled: true, prefix: 'sh', legalName: 'Spice Hut', taxId: '36abcde1234f1z5' });
    expect(ok.errors).toEqual([]);
    expect(ok.value.prefix).toBe('SH');
    expect(ok.value.taxId).toBe('36ABCDE1234F1Z5');
  });

  it('other countries: any tax ID label, no GSTIN check', () => {
    const { errors } = validateInvoice({ ...blankInvoice(), enabled: true, legalName: 'Cafe', taxIdLabel: 'VAT no.', taxId: 'GB123' });
    expect(errors).toEqual([]);
  });

  it('refuses split tax on top of CGST/SGST rows', () => {
    const { errors } = validateBillingSettings({
      charges: [],
      taxes: [{ label: 'CGST', rate: '2.5' }, { label: 'SGST', rate: '2.5' }],
      invoice: { ...blankInvoice(), enabled: true, legalName: 'X', splitTax: true },
    });
    expect(errors).toEqual(['Split tax halves each tax: use one GST tax (e.g. GST 5%), not CGST and SGST rows.']);
  });
});
