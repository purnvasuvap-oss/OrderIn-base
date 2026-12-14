// GENERATED from shared/customer/useRestaurantProfile.js by scripts/sync-shared.js. Do not edit this copy.

import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { DEFAULT_RESTAURANT_ID } from "../config/restaurant";

// The white-label name (admin → Branding) comes first; restaurant docs have
// also used several field names, `Restaurant_name` being the current one.
const NAME_FIELDS = ["Restaurant_name", "name", "restaurantName", "displayName"];
const brandingName = (data) =>
  typeof data?.branding?.displayName === "string" ? data.branding.displayName.trim() : "";

const firstString = (data, keys) => {
  for (const key of keys) {
    const value = typeof data?.[key] === "string" ? data[key].trim() : "";
    if (value) return value;
  }
  return "";
};

export const pickRestaurantName = (data) => brandingName(data) || firstString(data, NAME_FIELDS);

/** The public profile fields of a Restaurant doc; "" for anything missing. */
export const pickRestaurantProfile = (data) => ({
  name: pickRestaurantName(data),
  address: firstString(data, ["address"]),
  phone: firstString(data, ["phone", "contactNumber"]),
  hours: firstString(data, ["openingHours", "hours"]),
  about: firstString(data, ["about", "description"]),
  logoUrl: firstString(data, ["logoUrl"]),
});

const EMPTY = pickRestaurantProfile({});

// One read shared by every screen. A failed read is not cached.
let pending = null;

const loadProfile = () => {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => getDoc(doc(db, "Restaurant", DEFAULT_RESTAURANT_ID)))
      .then((snap) => (snap.exists() ? pickRestaurantProfile(snap.data()) : EMPTY))
      .catch(() => {
        pending = null;
        return EMPTY;
      });
  }
  return pending;
};

export const resetRestaurantProfileCache = () => {
  pending = null;
};

/**
 * The restaurant's profile from Restaurant/{DEFAULT_RESTAURANT_ID}. Fields are
 * "" while loading or when missing; callers hide them rather than show a
 * placeholder.
 */
export default function useRestaurantProfile() {
  const [state, setState] = useState({ profile: EMPTY, loading: true });
  useEffect(() => {
    let alive = true;
    loadProfile().then((profile) => {
      if (alive) setState({ profile, loading: false });
    });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
