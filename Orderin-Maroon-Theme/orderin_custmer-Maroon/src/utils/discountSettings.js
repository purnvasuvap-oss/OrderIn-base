// GENERATED from shared/customer/discountSettings.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * The restaurant's discount switches (Restaurant/{rid}/settings/discounts,
 * public read, staff write), kept live in utils/offerPricing.js.
 * useDiscountSettings() re-renders a page when they change.
 */
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { getDiscountSettings, setDiscountSettings } from "./offerPricing";

const listeners = new Set();
let started = false;

export function startDiscountSettings() {
  if (started) return;
  started = true;
  try {
    onSnapshot(
      doc(db, "Restaurant", APP_RESTAURANT_ID, "settings", "discounts"),
      (snap) => {
        const next = setDiscountSettings(snap?.exists?.() ? snap.data() : null);
        listeners.forEach((fn) => fn(next));
      },
      () => {}, // keep the defaults if it can't be read
    );
  } catch {
    // keep the defaults
  }
}

export default function useDiscountSettings() {
  const [settings, setSettings] = useState(getDiscountSettings());
  useEffect(() => {
    startDiscountSettings();
    listeners.add(setSettings);
    setSettings(getDiscountSettings());
    return () => listeners.delete(setSettings);
  }, []);
  return settings;
}
