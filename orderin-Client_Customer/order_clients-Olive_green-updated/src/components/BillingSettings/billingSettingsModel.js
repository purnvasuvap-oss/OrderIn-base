// GENERATED from shared/staff/billingSettingsModel.js by scripts/sync-shared.js. Do not edit this copy.

// Pure helpers for the staff billing editors (no React, no Firebase), so they
// are easy to test. Source: shared/staff/billingSettingsModel.js.

export const PAYMENT_METHOD_OPTIONS = ['Online', 'Cash', 'Card'];

const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const blankCharge = () => ({
  id: newId('charge'),
  label: '',
  type: 'flat',
  value: '',
  taxable: false,
  enabled: true,
  appliesTo: 'all',
});

export const blankTax = () => ({ code: '', label: '', rate: '', enabled: true });

export const PRESETS = [
  {
    id: 'gst5',
    label: 'GST 5% (CGST 2.5% + SGST 2.5%)',
    taxes: [
      { code: 'CGST', label: 'CGST', rate: 2.5, enabled: true },
      { code: 'SGST', label: 'SGST', rate: 2.5, enabled: true },
    ],
  },
  {
    id: 'gst18',
    label: 'GST 18% (CGST 9% + SGST 9%)',
    taxes: [
      { code: 'CGST', label: 'CGST', rate: 9, enabled: true },
      { code: 'SGST', label: 'SGST', rate: 9, enabled: true },
    ],
  },
  { id: 'packaging', label: 'Packaging charge', charge: { label: 'Packaging charge', type: 'flat', value: 20 } },
  { id: 'service', label: 'Service charge 5%', charge: { label: 'Service charge', type: 'percent', value: 5 } },
];

/** Adds a preset to a draft, replacing taxes/charges that have the same code/label. */
export const applyPreset = (draft, presetId) => {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) return draft;
  const next = { taxes: [...(draft.taxes || [])], charges: [...(draft.charges || [])] };
  if (preset.taxes) {
    const codes = new Set(preset.taxes.map((t) => t.code));
    next.taxes = next.taxes.filter((t) => !codes.has(t.code)).concat(preset.taxes.map((t) => ({ ...t })));
  }
  if (preset.charge) {
    const label = preset.charge.label.toLowerCase();
    next.charges = next.charges
      .filter((c) => String(c.label || '').toLowerCase() !== label)
      .concat({ ...blankCharge(), ...preset.charge });
  }
  return next;
};

/**
 * Checks a draft and returns { errors, value } where value is what to store.
 * Rows with an empty label and no value are dropped silently (blank rows).
 */
export const validateBillingSettings = (draft = {}) => {
  const errors = [];
  const charges = [];
  (draft.charges || []).forEach((c, i) => {
    const label = String(c.label || '').trim();
    const raw = String(c.value ?? '').trim();
    if (!label && !raw) return;
    const value = num(raw);
    const type = c.type === 'percent' ? 'percent' : 'flat';
    if (!label) errors.push(`Charge ${i + 1}: add a name.`);
    if (!(value > 0)) errors.push(`${label || `Charge ${i + 1}`}: enter an amount above 0.`);
    if (type === 'percent' && value > 100) errors.push(`${label}: a percentage can't be over 100.`);
    let appliesTo = c.appliesTo;
    if (Array.isArray(appliesTo)) {
      appliesTo = appliesTo.filter((m) => PAYMENT_METHOD_OPTIONS.includes(m));
      if (appliesTo.length === 0) errors.push(`${label}: pick at least one payment method.`);
      if (appliesTo.length === PAYMENT_METHOD_OPTIONS.length) appliesTo = 'all';
    } else {
      appliesTo = 'all';
    }
    charges.push({
      id: String(c.id || newId('charge')),
      label,
      type,
      value: Math.round(value * 100) / 100,
      taxable: c.taxable === true,
      enabled: c.enabled !== false,
      appliesTo,
    });
  });

  const taxes = [];
  const seen = new Set();
  (draft.taxes || []).forEach((t, i) => {
    const label = String(t.label || '').trim();
    const raw = String(t.rate ?? '').trim();
    if (!label && !raw) return;
    const rate = num(raw);
    if (!label) errors.push(`Tax ${i + 1}: add a name.`);
    if (!(rate > 0) || rate > 100) errors.push(`${label || `Tax ${i + 1}`}: enter a rate between 0 and 100.`);
    const code = String(t.code || label).trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_') || `TAX_${i + 1}`;
    if (seen.has(code)) errors.push(`${label}: this tax is listed twice.`);
    seen.add(code);
    taxes.push({ code, label, rate: Math.round(rate * 1000) / 1000, enabled: t.enabled !== false });
  });

  return { errors, value: { charges, taxes } };
};

/** Per-dish extras on a menu item: [{ label, amount, taxable }]. Blank rows dropped. */
export const cleanExtraCharges = (list) =>
  (Array.isArray(list) ? list : [])
    .map((c) => ({
      label: String(c?.label || '').trim(),
      amount: Math.round(num(c?.amount) * 100) / 100,
      taxable: c?.taxable === true,
    }))
    .filter((c) => c.label && c.amount > 0);
