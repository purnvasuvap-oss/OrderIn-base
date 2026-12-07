// GENERATED from shared/staff/counterCodes.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Cash/Card counter codes kept by the server (order-functions), behind
 * VITE_ORDER_API=server.
 *
 * The server writes each code to Restaurant/{id}/counterCodes/{orderId},
 * which only staff can read, instead of into the diner's own record. Staff
 * screens keep showing the code next to the order: this watches that
 * collection alongside the orders and re-runs the screen's handler when a
 * code arrives or is used up.
 *
 * Orders come from Restaurant/{id}/orders (TODO F2), grouped per phone in
 * the shape the screens were written for (see orderSource.js).
 */
import { collection, onSnapshot } from "firebase/firestore";
import { onOrdersByCustomer } from "./orderSource";

const codes = new Map();

export const serverCounterCodesEnabled = () =>
  String(import.meta.env?.VITE_ORDER_API || "").trim().toLowerCase() === "server";

/** The code for an order, or "" if there is none (or the flag is off). */
export const counterCodeFor = (orderId) => codes.get(String(orderId ?? "")) || "";

/**
 * Live orders grouped per customer (as onSnapshot(customersRef) used to
 * give), plus counter codes. customersRef is Restaurant/{id}/customers.
 */
export function onSnapshotWithCounterCodes(customersRef, next, error) {
  const restaurantRef = customersRef.parent;
  if (!serverCounterCodesEnabled()) return onOrdersByCustomer(restaurantRef, next, error);
  let last = null;
  const stopOrders = onOrdersByCustomer(restaurantRef, (snap) => {
    last = snap;
    next(snap);
  }, error);
  const stopCodes = onSnapshot(collection(customersRef.parent, "counterCodes"), (snap) => {
    codes.clear();
    snap.forEach((d) => codes.set(d.id, String(d.data()?.code ?? "")));
    if (last) next(last);
  }, (err) => console.warn("Counter codes unavailable:", err?.code || err));
  return () => {
    stopOrders();
    stopCodes();
  };
}
