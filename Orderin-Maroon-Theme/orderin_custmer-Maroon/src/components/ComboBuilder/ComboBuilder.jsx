// Maroon: the bottom sheet where a diner builds a combo, one step per part.
// Choice parts are tick lists with an "x/2" counter (out-of-stock dishes
// greyed out); fixed parts show "✓ included". The total is a preview from
// utils/combo.js; the server prices the combo again when the order is placed.
import React, { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { db } from "../../firebaseConfig";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";
import { priceCombo, isUnavailable, discountLabel } from "../../utils/combo";
import useDiscountSettings from "../../utils/discountSettings";
import "./ComboBuilder.css";

export const rupees = (minor) => `₹${(minor / 100).toFixed(2).replace(/\.00$/, "")}`;
const slotsOf = (combo) => (Array.isArray(combo?.slots) ? combo.slots : []);
const dishName = (menuById, id) => String(menuById[id]?.name || id);

/** The cart line for a priced combo (CartContext addCombo). */
export const comboCartLine = (combo, comboId, picks, priced) => ({
  comboId,
  name: String(combo.name || "Combo"),
  image: combo.photoUrl || "",
  picks,
  quantity: 1,
  price: priced.priceMinor / 100,
  combo: {
    comboId,
    originalUnit: priced.originalMinor / 100,
    discountUnit: priced.discountMinor / 100,
    discountLabel: discountLabel(combo.discount),
    items: priced.items,
  },
});

/** How many times each option of a choice part is picked. */
const countsFor = (picks, slotId) => {
  const out = {};
  for (const p of picks) if (p.slotId === slotId) out[p.itemId] = (out[p.itemId] || 0) + 1;
  return out;
};

export default function ComboBuilder({ combo, comboId, menuById, initialPicks = [], submitLabel = "Add combo", realOffersEnabled = true, onAdd, onClose }) {
  const [picks, setPicks] = useState(() => initialPicks.filter((p) => slotsOf(combo).some((s) => s.id === p.slotId && s.type === "choice")));
  const choiceSlots = slotsOf(combo).filter((s) => s.type === "choice");
  const complete = choiceSlots.every((s) => picks.filter((p) => p.slotId === s.id).length === Number(s.pick));

  const priced = useMemo(() => {
    if (!complete) return null;
    try {
      return { ok: priceCombo(combo, picks, menuById, { realOffersEnabled }) };
    } catch (err) {
      return { error: err.message };
    }
  }, [combo, picks, menuById, complete, realOffersEnabled]);

  const toggle = (slot, option, add) => {
    const pick = Number(slot.pick);
    setPicks((prev) => {
      const mine = prev.filter((p) => p.slotId === slot.id);
      if (add) {
        if (mine.length >= pick) {
          // Single pick: tapping another dish swaps the choice.
          if (pick === 1 && slot.allowRepeat !== true) {
            return [...prev.filter((p) => p.slotId !== slot.id), { slotId: slot.id, itemId: option.itemId, selectedOptions: option.lockedOptions || [] }];
          }
          return prev;
        }
        return [...prev, { slotId: slot.id, itemId: option.itemId, selectedOptions: option.lockedOptions || [] }];
      }
      const at = prev.findIndex((p) => p.slotId === slot.id && p.itemId === option.itemId);
      return at < 0 ? prev : [...prev.slice(0, at), ...prev.slice(at + 1)];
    });
  };

  return (
    <div className="combo-builder__backdrop" onClick={onClose}>
      <div className="combo-builder" role="dialog" aria-modal="true" aria-label={`Build ${combo.name}`} onClick={(e) => e.stopPropagation()}>
        <div className="combo-builder__handle" />
        <div className="combo-builder__head">
          <h3>{combo.name}</h3>
          <button type="button" className="combo-builder__close" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        {combo.description && <p className="combo-builder__desc">{combo.description}</p>}

        <ol className="combo-builder__steps">
          {slotsOf(combo).map((slot, i) => {
            if (slot.type === "fixed") {
              return (
                <li key={slot.id} className="combo-builder__step">
                  <p className="combo-builder__step-title">Step {i + 1}</p>
                  <p className="combo-builder__fixed">✓ {Number(slot.quantity) > 1 ? `${slot.quantity} × ` : ""}{dishName(menuById, slot.itemId)} <span>included</span></p>
                </li>
              );
            }
            const counts = countsFor(picks, slot.id);
            const chosen = picks.filter((p) => p.slotId === slot.id).length;
            const full = chosen >= Number(slot.pick);
            return (
              <li key={slot.id} className="combo-builder__step">
                <p className="combo-builder__step-title">
                  Step {i + 1}: {slot.label || "Your choice"}
                  <span className={`combo-builder__counter${full ? " is-full" : ""}`} aria-label={`${chosen} of ${slot.pick} chosen`}>{chosen}/{slot.pick}</span>
                </p>
                <ul className="combo-builder__options">
                  {(slot.options || []).map((option) => {
                    const item = menuById[option.itemId];
                    const out = !item || isUnavailable(item);
                    const n = counts[option.itemId] || 0;
                    const upcharge = Number(option.upcharge) || 0;
                    const label = `${dishName(menuById, option.itemId)}${upcharge > 0 ? ` (+₹${upcharge})` : ""}`;
                    if (slot.allowRepeat === true) {
                      return (
                        <li key={option.itemId} className={out ? "is-out" : ""}>
                          <span>{label}{out && <em> Out of stock</em>}</span>
                          <span className="combo-builder__stepper">
                            <button type="button" aria-label={`Remove ${dishName(menuById, option.itemId)}`} disabled={out || n === 0} onClick={() => toggle(slot, option, false)}>−</button>
                            <span>{n}</span>
                            <button type="button" aria-label={`Add ${dishName(menuById, option.itemId)}`} disabled={out || full} onClick={() => toggle(slot, option, true)}>+</button>
                          </span>
                        </li>
                      );
                    }
                    return (
                      <li key={option.itemId} className={out ? "is-out" : ""}>
                        <label>
                          <input
                            type="checkbox"
                            checked={n > 0}
                            disabled={out || (full && n === 0 && Number(slot.pick) !== 1)}
                            onChange={(e) => { if (!out) toggle(slot, option, e.target.checked); }}
                          />
                          {label}
                          {out && <em> Out of stock</em>}
                        </label>
                        {option.lockedOptions?.length > 0 && (
                          <small className="combo-builder__locked">{option.lockedOptions.map((o) => o.label).join(", ")}</small>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>

        <div className="combo-builder__footer">
          <div className="combo-builder__total" aria-live="polite">
            {priced?.ok ? (
              <>
                {priced.ok.discountMinor > 0 && <><s>{rupees(priced.ok.originalMinor)}</s> </>}<strong>{rupees(priced.ok.priceMinor)}</strong>
                {priced.ok.discountMinor > 0 && <span className="combo-builder__save">You save {rupees(priced.ok.discountMinor)}</span>}
              </>
            ) : priced?.error ? (
              <span role="alert">{priced.error}</span>
            ) : (
              <span>Finish your picks to see the price.</span>
            )}
          </div>
          <button
            type="button"
            className="combo-builder__add"
            disabled={!priced?.ok}
            onClick={() => onAdd(picks, priced.ok)}
          >
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Cart "Edit": loads the combo and the menu, then reopens the builder with
 * the line's picks.
 */
export function ComboEditSheet({ comboId, initialPicks, onSave, onClose }) {
  const settings = useDiscountSettings();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rest = ["Restaurant", APP_RESTAURANT_ID];
        const [comboSnap, menuSnap] = await Promise.all([
          getDoc(doc(db, ...rest, "combos", comboId)),
          getDocs(collection(db, ...rest, "menu")),
        ]);
        if (!alive) return;
        if (!comboSnap.exists() || comboSnap.data().active === false) {
          setProblem("This combo is not available any more. Please remove it from your cart.");
          return;
        }
        setData({ combo: comboSnap.data(), menuById: Object.fromEntries(menuSnap.docs.map((d) => [d.id, d.data()])) });
      } catch (err) {
        if (alive) setProblem(`Couldn't load the combo: ${err.message}`);
      }
    })();
    return () => { alive = false; };
  }, [comboId]);

  if (!data) {
    return (
      <div className="combo-builder__backdrop" onClick={onClose}>
        <div className="combo-builder" role="dialog" aria-modal="true" aria-label="Edit combo" onClick={(e) => e.stopPropagation()}>
          <p role={problem ? "alert" : "status"}>{problem || "Loading…"}</p>
          <button type="button" className="combo-builder__add" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }
  return (
    <ComboBuilder
      combo={data.combo}
      comboId={comboId}
      menuById={data.menuById}
      initialPicks={initialPicks}
      submitLabel="Save changes"
      realOffersEnabled={settings.realOffersEnabled !== false}
      onAdd={(picks, priced) => onSave(comboCartLine(data.combo, comboId, picks, priced))}
      onClose={onClose}
    />
  );
}
