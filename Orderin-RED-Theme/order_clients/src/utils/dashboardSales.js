// GENERATED from shared/staff/dashboardSales.js by scripts/sync-shared.js. Do not edit this copy.

// cspell:ignore declin
// Today's numbers on the staff dashboard. Shared by every staff app (source:
// shared/staff/dashboardSales.js; run scripts/sync-shared.js).
//
// Revenue and "Orders Today" use ONE rule, so the dashboard can never show
// "₹698 / 0 orders" again: an order counts when it is paid, manual or on a
// tab, and was not rejected or cancelled. The amount is the order's total,
// the same figure Finance EARNINGS uses (totalCost, total, bill.total, then
// subtotal + tax).

const SALE_PAYMENT = new Set(["paid", "manual", "on_tab", "tab"]);
const VOID_STATUS = /reject|cancel|declin|void|refund/;
const FINISHED_STATUS = /deliver|served|complete/;

const toDate = (ts) => {
  if (!ts) return null;
  const d = typeof ts?.toDate === "function" ? ts.toDate()
    : typeof ts === "object" && typeof ts.seconds === "number" ? new Date(ts.seconds * 1000)
    : ts instanceof Date ? ts : new Date(ts);
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const isSameDay = (d, now) =>
  d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();

export const isVoidOrder = (order) => VOID_STATUS.test(String(order?.status || "").toLowerCase());

export const countsAsDashboardSale = (order) =>
  !!order && !isVoidOrder(order) && SALE_PAYMENT.has(String(order.paymentStatus || "").toLowerCase());

export const dashboardOrderAmount = (order) =>
  Number(order?.totalCost) ||
  Number(order?.total) ||
  Number(order?.bill?.total) ||
  (Number(order?.subtotal) || 0) + (Number(order?.tax) || 0);

export function summarizeTodaysSales(orders = [], now = new Date()) {
  const out = { revenue: 0, count: 0, waitingAmount: 0, waitingCount: 0 };
  for (const order of orders || []) {
    const when = toDate(order?.timestamp);
    if (!when || !isSameDay(when, now)) continue;
    if (countsAsDashboardSale(order)) {
      out.revenue += dashboardOrderAmount(order);
      out.count += 1;
    } else if (!isVoidOrder(order) && String(order?.paymentStatus || "").toLowerCase() === "unpaid") {
      out.waitingAmount += dashboardOrderAmount(order);
      out.waitingCount += 1;
    }
  }
  out.revenue = Math.round(out.revenue * 100) / 100;
  out.waitingAmount = Math.round(out.waitingAmount * 100) / 100;
  return out;
}

/**
 * An occupied table whose latest order was delivered/served more than
 * `hours` ago: suggest freeing it. Only a hint; nothing is freed automatically.
 */
export function shouldSuggestFreeing(order, now = new Date(), hours = 3) {
  if (!order || !FINISHED_STATUS.test(String(order.status || "").toLowerCase())) return false;
  const when = toDate(order.timestamp);
  return !!when && now.getTime() - when.getTime() > hours * 60 * 60 * 1000;
}
