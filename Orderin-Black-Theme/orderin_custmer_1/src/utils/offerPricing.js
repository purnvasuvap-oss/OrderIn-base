// GENERATED from shared/customer/offerPricing.js by scripts/sync-shared.js. Do not edit this copy.

// src/utils/offerPricing.js (shared/customer/offerPricing.js, synced to every customer app)
// Prices for dishes on an expiry offer (set from the staff Inventory page).
//
// Two per-restaurant switches (Restaurant/{rid}/settings/discounts, set by
// staff in Discounts settings; see utils/discountSettings.js):
//   realOffersEnabled     (default true)  - running offers are charged; off =
//                                            normal price, no offer shown.
//   shownDiscountEnabled  (default false) - a higher crossed-out price on dishes
//                                            marked as a promotion (display
//                                            only; never charged). Uses the
//                                            dish's own % or
//   shownDiscountDefaultPercent (default 20).
//
// While an offer runs, the dish's `price` already holds the reduced price, so
// the cart and checkout charge it with no changes. `offer.originalPrice` is
// the normal price, shown struck through.
//
// If an offer's time is up but staff haven't opened the app since, the price
// in Firestore may still be the reduced one. settleOfferPrice() puts the
// normal price back on the loaded item so nobody is charged an ended offer.

const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

const money = (v) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const PROMO_KEYS = ["promotions", "promotion", "onPromotion", "promo", "promotionStatus", "promotion_flag"];
const isFlaggedPromotion = (item) => {
  for (const k of PROMO_KEYS) {
    const v = item?.[k];
    if (v == null) continue;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") return ["true", "1", "yes", "on"].includes(v.toLowerCase().trim());
  }
  return false;
};

export const DEFAULT_DISCOUNT_SETTINGS = Object.freeze({
  realOffersEnabled: true,
  shownDiscountEnabled: false,
  shownDiscountDefaultPercent: 20,
  // Combo deals on the menu (Maroon reads it; other apps ignore it).
  combosEnabled: false,
});
const validPercent = (v) => {
  const p = Number(v);
  return v !== "" && v != null && Number.isFinite(p) && p >= 1 && p <= 90 ? Math.round(p) : 0;
};
export const normalizeDiscountSettings = (d) => ({
  realOffersEnabled: d?.realOffersEnabled !== false,
  shownDiscountEnabled: d?.shownDiscountEnabled === true,
  shownDiscountDefaultPercent: validPercent(d?.shownDiscountDefaultPercent) || DEFAULT_DISCOUNT_SETTINGS.shownDiscountDefaultPercent,
  combosEnabled: d?.combosEnabled === true,
});
let current = normalizeDiscountSettings(DEFAULT_DISCOUNT_SETTINGS);
export const getDiscountSettings = () => current;
export const setDiscountSettings = (d) => { current = normalizeDiscountSettings(d); return current; };

/** No struck-through price unless the restaurant turned shown discounts on. */
export const DEFAULT_SHOWN_OFF = 0;
/** % off shown on a promotion dish: the dish's own % (1-90), else the restaurant default; 0 = none. */
export const shownOffPercent = (item, settings = current) => {
  if (!settings.shownDiscountEnabled) return 0;
  return validPercent(item?.promotionShownOff) || settings.shownDiscountDefaultPercent || DEFAULT_SHOWN_OFF;
};

export const isOfferRunning = (item, now = Date.now(), settings = current) => {
  const offer = item?.offer;
  if (!offer || offer.active === false || !settings.realOffersEnabled) return false;
  return toMillis(offer.endsAt) > now && money(offer.originalPrice) > money(item.price);
};

/** Return the item with its normal price if its offer has ended. */
export const settleOfferPrice = (item, now = Date.now(), settings = current) => {
  if (!item?.offer || isOfferRunning(item, now, settings)) return item;
  const { offer, ...rest } = item;
  const original = money(offer.originalPrice);
  const charged = money(item.price);
  // Only undo the price the offer set; a price staff changed by hand stays.
  if (original > 0 && charged === money(offer.offerPrice)) {
    return { ...rest, price: String(original) };
  }
  return rest;
};

export const settleMenuItems = (items, now = Date.now(), settings = current) =>
  Array.isArray(items) ? items.map((it) => settleOfferPrice(it, now, settings)) : items;

/**
 * What to show on a menu card.
 * { value, original, isOffer, percent }: original is null when nothing is
 * struck through. A real offer shows the real normal price struck through.
 * A dish flagged as a promotion ("shown discount") keeps its price and shows
 * a higher price struck through, only while the restaurant has shown
 * discounts turned on (dish %, else the restaurant default, e.g. 20: ₹200
 * shows as ₹250 struck). The amount charged is always the dish price.
 */
export const getPriceDisplay = (item, now = Date.now(), settings = current) => {
  const value = money(item?.price);
  if (isOfferRunning(item, now, settings)) {
    const original = money(item.offer.originalPrice);
    return { value, original, isOffer: true, percent: Math.round(((original - value) / original) * 100) };
  }
  const shownOff = shownOffPercent(item, settings);
  if (isFlaggedPromotion(item) && value > 0 && shownOff > 0) {
    const original = Math.round(value / (1 - shownOff / 100));
    if (original > value) {
      return { value, original, isOffer: false, percent: Math.round(((original - value) / original) * 100) };
    }
  }
  return { value, original: null, isOffer: false, percent: 0 };
};

/** Old/new price on a promotion (auto expiry-offer promotions carry both). */
export const getPromotionPrices = (promo) => {
  const original = money(promo?.originalPrice);
  const discounted = money(promo?.discountedPrice);
  if (!original || !discounted || discounted >= original) return null;
  return { original, discounted, percent: promo.discountPercent || Math.round(((original - discounted) / original) * 100) };
};
