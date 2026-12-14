// src/services/staffService.js
//
// Firestore-backed Staff Management data layer, following the same
// conventions as tableService.js / orderService.js in this app:
//   - RESTAURANT_ID constant + Restaurant/{id}/<collection> path style
//   - onSnapshot-based subscribe* helpers that call back with a plain array
//   - plain-string PIN storage (this app doesn't hash internal section
//     passcodes either — see verifySectionPasscode in ../firebase.js, which
//     compares `passcodeHash` with plain `===`; staff PINs follow that same
//     established convention rather than introducing new crypto here)
import { db } from "../firebase";
import {
  collection,
  doc,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  getDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
} from "firebase/firestore";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";

const RESTAURANT_ID = APP_RESTAURANT_ID;

const staffCollectionRef = () => collection(db, "Restaurant", RESTAURANT_ID, "staff");
const staffDocRef = (id) => doc(db, "Restaurant", RESTAURANT_ID, "staff", id);

const rosterCollectionRef = () => collection(db, "Restaurant", RESTAURANT_ID, "staffRoster");
const rosterDocId = (weekKey, staffId) => `${weekKey}_${staffId}`;
const rosterDocRef = (weekKey, staffId) =>
  doc(db, "Restaurant", RESTAURANT_ID, "staffRoster", rosterDocId(weekKey, staffId));

const timeOffCollectionRef = () => collection(db, "Restaurant", RESTAURANT_ID, "timeOffRequests");
const swapCollectionRef = () => collection(db, "Restaurant", RESTAURANT_ID, "shiftSwapRequests");

const attendanceCollectionRef = () => collection(db, "Restaurant", RESTAURANT_ID, "attendance");
const attendanceDocId = (dateKey, staffId) => `${dateKey}_${staffId}`;
const attendanceDocRef = (dateKey, staffId) =>
  doc(db, "Restaurant", RESTAURANT_ID, "attendance", attendanceDocId(dateKey, staffId));

// This restaurant's own Zone/Team list — a single config doc rather than a
// per-restaurant collection, since one restaurant only ever needs one set.
const staffConfigDocRef = () => doc(db, "Restaurant", RESTAURANT_ID, "settings", "staffConfig");

export const ROLES = ["Admin", "General Manager", "Kitchen", "Floor"];
export const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Seed values used only the first time a restaurant's staffConfig doc is
// created (see subscribeStaffConfig) — after that, the restaurant's own
// zones/teams (editable via addZone/addTeam/removeZone/removeTeam) are the
// source of truth, not this list.
const DEFAULT_ZONES = ["Floor", "Kitchen", "Dining Hall", "Management"];
const DEFAULT_TEAMS = [
  "Cooking Team",
  "Finance Team",
  "Cleaning Team",
  "Serving Team",
  "Maintenance Team",
  "Security Team",
];

/* ---------------------------------------------------------------------- */
/* Helpers                                                                 */
/* ---------------------------------------------------------------------- */

/** Auto-generate a 4-digit PIN, same shape as the demo's random-PIN default. */
export const generatePin = () => String(1000 + Math.floor(Math.random() * 9000));

/** Throws if `pin` is already assigned to another staff member. `punchPin`
 * resolves a PIN to a staff record via a plain first-match find(), so two
 * staff sharing a PIN means punching it always clocks the wrong (first
 * matched) one in/out — this is the guard that keeps that from happening,
 * called from both addStaff and resetStaffPin. `excludeId` lets
 * resetStaffPin re-assign a staff member their own current PIN without
 * tripping on itself. */
const assertPinAvailable = async (pin, excludeId = null) => {
  const snap = await getDocs(query(staffCollectionRef(), where("pin", "==", pin)));
  const collision = snap.docs.find((d) => d.id !== excludeId);
  if (collision) {
    throw new Error(`PIN ${pin} is already assigned to another staff member.`);
  }
};

/** ISO yyyy-mm-dd for a Date, in local time. */
const isoDate = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/** Today's date-key (local), used for attendance doc ids/queries. */
export const todayKey = () => isoDate(new Date());

/** The Monday (ISO date, local) of the week containing `date`. Used as a
 * stable roster week-key so prev/next-week navigation always resolves to
 * the same doc regardless of which day of that week you're viewing from. */
export const weekKeyFor = (date = new Date()) => {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sun ... 6 = Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  d.setHours(0, 0, 0, 0);
  return isoDate(d);
};

/** The 7 calendar dates (Mon..Sun) for a given week-key, for display. */
export const datesForWeek = (weekKey) => {
  const [y, m, d] = weekKey.split("-").map(Number);
  const monday = new Date(y, m - 1, d);
  return Array.from({ length: 7 }).map((_, i) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    return dt;
  });
};

/** Previous/next week-key relative to a given week-key. */
export const shiftWeekKey = (weekKey, deltaWeeks) => {
  const [y, m, d] = weekKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaWeeks * 7);
  return isoDate(dt);
};

/* ---------------------------------------------------------------------- */
/* Staff config (this restaurant's own Zones / Teams)                     */
/* ---------------------------------------------------------------------- */

/**
 * Subscribe to this restaurant's Zone/Team lists. Doc shape:
 *   { zones: string[], teams: string[] }
 * If the config doc doesn't exist yet (new restaurant), seeds it with
 * DEFAULT_ZONES/DEFAULT_TEAMS so there's something to pick from immediately
 * — after that first write, the restaurant's own edits are authoritative.
 */
export const subscribeStaffConfig = (onUpdate) => {
  try {
    return onSnapshot(
      staffConfigDocRef(),
      (snap) => {
        if (!snap.exists()) {
          setDoc(staffConfigDocRef(), { zones: DEFAULT_ZONES, teams: DEFAULT_TEAMS }, { merge: true }).catch(
            (err) => console.error("Failed to seed staffConfig:", err),
          );
          if (typeof onUpdate === "function") onUpdate({ zones: DEFAULT_ZONES, teams: DEFAULT_TEAMS });
          return;
        }
        const data = snap.data();
        if (typeof onUpdate === "function") {
          onUpdate({ zones: data.zones || [], teams: data.teams || [] });
        }
      },
      (error) => {
        console.error("onSnapshot error (staffConfig):", error);
        if (typeof onUpdate === "function") onUpdate({ zones: DEFAULT_ZONES, teams: DEFAULT_TEAMS });
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to staffConfig:", error);
    if (typeof onUpdate === "function") onUpdate({ zones: DEFAULT_ZONES, teams: DEFAULT_TEAMS });
    return () => {};
  }
};

/** Add a new Zone to this restaurant's list (no-op if it already exists). */
export const addZone = async (zone) => {
  const name = (zone || "").trim();
  if (!name) return;
  await setDoc(staffConfigDocRef(), { zones: arrayUnion(name) }, { merge: true });
};

/** Remove a Zone from this restaurant's list. Existing staff already tagged
 * with it keep the tag on their record — this only affects future picks. */
export const removeZone = async (zone) => {
  await setDoc(staffConfigDocRef(), { zones: arrayRemove(zone) }, { merge: true });
};

/** Add a new Team to this restaurant's list (no-op if it already exists). */
export const addTeam = async (team) => {
  const name = (team || "").trim();
  if (!name) return;
  await setDoc(staffConfigDocRef(), { teams: arrayUnion(name) }, { merge: true });
};

/** Remove a Team from this restaurant's list. Existing staff already tagged
 * with it keep the tag on their record — this only affects future picks. */
export const removeTeam = async (team) => {
  await setDoc(staffConfigDocRef(), { teams: arrayRemove(team) }, { merge: true });
};

/* ---------------------------------------------------------------------- */
/* Staff directory                                                        */
/* ---------------------------------------------------------------------- */

/**
 * Subscribe to the `staff` collection.
 * Doc shape: { name, role, phone, email (nullable), pin, status: "active"|
 * "paused", zone (nullable), team (nullable), jobRole (nullable), createdAt,
 * updatedAt }
 */
export const subscribeStaff = (onUpdate) => {
  try {
    return onSnapshot(
      staffCollectionRef(),
      (snapshot) => {
        const staff = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
        if (typeof onUpdate === "function") onUpdate(staff);
      },
      (error) => {
        console.error("onSnapshot error (staff):", error);
        if (typeof onUpdate === "function") onUpdate([]);
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to staff:", error);
    if (typeof onUpdate === "function") onUpdate([]);
    return () => {};
  }
};

/** Add a staff member. Email, zone, team, jobRole are all OPTIONAL — pass
 * null/"" if not provided. PIN auto-generates (4-digit) if left blank. */
export const addStaff = async ({ name, role, phone, email, pin, status = "active", zone, team, jobRole }) => {
  let finalPin;
  if (pin && String(pin).trim()) {
    finalPin = String(pin).trim();
    await assertPinAvailable(finalPin);
  } else {
    // Auto-generated PIN: retry on the rare collision instead of erroring.
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generatePin();
      const snap = await getDocs(query(staffCollectionRef(), where("pin", "==", candidate)));
      if (snap.empty) {
        finalPin = candidate;
        break;
      }
    }
    if (!finalPin) {
      throw new Error("Could not generate a unique PIN — please try again.");
    }
  }

  const payload = {
    name: (name || "").trim(),
    role: role || "Floor",
    phone: (phone || "").trim(),
    email: email && email.trim() ? email.trim() : null,
    pin: finalPin,
    status,
    zone: zone && zone.trim() ? zone.trim() : null,
    team: team && team.trim() ? team.trim() : null,
    jobRole: jobRole && jobRole.trim() ? jobRole.trim() : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const docRef = await addDoc(staffCollectionRef(), payload);
  return docRef.id;
};

/** Edit a staff member's core fields. Email/zone/team/jobRole stay
 * optional/nullable. */
export const updateStaff = async (id, { name, role, phone, email, zone, team, jobRole }) => {
  await updateDoc(staffDocRef(id), {
    name: (name || "").trim(),
    role,
    phone: (phone || "").trim(),
    email: email && email.trim() ? email.trim() : null,
    zone: zone && zone.trim() ? zone.trim() : null,
    team: team && team.trim() ? team.trim() : null,
    jobRole: jobRole && jobRole.trim() ? jobRole.trim() : null,
    updatedAt: serverTimestamp(),
  });
};

/** Pause a staff member — paused staff can't clock in/out (PIN punch
 * rejects with "Invalid or inactive PIN"), matching the demo's behaviour. */
export const pauseStaff = async (id) => {
  await updateDoc(staffDocRef(id), { status: "paused", updatedAt: serverTimestamp() });
};

/** Restore a paused staff member back to active. */
export const restoreStaff = async (id) => {
  await updateDoc(staffDocRef(id), { status: "active", updatedAt: serverTimestamp() });
};

/** Reset a staff member's login PIN. Generates a new random 4-digit PIN
 * unless an explicit one is passed. Returns the new PIN. */
export const resetStaffPin = async (id, newPin) => {
  let pin;
  if (newPin && String(newPin).trim()) {
    pin = String(newPin).trim();
    await assertPinAvailable(pin, id);
  } else {
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidate = generatePin();
      const snap = await getDocs(query(staffCollectionRef(), where("pin", "==", candidate)));
      const collision = snap.docs.find((d) => d.id !== id);
      if (!collision) {
        pin = candidate;
        break;
      }
    }
    if (!pin) {
      throw new Error("Could not generate a unique PIN — please try again.");
    }
  }
  await updateDoc(staffDocRef(id), { pin, updatedAt: serverTimestamp() });
  return pin;
};

/** Permanently remove a staff member's directory entry. */
export const deleteStaff = async (id) => {
  await deleteDoc(staffDocRef(id));
};

/* ---------------------------------------------------------------------- */
/* Roster / shifts                                                        */
/* ---------------------------------------------------------------------- */

/**
 * Subscribe to a single week's roster. Doc shape (one doc per staff member
 * per week, id `${weekKey}_${staffId}`):
 *   { weekKey, staffId, days: [ null | { type: "morning"|"evening"|"night",
 *     start: "HH:MM", end: "HH:MM" }, ...7 entries, Mon..Sun ], updatedAt }
 * Calls back with a Map keyed by staffId -> days[7].
 */
export const subscribeRoster = (weekKey, onUpdate) => {
  try {
    const q = query(rosterCollectionRef(), where("weekKey", "==", weekKey));
    return onSnapshot(
      q,
      (snapshot) => {
        const map = new Map();
        snapshot.docs.forEach((d) => {
          const data = d.data();
          map.set(data.staffId, data.days || Array(7).fill(null));
        });
        if (typeof onUpdate === "function") onUpdate(map);
      },
      (error) => {
        console.error("onSnapshot error (roster):", error);
        if (typeof onUpdate === "function") onUpdate(new Map());
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to roster:", error);
    if (typeof onUpdate === "function") onUpdate(new Map());
    return () => {};
  }
};

/** Set (or clear, with shift=null) a single day's shift for a staff member
 * in a given week. Creates the roster doc for that staff+week if needed. */
export const setShift = async (weekKey, staffId, dayIndex, shift) => {
  const ref = rosterDocRef(weekKey, staffId);
  const snap = await getDoc(ref);
  const days = snap.exists() ? snap.data().days || Array(7).fill(null) : Array(7).fill(null);
  const nextDays = [...days];
  nextDays[dayIndex] = shift || null;
  await setDoc(
    ref,
    { weekKey, staffId, days: nextDays, updatedAt: serverTimestamp() },
    { merge: true },
  );
};

/** Mark a week's roster as published (a lightweight flag doc). */
export const publishRoster = async (weekKey) => {
  const ref = doc(db, "Restaurant", RESTAURANT_ID, "staffRosterMeta", weekKey);
  await setDoc(ref, { weekKey, publishedAt: serverTimestamp() }, { merge: true });
};

/* ---------------------------------------------------------------------- */
/* Time-off requests                                                      */
/* ---------------------------------------------------------------------- */

/**
 * Doc shape: { staffId, staffName, startDate, endDate, reason, status:
 * "pending"|"approved"|"denied", createdAt, decidedAt }
 *
 * NOTE (judgment call): staff have no self-service app of their own — the
 * only staff-facing surface in this codebase is the PIN punch-clock — so
 * there's no natural place for a staff member to originate a request
 * themselves. Instead, a manager logs the request on the staff member's
 * behalf from a small "Log request" affordance in the Roster tab, and the
 * normal Approve/Deny actions operate on it exactly as if the staff member
 * had filed it.
 */
export const subscribeTimeOffRequests = (onUpdate) => {
  try {
    return onSnapshot(
      timeOffCollectionRef(),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (typeof onUpdate === "function") onUpdate(list);
      },
      (error) => {
        console.error("onSnapshot error (timeOffRequests):", error);
        if (typeof onUpdate === "function") onUpdate([]);
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to timeOffRequests:", error);
    if (typeof onUpdate === "function") onUpdate([]);
    return () => {};
  }
};

export const addTimeOffRequest = async ({ staffId, staffName, startDate, endDate, reason }) => {
  await addDoc(timeOffCollectionRef(), {
    staffId,
    staffName,
    startDate,
    endDate,
    reason: reason || "",
    status: "pending",
    createdAt: serverTimestamp(),
    decidedAt: null,
  });
};

export const decideTimeOffRequest = async (id, status) => {
  await updateDoc(doc(timeOffCollectionRef(), id), { status, decidedAt: serverTimestamp() });
};

/* ---------------------------------------------------------------------- */
/* Shift-swap requests                                                    */
/* ---------------------------------------------------------------------- */

/**
 * Doc shape: { staffId, staffName, withStaffId, withStaffName, date, reason,
 * status: "pending"|"approved"|"denied", createdAt, decidedAt }
 * Same manager-logs-on-behalf-of-staff pattern as time-off requests above.
 */
export const subscribeSwapRequests = (onUpdate) => {
  try {
    return onSnapshot(
      swapCollectionRef(),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (typeof onUpdate === "function") onUpdate(list);
      },
      (error) => {
        console.error("onSnapshot error (shiftSwapRequests):", error);
        if (typeof onUpdate === "function") onUpdate([]);
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to shiftSwapRequests:", error);
    if (typeof onUpdate === "function") onUpdate([]);
    return () => {};
  }
};

export const addSwapRequest = async ({ staffId, staffName, withStaffId, withStaffName, date, reason }) => {
  await addDoc(swapCollectionRef(), {
    staffId,
    staffName,
    withStaffId: withStaffId || null,
    withStaffName: withStaffName || "",
    date,
    reason: reason || "",
    status: "pending",
    createdAt: serverTimestamp(),
    decidedAt: null,
  });
};

export const decideSwapRequest = async (id, status) => {
  await updateDoc(doc(swapCollectionRef(), id), { status, decidedAt: serverTimestamp() });
};

/* ---------------------------------------------------------------------- */
/* Attendance / PIN punch-clock                                           */
/* ---------------------------------------------------------------------- */

/**
 * Doc shape (one doc per staff member per day, id `${dateKey}_${staffId}`):
 *   { dateKey, staffId, staffName, clockInAt, clockOutAt, breakMinutes,
 *     onBreak, breakStartAt, updatedAt }
 */
export const subscribeTodayAttendance = (onUpdate) => {
  try {
    const q = query(attendanceCollectionRef(), where("dateKey", "==", todayKey()));
    return onSnapshot(
      q,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (typeof onUpdate === "function") onUpdate(list);
      },
      (error) => {
        console.error("onSnapshot error (attendance):", error);
        if (typeof onUpdate === "function") onUpdate([]);
      },
    );
  } catch (error) {
    console.error("Failed to subscribe to attendance:", error);
    if (typeof onUpdate === "function") onUpdate([]);
    return () => {};
  }
};

/**
 * One-time fetch of attendance records across a date range (inclusive),
 * for the Calendar tab's month grid. Queries the same `attendance`
 * collection `subscribeTodayAttendance` uses, just without the "==
 * todayKey()" restriction. `startKey`/`endKey` are ISO yyyy-mm-dd strings
 * (same format as `dateKey`/`todayKey()`).
 */
export const getAttendanceForDateRange = async (startKey, endKey) => {
  try {
    const q = query(
      attendanceCollectionRef(),
      where("dateKey", ">=", startKey),
      where("dateKey", "<=", endKey),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    console.error("Failed to fetch attendance for date range:", error);
    return [];
  }
};

/** Compute worked hours for an attendance record, using "now" if the staff
 * member hasn't clocked out yet. */
export const hoursOf = (record) => {
  if (!record || !record.clockInAt) return 0;
  const inMs = record.clockInAt.toDate ? record.clockInAt.toDate().getTime() : new Date(record.clockInAt).getTime();
  const outMs = record.clockOutAt
    ? record.clockOutAt.toDate
      ? record.clockOutAt.toDate().getTime()
      : new Date(record.clockOutAt).getTime()
    : Date.now();
  const breakMs = (record.breakMinutes || 0) * 60000;
  const workedMs = Math.max(0, outMs - inMs - breakMs);
  // Earlier clock-in/out sessions from the same day, folded in by punchPin
  // when a staff member clocks in again after already completing a shift
  // that day — without this, a second session overwriting the doc would
  // silently drop the first session's hours from every report.
  const priorMs = (record.priorSessionsMinutes || 0) * 60000;
  return (workedMs + priorMs) / 3600000;
};

/** Derive a display status for an attendance row. */
export const attendanceStatus = (record) => {
  if (!record || !record.clockInAt) return "not-in";
  if (record.clockOutAt) return "clocked-out";
  if (record.onBreak) return "on-break";
  return "on-shift";
};

/** Roles that may open Staff Management with their own staff PIN. */
export const STAFF_MANAGER_ROLES = ["Admin", "General Manager"];

/**
 * Staff Management sign-in with a personal staff PIN: returns the active
 * staff member whose PIN matches (without the PIN), or null. Maroon keeps
 * the plain `pin` field that punchPin reads; a bcrypt `pinHash` (written by
 * the other apps' shared code) is accepted too.
 */
export const authenticateStaffPin = async (pin) => {
  const entered = String(pin ?? "").trim();
  if (!entered) return null;
  const snapshot = await getDocs(staffCollectionRef());
  for (const item of snapshot.docs) {
    const staff = { id: item.id, ...item.data() };
    if (staff.status && staff.status !== "active") continue;
    let ok = staff.pin !== undefined && staff.pin !== null && String(staff.pin) === entered;
    if (!ok && staff.pinHash) {
      const { default: bcrypt } = await import("bcryptjs");
      ok = await bcrypt.compare(entered, staff.pinHash);
    }
    if (ok) return { ...staff, pin: undefined, pinHash: undefined };
  }
  return null;
};

/**
 * PIN punch-clock: look up the active staff member with this PIN, then
 * toggle today's clock-in/out.
 *   - No match, or matched staff is paused -> throws with the demo's exact
 *     "Invalid or inactive PIN" message.
 *   - Match, not yet clocked in today (or already clocked out) -> clocks IN.
 *   - Match, currently clocked in (no clockOutAt yet) -> clocks OUT.
 * Returns { staff, action: "in"|"out" }.
 */
export const punchPin = async (pin) => {
  const snapshot = await getDocs(staffCollectionRef());
  const staff = snapshot.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .find((s) => s.pin === pin);

  if (!staff || staff.status !== "active") {
    const err = new Error("Invalid or inactive PIN");
    err.code = "invalid-pin";
    throw err;
  }

  const dateKey = todayKey();
  const ref = attendanceDocRef(dateKey, staff.id);
  const existing = await getDoc(ref);
  const data = existing.exists() ? existing.data() : null;

  if (!data || !data.clockInAt || data.clockOutAt) {
    // Not clocked in yet today (or already completed a shift) -> clock IN,
    // resetting the record for a fresh shift. If a prior session already
    // completed today (data.clockOutAt set), fold its worked minutes into
    // priorSessionsMinutes first — otherwise this `merge: false` write would
    // silently discard that earlier session's hours, so a staff member who
    // clocks out for a break and back in loses their morning hours from
    // reports (hoursOf() below adds priorSessionsMinutes back in).
    let priorSessionsMinutes = data?.priorSessionsMinutes || 0;
    if (data && data.clockInAt && data.clockOutAt) {
      priorSessionsMinutes += Math.round(hoursOf(data) * 60);
    }
    await setDoc(
      ref,
      {
        dateKey,
        staffId: staff.id,
        staffName: staff.name,
        clockInAt: serverTimestamp(),
        clockOutAt: null,
        breakMinutes: 0,
        onBreak: false,
        breakStartAt: null,
        priorSessionsMinutes,
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
    return { staff, action: "in" };
  }

  // Already clocked in -> clock OUT. If on break, fold the open break into
  // breakMinutes first so hours-worked stays accurate.
  let extraBreakMinutes = 0;
  if (data.onBreak && data.breakStartAt) {
    const startMs = data.breakStartAt.toDate ? data.breakStartAt.toDate().getTime() : new Date(data.breakStartAt).getTime();
    extraBreakMinutes = Math.max(0, Math.round((Date.now() - startMs) / 60000));
  }
  await updateDoc(ref, {
    clockOutAt: serverTimestamp(),
    onBreak: false,
    breakStartAt: null,
    breakMinutes: (data.breakMinutes || 0) + extraBreakMinutes,
    updatedAt: serverTimestamp(),
  });
  return { staff, action: "out" };
};

/** Toggle break on/off for an attendance record (manager row action). */
export const toggleBreak = async (attendanceRecordId, record) => {
  const ref = doc(attendanceCollectionRef(), attendanceRecordId);
  if (record.onBreak) {
    let extraBreakMinutes = 0;
    if (record.breakStartAt) {
      const startMs = record.breakStartAt.toDate
        ? record.breakStartAt.toDate().getTime()
        : new Date(record.breakStartAt).getTime();
      extraBreakMinutes = Math.max(0, Math.round((Date.now() - startMs) / 60000));
    }
    await updateDoc(ref, {
      onBreak: false,
      breakStartAt: null,
      breakMinutes: (record.breakMinutes || 0) + extraBreakMinutes,
      updatedAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, { onBreak: true, breakStartAt: serverTimestamp(), updatedAt: serverTimestamp() });
  }
};

/** Manual "Clock out" row action (manager-initiated, same effect as the
 * staff member punching out via PIN). */
export const clockOutRecord = async (attendanceRecordId, record) => {
  const ref = doc(attendanceCollectionRef(), attendanceRecordId);
  let extraBreakMinutes = 0;
  if (record.onBreak && record.breakStartAt) {
    const startMs = record.breakStartAt.toDate
      ? record.breakStartAt.toDate().getTime()
      : new Date(record.breakStartAt).getTime();
    extraBreakMinutes = Math.max(0, Math.round((Date.now() - startMs) / 60000));
  }
  await updateDoc(ref, {
    clockOutAt: serverTimestamp(),
    onBreak: false,
    breakStartAt: null,
    breakMinutes: (record.breakMinutes || 0) + extraBreakMinutes,
    updatedAt: serverTimestamp(),
  });
};
