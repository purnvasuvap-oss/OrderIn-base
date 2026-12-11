import { onIdTokenChanged } from "firebase/auth";
import { firebaseEnabled, getPosAuth, RESTAURANT_ID } from "./firebase";
import { setCloudAuthState, staffClaimsOk } from "./syncGate";
import { staffServerAuthEnabled } from "../utils/serverAuth";

/** Server sign-in mode: Firestore checks a staff Firebase identity. */
export const serverAuthMode = () => firebaseEnabled && staffServerAuthEnabled();

/**
 * Keeps syncGate's staff-auth state in step with Firebase Auth (sign-in,
 * sign-out, and the new token a section unlock brings). Returns the unsubscribe.
 */
export function watchStaffAuth() {
  return onIdTokenChanged(getPosAuth(), async (u) => {
    if (!u) {
      setCloudAuthState({ ready: true, ok: false });
      return;
    }
    try {
      const t = await u.getIdTokenResult();
      setCloudAuthState({ ready: true, ok: staffClaimsOk(t.claims, RESTAURANT_ID) });
    } catch {
      setCloudAuthState({ ready: true, ok: false });
    }
  });
}
