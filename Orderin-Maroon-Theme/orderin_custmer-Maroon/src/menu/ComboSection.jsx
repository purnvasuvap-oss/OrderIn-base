// Maroon menu: "Combos" at the top, when the restaurant has combos on
// (settings/discounts.combosEnabled) and at least one active combo. Only
// with server orders (VITE_ORDER_API=server): the server prices combos, so
// a browser-written order could never carry one.
import React, { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import useDiscountSettings from "../utils/discountSettings";
import { serverOrdersEnabled } from "../utils/serverOrders";
import { previewCombo, comboAvailability } from "../utils/combo";
import { useCart } from "../context/CartContext";
import notify from "../utils/notify";
import ComboBuilder, { comboCartLine, rupees } from "../components/ComboBuilder/ComboBuilder";
import "../components/ComboBuilder/ComboBuilder.css";

const slotsOf = (c) => (Array.isArray(c?.slots) ? c.slots : []);

/** "Margherita + Garlic bread + 2 drinks" */
export const comboContents = (combo, menuById) => slotsOf(combo).map((s) => {
  if (s.type === "fixed") {
    const name = menuById[s.itemId]?.name || "a dish";
    return Number(s.quantity) > 1 ? `${s.quantity} × ${name}` : name;
  }
  return `${s.pick} ${String(s.label || "choice").replace(/^pick\s+\d+\s+/i, "")}`.trim();
}).join(" + ");

export function ComboCard({ combo, menuById, onOpen, realOffersEnabled = true }) {
  // With offers off (settings/discounts.realOffersEnabled === false) the
  // server charges the full price, so the card shows one price, no saving.
  const preview = previewCombo(combo, menuById, { realOffersEnabled });
  const { available } = comboAvailability(combo, menuById);
  return (
    <button
      type="button"
      className={`combo-card${available ? "" : " is-off"}`}
      onClick={() => available && onOpen()}
      aria-disabled={!available}
      aria-label={`${combo.name}${available ? "" : ", not available now"}`}
    >
      {combo.photoUrl && <img src={combo.photoUrl} alt="" loading="lazy" />}
      <p className="combo-card__name">{combo.name}</p>
      <p className="combo-card__contents">{comboContents(combo, menuById)}</p>
      {preview && (
        <span className="combo-card__prices">
          {preview.discountMinor > 0 && <s data-testid="combo-original">{rupees(preview.originalMinor)}</s>}
          <strong data-testid="combo-price">{rupees(preview.priceMinor)}</strong>
          {preview.discountMinor > 0 && <span className="combo-card__save">You save {rupees(preview.discountMinor)}</span>}
        </span>
      )}
      {!available && <span className="combo-card__off">Not available now</span>}
    </button>
  );
}

export default function ComboSection({ products = [] }) {
  const settings = useDiscountSettings();
  const cart = useCart();
  const [combos, setCombos] = useState([]);
  const [open, setOpen] = useState(null);
  const enabled = settings.combosEnabled === true && serverOrdersEnabled();
  const realOffersEnabled = settings.realOffersEnabled !== false;

  useEffect(() => {
    if (!enabled) return undefined;
    try {
      return onSnapshot(
        collection(db, "Restaurant", APP_RESTAURANT_ID, "combos"),
        (snap) => setCombos(snap.docs.map((d) => ({ id: d.id, ...d.data() }))
          .filter((c) => c.active !== false)
          .sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0))),
        () => setCombos([]),
      );
    } catch {
      return undefined;
    }
  }, [enabled]);

  const menuById = useMemo(() => Object.fromEntries((products || []).filter((p) => p?.id).map((p) => [String(p.id), p])), [products]);

  if (!enabled || combos.length === 0) return null;

  return (
    <section className="combo-section" aria-labelledby="combo-section-title">
      <h2 id="combo-section-title">Combos</h2>
      <div className="combo-section__list">
        {combos.map((c) => <ComboCard key={c.id} combo={c} menuById={menuById} realOffersEnabled={realOffersEnabled} onOpen={() => setOpen(c)} />)}
      </div>
      {open && (
        <ComboBuilder
          combo={open}
          comboId={open.id}
          menuById={menuById}
          realOffersEnabled={realOffersEnabled}
          onClose={() => setOpen(null)}
          onAdd={(picks, priced) => {
            cart?.addCombo?.(comboCartLine(open, open.id, picks, priced));
            notify(`${open.name} added to your cart`, "success");
            setOpen(null);
          }}
        />
      )}
    </section>
  );
}
