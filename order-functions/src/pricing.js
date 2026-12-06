'use strict';

/**
 * Item prices, worked out from the menu document only. Nothing the diner's
 * browser says about a price is used.
 *
 * Mirrors the customer apps:
 *  - `price` is the dish price (it holds the offer price while a Green
 *    expiry offer runs; an offer whose time is up falls back to its normal
 *    price, as utils/offerPricing.js settleOfferPrice does);
 *  - chosen options add their own price from the dish's `customizations`
 *    (as utils/pricing.js buildSelectedOptions does);
 *  - per-dish `extraCharges` come from the menu document too.
 */

const money = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * Dish price right now. With the restaurant's real offers turned off
 * (settings/discounts.realOffersEnabled === false) a running offer is
 * ignored and the normal price is charged. The "shown" discount never
 * changes the price.
 */
function currentPrice(menuItem, nowMs, { realOffersEnabled = true } = {}) {
  const price = money(menuItem.price);
  const offer = menuItem.offer;
  if (!offer || typeof offer !== 'object') return price;
  const running = realOffersEnabled && offer.active !== false && toMillis(offer.endsAt) > nowMs && money(offer.originalPrice) > price;
  if (running) return price;
  const original = money(offer.originalPrice);
  return original > 0 && price === money(offer.offerPrice) ? original : price;
}

const optionOf = (opt) =>
  typeof opt === 'string' ? { label: opt, price: 0 } : { label: String(opt?.name ?? opt?.label ?? ''), price: money(opt?.price) };

/**
 * Resolves the diner's chosen options against the dish's own option groups.
 * Unknown groups/options are rejected (returns null), so a made-up option
 * can't change the price.
 */
function resolveOptions(menuItem, selected) {
  const chosen = Array.isArray(selected) ? selected : [];
  const groups = Array.isArray(menuItem.customizations) ? menuItem.customizations : [];
  const out = [];
  for (const sel of chosen) {
    const groupLabel = String(sel?.group ?? '');
    const label = String(sel?.label ?? '');
    const group = groups.find((g) => String(g?.label ?? '') === groupLabel || String(g?.id ?? '') === groupLabel);
    if (!group) {
      // Category default groups (Spice level, Portion, ...) have no prices in
      // the apps; accept them as free notes.
      out.push({ group: groupLabel.slice(0, 40), label: label.slice(0, 40), price: 0 });
      continue;
    }
    const opt = (Array.isArray(group.options) ? group.options : []).map(optionOf).find((o) => o.label === label);
    if (!opt) return null;
    out.push({ group: String(group.label ?? groupLabel), label: opt.label, price: opt.price });
  }
  return out;
}

// Same statuses the menu greys out (utils/menuItemHelpers.js isUnavailableStatus).
const UNAVAILABLE = new Set(['no', 'low', 'soldout', 'unavailable', 'outofstock', 'false', '0', 'sold']);
const isUnavailable = (menuItem) => {
  const status = menuItem.availability || menuItem.status || menuItem.availabilty; // cspell:disable-line
  if (status == null) return false;
  return UNAVAILABLE.has(String(status).toLowerCase().trim().replace(/[^a-z0-9]/g, ''));
};

module.exports = { money, currentPrice, resolveOptions, isUnavailable, toMillis };
