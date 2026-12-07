// GENERATED from shared/staff/DiscountSettings.jsx by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/staff/DiscountSettings.jsx (synced into each staff app).
// Staff Finance page, "CHARGES & TAXES" tab: the restaurant's two discount
// switches, stored in Restaurant/{rid}/settings/discounts (public read; only
// this restaurant's staff or an admin can write, see firestore.rules).
//   realOffersEnabled           default on : running offers are charged.
//   shownDiscountEnabled        default off: a crossed-out higher price on
//                                            dishes marked as a promotion.
//   shownDiscountDefaultPercent default 20 : used when a dish has no own %.
//   combosEnabled               default off: combo deals on the menu. Only
//                                            apps that pass showCombos (Maroon)
//                                            show or save this switch.
// The customer apps and the server (order-functions placeOrder) read the
// same document.
import React, { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../../firebase';
import { APP_RESTAURANT_ID as RESTAURANT_ID } from '../../config/appRestaurant';
import '../BillingSettings/BillingSettings.css';

export const SHOWN_DISCOUNT_NOTE =
  'This shows a higher crossed-out price that was not charged before. Some countries restrict this. You are responsible for using it legally.';

export const DISCOUNT_DEFAULTS = Object.freeze({
  realOffersEnabled: true,
  shownDiscountEnabled: false,
  shownDiscountDefaultPercent: 20,
  combosEnabled: false,
});

export const readDiscountSettings = (d) => {
  const p = Number(d?.shownDiscountDefaultPercent);
  return {
    realOffersEnabled: d?.realOffersEnabled !== false,
    shownDiscountEnabled: d?.shownDiscountEnabled === true,
    shownDiscountDefaultPercent: Number.isFinite(p) && p >= 1 && p <= 90 ? Math.round(p) : DISCOUNT_DEFAULTS.shownDiscountDefaultPercent,
    combosEnabled: d?.combosEnabled === true,
  };
};

/** Returns an error message, or '' when the percent is valid (1 to 90). */
export const percentProblem = (value) => {
  const p = Number(value);
  if (String(value).trim() === '' || !Number.isFinite(p)) return 'Enter a percentage.';
  if (p < 1 || p > 90) return 'Use a percentage from 1 to 90.';
  return '';
};

export default function DiscountSettings({ restaurantId = RESTAURANT_ID, showCombos = false }) {
  const ref = useMemo(() => doc(db, 'Restaurant', restaurantId, 'settings', 'discounts'), [restaurantId]);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState({ state: 'loading', message: '' });

  useEffect(() => {
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const s = readDiscountSettings(snap.exists() ? snap.data() : {});
        setDraft({ ...s, shownDiscountDefaultPercent: String(s.shownDiscountDefaultPercent) });
        setStatus({ state: 'ready', message: '' });
      },
      (err) => setStatus({ state: 'error', message: `Couldn't load discount settings: ${err.message}` }),
    );
    return unsub;
  }, [ref]);

  if (status.state === 'loading' || !draft) {
    return <section className="billing-settings" aria-busy="true"><p>Loading discount settings…</p></section>;
  }

  const problem = draft.shownDiscountEnabled ? percentProblem(draft.shownDiscountDefaultPercent) : '';

  const save = async () => {
    if (problem) return;
    setStatus({ state: 'saving', message: '' });
    try {
      const percent = percentProblem(draft.shownDiscountDefaultPercent)
        ? DISCOUNT_DEFAULTS.shownDiscountDefaultPercent
        : Math.round(Number(draft.shownDiscountDefaultPercent));
      await setDoc(ref, {
        realOffersEnabled: draft.realOffersEnabled,
        shownDiscountEnabled: draft.shownDiscountEnabled,
        shownDiscountDefaultPercent: percent,
        ...(showCombos ? { combosEnabled: draft.combosEnabled === true } : {}),
        updatedAt: serverTimestamp(),
        updatedBy: 'staff',
      }, { merge: true });
      setStatus({ state: 'ready', message: 'Saved. The menu updates right away.' });
    } catch (err) {
      setStatus({ state: 'error', message: `Couldn't save: ${err.message}` });
    }
  };

  return (
    <section className="billing-settings" aria-labelledby="discount-settings-title">
      <div className="billing-settings__head">
        <h3 id="discount-settings-title">Discounts</h3>
        <p>Choose which discounts diners see on your menu.</p>
      </div>

      <div className="billing-settings__row">
        <label className="billing-settings__check">
          <input
            type="checkbox"
            checked={draft.realOffersEnabled}
            onChange={(e) => setDraft({ ...draft, realOffersEnabled: e.target.checked })}
          />
          &nbsp;Real offers (time-limited lower prices you set on dishes)
        </label>
      </div>
      <p className="billing-settings__note">
        When off, diners pay the normal price and no offer is shown, even if an offer is running.
      </p>

      <div className="billing-settings__row">
        <label className="billing-settings__check">
          <input
            type="checkbox"
            checked={draft.shownDiscountEnabled}
            onChange={(e) => setDraft({ ...draft, shownDiscountEnabled: e.target.checked })}
          />
          &nbsp;Shown discount on promoted dishes
        </label>
        <label>
          Default % shown
          <input
            type="number"
            min="1"
            max="90"
            inputMode="numeric"
            disabled={!draft.shownDiscountEnabled}
            value={draft.shownDiscountDefaultPercent}
            aria-invalid={problem ? 'true' : 'false'}
            onChange={(e) => setDraft({ ...draft, shownDiscountDefaultPercent: e.target.value })}
          />
        </label>
      </div>
      <p className="billing-settings__note" role="note"><strong>Note:</strong> {SHOWN_DISCOUNT_NOTE}</p>
      <p className="billing-settings__note">
        Used when a promoted dish has no percentage of its own. The diner is still charged the dish&apos;s normal price.
      </p>

      {showCombos && (
        <>
          <div className="billing-settings__row">
            <label className="billing-settings__check">
              <input
                type="checkbox"
                checked={draft.combosEnabled === true}
                onChange={(e) => setDraft({ ...draft, combosEnabled: e.target.checked })}
              />
              &nbsp;Combos on the menu
            </label>
          </div>
          <p className="billing-settings__note">
            When on, diners see your active combos at the top of the menu. Set them up on the Menu page, Combos tab.
          </p>
        </>
      )}

      {problem && <ul className="billing-settings__errors" role="alert"><li>{problem}</li></ul>}
      <button type="button" className="billing-settings__save" onClick={save} disabled={!!problem || status.state === 'saving'}>
        {status.state === 'saving' ? 'Saving…' : 'Save discounts'}
      </button>
      {status.message && (
        <p className={`billing-settings__status${status.state === 'error' ? ' is-error' : ''}`} role={status.state === 'error' ? 'alert' : 'status'}>
          {status.message}
        </p>
      )}
    </section>
  );
}
