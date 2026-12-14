// GENERATED from shared/customer/awaitingOrder.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Confirm-first orders (Green, Maroon, Olive): what the diner's
 * "Awaiting Confirmation" page should do with the latest copy of the order.
 * Source: shared/customer/awaitingOrder.js.
 *
 *   "accepted"  staff accepted it: go to /payments to choose how to pay
 *   "rejected"  staff rejected it (or it was cancelled)
 *   "waiting"   still waiting for the restaurant
 *
 * Accepted means status "Confirmed" (what Accept writes), or, as a safety
 * net, the awaitingConfirmation flag cleared on an unpaid order that wasn't
 * rejected: an older staff tab may write "Preparing" instead of
 * "Confirmed", and the diner must still be able to pay.
 */
const ENDED = ["rejected", "cancelled", "declined"];

export function awaitingOrderState(order) {
  if (!order) return "waiting";
  const status = String(order.status || "Pending").trim().toLowerCase();
  if (ENDED.includes(status)) return "rejected";
  if (status === "confirmed") return "accepted";
  const paymentStatus = String(order.paymentStatus || "unpaid").trim().toLowerCase();
  if (order.awaitingConfirmation === false && paymentStatus === "unpaid") return "accepted";
  return "waiting";
}
