// GENERATED from shared/customer/DinerPasswordSection.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Profile → "Password": set or change the diner's login password.
 * Shown only with VITE_DINER_AUTH=otp and a signed-in diner (see dinerAuth.jsx).
 *
 * Setting or changing it always starts with an OTP to the diner's number:
 * the server accepts a new password only right after one (TODO D1), so
 * someone else holding this phone cannot change it.
 */
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { dinerOtpEnabled, hasPassword, openDinerDialog } from "../../utils/dinerAuth";

export default function DinerPasswordSection({ auth }) {
  const [user, setUser] = useState(auth?.currentUser || null);
  const [status, setStatus] = useState({ kind: "", text: "" });

  useEffect(() => (auth ? onAuthStateChanged(auth, setUser) : undefined), [auth]);

  if (!dinerOtpEnabled() || !user?.phoneNumber) return null;
  const isSet = hasPassword(user);

  const start = async () => {
    setStatus({ kind: "", text: "" });
    const done = await openDinerDialog({ auth, phone: user.phoneNumber, startWith: "otp-send", reset: true });
    if (!done) return;
    const now = auth.currentUser || done;
    setUser(now);
    if (hasPassword(now)) {
      setStatus({ kind: "ok", text: isSet ? "Password changed." : "Password set. Use it next time you log in." });
    }
  };

  return (
    <section className="profile-password-section" aria-labelledby="profile-password-title" style={{ margin: "16px 0", padding: 16, borderRadius: 12, border: "1px solid rgba(127,127,127,0.25)" }}>
      <h3 id="profile-password-title" style={{ margin: "0 0 6px" }}>Password</h3>
      <p style={{ margin: "0 0 10px", opacity: 0.8 }}>
        {isSet
          ? "You log in with your password. To change it, we'll first send an OTP to your number."
          : "No password yet. Set one to skip the OTP next time. We'll first send an OTP to your number."}
      </p>
      <button type="button" onClick={start}>{isSet ? "Change password" : "Set a password"}</button>
      {status.text && (
        <p role={status.kind === "error" ? "alert" : "status"} style={{ margin: "10px 0 0", color: status.kind === "error" ? "#dc2626" : "#16a34a" }}>
          {status.text}
        </p>
      )}
    </section>
  );
}
