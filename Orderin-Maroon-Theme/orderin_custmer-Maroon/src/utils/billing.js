// Customer-side billing: the restaurant's billing settings plus the shared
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

let config = normalizeBillingConfig(DEFAULT_BILLING_CONFIG);
let pending = null;
const listeners = new Set();

export const loadBillingConfig = () => {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => getDoc(doc(db, 'Restaurant', DEFAULT_RESTAURANT_ID, 'settings', 'billing')))
      .then((snap) => {
        if (snap && snap.exists()) {
          config = normalizeBillingConfig(snap.data());
          listeners.forEach((fn) => fn(config));
        }
        return config;
      })
      .catch(() => {
        pending = null; // try again next time
        return config;
      });
  }
  return pending;
};

export const getBillingConfig = () => config;

export const subscribeBillingConfig = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Tests only: set the config directly (or reset to defaults). */
export const setBillingConfigForTests = (raw) => {
  config = normalizeBillingConfig(raw || DEFAULT_BILLING_CONFIG);
  pending = Promise.resolve(config);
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
