// GENERATED from shared/customer/billing.js by scripts/sync-shared.js. Do not edit this copy.

// Customer-side billing: the restaurant's billing settings plus the shared
// (source: shared/customer/billing.js; run scripts/sync-shared.js)
// engine (utils/billingEngine.js, generated from shared/billing/billing.mjs).
//
// Settings live at Restaurant/{id}/settings/billing:
//   taxes, charges         set by the restaurant (staff Finance page)
//   platformFee            set by OrderIn (admin dashboard)
// Until they load, or if there are none, the defaults apply (5% platform fee,
// nothing else).
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { DEFAULT_RESTAURANT_ID } from '../config/restaurant';
import { computeBill, normalizeBillingConfig, DEFAULT_BILLING_CONFIG } from './billingEngine';

// The last settings this browser saw for this restaurant, so a returning
// diner sees the right total straight away (the server copy still wins).
const CACHE_KEY = `orderin_billing_${DEFAULT_RESTAURANT_ID}`;
const readCache = () => {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CACHE_KEY) : null;
    return raw ? normalizeBillingConfig(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};
const writeCache = (raw) => {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CACHE_KEY, JSON.stringify(raw));
  } catch {
    /* storage full or blocked: the page still works, just without the cache */
  }
};

const cached = readCache();
let config = cached || normalizeBillingConfig(DEFAULT_BILLING_CONFIG);
// True once the real settings are known (from the cache or the server). Until
// then the pages show "Calculating…" instead of a total that may jump.
let loaded = Boolean(cached);
let pending = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn(config));

export const loadBillingConfig = () => {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => getDoc(doc(db, 'Restaurant', DEFAULT_RESTAURANT_ID, 'settings', 'billing')))
      .then((snap) => {
        if (snap && snap.exists()) {
          const raw = snap.data();
          config = normalizeBillingConfig(raw);
          writeCache(raw);
        } else {
          config = normalizeBillingConfig(DEFAULT_BILLING_CONFIG);
        }
        loaded = true;
        notify();
        return config;
      })
      .catch(() => {
        pending = null; // try again next time
        loaded = true; // show the defaults rather than "Calculating…" forever
        notify();
        return config;
      });
  }
  return pending;
};

export const isBillingConfigLoaded = () => loaded;

export const getBillingConfig = () => config;

export const subscribeBillingConfig = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Tests only: set the config directly (or reset to defaults). */
export const setBillingConfigForTests = (raw, { loaded: isLoaded = true } = {}) => {
  config = normalizeBillingConfig(raw || DEFAULT_BILLING_CONFIG);
  loaded = isLoaded;
  pending = isLoaded ? Promise.resolve(config) : null;
};

/**
 * "Cash total rounded to ₹85 (round off +₹0.28)", or '' when cash is not
 * chosen or there is nothing to round. Same engine as the bill itself.
 */
export const cashRoundingNote = (billing, paymentMethod) => {
  const roundOff = Number(billing?.bill?.roundOff) || 0;
  if (paymentMethod !== 'Cash' || roundOff === 0) return '';
  const sign = roundOff > 0 ? '+' : '-';
  return `Cash total rounded to ₹${Number(billing.total).toFixed(0)} (round off ${sign}₹${Math.abs(roundOff).toFixed(2)})`;
};

/** Cash bills in INR are rounded to whole rupees. */
export const usesRoundedCollection = (paymentMethod) =>
  paymentMethod === 'Cash' && config.currency === 'INR' && config.rounding.cashRoundOff;

/**
 * The bill for a cart or order.
 * @param itemsOrSubtotal  cart items (preferred) or an items subtotal
 * @param paymentMethod    'Online' | 'Cash' | 'Card' | null (not chosen yet)
 * Returns the full bill plus the fields older code reads:
 *   subtotal  items subtotal
 *   taxes     everything added on top of the items (charges, taxes, platform fee, round off)
 *   total     what the diner pays
 *   platformFee / restaurantAmount  how the money is split
 *   lines     [{ code, label, amount }] to render, in order
 */
export const calculateBilling = (itemsOrSubtotal, paymentMethod, opts = {}) => {
  const bill = computeBill(itemsOrSubtotal, config, { paymentMethod, ...opts });
  return {
    subtotal: bill.itemsSubtotal,
    taxes: Math.round((bill.total - bill.itemsSubtotal) * 100) / 100,
    total: bill.total,
    platformFee: bill.platformFee,
    restaurantAmount: bill.restaurantAmount,
    roundedCollection: bill.roundOff !== 0,
    lines: bill.lines,
    bill,
  };
};

/** The lines to show, without the final Total row (pages render that themselves). */
export const billRows = (billing) => (billing?.lines || []).filter((l) => l.code !== 'total');

/** What to store on an order so the bill can be shown again exactly. */
export const billForOrder = (billing) => ({
  lines: billing.lines,
  currency: billing.bill.currency,
  paymentMethod: billing.bill.paymentMethod,
  platformFee: billing.platformFee,
  // Tax on the platform fee (0 when none is set), for OrderIn's ledger.
  platformFeeTax: billing.bill.platformFeeTax || 0,
  restaurantAmount: billing.restaurantAmount,
  total: billing.total,
});
