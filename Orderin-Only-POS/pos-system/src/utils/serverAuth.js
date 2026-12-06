// GENERATED from shared/auth/serverAuth.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Staff sign-in through the auth-functions callables, so passwords and
 * passcodes are checked on the server and never read by the browser.
 *
 * Off until the build sets VITE_STAFF_AUTH=server (after auth-functions is
 * deployed); until then the apps keep their old check. Optional:
 * VITE_AUTH_FUNCTIONS_BASE_URL (e.g. https://asia-south1-<project>.cloudfunctions.net)
 * if the functions are not at the default region URL.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from "firebase/functions";
import { getAuth, signInWithCustomToken } from "firebase/auth";

const REGION = "asia-south1";

export const staffServerAuthEnabled = () =>
  String(import.meta.env?.VITE_STAFF_AUTH || "").trim().toLowerCase() === "server";

export async function callAuthFunction(app, name, data) {
  const fns = getFunctions(app, REGION);
  const base = String(import.meta.env?.VITE_AUTH_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  const fn = base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
  const result = await fn(data);
  return result?.data;
}

const codeOf = (err) => String(err?.code || "").replace(/^functions\//, "");

// Answers that mean "no" rather than "something broke".
const REFUSALS = ["unauthenticated", "failed-precondition", "not-found", "invalid-argument", "resource-exhausted", "permission-denied"];

/**
 * Checks a staff login on the server and, if right, signs this browser in to
 * Firebase Auth as that staff member (Firestore rules use that identity).
 * Resolves { ok: true, role, docId, username, passwordManuallySet } or
 * { ok: false, code, message }. Network/server faults throw.
 */
export async function serverStaffSignIn({ app, auth, rid, username, password, roles }) {
  try {
    const { token, ...info } = await callAuthFunction(app, "staffSignIn", { rid, username, password, roles });
    await signInWithCustomToken(auth, token);
    return { ok: true, ...info };
  } catch (err) {
    if (REFUSALS.includes(codeOf(err))) return { ok: false, code: codeOf(err), message: err.message };
    throw err;
  }
}

/**
 * A random ID for this browser, so wrong section passcodes lock only this
 * device (and IP), not the section for the whole restaurant (TODO D4).
 */
export function deviceId() {
  const KEY = "orderin_device_id";
  try {
    let id = localStorage.getItem(KEY);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id || "")) {
      id = (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}

/**
 * True if the passcode opens this section (Finance, Menu, ...). The server
 * checks it (only for this restaurant's signed-in staff) and returns a new
 * sign-in token whose `sections` claim opens the section for 30 minutes;
 * this browser switches to it (TODO D4).
 */
export async function serverUnlockSection({ app, auth, rid, section, passcode }) {
  try {
    const res = await callAuthFunction(app, "unlockSection", { rid, section, passcode, deviceId: deviceId() });
    if (res?.ok === true && res.token) await signInWithCustomToken(auth || getAuth(app), res.token);
    return res?.ok === true;
  } catch (err) {
    if (REFUSALS.includes(codeOf(err))) return false;
    throw err;
  }
}
