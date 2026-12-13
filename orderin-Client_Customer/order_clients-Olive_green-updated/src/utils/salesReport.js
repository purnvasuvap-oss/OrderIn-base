// GENERATED from shared/staff/features/utils/salesReport.js by scripts/sync-shared.js. Do not edit this copy.

// Sales numbers for the staff Reports page. Source:
// shared/staff/features/utils/salesReport.js (run scripts/sync-shared.js).
// Same sale rule as the dashboard (utils/dashboardSales.js): paid, manual or
// on a tab, and not rejected or cancelled.
import { countsAsDashboardSale, dashboardOrderAmount, isVoidOrder } from "./dashboardSales";

const DAY = 24 * 60 * 60 * 1000;

export const toDate = (ts) => {
  if (!ts) return null;
  const d = typeof ts?.toDate === "function" ? ts.toDate()
    : typeof ts === "object" && typeof ts.seconds === "number" ? new Date(ts.seconds * 1000)
    : ts instanceof Date ? ts : new Date(ts);
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

export const orderTime = (o) => toDate(o?.createdAt) || toDate(o?.createdAtMs) || toDate(o?.timestamp) || toDate(o?.time);

/** Start of the range: "today" (midnight), "7d" or "30d" (that many days incl. today). */
export function rangeStart(range, now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "7d") return new Date(midnight.getTime() - 6 * DAY);
  if (range === "30d") return new Date(midnight.getTime() - 29 * DAY);
  return midnight;
}

const paymentLabel = (o) => {
  const raw = String(o?.paymentMethod || o?.PaymentMethod || o?.paidVia || o?.paymentType || o?.paymentStatus || "").toLowerCase();
  if (/upi|online|razorpay|card/.test(raw)) return /card/.test(raw) ? "Card" : "Online";
  if (/cash/.test(raw)) return "Cash";
  if (/tab/.test(raw)) return "Tab";
  if (/manual/.test(raw)) return "Counter";
  return "Other";
};

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Totals for orders placed from `from` until `now`: sales count and revenue,
 * average order, cancelled count, top items by quantity and revenue by payment.
 */
export function summarizeSales(orders = [], from, now = new Date()) {
  const out = { count: 0, revenue: 0, average: 0, cancelled: 0, topItems: [], byPayment: [] };
  const items = new Map();
  const pay = new Map();
  for (const o of orders || []) {
    const when = orderTime(o);
    if (!when || when < from || when > now) continue;
    if (isVoidOrder(o)) { out.cancelled += 1; continue; }
    if (!countsAsDashboardSale(o)) continue;
    const amount = dashboardOrderAmount(o);
    out.count += 1;
    out.revenue += amount;
    const p = paymentLabel(o);
    pay.set(p, (pay.get(p) || 0) + amount);
    for (const it of Array.isArray(o.items) ? o.items : []) {
      const name = String(it?.name || it?.itemName || "").trim();
      if (!name) continue;
      const qty = Number(it.quantity ?? it.qty ?? 1) || 1;
      items.set(name, (items.get(name) || 0) + qty);
    }
  }
  out.revenue = round2(out.revenue);
  out.average = out.count ? round2(out.revenue / out.count) : 0;
  out.topItems = [...items].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([name, qty]) => ({ name, qty }));
  out.byPayment = [...pay].sort((a, b) => b[1] - a[1]).map(([method, amount]) => ({ method, amount: round2(amount) }));
  return out;
}
