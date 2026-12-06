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
