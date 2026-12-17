'use strict';

/**
 * Staff and admin credential checks, done on the server so no password or
 * passcode is ever sent to a browser.
 *
 * Where things live (all under Restaurant/{rid}):
 *   secureCredentials/{kind}__{name}__{docId}   hashed, server-only (rules deny)
 *     kind 'login':   { name: mainLogin|managerLogin|cashierLogin|kitchenLogin,
 *                       docId, username, loginNames[], hash, passwordManuallySet }
 *     kind 'section': { name: FinanceAccess|menuAccess|..., docId, hash }
 *   accessControl/roles/{name}/{docId}          the old plaintext layout.
 *
 * The first time a restaurant's role or section is touched, its old plaintext
 * docs are hashed into secureCredentials and the plaintext field is deleted
 * (the doc stays, marked migratedToSecure). scripts/migrate-credentials.js
 * does the same for every restaurant in one go.
 *
 * Exception: Green's PayrollAccess stays where it is, because the payroll
 * function (payrollSignIn, not ours to change) reads it there. It is checked
 * here read-only; Firestore rules keep it out of browsers.
 */

const crypto = require('crypto');
const { hashSecret, verifySecret, plainEquals } = require('./passwords');

const LOGIN_ROLES = ['mainLogin', 'managerLogin', 'cashierLogin', 'kitchenLogin'];
const UNMIGRATED_SECTIONS = ['PayrollAccess'];
const MANAGER_ROLES = ['mainLogin', 'managerLogin'];

// Lockout (TODO C2). Each counter is keyed on IP plus username (or section),
// so someone guessing from one address cannot lock a real staff member out
// from another. 5 wrong tries in 15 minutes locks that pair; each new lock
// within a day of the last one lasts longer: 15 minutes, 1 hour, 24 hours.
// A wider per-IP counter (30 tries) stops one address guessing many names.
const MAX_FAILURES = 5;
const MAX_IP_FAILURES = 30;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_STEPS_MS = [15 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];
const LOCK_MEMORY_MS = 24 * 60 * 60 * 1000;
// A right section passcode opens that section for 30 minutes (TODO D4).
const SECTION_UNLOCK_SECONDS = 30 * 60;
const DEVICE_RE = /^[A-Za-z0-9_-]{8,64}$/;

class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // an HttpsError code
  }
}

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const NAME_RE = /^[A-Za-z][A-Za-z0-9]{1,39}$/;

const str = (v) => (typeof v === 'string' ? v : '');
const lower = (v) => str(v).trim().toLowerCase();

function requireRid(rid) {
  if (!RID_RE.test(str(rid))) throw new AuthError('invalid-argument', 'Unknown restaurant.');
  return rid;
}

function requireSecret(secret, label = 'Password') {
  const s = str(secret);
  if (s.length < 4 || s.length > 128) throw new AuthError('invalid-argument', `${label} must be 4 to 128 characters.`);
  return s;
}

function cleanDocId(id) {
  const s = str(id).trim();
  if (!s || s.length > 200 || s.includes('/') || s === '.' || s === '..' || /^__.*__$/.test(s)) {
    throw new AuthError('invalid-argument', 'Invalid ID.');
  }
  return s;
}

const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Names a login can be typed as: its username field and its doc ID. */
function loginNamesFor(docId, username) {
  return [...new Set([lower(username), lower(safeDecode(docId)), lower(docId)].filter(Boolean))];
}

const credId = (kind, name, docId) => `${kind}__${name}__${docId}`;

/** Firebase Auth uids are at most 128 characters. */
function staffUid(rid, role, docId) {
  const raw = `staff_${rid}_${role}_${docId}`.replace(/[^A-Za-z0-9_:-]/g, '_');
  if (raw.length <= 128) return raw;
  return `staff_${crypto.createHash('sha256').update(raw).digest('hex')}`;
}

const parseTimestamp = (ts) => {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  if (typeof ts._seconds === 'number') return new Date(ts._seconds * 1000);
  if (typeof ts === 'number' || typeof ts === 'string') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

/** "15 minutes", "1 hour", "24 hours" for the lockout message. */
function waitText(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

/** Same rule the staff apps used in the browser: Off = blocked; Inactive = 5 days' grace. */
function restaurantLoginAllowed(data, nowMs) {
  const status = String(data?.status || 'Active');
  if (status === 'Off') return false;
  if (status !== 'Inactive') return true;
  const changedAt = parseTimestamp(data.inactiveTimestamp || data.statusChangedAt || data.statusUpdatedAt || data.inactiveSince);
  if (!changedAt) return false;
  const elapsedDays = Math.floor((nowMs - changedAt.getTime()) / (24 * 60 * 60 * 1000));
  return elapsedDays < 5;
}

const SILENT_LOGGER = { warn() {} };

/**
 * The admin panel's passcode (TODO C7), held by the server instead of the
 * app bundle. ADMIN_USERNAME / ADMIN_PASSCODE in auth-functions/.env; the
 * defaults are the intentional demo login (admin / 123456789).
 */
const adminPasscodeConfig = (env = process.env) => ({
  username: String(env.ADMIN_USERNAME || 'admin').trim().toLowerCase(),
  passcode: String(env.ADMIN_PASSCODE || '123456789'),
});

function createAuthService({
  db, FieldValue, mintToken, now = () => Date.now(), logger = SILENT_LOGGER, adminPasscode = adminPasscodeConfig(),
  // Optional (src/passcodeSeal.js): keeps section passcodes readable for admins.
  passcodeSeal = null,
}) {
  const sealFor = (kind, secret) => (kind === 'section' && passcodeSeal ? { sealed: passcodeSeal.seal(secret) } : {});
  const restRef = (rid) => db.collection('Restaurant').doc(rid);
  const secureCol = (rid) => restRef(rid).collection('secureCredentials');
  const legacyCol = (rid, name) => restRef(rid).collection('accessControl').doc('roles').collection(name);

  // ---------------------------------------------------------------- limits --
  const attemptRef = (key) =>
    db.collection('authAttempts').doc(crypto.createHash('sha256').update(key).digest('hex'));

  /** keys: [{ key, limit }]. Throws while any of them is locked. */
  async function assertNotLocked(keys) {
    const snaps = await Promise.all(keys.map(({ key }) => attemptRef(key).get()));
    const until = Math.max(0, ...snaps.map((s) => Number(s.data()?.blockedUntil || 0)));
    if (until > now()) {
      throw new AuthError('resource-exhausted', `Too many attempts. Try again in ${waitText(until - now())}.`);
    }
  }

  /**
   * Counts a failure on each key and logs it (TODO C3: Cloud Logging alerts
   * on bursts of login_failed, see Docs/MONITORING.md). Never logs the
   * password or passcode that was tried. Returns the keys that just locked.
   */
  async function recordFailure(keys, info) {
    const locked = await Promise.all(keys.map(({ key, limit }) => db.runTransaction(async (tx) => {
      const ref = attemptRef(key);
      const snap = await tx.get(ref);
      const prev = snap.exists ? snap.data() : {};
      const t = now();
      // A lock that has ended starts a fresh count; its level is remembered for a day.
      const lockEnded = Number(prev.blockedUntil || 0) > 0 && Number(prev.blockedUntil) <= t;
      const lastLockEnd = Number(prev.lastLockEnd || 0);
      const inWindow = !lockEnded && t - Number(prev.windowStart || 0) < WINDOW_MS;
      const level = lastLockEnd && t - lastLockEnd < LOCK_MEMORY_MS ? Number(prev.lockCount || 0) : 0;
      const attempts = inWindow ? Number(prev.attempts || 0) + 1 : 1;
      const lockNow = attempts >= limit;
      const blockedUntil = lockNow ? t + LOCK_STEPS_MS[Math.min(level, LOCK_STEPS_MS.length - 1)] : 0;
      const lockEnd = lockNow ? blockedUntil : lastLockEnd;
      tx.set(ref, {
        attempts: lockNow ? 0 : attempts,
        windowStart: inWindow ? prev.windowStart : t,
        blockedUntil,
        lastLockEnd: lockEnd,
        lockCount: lockNow ? level + 1 : level,
        // Lets the TTL policy on authAttempts.expiresAt clean these up.
        expiresAt: new Date(Math.max(t + 2 * WINDOW_MS, lockEnd ? lockEnd + LOCK_MEMORY_MS : 0)),
      });
      return lockNow ? key : null;
    })));
    const justLocked = locked.filter(Boolean);
    logger.warn('login_failed', { ...info, locked: justLocked.length > 0 });
    return justLocked;
  }

  // Success clears the pair's counter only; the wider per-IP counter keeps counting.
  const clearFailures = (keys) => Promise.all(keys.filter((k) => k.clearOnSuccess).map(({ key }) => attemptRef(key).delete()));

  // ------------------------------------------------------------- migration --
  /** Hashes one role/section's plaintext docs into secureCredentials. Returns how many moved. */
  async function migrateCollection(rid, name) {
    if (UNMIGRATED_SECTIONS.includes(name)) return 0;
    const kind = LOGIN_ROLES.includes(name) ? 'login' : 'section';
    const field = kind === 'login' ? 'password' : 'passcodeHash';
    const snap = await legacyCol(rid, name).get();
    let moved = 0;
    for (const legacy of snap.docs) {
      const data = legacy.data() || {};
      const secret = data[field];
      if (typeof secret !== 'string' || secret === '') continue;
      const hash = await hashSecret(secret);
      const ref = secureCol(rid).doc(credId(kind, name, legacy.id));
      await db.runTransaction(async (tx) => {
        const existing = await tx.get(ref);
        const fresh = await tx.get(legacy.ref);
        if (typeof fresh.data()?.[field] !== 'string') return; // someone else moved it
        if (!existing.exists) {
          tx.set(ref, {
            kind,
            name,
            docId: legacy.id,
            ...(kind === 'login'
              ? {
                username: str(data.username) || safeDecode(legacy.id),
                loginNames: loginNamesFor(legacy.id, data.username),
                passwordManuallySet: data.passwordManuallySet === true,
              }
              : {}),
            hash,
            ...sealFor(kind, secret),
            migratedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        tx.update(legacy.ref, {
          [field]: FieldValue.delete(),
          migratedToSecure: true,
          migratedAt: FieldValue.serverTimestamp(),
        });
      });
      moved += 1;
    }
    return moved;
  }

  async function migrateRestaurant(rid) {
    requireRid(rid);
    const cols = await restRef(rid).collection('accessControl').doc('roles').listCollections();
    let moved = 0;
    for (const col of cols) moved += await migrateCollection(rid, col.id);
    return moved;
  }

  // --------------------------------------------------------------- sign-in --
  async function staffSignIn({ rid, username, password, roles, ip = 'unknown' }) {
    requireRid(rid);
    const needle = lower(username);
    const secret = str(password);
    const wanted = (Array.isArray(roles) && roles.length ? roles : ['mainLogin']).filter((r) => LOGIN_ROLES.includes(r));
    if (!needle || needle.length > 200 || !secret || secret.length > 128 || !wanted.length) {
      throw new AuthError('invalid-argument', 'Enter a username and password.');
    }
    const keys = [
      { key: `login|ipuser|${rid}|${needle}|${ip}`, limit: MAX_FAILURES, clearOnSuccess: true },
      { key: `login|ip|${ip}`, limit: MAX_IP_FAILURES },
    ];
    await assertNotLocked(keys);

    const rest = await restRef(rid).get();
    if (!rest.exists) throw new AuthError('not-found', 'Unknown restaurant.');
    if (!restaurantLoginAllowed(rest.data(), now())) {
      throw new AuthError('failed-precondition', 'This restaurant is not accepting logins right now.');
    }

    for (const role of wanted) await migrateCollection(rid, role);
    const found = await secureCol(rid).where('loginNames', 'array-contains', needle).get();
    let match = null;
    for (const d of found.docs) {
      const c = d.data();
      if (c.kind !== 'login' || !wanted.includes(c.name)) continue;
      if (await verifySecret(secret, c.hash)) {
        match = c;
        break;
      }
    }
    if (!match) {
      await recordFailure(keys, { kind: 'staff_login', rid, username: needle, ip });
      throw new AuthError('unauthenticated', 'Wrong username or password.');
    }
    await clearFailures(keys);
    const token = await mintToken(staffUid(rid, match.name, match.docId), {
      rid,
      staff: true,
      role: match.name,
      docId: match.docId,
    });
    return {
      token,
      role: match.name,
      docId: match.docId,
      username: match.username,
      passwordManuallySet: match.passwordManuallySet === true,
    };
  }

  /**
   * Section passcodes (Finance, Menu, ...), TODO D4. Only this restaurant's
   * signed-in staff (or an admin) may try one. Wrong tries lock that IP and
   * device for that section, never the section for the whole restaurant.
   * A right passcode returns a new sign-in token whose `sections` claim
   * opens that section for SECTION_UNLOCK_SECONDS.
   */
  async function unlockSection({ caller, rid, section, passcode, deviceId, ip = 'unknown' }) {
    requireRid(rid);
    if (!NAME_RE.test(str(section)) || LOGIN_ROLES.includes(section)) {
      throw new AuthError('invalid-argument', 'Unknown section.');
    }
    const isAdmin = caller?.admin === true;
    if (!isAdmin && (caller?.staff !== true || caller.rid !== rid)) {
      throw new AuthError('unauthenticated', 'Please log in again.');
    }
    const pin = str(passcode);
    if (!pin || pin.length > 128) return { ok: false };
    const device = DEVICE_RE.test(str(deviceId)) ? deviceId : 'none';
    const keys = [
      { key: `section|ipdevice|${rid}|${section}|${ip}|${device}`, limit: MAX_FAILURES, clearOnSuccess: true },
      { key: `section|ip|${ip}`, limit: MAX_IP_FAILURES },
    ];
    await assertNotLocked(keys);

    let ok = false;
    if (UNMIGRATED_SECTIONS.includes(section)) {
      const snap = await legacyCol(rid, section).get();
      for (const d of snap.docs) {
        const saved = str(d.data()?.passcodeHash);
        if (!saved) continue;
        ok = saved.startsWith('$2') ? await require('bcryptjs').compare(pin, saved) : plainEquals(saved, pin);
        if (ok) break;
      }
    } else {
      await migrateCollection(rid, section);
      const snap = await secureCol(rid).where('kind', '==', 'section').where('name', '==', section).get();
      for (const d of snap.docs) {
        if (await verifySecret(pin, d.data().hash)) {
          ok = true;
          break;
        }
      }
    }
    if (!ok) {
      await recordFailure(keys, { kind: 'section_passcode', rid, section, ip });
      return { ok: false };
    }
    await clearFailures(keys);
    if (isAdmin || !caller.role || !caller.docId) return { ok: true };
    const nowSec = Math.floor(now() / 1000);
    const until = nowSec + SECTION_UNLOCK_SECONDS;
    const open = Object.fromEntries(Object.entries(caller.sections || {}).filter(([, t]) => Number(t) > nowSec));
    const token = await mintToken(staffUid(rid, caller.role, caller.docId), {
      rid,
      staff: true,
      role: caller.role,
      docId: caller.docId,
      sections: { ...open, [section]: until },
    });
    return { ok: true, token, until };
  }

  // ------------------------------------------- staff-managed logins (POS) --
  function requireStaff(caller, rid) {
    if (caller?.admin === true) return;
    if (caller?.staff !== true || caller.rid !== rid) {
      throw new AuthError('permission-denied', 'Sign in to this restaurant first.');
    }
  }

  const canManageLogins = (caller, rid) =>
    caller?.admin === true || (caller?.staff === true && caller.rid === rid && MANAGER_ROLES.includes(caller.role));

  async function setLoginPassword({ caller, rid, role, docId, newPassword }) {
    requireRid(rid);
    requireStaff(caller, rid);
    if (!LOGIN_ROLES.includes(role)) throw new AuthError('invalid-argument', 'Unknown role.');
    const id = cleanDocId(docId);
    const self = caller?.role === role && caller?.docId === id;
    if (!self && !canManageLogins(caller, rid)) throw new AuthError('permission-denied', 'Not allowed.');
    const secret = requireSecret(newPassword);
    await migrateCollection(rid, role);
    const ref = secureCol(rid).doc(credId('login', role, id));
    const snap = await ref.get();
    if (!snap.exists) throw new AuthError('not-found', 'No such login.');
    await ref.update({ hash: await hashSecret(secret), passwordManuallySet: true, updatedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  }

  /**
   * Keeps an employee's login in step with their staff record (POS). Same
   * outcomes as the old browser version: created | moved | renamed |
   * unchanged | skipped. A new login's starting password is the employee ID.
   */
  async function syncEmployeeLogin({ caller, rid, next, before }) {
    requireRid(rid);
    if (!canManageLogins(caller, rid)) throw new AuthError('permission-denied', 'Not allowed.');
    const newRole = LOGIN_ROLES.includes(next?.role) ? next.role : null;
    if (!newRole) return { result: 'skipped' };
    const newDocId = next?.docId ? cleanDocId(next.docId) : null;
    const name = str(next?.username).trim();
    const oldRole = LOGIN_ROLES.includes(before?.role) ? before.role : null;
    const oldDocId = before?.docId ? cleanDocId(before.docId) : null;
    await migrateCollection(rid, newRole);
    if (oldRole && oldRole !== newRole) await migrateCollection(rid, oldRole);

    const create = async () => {
      if (!newDocId) return { result: 'skipped' };
      const ref = secureCol(rid).doc(credId('login', newRole, newDocId));
      if ((await ref.get()).exists) return { result: 'skipped' };
      await ref.set({
        kind: 'login', name: newRole, docId: newDocId, username: name,
        loginNames: loginNamesFor(newDocId, name),
        hash: await hashSecret(newDocId), passwordManuallySet: false,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { result: 'created' };
    };

    if (!oldRole || !oldDocId) return create();
    const oldRef = secureCol(rid).doc(credId('login', oldRole, oldDocId));
    const oldSnap = await oldRef.get();
    if (!oldSnap.exists) return create();
    const old = oldSnap.data();

    if (oldRole === newRole && oldDocId === newDocId) {
      if (old.username === name) return { result: 'unchanged' };
      await oldRef.update({ username: name, loginNames: loginNamesFor(oldDocId, name), updatedAt: FieldValue.serverTimestamp() });
      return { result: 'renamed' };
    }
    if (!newDocId) return { result: 'skipped' };
    const manuallySet = old.passwordManuallySet === true;
    const batch = db.batch();
    batch.set(secureCol(rid).doc(credId('login', newRole, newDocId)), {
      kind: 'login', name: newRole, docId: newDocId, username: name,
      loginNames: loginNamesFor(newDocId, name),
      hash: manuallySet ? old.hash : await hashSecret(newDocId),
      passwordManuallySet: manuallySet,
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.delete(oldRef);
    batch.delete(legacyCol(rid, oldRole).doc(oldDocId));
    await batch.commit();
    return { result: 'moved' };
  }

  async function removeEmployeeLogin({ caller, rid, role, docId }) {
    requireRid(rid);
    if (!canManageLogins(caller, rid)) throw new AuthError('permission-denied', 'Not allowed.');
    if (!LOGIN_ROLES.includes(role)) return { ok: true };
    const id = cleanDocId(docId);
    await Promise.all([
      secureCol(rid).doc(credId('login', role, id)).delete(),
      legacyCol(rid, role).doc(id).delete(),
    ]);
    return { ok: true };
  }

  // ------------------------------------------------------------ admin panel --
  function requireAdmin(caller) {
    if (caller?.admin !== true) throw new AuthError('permission-denied', 'Admin sign-in required.');
  }

  /** Lists logins and passcodes for one restaurant. Never returns a secret or hash. */
  /**
   * Checks the admin panel passcode on the server, with the same lockout as
   * staff logins (TODO C7). Grants nothing: no token, no claim. It only
   * tells the panel whether to open its screen.
   * - Passcode mode (no Firebase admin sign-in): username + passcode.
   * - Signed in as admin: passcode only, as an extra screen lock; the
   *   counter is keyed on the admin's account.
   */
  async function adminPasscodeCheck({ caller, username, passcode, ip = 'unknown' }) {
    const pin = str(passcode);
    const who = caller?.admin === true ? `uid:${str(caller.uid || caller.sub)}` : `user:${lower(username)}`;
    if (!pin || pin.length > 128 || who.length > 210) return { ok: false };
    const keys = [
      { key: `admin|ipuser|${who}|${ip}`, limit: MAX_FAILURES, clearOnSuccess: true },
      { key: `admin|ip|${ip}`, limit: MAX_IP_FAILURES },
    ];
    await assertNotLocked(keys);
    const nameOk = caller?.admin === true || plainEquals(lower(username), adminPasscode.username);
    const ok = plainEquals(pin, adminPasscode.passcode) && nameOk;
    if (!ok) {
      await recordFailure(keys, { kind: 'admin_passcode', username: caller?.admin === true ? '(signed-in admin)' : lower(username), ip });
      return { ok: false };
    }
    await clearFailures(keys);
    return { ok: true };
  }

  async function adminListCredentials({ caller, rid }) {
    requireAdmin(caller);
    await migrateRestaurant(rid);
    const snap = await secureCol(rid).get();
    const items = snap.docs.map((d) => {
      const c = d.data();
      const updated = parseTimestamp(c.updatedAt);
      // Section passcodes saved since sealing began can be shown to the admin.
      // Older ones exist only as a hash: flagged legacy, never revealable.
      const secret = c.kind === 'section' && passcodeSeal && c.hash ? passcodeSeal.open(c.sealed) : null;
      return {
        id: d.id,
        kind: c.kind,
        role: c.name,
        docId: c.docId,
        username: c.kind === 'login' ? c.username : undefined,
        configured: Boolean(c.hash),
        updatedAt: updated ? updated.getTime() : null,
        ...(c.kind === 'section' ? { secret: secret || undefined, legacy: Boolean(c.hash) && !secret } : {}),
      };
    });
    // PayrollAccess stays in its old place (see top of file): report that it is set, nothing more.
    for (const section of UNMIGRATED_SECTIONS) {
      const legacy = await legacyCol(rid, section).get();
      legacy.docs.forEach((d) => items.push({
        id: `legacy__${section}__${d.id}`, kind: 'section', role: section, docId: d.id,
        configured: Boolean(d.data()?.passcodeHash), updatedAt: null, managedElsewhere: true,
      }));
    }
    return { credentials: items };
  }

  async function adminSetCredential({ caller, rid, role, docId, username, secret }) {
    requireAdmin(caller);
    requireRid(rid);
    if (!NAME_RE.test(str(role)) || UNMIGRATED_SECTIONS.includes(role)) {
      throw new AuthError('invalid-argument', 'Unknown role.');
    }
    const value = requireSecret(str(secret).trim(), LOGIN_ROLES.includes(role) ? 'Password' : 'Passcode');
    await migrateCollection(rid, role);
    if (LOGIN_ROLES.includes(role)) {
      const name = str(username).trim();
      if (!name || name.includes('/') || name.length > 100) throw new AuthError('invalid-argument', 'A valid username is required.');
      const id = cleanDocId(docId || name);
      const ref = secureCol(rid).doc(credId('login', role, id));
      await ref.set({
        kind: 'login', name: role, docId: id, username: name,
        loginNames: loginNamesFor(id, name),
        hash: await hashSecret(value), passwordManuallySet: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { id: ref.id };
    }
    const id = cleanDocId(docId || 'passcode');
    const ref = secureCol(rid).doc(credId('section', role, id));
    await ref.set({
      kind: 'section', name: role, docId: id,
      hash: await hashSecret(value),
      // Always replaced or cleared with the hash, so an old copy never outlives it.
      sealed: passcodeSeal ? passcodeSeal.seal(value) : FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { id: ref.id };
  }

  async function adminDeleteCredential({ caller, rid, id }) {
    requireAdmin(caller);
    requireRid(rid);
    const credentialId = cleanDocId(id);
    const m = /^(login|section)__([A-Za-z0-9]+)__(.+)$/.exec(credentialId);
    if (!m) throw new AuthError('invalid-argument', 'Unknown credential.');
    await Promise.all([
      secureCol(rid).doc(credentialId).delete(),
      legacyCol(rid, m[2]).doc(m[3]).delete(),
    ]);
    return { ok: true };
  }

  return {
    staffSignIn,
    unlockSection,
    adminPasscodeCheck,
    setLoginPassword,
    syncEmployeeLogin,
    removeEmployeeLogin,
    adminListCredentials,
    adminSetCredential,
    adminDeleteCredential,
    migrateRestaurant,
    migrateCollection,
  };
}

module.exports = {
  createAuthService,
  adminPasscodeConfig,
  AuthError,
  LOGIN_ROLES,
  UNMIGRATED_SECTIONS,
  restaurantLoginAllowed,
  loginNamesFor,
  staffUid,
};
