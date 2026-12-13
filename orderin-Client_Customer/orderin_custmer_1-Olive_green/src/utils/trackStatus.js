// GENERATED from shared/customer/trackStatus.js by scripts/sync-shared.js. Do not edit this copy.

// Shared by every diner app (source: shared/customer/trackStatus.js; run scripts/sync-shared.js).

const PAID = new Set(["paid", "captured", "success", "completed"]);

/**
 * What Order Track shows for one order from the diner's pastOrders.
 * `status` drives the icon and colour (Pending, Paid, Preparing, Ready,
 * Delivered); `label` is the sentence the diner reads. A paid order the
 * kitchen has not started says so, instead of a bare "Pending".
 */
export function trackStatus(order) {
  const s = String(order?.status || "pending").toLowerCase().trim();
  const paid = PAID.has(String(order?.paymentStatus || "").toLowerCase().trim()) || Boolean(order?.paidAt) || s === "paid";
  if (s === "preparing") return { status: "Preparing", label: "Preparing your order" };
  if (s === "ready") return { status: "Ready", label: "Ready" };
  if (s === "delivered" || s === "served") return { status: "Delivered", label: "Delivered" };
  if (paid) return { status: "Paid", label: "Paid · Waiting for kitchen to start" };
  if (s === "confirmed" || s === "accepted") return { status: "Pending", label: "Confirmed · Waiting for kitchen to start" };
  return { status: "Pending", label: "Order placed · Waiting for the restaurant" };
}
