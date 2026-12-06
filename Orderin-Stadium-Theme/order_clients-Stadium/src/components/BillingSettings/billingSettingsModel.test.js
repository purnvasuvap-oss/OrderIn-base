// GENERATED from shared/staff/billingSettingsModel.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from 'vitest';
import { validateBillingSettings, applyPreset, cleanExtraCharges } from './billingSettingsModel';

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
});

describe('cleanExtraCharges', () => {
  it('keeps named, positive charges only', () => {
    expect(cleanExtraCharges([{ label: 'Box', amount: '15' }, { label: '', amount: 3 }, { label: 'Free', amount: 0 }]))
      .toEqual([{ label: 'Box', amount: 15, taxable: false }]);
  });
});
