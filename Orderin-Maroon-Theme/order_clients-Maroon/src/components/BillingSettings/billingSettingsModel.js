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
  // Keep everything else in the draft (the invoice details): dropping it
  // crashed the Charges & taxes screen on the first quick-add.
  const next = { ...draft, taxes: [...(draft.taxes || [])], charges: [...(draft.charges || [])] };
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

  const value = { charges, taxes };
  if (draft.invoice) {
    const inv = validateInvoice(draft.invoice, taxes);
    errors.push(...inv.errors);
    value.invoice = inv.value;
  }
  return { errors, value };
};

/**
 * Tax invoice details (TODO F1). Optional: off by default. Labels are the
 * restaurant's own so it works in any country; India's are filled in.
 */
export const blankInvoice = () => ({
  enabled: false,
  prefix: 'INV',
  legalName: '',
  address: '',
  taxIdLabel: 'GSTIN',
  taxId: '',
  licenceLabel: 'FSSAI',
  licence: '',
  codeLabel: 'SAC',
  code: '996331',
  splitTax: false,
  fyStartMonth: 4,
});

const GSTIN_RE = /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$/;

export const validateInvoice = (draft = {}, taxes = []) => {
  const errors = [];
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const value = {
    enabled: draft.enabled === true,
    prefix: text(draft.prefix, 10).toUpperCase(),
    legalName: text(draft.legalName, 120),
    address: text(draft.address, 300),
    taxIdLabel: text(draft.taxIdLabel, 20),
    taxId: text(draft.taxId, 30).toUpperCase(),
    licenceLabel: text(draft.licenceLabel, 20),
    licence: text(draft.licence, 30),
    codeLabel: text(draft.codeLabel, 20),
    code: text(draft.code, 20),
    splitTax: draft.splitTax === true,
    fyStartMonth: Math.min(12, Math.max(1, Math.floor(num(draft.fyStartMonth)) || 4)),
  };
  if (!value.enabled) return { errors, value };
  if (!/^[A-Z0-9]{1,4}$/.test(value.prefix)) errors.push('Invoice prefix: 1 to 4 letters or numbers.');
  if (!value.legalName) errors.push('Invoice: add the business name printed on the invoice.');
  if (value.taxIdLabel.toUpperCase() === 'GSTIN' && value.taxId && !GSTIN_RE.test(value.taxId)) {
    errors.push('GSTIN should be 15 characters, like 36ABCDE1234F1Z5.');
  }
  if (value.splitTax && taxes.some((t) => /^(C|S|U|I)GST$/.test(t.code))) {
    errors.push('Split tax halves each tax: use one GST tax (e.g. GST 5%), not CGST and SGST rows.');
  }
  return { errors, value };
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
