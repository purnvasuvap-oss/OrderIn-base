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
import { useT } from "../../i18n/i18n";

export async function requestDataDeletion(auth, reason = "") {
  const fns = getFunctions(auth.app, "asia-south1");
  const base = String(import.meta.env?.VITE_AUTH_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  const fn = base ? httpsCallableFromURL(fns, `${base}/requestDataDeletion`) : httpsCallable(fns, "requestDataDeletion");
  return (await fn({ rid: APP_RESTAURANT_ID, reason })).data;
}

export default function DeleteMyDataSection({ auth }) {
  const { t } = useT();
  const [user, setUser] = useState(auth?.currentUser || null);
  const [state, setState] = useState({ kind: "", text: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => (auth ? onAuthStateChanged(auth, setUser) : undefined), [auth]);

  const ask = async () => {
    const ok = window.confirm(t("del.confirm"));
    if (!ok) return;
    setBusy(true);
    setState({ kind: "", text: "" });
    try {
      await requestDataDeletion(auth);
      setState({ kind: "ok", text: t("del.received") });
    } catch {
      setState({ kind: "error", text: t("del.failed") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="profile-delete-data" aria-labelledby="profile-delete-data-title"
      style={{ margin: "16px 0", padding: 16, borderRadius: 12, border: "1px solid rgba(220,38,38,0.35)" }}>
      <h3 id="profile-delete-data-title" style={{ margin: "0 0 6px" }}>{t("del.title")}</h3>
      {user?.phoneNumber ? (
        <>
          <p style={{ margin: "0 0 10px", opacity: 0.8 }}>
            {t("del.ask")} <a href="/privacy">{t("del.privacy")}</a>.
          </p>
          <button type="button" onClick={ask} disabled={busy || state.kind === "ok"} style={{ color: "#dc2626" }}>
            {busy ? t("del.sending") : t("del.button")}
          </button>
        </>
      ) : (
        <p style={{ margin: 0, opacity: 0.8 }}>
          {t("del.noLogin")} <a href="/privacy">{t("del.privacy")}</a>.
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
