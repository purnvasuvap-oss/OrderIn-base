// GENERATED from shared/staff/DishPriceOffers.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Dish editor: the two ways a restaurant can show a discount on a dish.
 *
 * 1. "Shown discount" (promotion flag): the dish keeps its price; customers
 *    see a higher price struck through and "N% off". Off until the restaurant
 *    types N (1-90); e.g. 20 shows ₹200 as ₹250 struck through.
 * 2. Real offer: the price really drops for a set time, then goes back on
 *    its own (expiryOfferService). Customers see the normal price struck
 *    through. Needs a saved dish.
 *
 * The restaurant can use either or both; a running real offer is shown first.
 */
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../../firebase";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";
import { applyExpiryOffer, endExpiryOffer, priceString } from "../../services/expiryOfferService";
import notify from "../../utils/notify";

export const DEFAULT_SHOWN_OFF = 0; // off until a % is typed

const money = (v) => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const toDate = (t) => (t?.toDate ? t.toDate() : t ? new Date(t?.seconds ? t.seconds * 1000 : t) : null);

/** The struck-through price customers see for a shown discount of `percent`. */
export const shownOriginal = (price, percent) => {
  const p = Number(percent);
  const off = percent !== "" && percent != null && Number.isFinite(p) && p >= 1 && p <= 90 ? Math.round(p) : DEFAULT_SHOWN_OFF;
  const value = money(price);
  return value > 0 && off > 0 ? Math.round(value / (1 - off / 100)) : 0;
};

const runningOffer = (item) => {
  const o = item?.offer;
  if (!o || o.active === false) return null;
  const ends = toDate(o.endsAt);
  return ends && ends.getTime() > Date.now() ? { ...o, ends } : null;
};

/**
 * The restaurant-wide "Shown discount on promoted dishes" switch
 * (Restaurant/{rid}/settings/discounts, Financial > CHARGES & TAXES).
 * Customers see a dish's shown discount only while it is on.
 * null while loading or if it cannot be read.
 */
function useShownDiscountSwitch(enabled) {
  const [on, setOn] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    try {
      return onSnapshot(
        doc(db, "Restaurant", APP_RESTAURANT_ID, "settings", "discounts"),
        (snap) => setOn(snap.exists() && snap.data()?.shownDiscountEnabled === true),
        () => setOn(null),
      );
    } catch {
      return undefined;
    }
  }, [enabled]);
  return on;
}

export function ShownDiscountField({ item, onChange, shownEnabled }) {
  const live = useShownDiscountSwitch(Boolean(item?.promotions) && shownEnabled === undefined);
  const switchOn = shownEnabled === undefined ? live : shownEnabled;
  if (!item?.promotions) return null;
  const value = item.promotionShownOff ?? "";
  const price = money(item.price);
  const original = shownOriginal(price, value);
  return (
    <label className="menu-editor-field">
      <span>Discount shown to customers (%)</span>
      <input
        type="number"
        min="0"
        max="90"
        step="1"
        placeholder="0 = off"
        value={value}
        onChange={(e) => onChange("promotionShownOff", e.target.value === "" ? "" : Number(e.target.value))}
      />
      {price > 0 && (
        <small>
          {original <= 0
            ? <>Off: no discount is shown. Type a % (1-90) to show one.</>
            : switchOn === false
              ? <>
                  <strong>Customers do not see this yet.</strong> Shown discounts are switched off for the
                  restaurant. Turn on &ldquo;Shown discount on promoted dishes&rdquo; in Financial &rarr; CHARGES &amp; TAXES
                  &rarr; Discounts, and the menu will show <s>₹{original}</s> ₹{price}.
                </>
              : <>Customers pay ₹{price}; the menu shows <s>₹{original}</s> ₹{price}.</>}
        </small>
      )}
    </label>
  );
}

export function RealOfferField({ item, onChange }) {
  const [percent, setPercent] = useState(10);
  const [hours, setHours] = useState(24);
  const [banner, setBanner] = useState(true);
  const [busy, setBusy] = useState(false);
  const live = runningOffer(item);

  if (!item?.id) {
    return (
      <div className="menu-editor-field">
        <span>Real offer</span>
        <small>Save the dish first, then you can start a real offer on it.</small>
      </div>
    );
  }

  const start = async () => {
    setBusy(true);
    try {
      const offer = await applyExpiryOffer({
        menuItem: item, percent: Number(percent), durationHours: Number(hours), createPromotion: banner, source: "manual",
      });
      onChange("offer", offer);
      onChange("price", priceString(offer.offerPrice));
      notify(`Offer started: ₹${offer.offerPrice} instead of ₹${offer.originalPrice}.`);
    } catch (err) {
      notify(err?.message || "Could not start the offer.");
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    setBusy(true);
    try {
      const restored = money(item.price) === money(item.offer.offerPrice);
      await endExpiryOffer(item);
      if (restored) onChange("price", priceString(item.offer.originalPrice));
      onChange("offer", null);
      notify("Offer ended. The normal price is back.");
    } catch (err) {
      notify(err?.message || "Could not end the offer.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="menu-editor-field">
      <span>Real offer (the price really drops for a while)</span>
      {live ? (
        <>
          <small>
            Live: <s>₹{money(live.originalPrice)}</s> ₹{money(live.offerPrice)} ({live.percent}% off) until{" "}
            {live.ends.toLocaleString()}.
          </small>
          <button type="button" onClick={end} disabled={busy}>{busy ? "Ending…" : "End offer now"}</button>
        </>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <label>
              % off{" "}
              <input type="number" min="1" max="90" value={percent} onChange={(e) => setPercent(e.target.value)} style={{ width: 70 }} />
            </label>
            <label>
              for{" "}
              <input type="number" min="1" max="720" value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 70 }} />{" "}
              hours
            </label>
            <label>
              <input type="checkbox" checked={banner} onChange={(e) => setBanner(e.target.checked)} /> show a banner
            </label>
          </div>
          <button type="button" onClick={start} disabled={busy || !(Number(percent) >= 1 && Number(percent) <= 90)}>
            {busy ? "Starting…" : "Start real offer"}
          </button>
        </>
      )}
    </div>
  );
}
