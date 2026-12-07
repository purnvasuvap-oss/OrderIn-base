// GENERATED from shared/customer/DeleteMyDataSection.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Profile → "Delete my data" (TODO F3). The diner asks; the platform admin
 * carries it out (auth-functions requestDataDeletion / adminProcessDeletion).
 * Needs the diner's phone sign-in (VITE_DINER_AUTH=otp); otherwise it points
 * to the Privacy policy's contact details.
 */
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { getFunctions, httpsCallable, httpsCallableFromURL } from "firebase/functions";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";

export async function requestDataDeletion(auth, reason = "") {
  const fns = getFunctions(auth.app, "asia-south1");
  const base = String(import.meta.env?.VITE_AUTH_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  const fn = base ? httpsCallableFromURL(fns, `${base}/requestDataDeletion`) : httpsCallable(fns, "requestDataDeletion");
  return (await fn({ rid: APP_RESTAURANT_ID, reason })).data;
}

export default function DeleteMyDataSection({ auth }) {
  const [user, setUser] = useState(auth?.currentUser || null);
  const [state, setState] = useState({ kind: "", text: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => (auth ? onAuthStateChanged(auth, setUser) : undefined), [auth]);

  const ask = async () => {
    const ok = window.confirm(
      "Delete your data? Your profile, saved orders, reviews and login will be deleted, at every restaurant on this platform. " +
      "Bills stay for tax records, without your name or number. This cannot be undone.",
    );
    if (!ok) return;
    setBusy(true);
    setState({ kind: "", text: "" });
    try {
      await requestDataDeletion(auth);
      setState({ kind: "ok", text: "Request received. Your data will be deleted within 30 days; you can keep using the app until then." });
    } catch {
      setState({ kind: "error", text: "Couldn't send the request. Please try again, or write to the contact on the Privacy policy page." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="profile-delete-data" aria-labelledby="profile-delete-data-title"
      style={{ margin: "16px 0", padding: 16, borderRadius: 12, border: "1px solid rgba(220,38,38,0.35)" }}>
      <h3 id="profile-delete-data-title" style={{ margin: "0 0 6px" }}>Delete my data</h3>
      {user?.phoneNumber ? (
        <>
          <p style={{ margin: "0 0 10px", opacity: 0.8 }}>
            Ask us to delete your profile, order history, reviews and login. See the <a href="/privacy">Privacy policy</a>.
          </p>
          <button type="button" onClick={ask} disabled={busy || state.kind === "ok"} style={{ color: "#dc2626" }}>
            {busy ? "Sending…" : "Delete my data"}
          </button>
        </>
      ) : (
        <p style={{ margin: 0, opacity: 0.8 }}>
          To have your data deleted, use the contact details in our <a href="/privacy">Privacy policy</a>.
        </p>
      )}
      {state.text && (
        <p role={state.kind === "error" ? "alert" : "status"} style={{ margin: "10px 0 0", color: state.kind === "error" ? "#dc2626" : "#16a34a" }}>
          {state.text}
        </p>
      )}
    </section>
  );
}
