// GENERATED from shared/customer/restaurantStatus.js by scripts/sync-shared.js. Do not edit this copy.

// Diner login: is the restaurant open for sign-in? (Synced into each diner
// app's src/utils by scripts/sync-shared.js; edit it here.)
//
// The status is read once on page load. The Login button does not wait for
// it: if the diner taps Login before the read is back, the tap waits for the
// same read. A failed or very slow read shows a message and "Try again"
// instead of a dead button.
import { useCallback, useEffect, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";

export const STATUS_TIMEOUT_MS = 8000;
const INACTIVE_GRACE_MS = 5 * 24 * 60 * 60 * 1000;

/** Why sign-in is closed, or "" when it is open. */
export const loginBlockReason = ({ status, inactiveTimestamp } = {}, now = Date.now()) => {
  if (status === "Off") return "Login is currently disabled. Restaurant is Off.";
  if (status === "Inactive" && (!inactiveTimestamp || now - inactiveTimestamp > INACTIVE_GRACE_MS)) {
    return "Login is only allowed for 5 days after Inactive. Please contact the restaurant.";
  }
  return "";
};

/** Reads Restaurant/{id} once. A missing `status` field means "Active", as in
 * the admin app; a missing document is an error. */
export const readRestaurantStatus = async (db, restaurantId, timeoutMs = STATUS_TIMEOUT_MS) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
  });
  try {
    const snap = await Promise.race([getDoc(doc(db, "Restaurant", restaurantId)), timeout]);
    if (!snap.exists()) throw new Error("not-found");
    const data = snap.data() || {};
    return { status: data.status || "Active", inactiveTimestamp: data.inactiveTimestamp || null };
  } finally {
    clearTimeout(timer);
  }
};

export function useRestaurantStatus(db, restaurantId) {
  const [state, setState] = useState({ status: null, inactiveTimestamp: null, error: false });
  const pending = useRef(null);
  const alive = useRef(true);
  // The Firestore handle is read through a ref, so a caller that passes a new
  // object each render cannot make the status reload in a loop.
  const dbRef = useRef(db);
  dbRef.current = db;

  const load = useCallback(() => {
    setState((s) => ({ ...s, error: false }));
    const read = readRestaurantStatus(dbRef.current, restaurantId).then(
      (result) => {
        if (alive.current) setState({ ...result, error: false });
        return result;
      },
      () => {
        if (alive.current) setState({ status: null, inactiveTimestamp: null, error: true });
        return null;
      },
    );
    pending.current = read;
    return read;
  }, [restaurantId]);

  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);

  /** The status now, waiting for the read if it is not back yet. Resolves to
   * null if the read failed. */
  const ensure = useCallback(() => {
    if (state.status) return Promise.resolve({ status: state.status, inactiveTimestamp: state.inactiveTimestamp });
    return pending.current || load();
  }, [state.status, state.inactiveTimestamp, load]);

  return { ...state, retry: load, ensure };
}
