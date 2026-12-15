// Pure helpers for showing a tab (tested without Firestore).

export const money = (n) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2).replace(/\.00$/, "")}`;

const lineAmount = (it) => (Number(it?.effectivePrice ?? it?.price) || 0) * (Number(it?.quantity) || 0);

/** A round still counts on the tab (not cancelled or voided). */
export const roundCounts = (o) => o && o.voided !== true && String(o.status || "") !== "Cancelled";

/** Rounds in order, each with its live total. */
export const roundsOf = (orders) => (Array.isArray(orders) ? orders : [])
  .filter(Boolean)
  .map((o) => ({
    ...o,
    liveTotal: (Array.isArray(o.items) ? o.items : []).filter((it) => it?.voided !== true).reduce((s, it) => s + lineAmount(it), 0),
  }))
  .sort((a, b) => (Number(a.round) || 0) - (Number(b.round) || 0));

/**
 * The estimate shown on My tab: the dishes at the prices they were ordered
 * at. The final bill (createBill) adds the restaurant's charges and the
 * platform charge once.
 */
export const estimatedTotal = (orders) => roundsOf(orders).filter(roundCounts).reduce((s, o) => s + o.liveTotal, 0);

export const holdText = (hold) => (hold === "first_order"
  ? "Waiting for the staff to open your table"
  : hold === "over_limit" ? "Waiting for staff approval" : "");
