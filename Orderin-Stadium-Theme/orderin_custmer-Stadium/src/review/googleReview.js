// GENERATED from shared/customer/review/googleReview.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Google review prompt (TODO F6). Each restaurant may set googlePlaceId on
 * its Restaurant document (admin panel → Settings → Public details). After
 * the in-app review, the diner is asked "Share on Google?" for EVERY rating,
 * 1 to 5 stars: never only for good ones (that would be review gating,
 * which Google's policies forbid).
 */
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";

// Google place IDs are URL-safe: letters, digits, - and _.
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

export const validPlaceId = (id) => typeof id === "string" && PLACE_ID_RE.test(id.trim());

/** Google's "write a review" page for this place. */
export const googleReviewUrl = (placeId) =>
  `https://search.google.com/local/writereview?placeid=${encodeURIComponent(String(placeId).trim())}`;

/** The restaurant's place ID, or null when not set (no prompt then). */
export async function loadGooglePlaceId() {
  try {
    const snap = await getDoc(doc(db, "Restaurant", APP_RESTAURANT_ID));
    const id = snap.exists() ? snap.data().googlePlaceId : null;
    return validPlaceId(id) ? id.trim() : null;
  } catch {
    return null;
  }
}
