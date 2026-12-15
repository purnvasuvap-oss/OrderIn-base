// GENERATED from shared/customer/dinerAuth.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Diner sign-in: phone OTP the first time, then a password.
 *
 * Off until the build sets VITE_DINER_AUTH=otp (needs Phone and
 * Email/Password sign-in turned on in the Firebase console; SMS is billed).
 * Until then the login page keeps working as before (name + phone, no check).
 *
 * How it works: the first login on a phone number sends an OTP (Firebase
 * Phone Auth). After that the diner picks a password, stored by Firebase
 * Auth on the same account (as an email/password login under a made-up
 * address derived from the phone number; nobody is emailed). Later logins
 * use the password; "Forgot password?" falls back to OTP.
 *
 * The password is set by the server (auth-functions dinerSetPassword), and
 * only right after an OTP check of the same number (TODO D1). So nobody can
 * set a password on a diner's account from an old signed-in phone, and a
 * password added from the browser some other way cannot be used to log in.
 * Firestore rules then let a diner reach only Restaurant/{id}/customers/{their phone}.
 */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { RecaptchaVerifier, signInWithEmailAndPassword, signInWithPhoneNumber } from "firebase/auth";
import { getFunctions, httpsCallable, httpsCallableFromURL } from "firebase/functions";
import { t, useT } from "../i18n/i18n";

export const dinerOtpEnabled = () =>
  String(import.meta.env?.VITE_DINER_AUTH || "").trim().toLowerCase() === "otp";

/** "+91 98765-43210" -> "+919876543210" (E.164, also the customer doc ID). */
export const normalizePhone = (value) => {
  const s = String(value || "").trim();
  const digits = s.replace(/\D/g, "");
  return s.startsWith("+") ? `+${digits}` : digits;
};

/** The sign-in name Firebase stores the diner's password under. Never emailed. */
export const passwordLoginEmail = (phone) => `p${normalizePhone(phone).replace(/\D/g, "")}@diners.orderin.invalid`;

export const hasPassword = (user) =>
  Boolean(user?.providerData?.some((p) => p?.providerId === "password"));

export const MIN_PASSWORD = 6; // Firebase Auth's own minimum

// D2: open on the OTP step for a first-time diner. Firebase does not say
// whether a number has a password, so this device remembers numbers that
// have used one here (just a flag, never the password).
const PASSWORD_HINT_KEY = "orderin_diner_password_numbers";
const readHints = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PASSWORD_HINT_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};
export const knownPasswordUser = (phone) => readHints().includes(normalizePhone(phone));
export const rememberPasswordUser = (phone) => {
  const e164 = normalizePhone(phone);
  if (!e164) return;
  try {
    localStorage.setItem(PASSWORD_HINT_KEY, JSON.stringify([e164, ...readHints().filter((p) => p !== e164)].slice(0, 5)));
  } catch {
    /* private mode: just ask again next time */
  }
};
// Revisits: the login page fills in the last diner's name and number, so a
// returning diner only types the password. Kept after logout on purpose; the
// diner can change the fields.
const LAST_DINER_KEY = "orderin_last_diner";
export const rememberLastDiner = ({ name, countryCode, phone }) => {
  try {
    localStorage.setItem(LAST_DINER_KEY, JSON.stringify({ name: String(name || ""), countryCode: String(countryCode || ""), phone: String(phone || "") }));
  } catch {
    /* private mode */
  }
};
export const lastDiner = () => {
  try {
    const d = JSON.parse(localStorage.getItem(LAST_DINER_KEY) || "null");
    return d && typeof d.phone === "string" && d.phone ? d : null;
  } catch {
    return null;
  }
};

/** First step of the login dialog: the password box only if this device has seen one for this number. */
export const firstLoginStep = (phone) => (knownPasswordUser(phone) ? "password" : "otp-send");

// Messages are translated (TODO F5): see src/i18n/locales.
const AUTH_MESSAGES = {
  "auth/invalid-credential": "authErr.invalidCredential",
  "auth/wrong-password": "authErr.wrongPassword",
  "auth/user-not-found": "authErr.noPassword",
  "auth/invalid-verification-code": "authErr.badCode",
  "auth/code-expired": "authErr.codeExpired",
  "auth/too-many-requests": "authErr.tooMany",
  "auth/invalid-phone-number": "authErr.badPhone",
  "auth/weak-password": "authErr.short",
  "auth/requires-recent-login": "authErr.recentLogin",
  "orderin/password-mismatch": "authErr.mismatch",
  "orderin/phone-mismatch": "authErr.phoneMismatch",
  "auth/credential-already-in-use": "authErr.linked",
  // From auth-functions dinerSetPassword (TODO D1).
  "functions/failed-precondition": "authErr.otpFirst",
  "functions/unauthenticated": "authErr.loginOtp",
  "functions/invalid-argument": "authErr.short",
  "functions/resource-exhausted": "authErr.tooMany",
};

// Refusals from the server's sign-in checks (auth-functions beforeSignIn,
// TODO C5) arrive as auth/internal-error with the reason in the message.
const BLOCKED_MESSAGES = {
  RESOURCE_EXHAUSTED: "authErr.tooManySignIns",
  PERMISSION_DENIED: "authErr.blocked",
};
const blockedMessage = (err) => {
  const text = String(err?.message || "");
  // The per-number sign-in limit. Older servers answered 429, which the
  // browser sees only as 503 "Error code: 47"; newer ones say it in words.
  if (/Too many sign-ins|Error code:\s*47\b/i.test(text)) return t("authErr.tooManySignIns");
  if (!text.includes("BLOCKING_FUNCTION_ERROR_RESPONSE")) return null;
  const status = Object.keys(BLOCKED_MESSAGES).find((k) => text.includes(k));
  return status ? t(BLOCKED_MESSAGES[status]) : null;
};

export const authMessage = (err) =>
  (AUTH_MESSAGES[err?.code] && t(AUTH_MESSAGES[err.code], { min: MIN_PASSWORD })) || blockedMessage(err) || t("authErr.generic");

/**
 * Sets or changes the signed-in diner's password, through the server
 * (auth-functions dinerSetPassword). The server accepts it only within 10
 * minutes of an OTP sign-in on this number (TODO D1).
 */
export async function saveDinerPassword(auth, password) {
  if (String(password || "").length < MIN_PASSWORD) {
    throw Object.assign(new Error("weak"), { code: "auth/weak-password" });
  }
  const phone = auth.currentUser?.phoneNumber || "";
  const fns = getFunctions(auth.app, "asia-south1");
  const base = String(import.meta.env?.VITE_AUTH_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  const fn = base ? httpsCallableFromURL(fns, `${base}/dinerSetPassword`) : httpsCallable(fns, "dinerSetPassword");
  await fn({ password });
  // Firebase ends the account's existing sessions when its password changes,
  // so refreshing the old one fails (auth/user-token-expired) even though the
  // password was saved. Sign straight back in with the new password: the
  // diner stays logged in, with the server's password claims.
  if (phone) await signInWithEmailAndPassword(auth, passwordLoginEmail(phone), password);
}

const box = {
  position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,0.55)",
  display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
};
const card = {
  width: "100%", maxWidth: 360, background: "#fff", color: "#1f2937", borderRadius: 14,
  padding: 20, boxShadow: "0 12px 40px rgba(0,0,0,0.3)", fontFamily: "inherit",
  // Fits short phone screens (and an open keyboard): scrolls inside itself.
  maxHeight: "calc(100dvh - 24px)", overflowY: "auto", boxSizing: "border-box",
};
const input = {
  width: "100%", boxSizing: "border-box", padding: "10px 12px", margin: "6px 0 12px",
  border: "1px solid #d1d5db", borderRadius: 8, fontSize: 16, minHeight: 44,
};
const primary = {
  width: "100%", padding: "11px 12px", border: "none", borderRadius: 8, minHeight: 44,
  background: "#111827", color: "#fff", fontWeight: 700, fontSize: 15, cursor: "pointer",
};
// Text buttons keep a 44px tall tap area on phones. Shadows and fills are
// reset: some themes style every button and heading (Stadium's cream display
// heading was unreadable on this white card).
const link = { background: "none", border: "none", boxShadow: "none", borderRadius: 0, color: "#2563eb", padding: "0 2px", cursor: "pointer", fontSize: 14, fontFamily: "inherit", fontWeight: 500, textTransform: "none", letterSpacing: "normal", minHeight: 44, display: "inline-flex", alignItems: "center", textAlign: "left" };
const title = { margin: "0 0 4px", fontSize: 20, color: "#111827", WebkitTextFillColor: "#111827", background: "none", textShadow: "none", textTransform: "none", letterSpacing: "normal", fontFamily: "inherit", fontWeight: 700 };

/**
 * The dialog.
 *   Register (first visit): otp-send -> otp-code -> set-password (+ confirm) -> done.
 *   Returning diner: password -> done.
 *   Forgot password: password -> forgot-phone (type the number again) ->
 *     otp-send -> otp-code -> set-password (+ confirm, replaces the old one) -> done.
 * A first-time diner starts at otp-send (firstLoginStep, TODO D2).
 * Exported for tests; use requireDinerSession() from pages.
 */
export function DinerAuthDialog({ auth, phone, onDone, onCancel, startWith = "password", reset = false }) {
  useT(); // re-render when the language changes
  const [step, setStep] = useState(startWith);
  // D3: "Forgot password?" runs the OTP login, then asks for a new password.
  // reset: set a new password after the OTP even if one exists (profile "Change password").
  const [resetting, setResetting] = useState(reset);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [typedPhone, setTypedPhone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmation = useRef(null);
  const verifier = useRef(null);
  const recaptchaBox = useRef(null);

  useEffect(() => () => {
    try {
      verifier.current?.clear();
    } catch {
      /* already gone */
    }
  }, []);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(authMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const loginWithPassword = (e) => {
    e.preventDefault();
    run(async () => {
      const cred = await signInWithEmailAndPassword(auth, passwordLoginEmail(phone), password);
      if (cred.user.phoneNumber !== phone) {
        throw Object.assign(new Error("mismatch"), { code: "auth/invalid-credential" });
      }
      rememberPasswordUser(phone);
      onDone(cred.user);
    });
  };

  const sendOtp = () => run(async () => {
    if (!verifier.current) {
      verifier.current = new RecaptchaVerifier(auth, recaptchaBox.current, { size: "invisible" });
    }
    confirmation.current = await signInWithPhoneNumber(auth, phone, verifier.current);
    setStep("otp-code");
  });

  const confirmOtp = (e) => {
    e.preventDefault();
    run(async () => {
      const cred = await confirmation.current.confirm(code.trim());
      // Remember the user for the next step.
      confirmation.current = { user: cred.user };
      // Already registered and only logging in with an OTP: done. Otherwise
      // (registering, or "Forgot password?") a password is required.
      if (!resetting && hasPassword(cred.user)) {
        rememberPasswordUser(phone);
        onDone(cred.user);
        return;
      }
      setStep("set-password");
    });
  };

  const savePassword = (e) => {
    e.preventDefault();
    run(async () => {
      const user = confirmation.current?.user || auth.currentUser;
      if (newPassword !== confirmPassword) {
        throw Object.assign(new Error("mismatch"), { code: "orderin/password-mismatch" });
      }
      await saveDinerPassword(auth, newPassword);
      rememberPasswordUser(phone);
      onDone(auth.currentUser || user);
    });
  };

  const checkForgotPhone = (e) => {
    e.preventDefault();
    run(async () => {
      // With or without the country code: "9876543210" or "+91 98765 43210".
      const typed = typedPhone.replace(/\D/g, "");
      const full = phone.replace(/\D/g, "");
      if (!(typed === full || (full.endsWith(typed) && typed.length >= Math.min(10, full.length - 1)))) {
        throw Object.assign(new Error("mismatch"), { code: "orderin/phone-mismatch" });
      }
      setStep("otp-send");
    });
  };

  return (
    <div style={box} role="dialog" aria-modal="true" aria-labelledby="diner-auth-title">
      <div style={card}>
        <h2 id="diner-auth-title" style={title}>
          {step === "set-password" ? (resetting ? t("auth.titleReset") : t("auth.titleCreate"))
            : step === "forgot-phone" ? t("auth.titleForgot") : t("auth.titleVerify")}
        </h2>
        <p style={{ margin: "0 0 14px", color: "#6b7280", fontSize: 14 }}>{phone}</p>

        {step === "password" && (
          <form onSubmit={loginWithPassword}>
            <label htmlFor="diner-password" style={{ fontSize: 14 }}>{t("auth.password")}</label>
            <input id="diner-password" type="password" autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} style={input} autoFocus />
            <button type="submit" style={primary} disabled={busy || !password}>{busy ? t("auth.checking") : t("auth.login")}</button>
            <p style={{ margin: "14px 0 0", fontSize: 14 }}>
              <button type="button" style={link} onClick={() => { setError(""); setResetting(true); setTypedPhone(""); setStep("forgot-phone"); }}>{t("auth.forgot")}</button>
            </p>
            <p style={{ margin: "8px 0 0", fontSize: 14 }}>
              {t("auth.firstTime")}{" "}
              <button type="button" style={link} onClick={() => { setError(""); setResetting(false); setStep("otp-send"); }}>{t("auth.register")}</button>
            </p>
          </form>
        )}

        {step === "forgot-phone" && (
          <form onSubmit={checkForgotPhone}>
            <label htmlFor="diner-forgot-phone" style={{ fontSize: 14 }}>{t("auth.enterPhone")}</label>
            <input id="diner-forgot-phone" type="tel" inputMode="tel" autoComplete="tel" value={typedPhone}
              onChange={(e) => setTypedPhone(e.target.value)} style={input} autoFocus />
            <button type="submit" style={primary} disabled={busy || typedPhone.replace(/\D/g, "").length < 6}>{t("auth.continue")}</button>
            <p style={{ margin: "14px 0 0", fontSize: 14 }}>
              <button type="button" style={link} onClick={() => { setError(""); setResetting(false); setStep("password"); }}>{t("auth.backToPassword")}</button>
            </p>
          </form>
        )}

        {step === "otp-send" && (
          <div>
            <p style={{ fontSize: 14, marginTop: 0 }}>
              {resetting
                ? t("auth.otpReset")
                : t("auth.otpNew")}
            </p>
            <button type="button" style={primary} disabled={busy} onClick={sendOtp}>{busy ? t("auth.sending") : t("auth.sendOtp")}</button>
            <RecaptchaNotice />
            <p style={{ margin: "14px 0 0", fontSize: 14 }}>
              <button type="button" style={link} onClick={() => { setError(""); setResetting(false); setStep("password"); }}>{t("auth.haveAccount")}</button>
            </p>
          </div>
        )}

        {step === "otp-code" && (
          <form onSubmit={confirmOtp}>
            <label htmlFor="diner-otp" style={{ fontSize: 14 }}>{t("auth.code")}</label>
            <input id="diner-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} style={input} autoFocus />
            <button type="submit" style={primary} disabled={busy || code.length !== 6}>{busy ? t("auth.checking") : t("auth.verify")}</button>
            <p style={{ margin: "14px 0 0", fontSize: 14 }}>
              <button type="button" style={link} disabled={busy} onClick={sendOtp}>{t("auth.resend")}</button>
            </p>
          </form>
        )}

        {step === "set-password" && (
          <form onSubmit={savePassword}>
            <p style={{ fontSize: 14, marginTop: 0 }}>
              {resetting
                ? t("auth.confirmedReset")
                : t("auth.confirmedNew")}
            </p>
            <label htmlFor="diner-new-password" style={{ fontSize: 14 }}>{t("auth.newPassword")}</label>
            <input id="diner-new-password" type="password" autoComplete="new-password" value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} style={input} autoFocus />
            <label htmlFor="diner-confirm-password" style={{ fontSize: 14 }}>{t("auth.confirmPassword")}</label>
            <input id="diner-confirm-password" type="password" autoComplete="new-password" value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)} style={input} />
            <button type="submit" style={primary} disabled={busy || newPassword.length < MIN_PASSWORD || !confirmPassword}>
              {busy ? t("auth.saving") : t("auth.savePassword")}
            </button>
          </form>
        )}

        {error && <p role="alert" style={{ color: "#b91c1c", fontSize: 14, margin: "12px 0 0" }}>{error}</p>}
        <div ref={recaptchaBox} />
        {step !== "set-password" && (
          <button type="button" onClick={onCancel} style={{ ...link, color: "#6b7280", marginTop: 14 }}>{t("auth.cancel")}</button>
        )}
      </div>
    </div>
  );
}

// The reCAPTCHA badge is hidden in each app's index.css (it covered the
// bottom bar), so Google's notice must be shown where reCAPTCHA is used.
// Google gives this wording in English.
function RecaptchaNotice() {
  const a = { color: "inherit" };
  return (
    <p style={{ margin: "10px 0 0", fontSize: 12, lineHeight: 1.6, color: "#6b7280" }}>
      This site is protected by reCAPTCHA and the Google{" "}
      <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={a}>Privacy Policy</a> and{" "}
      <a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer" style={a}>Terms of Service</a> apply.
    </p>
  );
}

/**
 * Makes sure this browser is signed in as the diner with this phone number,
 * showing the dialog if needed. Resolves to the Firebase user, or null if
 * the diner cancelled.
 */
export function requireDinerSession({ auth, phone }) {
  const e164 = normalizePhone(phone);
  if (auth.currentUser?.phoneNumber && auth.currentUser.phoneNumber === e164) {
    return Promise.resolve(auth.currentUser);
  }
  return openDinerDialog({ auth, phone: e164, startWith: firstLoginStep(e164) });
}

/**
 * Shows the dialog. startWith "otp-send" runs the OTP check first; with
 * reset it then always asks for a new password (profile "Set/Change
 * password"). Resolves to the Firebase user, or null if cancelled.
 */
export function openDinerDialog({ auth, phone, startWith = "password", reset = false }) {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = (user) => {
      root.unmount();
      host.remove();
      resolve(user || null);
    };
    root.render(<DinerAuthDialog auth={auth} phone={normalizePhone(phone)} onDone={close} onCancel={() => close(null)} startWith={startWith} reset={reset} />);
  });
}
