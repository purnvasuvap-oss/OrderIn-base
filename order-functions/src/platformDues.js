'use strict';

/**
 * The platform charge on orders the restaurant collects itself (TODO B4).
 *
 * Every order pays the platform charge. Online payments go through Razorpay
 * Route, so OrderIn keeps its share automatically, and the order records it as
 * platformFeeCollected. On Cash and Card the restaurant receives the whole
 * bill, so the server writes what the restaurant owes OrderIn:
 *
 *   platformDues/{rid}_{orderId} = { rid, orderId, method, source, fee,
 *     feeTax, amount, total, currency, status: 'owed', month, createdAt }
 *
 * The document ID is fixed per order, so each order is owed at most once.
 * An admin marks a month settled, which writes platformSettlements/{id} and
 * flips the lines to 'settled'. Optional, off by default: online payouts
 * keep back unsettled dues (reserveDues / settleReservedDues).
 * No browser can read or write these collections (firestore.rules); admins
 * read them through the callables below.
 */
const { OrderError } = require('./errors');

const RID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const IST_MS = 5.5 * 60 * 60 * 1000;
// A reservation for an online payout that never completed is released after this.
const RESERVE_TTL_MS = 48 * 60 * 60 * 1000;
// A payout is never reduced below this (paise/cents).
const MIN_TRANSFER_MINOR = 100;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** "2026-12" in India time. */
const monthOf = (ms) => {
  const d = new Date(ms + IST_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

const duesRef = (db, rid, orderId) => db.collection('platformDues').doc(`${rid}_${orderId}`);

/** OrderIn's share of an order, from the server's own bill. amount = fee + feeTax. */
const feeOf = (order) => {
  const amount = round2(order?.platformFee ?? order?.bill?.platformFee);
  const feeTax = round2(order?.platformFeeTax ?? order?.bill?.platformFeeTax);
  return { amount, fee: round2(amount - feeTax), feeTax };
};

/** The dues line for an order the restaurant was paid for directly. */
const duesRecord = ({ rid, orderId, order, method, source, at, extra = {} }) => {
  const { amount, fee, feeTax } = feeOf(order);
  return {
    rid,
    orderId,
    method: String(method || order?.paymentMethod || ''),
    source: String(source || order?.source || 'customer'),
    fee,
    feeTax,
    amount,
    total: round2(order?.total ?? order?.bill?.total),
    currency: String(order?.bill?.currency || 'INR'),
    status: 'owed',
    month: monthOf(at),
    createdAt: new Date(at).toISOString(),
    createdAtMs: at,
    // A table tab's bill: { billId, sessionId } (orderId is the bill ID then).
    ...extra,
  };
};

/**
 * Inside a transaction, after `snap = await tx.get(ref)`: writes the line
 * only if it is not there yet and there is something owed. True if written.
 */
const writeDuesOnce = (tx, ref, snap, record) => {
  if (snap.exists || !(record.amount > 0)) return false;
  tx.set(ref, record);
  return true;
};

/** Fields an online order gets when it is paid: OrderIn's share went through Route. */
const collectedFields = (order, at) => ({
  platformFeeCollected: feeOf(order).amount,
  platformFeeMonth: monthOf(at),
});

const isOpen = (d, t) => d.status === 'owed'
  || (d.status === 'reserved' && !(t - Number(d.reservedAt || 0) < RESERVE_TTL_MS));

/** One CSV field. */
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Monthly statement for one restaurant, so it can be invoiced. The platform
 * charge and its tax are separate, labelled columns; the charge is never
 * called a tax.
 */
const statementCsv = ({ restaurantName, rid, month, feeLabel = 'Platform charge', taxLabel = 'Tax', lines }) => {
  const rows = [
    ['Statement', `${feeLabel} owed to OrderIn`],
    ['Restaurant', restaurantName || rid],
    ['Restaurant ID', rid],
    ['Month', month],
    [],
    ['Date', 'Order', 'Paid by', 'Order total', feeLabel, `${taxLabel} on ${feeLabel}`, 'Amount owed', 'Status'],
  ];
  let total = 0;
  let open = 0;
  for (const l of lines) {
    rows.push([String(l.createdAt || '').slice(0, 10), l.orderId, l.method, l.total.toFixed(2), l.fee.toFixed(2), l.feeTax.toFixed(2), l.amount.toFixed(2), l.status]);
    total += l.amount;
    if (l.status !== 'settled') open += l.amount;
  }
  rows.push([], ['', '', '', '', '', 'Total', round2(total).toFixed(2), ''], ['', '', '', '', '', 'Still owed', round2(open).toFixed(2), '']);
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
};

/**
 * Online payouts keep back unsettled dues (only when the restaurant has
 * deductDuesFromTransfers on). Reserves whole dues lines, oldest first, up
 * to maxMinor, so two payments can never take the same line.
 * Returns { ids, minor }.
 */
async function reserveDues(db, { rid, orderId, maxMinor, t }) {
  if (!(maxMinor > 0)) return { ids: [], minor: 0 };
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(db.collection('platformDues').where('rid', '==', rid));
    const open = snap.docs
      .filter((d) => isOpen(d.data(), t))
      .sort((a, b) => Number(a.data().createdAtMs || 0) - Number(b.data().createdAtMs || 0));
    const ids = [];
    let minor = 0;
    for (const d of open) {
      const m = Math.round(Number(d.data().amount || 0) * 100);
      if (!(m > 0) || minor + m > maxMinor) continue;
      ids.push(d.id);
      minor += m;
      tx.set(d.ref, { status: 'reserved', reservedFor: `${rid}/${orderId}`, reservedAt: t }, { merge: true });
    }
    return { ids, minor };
  });
}

/** Undoes reserveDues for lines still reserved for this order. */
async function releaseDues(db, { rid, orderId, ids }) {
  if (!ids?.length) return;
  await db.runTransaction(async (tx) => {
    const snaps = await Promise.all(ids.map((id) => tx.get(db.collection('platformDues').doc(id))));
    for (const s of snaps) {
      if (s.exists && s.data().status === 'reserved' && s.data().reservedFor === `${rid}/${orderId}`) {
        tx.set(s.ref, { status: 'owed', reservedFor: null, reservedAt: null }, { merge: true });
      }
    }
  });
}

/**
 * Inside the online-payment transaction: reads the reserved lines (call
 * before any write) and returns a function that writes the settlement.
 */
async function readReservedDues(tx, db, { rid, orderId, ids }) {
  const snaps = ids?.length ? await Promise.all(ids.map((id) => tx.get(db.collection('platformDues').doc(id)))) : [];
  return ({ paymentId, at }) => {
    if (!snaps.length) return null;
    const mine = snaps.filter((s) => s.exists && s.data().status === 'reserved' && s.data().reservedFor === `${rid}/${orderId}`);
    const settlementRef = db.collection('platformSettlements').doc(`route_${paymentId}`);
    const amount = round2(mine.reduce((sum, s) => sum + Number(s.data().amount || 0), 0));
    const months = [...new Set(mine.map((s) => s.data().month))].sort();
    for (const s of mine) {
      tx.set(s.ref, { status: 'settled', settledAt: new Date(at).toISOString(), settlementId: settlementRef.id }, { merge: true });
    }
    tx.set(settlementRef, {
      rid,
      method: 'route_deduction',
      orderId,
      razorpayPaymentId: paymentId,
      amount,
      count: mine.length,
      duesIds: mine.map((s) => s.id),
      months,
      // Lines another payment took meanwhile (only after the 48h expiry): check by hand.
      notSettledIds: snaps.filter((s) => !mine.includes(s)).map((s) => s.id),
      at: new Date(at).toISOString(),
      by: 'server',
    });
    return { settlementId: settlementRef.id, amount };
  };
}

function createPlatformDuesService({ db, now = () => Date.now() }) {
  const requireAdmin = (caller) => {
    if (!caller || caller.admin !== true) throw new OrderError('permission-denied', 'Only an OrderIn admin can do this.');
  };
  const checkMonth = (month) => {
    const m = String(month || monthOf(now()));
    if (!MONTH_RE.test(m)) throw new OrderError('invalid-argument', 'Choose a month like 2026-12.');
    return m;
  };
  const checkRid = (rid) => {
    const r = String(rid || '');
    if (!RID_RE.test(r)) throw new OrderError('invalid-argument', 'Unknown restaurant.');
    return r;
  };

  /**
   * Per restaurant for one month: collected (online, via Route), owed
   * (cash, card, staff and POS orders), settled, and what is still owed.
   */
  async function platformLedger({ caller, month } = {}) {
    requireAdmin(caller);
    const m = checkMonth(month);
    const t = now();
    const restaurants = (await db.collection('Restaurant').get()).docs;
    const [duesSnap, settlementsSnap] = await Promise.all([
      db.collection('platformDues').where('month', '==', m).get(),
      db.collection('platformSettlements').where('months', 'array-contains', m).get(),
    ]);
    const rows = new Map();
    const row = (rid, name = '') => {
      if (!rows.has(rid)) rows.set(rid, { rid, name, collected: 0, collectedOrders: 0, owed: 0, owedOrders: 0, settled: 0, beingDeducted: 0, balance: 0 });
      return rows.get(rid);
    };
    await Promise.all(restaurants.map(async (r) => {
      const x = row(r.id, String(r.data().Restaurant_name || r.data().name || ''));
      const orders = await r.ref.collection('orders').where('platformFeeMonth', '==', m).get();
      for (const o of orders.docs) {
        x.collected += Number(o.data().platformFeeCollected || 0);
        x.collectedOrders += 1;
      }
    }));
    for (const d of duesSnap.docs) {
      const l = d.data();
      const x = row(l.rid);
      x.owed += Number(l.amount || 0);
      x.owedOrders += 1;
      if (l.status === 'settled') x.settled += Number(l.amount || 0);
      else if (l.status === 'reserved' && !isOpen(l, t)) x.beingDeducted += Number(l.amount || 0);
    }
    const out = [...rows.values()]
      .map((x) => ({
        ...x,
        collected: round2(x.collected),
        owed: round2(x.owed),
        settled: round2(x.settled),
        beingDeducted: round2(x.beingDeducted),
        balance: round2(x.owed - x.settled),
      }))
      .filter((x) => x.collectedOrders || x.owedOrders || x.name)
      .sort((a, b) => a.rid.localeCompare(b.rid));
    const settlements = settlementsSnap.docs.map((s) => ({ id: s.id, ...s.data() }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { month: m, rows: out, settlements };
  }

  /** The month's lines for one restaurant, plus a CSV statement. */
  async function platformDuesStatement({ caller, rid, month } = {}) {
    requireAdmin(caller);
    const r = checkRid(rid);
    const m = checkMonth(month);
    const rest = db.collection('Restaurant').doc(r);
    const [restSnap, billingSnap, duesSnap] = await Promise.all([
      rest.get(),
      rest.collection('settings').doc('billing').get(),
      db.collection('platformDues').where('rid', '==', r).where('month', '==', m).get(),
    ]);
    const pf = (billingSnap.exists && billingSnap.data().platformFee) || {};
    const lines = duesSnap.docs.map((d) => d.data())
      .sort((a, b) => Number(a.createdAtMs || 0) - Number(b.createdAtMs || 0))
      .map((l) => ({
        orderId: l.orderId, method: l.method, source: l.source, createdAt: l.createdAt, status: l.status,
        total: round2(l.total), fee: round2(l.fee), feeTax: round2(l.feeTax), amount: round2(l.amount),
      }));
    const restaurantName = restSnap.exists ? String(restSnap.data().Restaurant_name || restSnap.data().name || '') : '';
    const csv = statementCsv({
      restaurantName,
      rid: r,
      month: m,
      feeLabel: String(pf.label || 'Platform charge'),
      taxLabel: String(pf.tax?.label || 'Tax'),
      lines,
    });
    return { rid: r, month: m, restaurantName, lines, csv };
  }

  /** Admin: the restaurant paid what it owed for the month. */
  async function settlePlatformDues({ caller, rid, month, note = '' } = {}) {
    requireAdmin(caller);
    const r = checkRid(rid);
    const m = checkMonth(month);
    const t = now();
    const settlementRef = db.collection('platformSettlements').doc();
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(db.collection('platformDues').where('rid', '==', r).where('month', '==', m));
      const open = snap.docs.filter((d) => isOpen(d.data(), t));
      if (!open.length) return null;
      const amount = round2(open.reduce((s, d) => s + Number(d.data().amount || 0), 0));
      for (const d of open) {
        tx.set(d.ref, { status: 'settled', settledAt: new Date(t).toISOString(), settlementId: settlementRef.id, reservedFor: null, reservedAt: null }, { merge: true });
      }
      tx.set(settlementRef, {
        rid: r,
        method: 'manual',
        months: [m],
        amount,
        count: open.length,
        duesIds: open.map((d) => d.id),
        note: String(note || '').slice(0, 200),
        at: new Date(t).toISOString(),
        by: String(caller.email || caller.uid || 'admin'),
      });
      return { settlementId: settlementRef.id, amount, count: open.length };
    });
    if (!result) throw new OrderError('failed-precondition', 'Nothing is owed for that month.');
    return result;
  }

  return { platformLedger, platformDuesStatement, settlePlatformDues };
}

module.exports = {
  createPlatformDuesService,
  duesRef,
  duesRecord,
  writeDuesOnce,
  collectedFields,
  feeOf,
  monthOf,
  statementCsv,
  reserveDues,
  releaseDues,
  readReservedDues,
  MIN_TRANSFER_MINOR,
  RESERVE_TTL_MS,
};
