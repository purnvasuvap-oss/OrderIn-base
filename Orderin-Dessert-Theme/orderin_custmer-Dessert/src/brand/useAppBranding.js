// GENERATED from shared/customer/brand/useAppBranding.js by scripts/sync-shared.js. Do not edit this copy.

// Applies this restaurant's white-label settings once per page (TODO F9).
// Source: shared/customer/brand/useAppBranding.js.
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { useBranding } from "./brand";

const loadRestaurant = () =>
  getDoc(doc(db, "Restaurant", APP_RESTAURANT_ID)).then((snap) => (snap.exists() ? snap.data() : {}));

/** The branding ({ displayName, logoUrl, colors, currency, locale, timeZone }). */
export default function useAppBranding() {
  return useBranding(loadRestaurant);
}
