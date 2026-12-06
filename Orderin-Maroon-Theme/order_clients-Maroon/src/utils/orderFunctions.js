// GENERATED from shared/staff/orderFunctions.js by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/staff/orderFunctions.js (synced to src/utils/orderFunctions.js in each staff app).
// Staff calls to order-functions (TODO B4). On when the build sets
// VITE_ORDER_API=server (same as the customer app). The callables check the
// staff sign-in from auth-functions (VITE_STAFF_AUTH=server).
import { getFunctions, httpsCallable, httpsCallableFromURL } from "firebase/functions";

const REGION = "asia-south1";

export const staffServerOrdersEnabled = () =>
  String(import.meta.env?.VITE_ORDER_API || "").trim().toLowerCase() === "server";

export async function callOrderFunction(app, name, data) {
  const fns = getFunctions(app, REGION);
  const base = String(import.meta.env?.VITE_ORDER_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  const fn = base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
  const result = await fn(data);
  return result?.data;
}

/** A counter ("manual") order, priced on the server with the platform charge. */
export const placeStaffOrderOnServer = ({ app, rid, customerName, phone, tableNo, items }) =>
  callOrderFunction(app, "placeStaffOrder", {
    rid,
    customerName: String(customerName || "").trim(),
    phone: String(phone || "").trim(),
    tableNo: String(tableNo || "").trim(),
    items: (items || []).map((it) => ({
      id: String(it.menuId || it.id || ""),
      quantity: Math.max(1, parseInt(it.quantity, 10) || 1),
      instructions: String(it.instructions || ""),
    })),
  });

/** Marks a Cash or Card order paid; the server records the platform charge owed. */
export const markOrderPaidOnServer = ({ app, rid, orderId, paymentMethod }) =>
  callOrderFunction(app, "markOrderPaid", { rid, orderId: String(orderId), paymentMethod });

/** A short message for a failed call. */
export const orderFunctionError = (err) => {
  const code = String(err?.code || "").replace(/^functions\//, "");
  if (code === "permission-denied" && /staff/i.test(String(err?.message))) {
    return "Please log in again as staff (server sign-in) to do this.";
  }
  if (["failed-precondition", "not-found", "invalid-argument", "permission-denied"].includes(code)) return String(err.message);
  return "Could not reach the server. Please try again.";
};
