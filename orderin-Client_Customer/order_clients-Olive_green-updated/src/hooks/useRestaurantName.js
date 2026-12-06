import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import { RESTAURANT_ID } from "../services/aggregatorService";

// Restaurant docs have used several field names for the display name;
// `Restaurant_name` is the current one.
const NAME_FIELDS = ["Restaurant_name", "name", "restaurantName", "displayName"];

export const pickRestaurantName = (data) => {
  for (const key of NAME_FIELDS) {
    const value = typeof data?.[key] === "string" ? data[key].trim() : "";
    if (value) return value;
  }
  return "";
};

// One read shared by every screen. A failed read is not cached, so the next
// screen tries again (e.g. after sign-in).
let pending = null;

const loadRestaurantName = () => {
  if (!pending) {
    pending = Promise.resolve()
      .then(() => getDoc(doc(db, "Restaurant", RESTAURANT_ID)))
      .then((snap) => (snap.exists() ? pickRestaurantName(snap.data()) : ""))
      .catch(() => {
        pending = null;
        return "";
      });
  }
  return pending;
};

export const resetRestaurantNameCache = () => {
  pending = null;
};

/**
 * The restaurant's display name from Restaurant/{RESTAURANT_ID}, or "" while
 * loading or when it is missing. Callers hide the element when it is "",
 * so no placeholder name is ever shown.
 */
export default function useRestaurantName() {
  const [name, setName] = useState("");
  useEffect(() => {
    let alive = true;
    loadRestaurantName().then((value) => {
      if (alive) setName(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return name;
}
