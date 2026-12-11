/**
 * The POS writes nothing to Firestore until a staff member has logged in on
 * this device (TODO D5). Before that, sales and edits only go into the
 * local queue (IndexedDB, see sync.js) and are sent after login.
 *
 * App.jsx opens the gate when someone logs in (or a saved session is
 * restored) and closes it on logout.
 */
let allowed = false;
const listeners = new Set();

export const cloudWritesAllowed = () => allowed;

export function setCloudWritesAllowed(on) {
  const next = Boolean(on);
  if (next === allowed) return;
  allowed = next;
  listeners.forEach((fn) => fn(allowed));
}

export function onCloudWritesChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Local-only stores: never sent to or read from Firestore. `users` holds the
 * device's own login accounts (the demo logins and cached cloud logins,
 * with password hashes), which must never reach the production database.
 */
export const LOCAL_ONLY_STORES = ["users"];

/*
 * Firebase Auth staff identity (server sign-in mode, VITE_STAFF_AUTH=server).
 * A saved local POS session can outlive the Firebase sign-in, for example a
 * session restored on a browser whose Firebase session was cleared. Firestore
 * then refuses this till's writes, so the cloud opens only when both exist.
 */
let staffAuth = { ready: false, ok: false };
const authListeners = new Set();

export const cloudAuthState = () => staffAuth;

export function setCloudAuthState(next) {
  const n = { ready: Boolean(next?.ready), ok: Boolean(next?.ok) };
  if (n.ready === staffAuth.ready && n.ok === staffAuth.ok) return;
  staffAuth = n;
  authListeners.forEach((fn) => fn(staffAuth));
}

export function onCloudAuthChange(fn) {
  authListeners.add(fn);
  return () => authListeners.delete(fn);
}

/** The ID token belongs to this restaurant's staff (or an admin). */
export const staffClaimsOk = (claims, rid) =>
  Boolean(claims) && (claims.admin === true || (claims.staff === true && claims.rid === rid));

/** Cloud reads and writes run only with a local user and, in server mode, a staff Firebase user. */
export const cloudGateOpen = ({ localUser, serverAuth, staffOk }) =>
  Boolean(localUser) && (!serverAuth || Boolean(staffOk));

/** A local session is open but Firebase Auth has no staff user: ask to sign in again. */
export const needsCloudSignIn = ({ localUser, serverAuth, authReady, staffOk }) =>
  Boolean(localUser) && Boolean(serverAuth) && Boolean(authReady) && !staffOk;

/** Firestore refused because of who is signed in (not because of the data). */
export const isAuthError = (errOrText) => {
  const s = typeof errOrText === "string" ? errOrText : `${errOrText?.code || ""} ${errOrText?.message || ""}`;
  return /permission-denied|unauthenticated|insufficient permissions/i.test(s);
};
