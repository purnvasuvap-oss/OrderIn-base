// GENERATED from shared/customer/DinerPasswordSection.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Profile → "Password": set or change the diner's login password.
 * Shown only with VITE_DINER_AUTH=otp and a signed-in diner (see dinerAuth.jsx).
 */
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { dinerOtpEnabled, hasPassword, saveDinerPassword, authMessage, MIN_PASSWORD } from "../../utils/dinerAuth";

export default function DinerPasswordSection({ auth }) {
  const [user, setUser] = useState(auth?.currentUser || null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState({ kind: "", text: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => (auth ? onAuthStateChanged(auth, setUser) : undefined), [auth]);

  if (!dinerOtpEnabled() || !user) return null;
  const isSet = hasPassword(user);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) {
      setStatus({ kind: "error", text: "The two passwords do not match." });
      return;
    }
    setBusy(true);
    setStatus({ kind: "", text: "" });
    try {
      await saveDinerPassword(user, password);
      await user.reload?.();
      setUser(auth.currentUser);
      setPassword("");
      setConfirm("");
      setOpen(false);
      setStatus({ kind: "ok", text: isSet ? "Password changed." : "Password set. Use it next time you log in." });
    } catch (err) {
      setStatus({ kind: "error", text: authMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="profile-password-section" aria-labelledby="profile-password-title" style={{ margin: "16px 0", padding: 16, borderRadius: 12, border: "1px solid rgba(127,127,127,0.25)" }}>
      <h3 id="profile-password-title" style={{ margin: "0 0 6px" }}>Password</h3>
      <p style={{ margin: "0 0 10px", opacity: 0.8 }}>
        {isSet ? "You log in with your password. Forgot it? Log in with an OTP." : "No password yet. Set one to skip the OTP next time."}
      </p>
      {!open && (
        <button type="button" onClick={() => { setOpen(true); setStatus({ kind: "", text: "" }); }}>
          {isSet ? "Change password" : "Set a password"}
        </button>
      )}
      {open && (
        <form onSubmit={submit}>
          <label htmlFor="profile-new-password">New password</label>
          <input id="profile-new-password" type="password" autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} style={{ display: "block", width: "100%", margin: "4px 0 10px" }} />
          <label htmlFor="profile-confirm-password">Type it again</label>
          <input id="profile-confirm-password" type="password" autoComplete="new-password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} style={{ display: "block", width: "100%", margin: "4px 0 10px" }} />
          <button type="submit" disabled={busy || password.length < MIN_PASSWORD}>{busy ? "Saving…" : "Save"}</button>{" "}
          <button type="button" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
      {status.text && (
        <p role={status.kind === "error" ? "alert" : "status"} style={{ margin: "10px 0 0", color: status.kind === "error" ? "#dc2626" : "#16a34a" }}>
          {status.text}
        </p>
      )}
    </section>
  );
}
