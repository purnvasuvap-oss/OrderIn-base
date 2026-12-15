// GENERATED from shared/billing/billing.mjs by scripts/sync-shared.js. Do not edit this copy.

/**
 * OrderIn billing engine: the ONE place a bill is calculated.
 *
 * Source of truth: shared/billing/billing.mjs. `node scripts/sync-shared.js`
 * copies it into every app as src/utils/billingEngine.js. Edit only this file.
 *
 * All maths is done in whole minor units (paise/cents) so totals never drift.
 * Inputs and outputs are in major units (rupees/dollars), 2 decimals.
 *
 * Bill, in this order:
 *   Items subtotal
 *   Discount                     (only a real discount, never invented)
 *   Per-dish charges             (item.extraCharges, e.g. container packaging)
 *   Restaurant charges           (config.charges, e.g. packaging, service charge)
 *   Taxes                        (config.taxes, e.g. CGST 2.5%, SGST 2.5%)
 *   Platform fee                 (config.platformFee; set by OrderIn admin)
 *   Round off                    (Cash in INR only: nearest rupee, 50 paise up)
 *   Total
 *
 * Who gets what: the platform keeps the platform fee; the restaurant gets the
 * rest (items, charges, taxes and the round off).
 */

export const PAYMENT_METHODS = ['Online', 'Cash', 'Card'];


/**
 * What the customer sees for OrderIn's fee: an open "Platform charge" by
 * default. It must not be named as a government tax (GST, CGST, SGST, IGST,
 * VAT...): an amount billed as tax has to be paid to the government. Nor as
 * a Razorpay/payment/gateway fee. Such names fall back to the default.
 */
export const DEFAULT_FEE_LABEL = 'Platform charge';
const BLOCKED_FEE_LABEL = /\b(c|s|i|u)?gst\b|\bvat\b|\btax(es)?\b|razorpay|payment|gateway/i;
export const feeLabel = (label) => {
  const text = String(label || '').trim();
  return text && !BLOCKED_FEE_LABEL.test(text) ? text.slice(0, 40) : DEFAULT_FEE_LABEL;
};

export const DEFAULT_BILLING_CONFIG = Object.freeze({
  currency: 'INR',
  locale: 'en-IN',
  minorUnit: 100,
  // Taxes the restaurant charges, e.g. [{ code: 'CGST', label: 'CGST', rate: 2.5 }].
  taxes: [],
  // Restaurant-wide extra charges:
  // [{ id, label, type: 'flat' | 'percent', value, taxable, enabled, appliesTo: 'all' | ['Online', ...] }]
  charges: [],
  // OrderIn's fee. Applies to every order and every payment method, including
  // orders staff and the POS place (owner decision, TODO B4). An admin can
  // turn it off for staff/POS orders with staffOrders: false.
  platformFee: { enabled: true, label: DEFAULT_FEE_LABEL, mode: 'percent', value: 5, appliesTo: PAYMENT_METHODS, staffOrders: true },
  // Optional tax on the platform fee, shown on the bill, e.g. India GST:
  //   platformFee.tax = { label: 'GST', rate: 18, included: true }
  // included: true  -> the fee already contains the tax; the bill shows how much.
  // included: false -> the tax is added on top as its own line.
  // Off (no tax line) when rate is 0 or missing, so any country can set its own.
  // Cash has no paise in India, so cash bills in INR round to the nearest rupee.
  rounding: { cashRoundOff: true },
  // Tax invoice details (TODO F1). Off by default; see normalizeInvoiceConfig.
  invoice: null,
});

/**
 * Tax invoice settings (TODO F1). Optional and country-neutral: every label
 * is the restaurant's own. Example for India:
 *   { enabled: true, prefix: 'INV', legalName: 'Spice Hut Pvt Ltd', address: '...',
 *     taxIdLabel: 'GSTIN', taxId: '36ABCDE1234F1Z5', licenceLabel: 'FSSAI', licence: '1361...',
 *     codeLabel: 'SAC', code: '996331', splitTax: true, splitLabels: ['CGST', 'SGST'],
 *     fyStartMonth: 4, timeZone: 'Asia/Kolkata' }
 * When enabled, the server gives every paid order an invoice number with no
 * gaps, per restaurant per financial year: PREFIX/26-27/00001.
 * splitTax: each tax is shown as two equal halves (India: CGST + SGST).
 */
export const INVOICE_PREFIX_RE = /^[A-Za-z0-9]{1,4}$/;
export const normalizeInvoiceConfig = (raw) => {
  if (!raw || typeof raw !== 'object' || raw.enabled !== true) return null;
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const prefix = text(raw.prefix, 4).toUpperCase();
  const month = Math.floor(num(raw.fyStartMonth));
  const labels = Array.isArray(raw.splitLabels) ? raw.splitLabels.map((l) => text(l, 12)) : [];
  let timeZone = text(raw.timeZone, 60) || 'Asia/Kolkata';
  try { new Intl.DateTimeFormat('en', { timeZone }); } catch { timeZone = 'UTC'; }
  return {
    enabled: true,
    prefix: INVOICE_PREFIX_RE.test(prefix) ? prefix : 'INV',
    legalName: text(raw.legalName, 120),
    address: text(raw.address, 300),
    taxIdLabel: text(raw.taxIdLabel, 20) || 'Tax ID',
    taxId: text(raw.taxId, 30),
    licenceLabel: text(raw.licenceLabel, 20) || 'Licence',
    licence: text(raw.licence, 30),
    codeLabel: text(raw.codeLabel, 20) || 'Service code',
    code: text(raw.code, 20),
    splitTax: raw.splitTax === true,
    splitLabels: [labels[0] || 'CGST', labels[1] || 'SGST'],
    fyStartMonth: month >= 1 && month <= 12 ? month : 4,
    timeZone,
  };
};

/**
 * The financial year a moment falls in, as a short label and counter key:
 * '26-27' when the year starts in April (India), '2026' when it starts in January.
 */
export const financialYear = (ms, invoice) => {
  const inv = invoice || { fyStartMonth: 4, timeZone: 'Asia/Kolkata' };
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: inv.timeZone, year: 'numeric', month: 'numeric' }).formatToParts(new Date(ms));
  const year = Number(parts.find((p) => p.type === 'year').value);
  const month = Number(parts.find((p) => p.type === 'month').value);
  if (inv.fyStartMonth === 1) return String(year);
  const start = month >= inv.fyStartMonth ? year : year - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
};

/** 'INV/26-27/00001'. At most 16 characters for sequences under 100000 (India's GST limit). */
export const formatInvoiceNo = (prefix, fy, seq) => `${prefix}/${fy}/${String(seq).padStart(5, '0')}`;

const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const toMinor = (major, unit) => Math.round((num(major) + Number.EPSILON) * unit);
const toMajor = (minor, unit) => Math.round(minor) / unit;
const pct = (minor, rate) => Math.round((minor * num(rate)) / 100); // half-up for positives

const applies = (appliesTo, method) => {
  if (!appliesTo || appliesTo === 'all') return true;
  if (!method) return true; // method not chosen yet (cart): show what most methods pay
  return Array.isArray(appliesTo) && appliesTo.includes(method);
};

const cleanList = (list) => (Array.isArray(list) ? list.filter(Boolean) : []);

/** Fills in defaults and drops malformed entries from a stored config. */
export const normalizeBillingConfig = (raw = {}) => {
  const base = DEFAULT_BILLING_CONFIG;
  const r = raw && typeof raw === 'object' ? raw : {};
  const platform = { ...base.platformFee, ...(r.platformFee || {}) };
  return {
    currency: String(r.currency || base.currency).toUpperCase(),
    locale: r.locale || base.locale,
    minorUnit: num(r.minorUnit) > 0 ? num(r.minorUnit) : base.minorUnit,
    taxes: cleanList(r.taxes)
      .filter((t) => t.enabled !== false && num(t.rate) > 0)
      .map((t) => ({ code: String(t.code || t.label || 'TAX'), label: String(t.label || t.code || 'Tax'), rate: num(t.rate) })),
    charges: cleanList(r.charges)
      .filter((c) => c.enabled !== false && num(c.value) > 0 && String(c.label || '').trim())
      .map((c, i) => ({
        id: String(c.id || `charge_${i}`),
        label: String(c.label).trim(),
        type: c.type === 'percent' ? 'percent' : 'flat',
        value: num(c.value),
        taxable: c.taxable === true,
        appliesTo: c.appliesTo || 'all',
      })),
    platformFee: {
      enabled: platform.enabled !== false && num(platform.value) > 0,
      label: feeLabel(platform.label),
      mode: platform.mode === 'flat' ? 'flat' : 'percent',
      value: num(platform.value),
      appliesTo: platform.appliesTo || PAYMENT_METHODS,
      staffOrders: platform.staffOrders !== false,
      tax: platform.tax && num(platform.tax.rate) > 0
        ? { label: String(platform.tax.label || 'Tax').trim() || 'Tax', rate: num(platform.tax.rate), included: platform.tax.included !== false }
        : null,
    },
    rounding: { cashRoundOff: (r.rounding || base.rounding).cashRoundOff !== false },
    invoice: normalizeInvoiceConfig(r.invoice),
  };
};

const unitPriceOf = (item) => {
  const base = item.effectivePrice != null ? num(item.effectivePrice) : num(item.price);
  // effectivePrice already includes option prices; otherwise add them here.
  if (item.effectivePrice != null) return base;
  const opts = cleanList(item.selectedOptions).reduce((s, o) => s + num(o.price), 0);
  return base + opts;
};

const qtyOf = (item) => {
  const q = Math.floor(num(item.quantity ?? item.qty ?? 1));
  return q > 0 ? q : 0;
};

/**
 * @param items   cart/order items: { price | effectivePrice, quantity, selectedOptions?, extraCharges? }
 *                or a plain number (items subtotal) for older callers.
 * @param config  restaurant billing config (normalized or raw)
 * @param opts    { paymentMethod?: 'Online'|'Cash'|'Card', source?: 'customer'|'staff'|'pos', discount?: number }
 */
export const computeBill = (items, config, opts = {}) => {
  const cfg = normalizeBillingConfig(config);
  const unit = cfg.minorUnit;
  const method = opts.paymentMethod || null;
  const list = Array.isArray(items) ? items : [];

  // 1. Items and per-dish charges
  let itemsMinor = Array.isArray(items) ? 0 : toMinor(items, unit);
  const dishCharges = new Map(); // label -> { minor, taxable }
  for (const it of list) {
    const q = qtyOf(it);
    if (!q) continue;
    itemsMinor += toMinor(unitPriceOf(it), unit) * q;
    for (const ch of cleanList(it.extraCharges)) {
      const label = String(ch.label || '').trim();
      const each = toMinor(ch.amount ?? ch.value, unit);
      if (!label || each <= 0) continue;
      const prev = dishCharges.get(label) || { minor: 0, taxable: false };
      dishCharges.set(label, { minor: prev.minor + each * q, taxable: prev.taxable || ch.taxable === true });
    }
  }

  // 2. Discount (real only)
  const discountMinor = Math.min(itemsMinor, Math.max(0, toMinor(opts.discount, unit)));
  const itemsNet = itemsMinor - discountMinor;

  const lines = [{ code: 'items', label: 'Items subtotal', minor: itemsMinor }];
  if (discountMinor > 0) lines.push({ code: 'discount', label: 'Discount', minor: -discountMinor });

  let taxBase = itemsNet;
  let chargesMinor = 0;
  for (const [label, { minor, taxable }] of dishCharges) {
    lines.push({ code: 'dish_charge', label, minor });
    chargesMinor += minor;
    if (taxable) taxBase += minor;
  }

  // 3. Restaurant-wide charges
  for (const c of cfg.charges) {
    if (!applies(c.appliesTo, method)) continue;
    const minor = c.type === 'percent' ? pct(itemsNet, c.value) : (itemsNet > 0 ? toMinor(c.value, unit) : 0);
    if (minor <= 0) continue;
    lines.push({ code: `charge:${c.id}`, label: c.type === 'percent' ? `${c.label} (${c.value}%)` : c.label, minor });
    chargesMinor += minor;
    if (c.taxable) taxBase += minor;
  }

  // 4. Taxes. With invoice.splitTax each tax shows as two halves (India:
  //    CGST + SGST); the first half takes the odd paisa so the sum is exact.
  let taxMinor = 0;
  const split = cfg.invoice?.splitTax ? cfg.invoice.splitLabels : null;
  for (const t of cfg.taxes) {
    const minor = pct(taxBase, t.rate);
    if (minor <= 0) continue;
    if (split) {
      const first = Math.ceil(minor / 2);
      const half = t.rate / 2;
      lines.push({ code: `tax:${t.code}:${split[0]}`, label: `${split[0]} ${half}%`, minor: first });
      lines.push({ code: `tax:${t.code}:${split[1]}`, label: `${split[1]} ${half}%`, minor: minor - first });
    } else {
      lines.push({ code: `tax:${t.code}`, label: `${t.label} ${t.rate}%`, minor });
    }
    taxMinor += minor;
  }

  // 5. Platform fee: every order, every method; staff and POS orders too
  //    unless an admin set staffOrders: false.
  const pf = cfg.platformFee;
  let platformMinor = 0;
  let platformTaxMinor = 0;
  const staffPlaced = opts.source === 'staff' || opts.source === 'pos';
  if (pf.enabled && (!staffPlaced || pf.staffOrders) && applies(pf.appliesTo, method) && itemsNet > 0) {
    const feeMinor = pf.mode === 'flat' ? toMinor(pf.value, unit) : pct(itemsNet, pf.value);
    if (feeMinor > 0) {
      platformMinor = feeMinor;
      if (pf.tax && pf.tax.included) {
        // The fee already contains the tax: show the split, the amount doesn't change.
        platformTaxMinor = feeMinor - Math.round((feeMinor * 100) / (100 + pf.tax.rate));
        const fmt = (x) => formatMoney(toMajor(x, unit), cfg);
        lines.push({ code: 'platform_fee', label: `${pf.label} (incl. ${pf.tax.label} ${pf.tax.rate}% ${fmt(platformTaxMinor)})`, minor: feeMinor });
      } else {
        lines.push({ code: 'platform_fee', label: pf.label, minor: feeMinor });
        if (pf.tax) {
          platformTaxMinor = pct(feeMinor, pf.tax.rate);
          if (platformTaxMinor > 0) {
            lines.push({ code: 'platform_fee_tax', label: `${pf.tax.label} ${pf.tax.rate}% on ${pf.label}`, minor: platformTaxMinor });
            platformMinor += platformTaxMinor;
          }
        }
      }
    }
  }

  // 6. Round off: cash in INR only (no paise coins); card and online keep paise
  const preRound = itemsNet + chargesMinor + taxMinor + platformMinor;
  let roundOffMinor = 0;
  if (method === 'Cash' && cfg.currency === 'INR' && cfg.rounding.cashRoundOff) {
    roundOffMinor = Math.floor((preRound + unit / 2) / unit) * unit - preRound;
    if (roundOffMinor !== 0) lines.push({ code: 'round_off', label: 'Round off', minor: roundOffMinor });
  }
  const totalMinor = preRound + roundOffMinor;
  lines.push({ code: 'total', label: 'Total', minor: totalMinor });

  const m = (x) => toMajor(x, unit);
  return {
    currency: cfg.currency,
    paymentMethod: method,
    lines: lines.map((l) => ({ code: l.code, label: l.label, amount: m(l.minor) })),
    itemsSubtotal: m(itemsMinor),
    discount: m(discountMinor),
    charges: m(chargesMinor),
    taxes: m(taxMinor),
    // What OrderIn keeps: the fee, plus its tax when that is added on top.
    platformFee: m(platformMinor),
    platformFeeTax: m(platformTaxMinor),
    roundOff: m(roundOffMinor),
    total: m(totalMinor),
    restaurantAmount: m(totalMinor - platformMinor),
    totalMinor,
    platformFeeMinor: platformMinor,
  };
};

/** "₹1,234.50" in the bill's currency. */
export const formatMoney = (amount, config = DEFAULT_BILLING_CONFIG) => {
  const cfg = normalizeBillingConfig(config);
  try {
    return new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency }).format(num(amount));
  } catch {
    return `${cfg.currency} ${num(amount).toFixed(2)}`;
  }
};
