'use strict';

/**
 * Post-paid tables ("tabs"): diners at a table order in rounds and pay once
 * at the end. All money is worked out here; browsers never write a tab.
 *
 * Restaurant/{rid}/settings/dining (staff write; postpaidAllowed admin only)
 *   mode 'prepaid' | 'postpaid', postpaidAllowed, postpaid { firstOrderApproval,
 *   maxOpenAmount, joinApproval }, idleAlertMinutes, longOpenHours,
 *   autoCloseHours, sections { name: { mode } }, tables { tableNo: { mode, section } }.
 *   A table's mode: its own, else its section's, else the restaurant's.
 *   Post-paid is only ever on when an admin set postpaidAllowed: true.
 *
 * Restaurant/{rid}/tableKeys/{tableNo} (server only; staff print them)
 *   { key, createdAt, activeSessionId }. The key is in the table's QR code, so
 *   only someone at the table can open its tab. activeSessionId is the lock
 *   that keeps one open tab per table.
 *
 * Restaurant/{rid}/tableSessions/{sid} (server only; staff and members read)
 *   { sid, rid, tableNo, status, ownerPhone, ownerName, members [phone],
 *     memberNames { phone: name }, pendingJoins { phone: { name, atMs } },
 *     refusedJoins { phone: atMs }, approved, rounds, openAmount, orderIds,
 *     heldOrderIds, billId, billCount, alert, openedAt(Ms), lastActivityAtMs, ... }
 *   status: open -> bill_requested -> billed -> paid -> closed,
 *           or walkout / abandoned.
 *   bills/{billId}: one computeBill over every line of the tab.
 *   events/{auto}: what happened, for staff.
 *
 * A round is a normal server-priced order (placeOrder with sessionId) saved
 * with paymentStatus 'on_tab'. createBill bills them all at once, so restaurant
 * charges, the platform charge and its GST appear once per tab.
 */

const crypto = require('crypto');
const { OrderError } = require('./errors');
const dues = require('./platformDues');
const { prepareInvoice, readBillingConfig } = require('./invoice');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const TABLE_RE = /^[A-Za-z0-9 _-]{1,20}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const PHONE_RE = /^\+?\d{6,15}$/;
const MODES = ['prepaid', 'postpaid'];

/** Tabs that still hold the table. */
const ACTIVE = ['open', 'bill_requested', 'billed', 'paid'];
/** Tabs that can take new rounds. */
const ORDERING = ['open', 'bill_requested'];

const JOIN_EXPIRE_MS = 10 * 60 * 1000;
const BILL_PAYMENT_EXPIRE_MS = 30 * 60 * 1000;
const GHOST_MS = 2 * 60 * 60 * 1000;
const PAID_CLOSE_MS = 30 * 60 * 1000;
const MAX_MEMBERS = 20;
const MAX_PENDING = 10;
const MAX_TABLES = 200;

/**
 * An online payment started on a bill less than 30 minutes ago: the bill is
 * left alone until it finishes. Checked when the bill is changed, not only by
 * the watcher (which runs every 2 hours). A payment that still arrives for a
 * replaced bill is recorded for a refund (onlinePayment.js).
 */
const paymentInProgress = (bill, t) => Boolean(bill?.razorpayOrderId)
  && t - Number(bill.razorpayStartedAtMs || bill.createdAtMs || 0) <= BILL_PAYMENT_EXPIRE_MS;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const DINING_DEFAULTS = Object.freeze({
  mode: 'prepaid',
  postpaidAllowed: false,
  postpaid: Object.freeze({ firstOrderApproval: 'always', maxOpenAmount: 3000, joinApproval: 'owner_or_staff' }),
  idleAlertMinutes: 45,
  longOpenHours: 3,
  autoCloseHours: 12,
});

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const pick = (v, allowed, d) => (allowed.includes(v) ? v : d);
const positive = (v, d, max) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? n : d;
};

/** settings/dining with defaults. maxOpenAmount and friends may also sit at the top level. */
function readDining(raw) {
  const r = obj(raw);
  const p = obj(r.postpaid);
  const d = DINING_DEFAULTS;
  return {
    mode: pick(r.mode, MODES, d.mode),
    postpaidAllowed: r.postpaidAllowed === true,
    postpaid: {
      firstOrderApproval: pick(p.firstOrderApproval ?? r.firstOrderApproval, ['always', 'never'], d.postpaid.firstOrderApproval),
      maxOpenAmount: positive(p.maxOpenAmount ?? r.maxOpenAmount, d.postpaid.maxOpenAmount, 10000000),
      joinApproval: pick(p.joinApproval ?? r.joinApproval, ['owner_or_staff', 'staff', 'none'], d.postpaid.joinApproval),
    },
    idleAlertMinutes: positive(r.idleAlertMinutes, d.idleAlertMinutes, 24 * 60),
    longOpenHours: positive(r.longOpenHours, d.longOpenHours, 72),
    autoCloseHours: positive(r.autoCloseHours, d.autoCloseHours, 72),
    sections: obj(r.sections),
    tables: obj(r.tables),
  };
}

/** 'prepaid' or 'postpaid' for one table: table, then section, then restaurant. */
function tableMode(dining, tableNo) {
  if (!dining.postpaidAllowed) return 'prepaid';
  const t = dining.tables[String(tableNo)];
  const own = typeof t === 'string' ? t : obj(t).mode;
  if (MODES.includes(own)) return own;
  const sectionName = obj(t).section;
  const s = sectionName ? dining.sections[String(sectionName)] : null;
  const fromSection = typeof s === 'string' ? s : obj(s).mode;
  if (MODES.includes(fromSection)) return fromSection;
  return dining.mode;
}

const sameText = (a, b) => {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const billFields = (bill) => ({
  lines: bill.lines,
  currency: bill.currency,
  paymentMethod: bill.paymentMethod,
  platformFee: bill.platformFee,
  platformFeeTax: bill.platformFeeTax || 0,
  restaurantAmount: bill.restaurantAmount,
  total: bill.total,
});

/** The lines of an order that still count (not voided). */
const liveLines = (order) => (Array.isArray(order?.items) ? order.items : []).filter((it) => it && it.voided !== true);
const lineAmount = (it) => round2((Number(it.effectivePrice ?? it.price) || 0) * (Number(it.quantity) || 0));
/**
 * An order that still counts on its tab: not voided, not cancelled, and not
 * already paid on its own (it would be charged twice in the tab's bill).
 */
const countsOnTab = (o) => o && o.voided !== true
  && String(o.status || '') !== 'Cancelled'
  && String(o.paymentStatus || '') !== 'paid';

/**
 * @param deps.db, deps.FieldValue, deps.engine (billing engine module)
 * @param deps.now        () => ms
 * @param deps.randomKey  () => a table key
 * @param deps.limiter    optional rateLimit.js limiter (joins per phone)
 */
function createTabService({
  db, FieldValue, engine, now = () => Date.now(),
  randomKey = () => crypto.randomBytes(12).toString('base64url'),
  randomId = () => crypto.randomBytes(6).toString('hex'),
  limiter = null,
}) {
  const restRef = (rid) => db.collection('Restaurant').doc(rid);
  const sessionRef = (rid, sid) => restRef(rid).collection('tableSessions').doc(sid);
  const keyRef = (rid, tableNo) => restRef(rid).collection('tableKeys').doc(String(tableNo));

  const checkRid = (rid) => {
    const r = String(rid || '');
    if (!RID_RE.test(r)) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    return r;
  };
  const checkId = (v, what = 'tab') => {
    const id = String(v || '');
    if (!ID_RE.test(id)) throw new OrderError('invalid-argument', `Unknown ${what}.`);
    return id;
  };
  const checkTable = (v) => {
    const t = String(v ?? '').trim();
    if (!TABLE_RE.test(t)) throw new OrderError('invalid-argument', 'Unknown table.');
    return t;
  };
  const isStaff = (caller, rid) => Boolean(caller && (caller.admin === true || (caller.staff === true && caller.rid === rid)));
  const requireStaff = (caller, rid) => {
    if (!isStaff(caller, rid)) throw new OrderError('permission-denied', 'Please log in as this restaurant\'s staff.');
  };
  const phoneOf = (caller) => {
    const p = caller?.phone_number;
    if (!p) throw new OrderError('unauthenticated', 'Please log in again.');
    return String(p);
  };
  const who = (caller) => (caller?.phone_number ? String(caller.phone_number) : `staff:${String(caller?.username || caller?.uid || 'staff')}`);
  const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);

  async function readDiningFor(rid) {
    const snap = await restRef(rid).collection('settings').doc('dining').get();
    return readDining(snap.exists ? snap.data() : null);
  }

  /** Adds an event to the tab's log (inside a transaction). */
  const logEvent = (tx, ref, type, by, t, extra = {}) => {
    tx.set(ref.collection('events').doc(), { type, by, at: new Date(t).toISOString(), atMs: t, ...extra });
  };

  /** Reads a tab inside a transaction; refuses when it does not exist. */
  const readSession = async (tx, rid, sid) => {
    const ref = sessionRef(rid, sid);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new OrderError('not-found', 'We could not find that table tab.');
    return { ref, s: snap.data() };
  };

  const members = (s) => (Array.isArray(s.members) ? s.members.map(String) : []);
  const isMember = (s, phone) => members(s).includes(String(phone));
  const requireMemberOrStaff = (s, caller, rid) => {
    if (isStaff(caller, rid)) return 'staff';
    if (caller?.phone_number && isMember(s, caller.phone_number)) return 'member';
    throw new OrderError('permission-denied', 'You are not on this table\'s tab.');
  };

  /** What a diner may see of their tab (no other diners' phone numbers). */
  const dinerView = (sid, s, phone) => ({
    sessionId: sid,
    tableNo: s.tableNo,
    status: s.status,
    approved: s.approved === true,
    ownerName: s.ownerName || '',
    isOwner: s.ownerPhone === phone,
    names: members(s).map((p) => (s.memberNames || {})[p] || 'Guest'),
    rounds: Number(s.rounds) || 0,
    openAmount: Number(s.openAmount) || 0,
    billId: s.billId || null,
  });

  /* ------------------------------------------------------------------ */
  /* Table keys                                                          */
  /* ------------------------------------------------------------------ */

  /**
   * Staff: the QR keys for printing table codes. Creates a key for each table
   * asked for that has none; `rotate` makes new keys (old printed codes stop
   * working). Returns { keys: { tableNo: key } }.
   */
  async function getTableQrKeys({ caller, rid, tables, rotate = [] }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const list = [...new Set((Array.isArray(tables) ? tables : []).map(checkTable))];
    if (!list.length || list.length > MAX_TABLES) throw new OrderError('invalid-argument', `Choose 1 to ${MAX_TABLES} tables.`);
    const renew = new Set((Array.isArray(rotate) ? rotate : []).map(String));
    const t = now();
    const keys = await db.runTransaction(async (tx) => {
      const snaps = await Promise.all(list.map((n) => tx.get(keyRef(r, n))));
      const out = {};
      snaps.forEach((snap, i) => {
        const n = list[i];
        const have = snap.exists ? String(snap.data().key || '') : '';
        if (have && !renew.has(n)) { out[n] = have; return; }
        const key = randomKey();
        tx.set(keyRef(r, n), { tableNo: n, key, createdAt: new Date(t).toISOString(), createdBy: who(caller) }, { merge: true });
        out[n] = key;
      });
      return out;
    });
    return { keys };
  }

  /* ------------------------------------------------------------------ */
  /* Open, join, members                                                 */
  /* ------------------------------------------------------------------ */

  /**
   * A diner scans the table's QR (table + key). Prepaid table: { mode: 'prepaid' }.
   * Post-paid: opens the table's tab, or joins the one already open (straight
   * away, or after the owner or staff say yes, per joinApproval).
   * Returns { mode, tableNo, sessionId?, status: 'member' | 'waiting' | 'refused', tab? }.
   */
  async function openOrJoinTable({ caller, rid, tableNo, key, name }) {
    const r = checkRid(rid);
    const phone = phoneOf(caller);
    const table = checkTable(tableNo);
    const dining = await readDiningFor(r);
    if (tableMode(dining, table) !== 'postpaid') return { mode: 'prepaid', tableNo: table };
    if (limiter) {
      try {
        await limiter.take([{ key: `tab|phone|${phone}`, limit: 30, windowMs: 10 * 60 * 1000 }]);
      } catch (err) {
        throw new OrderError('resource-exhausted', 'Too many tries. Please wait a few minutes, or ask the staff.');
      }
    }
    const displayName = cleanName(name) || 'Guest';
    const t = now();

    return db.runTransaction(async (tx) => {
      const kRef = keyRef(r, table);
      const kSnap = await tx.get(kRef);
      const stored = kSnap.exists ? String(kSnap.data().key || '') : '';
      if (!stored || !sameText(stored, String(key || ''))) {
        throw new OrderError('permission-denied', 'This QR code is not valid for this table. Please scan the code on your table.');
      }
      const activeId = kSnap.data().activeSessionId ? String(kSnap.data().activeSessionId) : '';
      let current = null;
      if (activeId) {
        const snap = await tx.get(sessionRef(r, activeId));
        if (snap.exists && ACTIVE.includes(snap.data().status)) current = { ref: snap.ref, s: snap.data() };
      }

      // A tab that is paid: its own diners still see it; anyone else starts a new one.
      if (current && current.s.status === 'paid' && !isMember(current.s, phone)) {
        tx.update(current.ref, { status: 'closed', closedAt: new Date(t).toISOString(), closedAtMs: t, closedBy: 'next_diner' });
        logEvent(tx, current.ref, 'closed', 'server', t, { reason: 'next_diner' });
        current = null;
      }

      if (current) {
        const { ref, s } = current;
        if (isMember(s, phone)) return { mode: 'postpaid', tableNo: table, sessionId: ref.id, status: 'member', tab: dinerView(ref.id, s, phone) };
        if (obj(s.refusedJoins)[phone]) return { mode: 'postpaid', tableNo: table, sessionId: ref.id, status: 'refused' };
        const pending = { ...obj(s.pendingJoins) };
        if (pending[phone]) return { mode: 'postpaid', tableNo: table, sessionId: ref.id, status: 'waiting', ownerName: s.ownerName || '' };
        if (members(s).length >= MAX_MEMBERS) throw new OrderError('resource-exhausted', 'This table is full. Please ask the staff.');
        if (dining.postpaid.joinApproval === 'none') {
          const fields = {
            members: [...members(s), phone],
            memberNames: { ...obj(s.memberNames), [phone]: displayName },
            lastActivityAtMs: t,
          };
          tx.update(ref, fields);
          logEvent(tx, ref, 'joined', phone, t, { name: displayName });
          return { mode: 'postpaid', tableNo: table, sessionId: ref.id, status: 'member', tab: dinerView(ref.id, { ...s, ...fields }, phone) };
        }
        if (Object.keys(pending).length >= MAX_PENDING) throw new OrderError('resource-exhausted', 'Too many people are waiting to join. Please ask the staff.');
        pending[phone] = { name: displayName, atMs: t };
        tx.update(ref, { pendingJoins: pending, lastActivityAtMs: t, alert: 'join_request' });
        logEvent(tx, ref, 'join_requested', phone, t, { name: displayName });
        return { mode: 'postpaid', tableNo: table, sessionId: ref.id, status: 'waiting', ownerName: s.ownerName || '' };
      }

      // Nobody is at the table: this diner opens the tab.
      const at = new Date(t).toISOString();
      const sid = `TS-${table.replace(/[^A-Za-z0-9]/g, '')}-${t.toString(36)}-${randomId()}`.slice(0, 100);
      const ref = sessionRef(r, sid);
      const s = {
        sid,
        rid: r,
        tableNo: table,
        status: 'open',
        ownerPhone: phone,
        ownerName: displayName,
        members: [phone],
        memberNames: { [phone]: displayName },
        pendingJoins: {},
        refusedJoins: {},
        approved: dining.postpaid.firstOrderApproval !== 'always',
        rounds: 0,
        openAmount: 0,
        orderIds: [],
        heldOrderIds: [],
        billId: null,
        billCount: 0,
        alert: null,
        openedAt: at,
        openedAtMs: t,
        lastActivityAtMs: t,
        maxOpenAmount: dining.postpaid.maxOpenAmount,
      };
      tx.set(ref, s);
      tx.set(kRef, { activeSessionId: sid }, { merge: true });
      logEvent(tx, ref, 'opened', phone, t, { name: displayName });
      return { mode: 'postpaid', tableNo: table, sessionId: sid, status: 'member', tab: dinerView(sid, s, phone) };
    });
  }

  /** The tab owner (or staff) lets someone join, or says no. */
  async function answerJoin({ caller, rid, sessionId, phone, accept }) {
    const r = checkRid(rid);
    const sid = checkId(sessionId);
    const joiner = String(phone || '');
    if (!PHONE_RE.test(joiner)) throw new OrderError('invalid-argument', 'Unknown diner.');
    const dining = await readDiningFor(r);
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const staff = isStaff(caller, r);
      const owner = caller?.phone_number && String(caller.phone_number) === s.ownerPhone;
      if (!staff && !(owner && dining.postpaid.joinApproval === 'owner_or_staff')) {
        throw new OrderError('permission-denied', 'Only the person who opened the tab, or the staff, can answer this.');
      }
      if (!ACTIVE.includes(s.status)) throw new OrderError('failed-precondition', 'This tab is closed.');
      const pending = { ...obj(s.pendingJoins) };
      const req = pending[joiner];
      if (!req) return { done: false, reason: 'no-request' };
      delete pending[joiner];
      const fields = { pendingJoins: pending, alert: Object.keys(pending).length ? 'join_request' : null, lastActivityAtMs: t };
      if (accept === true) {
        if (members(s).length >= MAX_MEMBERS) throw new OrderError('resource-exhausted', 'This table is full.');
        fields.members = [...members(s), joiner];
        fields.memberNames = { ...obj(s.memberNames), [joiner]: cleanName(req.name) || 'Guest' };
      } else {
        fields.refusedJoins = { ...obj(s.refusedJoins), [joiner]: t };
      }
      tx.update(ref, fields);
      logEvent(tx, ref, accept === true ? 'join_accepted' : 'join_refused', who(caller), t, { phone: joiner });
      return { done: true, accepted: accept === true };
    });
  }

  /** The owner or staff take someone off the tab (their rounds stay on it). */
  async function removeMember({ caller, rid, sessionId, phone }) {
    const r = checkRid(rid);
    const sid = checkId(sessionId);
    const target = String(phone || '');
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const owner = caller?.phone_number && String(caller.phone_number) === s.ownerPhone;
      if (!isStaff(caller, r) && !owner) throw new OrderError('permission-denied', 'Only the person who opened the tab, or the staff, can do this.');
      if (target === s.ownerPhone) throw new OrderError('failed-precondition', 'The person who opened the tab cannot be removed.');
      if (!isMember(s, target)) return { removed: false };
      const names = { ...obj(s.memberNames) };
      delete names[target];
      tx.update(ref, { members: members(s).filter((p) => p !== target), memberNames: names, lastActivityAtMs: t });
      logEvent(tx, ref, 'member_removed', who(caller), t, { phone: target });
      return { removed: true };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Approvals and rounds                                                */
  /* ------------------------------------------------------------------ */

  /**
   * The diners' copies (customers/{phone}.pastOrders) that the staff apps'
   * order lists read. Read them inside the transaction before any write,
   * then write the same change there as on the orders with patchCopies().
   */
  const readCopies = (tx, rid, orders) => readCustomers(tx, rid, [...new Set(orders.map((o) => String(o?.phone || '')).filter(Boolean))]);
  const patchCopies = (tx, customerSnaps, changes) => {
    for (const snap of customerSnaps) {
      if (!snap.exists || !Array.isArray(snap.data().pastOrders)) continue;
      let changed = false;
      const next = snap.data().pastOrders.map((o) => {
        const fields = changes[String(o?.id)];
        if (!fields) return o;
        changed = true;
        return { ...o, ...fields };
      });
      if (changed) tx.set(snap.ref, { pastOrders: next }, { merge: true });
    }
  };

  /** Releases held rounds to the kitchen: clears tabHold on those orders (and the diners' copies). */
  const releaseHeld = (tx, rid, ids, copies = []) => {
    const fields = { tabHold: null, status: 'Pending' };
    for (const id of ids) tx.set(restRef(rid).collection('orders').doc(id), fields, { merge: true });
    patchCopies(tx, copies, Object.fromEntries(ids.map((id) => [id, fields])));
  };

  /** Staff approve a tab (first order): its held first-order rounds go to the kitchen. */
  async function approveTab({ caller, rid, sessionId }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const sid = checkId(sessionId);
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      if (!ACTIVE.includes(s.status)) throw new OrderError('failed-precondition', 'This tab is closed.');
      const held = Array.isArray(s.heldOrderIds) ? s.heldOrderIds : [];
      const snaps = await Promise.all(held.map((id) => tx.get(restRef(r).collection('orders').doc(id))));
      const releasing = snaps.filter((x) => x.exists && x.data().tabHold === 'first_order');
      const copies = await readCopies(tx, r, releasing.map((x) => x.data()));
      const release = releasing.map((x) => x.id);
      releaseHeld(tx, r, release, copies);
      tx.update(ref, {
        approved: true,
        heldOrderIds: held.filter((id) => !release.includes(id)),
        alert: null,
        approvedBy: who(caller),
        lastActivityAtMs: t,
      });
      logEvent(tx, ref, 'tab_approved', who(caller), t, { released: release });
      return { approved: true, released: release };
    });
  }

  /** Staff approve one held round (over the open-amount limit, or a first order). */
  async function approveRound({ caller, rid, sessionId, orderId }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const sid = checkId(sessionId);
    const oid = checkId(orderId, 'order');
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const oSnap = await tx.get(restRef(r).collection('orders').doc(oid));
      if (!oSnap.exists || oSnap.data().sessionId !== sid) throw new OrderError('not-found', 'We could not find that round.');
      if (!oSnap.data().tabHold) return { released: false };
      const copies = await readCopies(tx, r, [oSnap.data()]);
      releaseHeld(tx, r, [oid], copies);
      const fields = { heldOrderIds: (s.heldOrderIds || []).filter((id) => id !== oid), lastActivityAtMs: t, alert: null };
      // Approving a first order approves the tab too.
      if (oSnap.data().tabHold === 'first_order') fields.approved = true;
      tx.update(ref, fields);
      logEvent(tx, ref, 'round_approved', who(caller), t, { orderId: oid, reason: oSnap.data().tabHold });
      return { released: true };
    });
  }

  /**
   * Takes a round, or one line of it, off the tab. Staff can do this for any
   * round not yet paid; a diner only for their own round still waiting for
   * approval. If the tab already had a bill (not being paid online), the bill
   * is withdrawn and the tab reopens.
   */
  async function cancelTabRound({ caller, rid, sessionId, orderId, lineIndex = null, reason = '' }) {
    const r = checkRid(rid);
    const sid = checkId(sessionId);
    const oid = checkId(orderId, 'order');
    const t = now();
    const line = lineIndex == null || lineIndex === '' ? null : Number(lineIndex);
    if (line != null && (!Number.isInteger(line) || line < 0 || line > 100)) throw new OrderError('invalid-argument', 'Unknown line.');
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const oRef = restRef(r).collection('orders').doc(oid);
      const oSnap = await tx.get(oRef);
      const billSnap = s.billId ? await tx.get(ref.collection('bills').doc(s.billId)) : null;
      if (!oSnap.exists || oSnap.data().sessionId !== sid) throw new OrderError('not-found', 'We could not find that round.');
      const order = oSnap.data();
      const copies = await readCopies(tx, r, [order]);
      const staff = isStaff(caller, r);
      const ownHeld = caller?.phone_number && order.phone === String(caller.phone_number) && order.tabHold;
      if (!staff && !ownHeld) throw new OrderError('permission-denied', 'Please ask the staff to change this round.');
      if (order.paymentStatus !== 'on_tab' || !ORDERING.concat(['billed']).includes(s.status)) {
        throw new OrderError('failed-precondition', 'This round is already settled.');
      }
      if (!countsOnTab(order)) return { cancelled: false };
      const bill = billSnap?.exists ? billSnap.data() : null;
      if (bill && bill.paymentStatus === 'unpaid' && paymentInProgress(bill, t)) {
        throw new OrderError('failed-precondition', 'An online payment has started for this bill. Wait for it, or try again in 30 minutes.');
      }
      const items = Array.isArray(order.items) ? order.items : [];
      let less;
      const fields = {};
      if (line == null) {
        less = round2(liveLines(order).reduce((sum, it) => sum + lineAmount(it), 0));
        Object.assign(fields, { voided: true, status: 'Cancelled', cancelledAt: new Date(t).toISOString(), cancelledBy: who(caller), tabHold: null });
      } else {
        const it = items[line];
        if (!it || it.voided === true) return { cancelled: false };
        less = lineAmount(it);
        const next = items.map((x, i) => (i === line ? { ...x, voided: true, voidedBy: who(caller), voidReason: String(reason || '').slice(0, 120) } : x));
        fields.items = next;
        if (!next.some((x) => x.voided !== true)) Object.assign(fields, { voided: true, status: 'Cancelled', tabHold: null });
      }
      tx.set(oRef, { ...fields, billId: null }, { merge: true });
      patchCopies(tx, copies, { [oid]: { ...fields, billId: null } });
      const sFields = {
        openAmount: round2(Math.max(0, (Number(s.openAmount) || 0) - less)),
        heldOrderIds: fields.voided ? (s.heldOrderIds || []).filter((id) => id !== oid) : (s.heldOrderIds || []),
        lastActivityAtMs: t,
      };
      if (bill && bill.paymentStatus === 'unpaid') {
        tx.update(billSnap.ref, { status: 'superseded', supersededAt: new Date(t).toISOString() });
        for (const id of bill.orderIds || []) if (id !== oid) tx.set(restRef(r).collection('orders').doc(id), { billId: null }, { merge: true });
        Object.assign(sFields, { billId: null, status: 'open' });
      }
      tx.update(ref, sFields);
      logEvent(tx, ref, line == null ? 'round_cancelled' : 'line_voided', who(caller), t, { orderId: oid, line, amount: less, reason: String(reason || '').slice(0, 120) });
      return { cancelled: true, amount: less };
    });
  }

  /** A diner asks for the bill: staff see it on the Tables board. */
  async function requestBill({ caller, rid, sessionId }) {
    const r = checkRid(rid);
    const sid = checkId(sessionId);
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      requireMemberOrStaff(s, caller, r);
      if (!ORDERING.includes(s.status)) return { status: s.status };
      tx.update(ref, { status: 'bill_requested', billRequestedAt: new Date(t).toISOString(), alert: 'bill_requested', lastActivityAtMs: t });
      logEvent(tx, ref, 'bill_requested', who(caller), t);
      return { status: 'bill_requested' };
    });
  }

  /* ------------------------------------------------------------------ */
  /* The bill                                                            */
  /* ------------------------------------------------------------------ */

  /**
   * ONE computeBill over every line still on the tab, at the prices saved when
   * each round was ordered (combos at their combo price). The orders are
   * locked with billId. Asking again with nothing changed returns the same
   * bill; a different method (Cash rounds off) replaces an unpaid bill that
   * no online payment has started on.
   */
  async function createBill({ caller, rid, sessionId, paymentMethod = 'Online' }) {
    const r = checkRid(rid);
    const sid = checkId(sessionId);
    if (!engine.PAYMENT_METHODS.includes(paymentMethod)) throw new OrderError('invalid-argument', 'Choose a payment method.');
    const config = await readBillingConfig(restRef(r), engine);
    const t = now();
    const result = await db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const role = requireMemberOrStaff(s, caller, r);
      if (s.status === 'paid') return { billId: s.billId, already: 'paid' };
      if (!['open', 'bill_requested', 'billed'].includes(s.status)) throw new OrderError('failed-precondition', 'This tab is closed.');
      const ids = Array.isArray(s.orderIds) ? s.orderIds : [];
      const snaps = await Promise.all(ids.map((id) => tx.get(restRef(r).collection('orders').doc(id))));
      const oldSnap = s.billId ? await tx.get(ref.collection('bills').doc(s.billId)) : null;
      const orders = snaps.filter((x) => x.exists && countsOnTab(x.data())).map((x) => ({ id: x.id, ...x.data() }));
      if (orders.some((o) => o.tabHold)) throw new OrderError('failed-precondition', 'Some rounds are waiting for the staff to approve them. Please ask the staff.');
      const lines = [];
      for (const o of orders) {
        for (const it of liveLines(o)) {
          lines.push({
            ...it, orderId: o.id, round: Number(o.round) || 0, orderedByName: o.orderedByName || '',
          });
        }
      }
      if (!lines.length) throw new OrderError('failed-precondition', 'There is nothing on this tab to pay for yet.');
      const orderIds = orders.map((o) => o.id);
      const old = oldSnap?.exists ? oldSnap.data() : null;
      const sameOrders = old && old.orderIds?.length === orderIds.length && orderIds.every((id) => old.orderIds.includes(id))
        && old.linesKey === linesKey(lines);
      if (old && old.paymentStatus === 'unpaid' && old.status === 'open' && sameOrders && old.paymentMethod === paymentMethod) {
        return { billId: old.billId, bill: old };
      }
      if (old && old.paymentStatus === 'unpaid' && paymentInProgress(old, t)) {
        throw new OrderError('failed-precondition', 'An online payment has started for this bill. Please finish it, or try again in 30 minutes.');
      }
      if (old && old.paymentStatus === 'paid') return { billId: old.billId, already: 'paid' };

      const bill = engine.computeBill(lines, config, { paymentMethod, source: 'customer' });
      const n = (Number(s.billCount) || 0) + 1;
      const billId = `${sid}-B${n}`.slice(-100);
      const comboSavings = round2(lines.reduce((sum, it) => sum + (Number(it.combo?.discountUnit) || 0) * (Number(it.quantity) || 0), 0));
      const record = {
        billId,
        sessionId: sid,
        rid: r,
        tableNo: s.tableNo,
        placedBy: 'server',
        status: 'open',
        paymentStatus: 'unpaid',
        paymentMethod,
        orderIds,
        phones: [...new Set(orders.map((o) => String(o.phone || '')).filter(Boolean))],
        items: lines,
        linesKey: linesKey(lines),
        subtotal: bill.itemsSubtotal,
        taxes: round2(bill.total - bill.itemsSubtotal),
        total: bill.total,
        platformFee: bill.platformFee,
        platformFeeTax: bill.platformFeeTax || 0,
        restaurantAmount: bill.restaurantAmount,
        bill: billFields(bill),
        ...(comboSavings > 0 ? { comboSavings } : {}),
        createdAt: new Date(t).toISOString(),
        createdAtMs: t,
        createdBy: role === 'staff' ? who(caller) : String(caller.phone_number),
      };
      if (old && old.paymentStatus === 'unpaid') tx.update(oldSnap.ref, { status: 'superseded', supersededAt: record.createdAt, supersededBy: billId });
      tx.set(ref.collection('bills').doc(billId), record);
      for (const id of orderIds) tx.set(restRef(r).collection('orders').doc(id), { billId }, { merge: true });
      tx.update(ref, { status: 'billed', billId, billCount: n, lastActivityAtMs: t, alert: s.alert === 'bill_requested' ? null : s.alert || null });
      logEvent(tx, ref, 'bill_created', who(caller), t, { billId, total: bill.total, paymentMethod });
      return { billId, bill: record };
    });
    if (result.already) throw new OrderError('failed-precondition', 'This tab is already paid.');
    return { billId: result.billId, bill: publicBill(result.bill) };
  }

  /** Staff settle the tab at the counter (Cash or Card). Dues written once per bill. */
  async function markBillPaid({ caller, rid, sessionId, billId = null, paymentMethod }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const sid = checkId(sessionId);
    if (paymentMethod !== 'Cash' && paymentMethod !== 'Card') throw new OrderError('invalid-argument', 'Choose Cash or Card.');
    let bid = billId ? checkId(billId, 'bill') : null;
    if (!bid) bid = (await createBill({ caller, rid: r, sessionId: sid, paymentMethod })).billId;
    const config = await readBillingConfig(restRef(r), engine);
    const t = now();
    const owedRef = dues.duesRef(db, r, bid);

    const outcome = await db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const bRef = ref.collection('bills').doc(bid);
      const [bSnap, owedSnap] = await Promise.all([tx.get(bRef), tx.get(owedRef)]);
      if (!bSnap.exists) return { error: 'not-found' };
      const b = bSnap.data();
      const customerSnaps = await readCustomers(tx, r, b.phones);
      const invoice = await prepareInvoice(tx, restRef(r), config, engine, t);
      if (b.paymentStatus === 'paid') return { bill: b, already: true };
      if (b.status !== 'open' || s.billId !== bid) return { error: 'stale' };
      const rebill = b.paymentMethod !== paymentMethod;
      const nb = rebill ? engine.computeBill(b.items || [], config, { paymentMethod, source: 'customer' }) : null;
      const paidAt = new Date(t).toISOString();
      const fields = {
        paymentMethod,
        paymentStatus: 'paid',
        status: 'paid',
        paidAt,
        paidVia: 'staff',
        markedPaidBy: who(caller),
        ...(nb ? {
          subtotal: nb.itemsSubtotal,
          taxes: round2(nb.total - nb.itemsSubtotal),
          total: nb.total,
          platformFee: nb.platformFee,
          platformFeeTax: nb.platformFeeTax || 0,
          restaurantAmount: nb.restaurantAmount,
          bill: billFields(nb),
        } : {}),
        ...invoice.assign(b),
      };
      tx.update(bRef, fields);
      const updated = { ...b, ...fields };
      markTabPaid(tx, { rid: r, sessionRef: ref, bill: updated, customerSnaps, fields: { paymentMethod, paidAt, paidVia: 'staff' }, t, by: who(caller) });
      dues.writeDuesOnce(tx, owedRef, owedSnap, dues.duesRecord({
        rid: r, orderId: bid, order: updated, method: paymentMethod, source: 'customer', at: t, extra: { billId: bid, sessionId: sid },
      }));
      return { bill: updated };
    });
    if (outcome.error === 'not-found') throw new OrderError('not-found', 'We could not find that bill.');
    if (outcome.error === 'stale') throw new OrderError('failed-precondition', 'This bill was replaced. Please open the tab again.');
    return { billId: bid, bill: publicBill(outcome.bill) };
  }

  /** Staff close a tab: paid, or with nothing on it. The table is free again. */
  async function closeSession({ caller, rid, sessionId }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const sid = checkId(sessionId);
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const kRef = keyRef(r, s.tableNo);
      const kSnap = await tx.get(kRef);
      if (['closed', 'walkout', 'abandoned'].includes(s.status)) return { status: s.status };
      if (s.status !== 'paid' && (Number(s.openAmount) || 0) > 0) {
        throw new OrderError('failed-precondition', 'This tab still has unpaid rounds. Settle the bill, cancel the rounds, or mark a walkout.');
      }
      tx.update(ref, { status: 'closed', closedAt: new Date(t).toISOString(), closedAtMs: t, closedBy: who(caller), alert: null });
      if (kSnap.exists && kSnap.data().activeSessionId === sid) tx.update(kRef, { activeSessionId: null });
      logEvent(tx, ref, 'closed', who(caller), t);
      return { status: 'closed' };
    });
  }

  /** Staff: the diners left without paying. The rounds stay unpaid, flagged; the table is freed. */
  async function markWalkout({ caller, rid, sessionId, note = '' }) {
    const r = checkRid(rid);
    requireStaff(caller, r);
    const sid = checkId(sessionId);
    const t = now();
    return db.runTransaction(async (tx) => {
      const { ref, s } = await readSession(tx, r, sid);
      const kRef = keyRef(r, s.tableNo);
      const kSnap = await tx.get(kRef);
      const bSnap = s.billId ? await tx.get(ref.collection('bills').doc(s.billId)) : null;
      if (!ACTIVE.includes(s.status) || s.status === 'paid') throw new OrderError('failed-precondition', 'Only an unpaid open tab can be marked as a walkout.');
      const at = new Date(t).toISOString();
      for (const id of s.orderIds || []) {
        tx.set(restRef(r).collection('orders').doc(id), { walkout: true, walkoutAt: at }, { merge: true });
      }
      if (bSnap?.exists && bSnap.data().paymentStatus === 'unpaid') tx.update(bSnap.ref, { status: 'walkout' });
      tx.update(ref, { status: 'walkout', walkoutAt: at, closedAtMs: t, walkoutBy: who(caller), walkoutNote: String(note || '').slice(0, 200), alert: null });
      if (kSnap.exists && kSnap.data().activeSessionId === sid) tx.update(kRef, { activeSessionId: null });
      logEvent(tx, ref, 'walkout', who(caller), t, { amount: Number(s.openAmount) || 0 });
      return { status: 'walkout', unpaid: Number(s.openAmount) || 0 };
    });
  }

  /* ------------------------------------------------------------------ */
  /* The watcher (every 2 hours)                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Alerts staff about idle and long-open tabs, expires old join requests
   * and online payments that never finished (so the bill can be made again),
   * closes paid tabs after a while, and marks ghost tabs (nothing ordered)
   * abandoned so the table is free.
   */
  async function runTabWatcher() {
    const t = now();
    const snap = await db.collectionGroup('tableSessions').where('status', 'in', ACTIVE).get();
    const dinings = new Map();
    const summary = { checked: 0, alerts: 0, joinsExpired: 0, paymentsExpired: 0, abandoned: 0, closed: 0 };
    for (const doc of snap.docs) {
      const rid = doc.ref.parent.parent.id;
      if (!dinings.has(rid)) dinings.set(rid, await readDiningFor(rid));
      const dining = dinings.get(rid);
      summary.checked += 1;
      // eslint-disable-next-line no-await-in-loop
      const did = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(doc.ref);
        const s = fresh.data();
        if (!s || !ACTIVE.includes(s.status)) return {};
        const kRef = keyRef(rid, s.tableNo);
        const kSnap = await tx.get(kRef);
        const bSnap = s.billId ? await tx.get(doc.ref.collection('bills').doc(s.billId)) : null;
        const out = {};
        const fields = {};
        const freeTable = () => { if (kSnap.exists && kSnap.data().activeSessionId === doc.id) tx.update(kRef, { activeSessionId: null }); };
        const last = Number(s.lastActivityAtMs || s.openedAtMs || 0);
        const opened = Number(s.openedAtMs || 0);

        if (s.status === 'paid') {
          if (t - last > PAID_CLOSE_MS) {
            tx.update(doc.ref, { status: 'closed', closedAt: new Date(t).toISOString(), closedAtMs: t, closedBy: 'watcher', alert: null });
            freeTable();
            logEvent(tx, doc.ref, 'closed', 'watcher', t);
            out.closed = 1;
          }
          return out;
        }

        // Nothing ever ordered: a ghost tab once idle for 2 hours (or past autoCloseHours).
        const nothing = !(Number(s.rounds) > 0) && !(Number(s.openAmount) > 0);
        if (nothing && (t - last > GHOST_MS || t - opened > dining.autoCloseHours * 3600000)) {
          tx.update(doc.ref, { status: 'abandoned', closedAtMs: t, abandonedAt: new Date(t).toISOString(), alert: null });
          freeTable();
          logEvent(tx, doc.ref, 'abandoned', 'watcher', t);
          out.abandoned = 1;
          return out;
        }

        const pending = { ...obj(s.pendingJoins) };
        let expired = 0;
        for (const [p, req] of Object.entries(pending)) {
          if (t - Number(req?.atMs || 0) > JOIN_EXPIRE_MS) { delete pending[p]; expired += 1; }
        }
        if (expired) { fields.pendingJoins = pending; out.joinsExpired = expired; }

        const b = bSnap?.exists ? bSnap.data() : null;
        if (b && b.paymentStatus === 'unpaid' && b.razorpayOrderId && !paymentInProgress(b, t)) {
          tx.update(bSnap.ref, {
            razorpayOrderId: null,
            razorpayAmountMinor: null,
            previousRazorpayOrders: [
              ...(Array.isArray(b.previousRazorpayOrders) ? b.previousRazorpayOrders : []),
              { id: b.razorpayOrderId, amountMinor: b.razorpayAmountMinor ?? null },
            ].slice(-10),
          });
          out.paymentsExpired = 1;
        }

        let alert = s.alert || null;
        if (Object.keys(pending).length === 0 && alert === 'join_request') alert = null;
        if (!alert || alert === 'idle') {
          if (t - opened > dining.autoCloseHours * 3600000) alert = 'auto_close_due';
          else if (t - opened > dining.longOpenHours * 3600000) alert = 'long_open';
          else if (t - last > dining.idleAlertMinutes * 60000) alert = 'idle';
        }
        if (alert !== (s.alert || null)) { fields.alert = alert; if (alert) out.alerts = 1; }
        if (Object.keys(fields).length) tx.update(doc.ref, fields);
        return out;
      });
      for (const [k, v] of Object.entries(did)) summary[k] += v;
    }
    return summary;
  }

  /* ------------------------------------------------------------------ */
  /* Shared with placeOrder and onlinePayment                            */
  /* ------------------------------------------------------------------ */

  /** Reads the customers docs of a bill's diners (inside a transaction, before writes). */
  async function readCustomers(tx, rid, phones) {
    const list = (Array.isArray(phones) ? phones : []).map(String).filter((p) => p && !p.includes('/')).slice(0, MAX_MEMBERS);
    const snaps = await Promise.all(list.map((p) => tx.get(restRef(rid).collection('customers').doc(p))));
    return snaps;
  }

  /**
   * Inside a transaction (after all reads): the tab's bill is paid. Marks each
   * order in it paid (settledBillId), the diners' copies too, and the tab paid.
   */
  function markTabPaid(tx, { rid, sessionRef: ref, bill, customerSnaps, fields, t, by }) {
    const orderFields = { ...fields, paymentStatus: 'paid', settledBillId: bill.billId };
    for (const id of bill.orderIds || []) tx.set(restRef(rid).collection('orders').doc(id), orderFields, { merge: true });
    for (const snap of customerSnaps || []) {
      if (!snap.exists || !Array.isArray(snap.data().pastOrders)) continue;
      const list = snap.data().pastOrders;
      let changed = false;
      const next = list.map((o) => {
        if (!(bill.orderIds || []).includes(String(o?.id))) return o;
        changed = true;
        return { ...o, ...orderFields };
      });
      if (changed) tx.set(snap.ref, { pastOrders: next }, { merge: true });
    }
    tx.update(ref, { status: 'paid', paidAt: new Date(t).toISOString(), paidAtMs: t, lastActivityAtMs: t, openAmount: 0, alert: null });
    logEvent(tx, ref, 'paid', by, t, { billId: bill.billId, total: bill.total, method: fields.paymentMethod });
  }

  return {
    getTableQrKeys,
    openOrJoinTable,
    answerJoin,
    removeMember,
    approveTab,
    approveRound,
    cancelTabRound,
    requestBill,
    createBill,
    markBillPaid,
    closeSession,
    markWalkout,
    runTabWatcher,
    // for onlinePayment.js
    readCustomers,
    markTabPaid,
  };
}

/** Changes when any line changes (a void), so an old bill is never reused. */
function linesKey(lines) {
  return crypto.createHash('sha256').update(JSON.stringify(lines.map((l) => [l.orderId, l.id, l.quantity, l.effectivePrice ?? l.price, l.voided === true]))).digest('hex').slice(0, 24);
}

/** The bill as diners and staff see it. */
function publicBill(b) {
  if (!b) return null;
  const { phones: _p, linesKey: _k, ...rest } = b;
  return rest;
}

module.exports = {
  createTabService, readDining, tableMode, DINING_DEFAULTS, ACTIVE, ORDERING, liveLines, lineAmount, countsOnTab, publicBill,
};
