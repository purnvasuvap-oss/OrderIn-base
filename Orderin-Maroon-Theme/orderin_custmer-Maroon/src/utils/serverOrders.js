// GENERATED from shared/customer/serverOrders.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Server-side order placement (order-functions placeOrder).
 * Source: shared/customer/serverOrders.js.
 *
 * Off until the build sets VITE_ORDER_API=server (after order-functions is
 * deployed and diners sign in with VITE_DINER_AUTH=otp). The browser then
 * sends only dish IDs, quantities, options, payment method and table; the
 * server works out prices, the bill and the order number.
 * Optional: VITE_ORDER_FUNCTIONS_BASE_URL if not at the default region URL.
 */
import { getFunctions, httpsCallable, httpsCallableFromURL } from "firebase/functions";

export const serverOrdersEnabled = () =>
  String(import.meta.env?.VITE_ORDER_API || "").trim().toLowerCase() === "server";

const cleanOptions = (list) => (Array.isArray(list) ? list : []).map((o) => ({
  group: String(o?.group ?? ""),
  label: String(o?.label ?? ""),
}));

/**
 * Only what the diner chose; never prices. A combo line (Maroon) sends the
 * combo ID and the diner's picks; the server prices it.
 */
export const cartToOrderItems = (cartItems) =>
  (Array.isArray(cartItems) ? cartItems : []).map((ci) => (ci?.kind === "combo" ? {
    kind: "combo",
    id: String(ci.comboId ?? ci.id ?? ""),
    quantity: Number(ci.quantity) || 0,
    instructions: String(ci.instructions || ""),
    picks: (Array.isArray(ci.picks) ? ci.picks : []).map((p) => ({
      slotId: String(p?.slotId ?? ""),
      itemId: String(p?.itemId ?? ""),
      selectedOptions: cleanOptions(p?.selectedOptions),
    })),
  } : {
    id: String(ci.id ?? ""),
    quantity: Number(ci.quantity) || 0,
    instructions: String(ci.instructions || ""),
    selectedOptions: cleanOptions(ci.selectedOptions),
  }));

const orderFunction = (app, name) => {
  const fns = getFunctions(app, "asia-south1");
  const base = String(import.meta.env?.VITE_ORDER_FUNCTIONS_BASE_URL || "").replace(/\/+$/, "");
  return base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
};

const savedOrder = (res) => {
  const order = res?.data?.order;
  if (!order?.id) throw new Error("The order was not saved. Please try again.");
  return order;
};

/**
 * Places the order on the server and returns the saved order.
 * confirmFirst (Olive): no payment method yet; staff confirm the order first,
 * then the diner picks how to pay with choosePaymentOnServer.
 */
const REQUEST_KEY = "orderin_checkout_request";

const newRequestId = () => {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `chk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/**
 * One id per Checkout attempt, kept in sessionStorage until the order is
 * saved. A second tap, or a retry after a slow reply, sends the same id and
 * the server gives back the first order instead of making another. A
 * different cart (or table, or payment method) gets a new id.
 */
export function checkoutRequestId(signature) {
  const sig = String(signature ?? "");
  try {
    const saved = JSON.parse(sessionStorage.getItem(REQUEST_KEY) || "null");
    if (saved && saved.sig === sig && typeof saved.id === "string" && saved.id) return saved.id;
  } catch { /* fall through to a new id */ }
  const id = newRequestId();
  try { sessionStorage.setItem(REQUEST_KEY, JSON.stringify({ id, sig })); } catch { /* private mode: no reuse */ }
  return id;
}

/** Call once the order is saved, so the next Checkout is a new attempt. */
export function clearCheckoutRequestId() {
  try { sessionStorage.removeItem(REQUEST_KEY); } catch { /* ignore */ }
}

export async function placeOrderOnServer({ app, rid, cartItems, paymentMethod, tableNo, confirmFirst = false, clientCaps = null, sessionId = null }) {
  const fn = orderFunction(app, "placeOrder");
  const items = cartToOrderItems(cartItems);
  const table = String(tableNo || "1");
  const clientRequestId = checkoutRequestId(JSON.stringify([rid, items, paymentMethod || "", table, !!confirmFirst, sessionId || ""]));
  const order = savedOrder(await fn({
    rid,
    clientRequestId,
    items,
    paymentMethod: paymentMethod || "",
    tableNo: table,
    ...(confirmFirst ? { confirmFirst: true } : {}),
    // A round on a pay-later table tab (Maroon): no payment method; the tab is paid at the end.
    ...(sessionId ? { sessionId: String(sessionId) } : {}),
    // What this app can show (Maroon: ['combos']). Apps that don't send it
    // are refused combo orders by the server, so they never show a wrong price.
    ...(Array.isArray(clientCaps) && clientCaps.length ? { clientCaps: clientCaps.map(String) } : {}),
  }));
  clearCheckoutRequestId();
  return order;
}

/** Any other order-functions callable (Maroon table tabs): returns the reply's data. */
export async function callOrderFunction(app, name, data) {
  const res = await orderFunction(app, name)(data);
  return res?.data;
}

/** Olive: sets the payment method of a confirmed order; the server redoes the bill. */
export async function choosePaymentOnServer({ app, rid, orderId, paymentMethod }) {
  const fn = orderFunction(app, "choosePayment");
  return savedOrder(await fn({ rid, orderId, paymentMethod }));
}

/** Cash/Card: the server checks the code the cashier read out and marks the order paid. */
export async function confirmCounterCodeOnServer({ app, rid, orderId, code }) {
  const fn = orderFunction(app, "confirmCounterCode");
  return savedOrder(await fn({ rid, orderId, code: String(code || "") }));
}

/**
 * The order this diner is in the middle of paying for, if any: the counter
 * code page, the awaiting page or Checkout saved its id.
 */
export function currentPendingOrderId() {
  try {
    return sessionStorage.getItem("pendingOrderId")
      || localStorage.getItem("orderin_countercode_orderId")
      || localStorage.getItem("orderin_awaiting_orderId")
      || null;
  } catch {
    return null;
  }
}

/**
 * The diner backs out before paying: the server cancels that one unpaid
 * order. With no order id nothing is cancelled (the server refuses too).
 */
export async function cancelUnpaidOrdersOnServer({ app, rid, orderId = null }) {
  if (!orderId) return [];
  const fn = orderFunction(app, "cancelUnpaidOrders");
  const res = await fn({ rid, orderId: String(orderId) });
  return Array.isArray(res?.data?.cancelled) ? res.data.cancelled : [];
}

/** Keeps the same browser-side records the old flow kept (counter code, refresh recovery). */
export function rememberServerOrder(order, phoneNumber, restaurantId) {
  try {
    if (order.verificationCode) {
      sessionStorage.setItem("pendingVerificationCode", order.verificationCode);
      localStorage.setItem("pendingVerificationCode", order.verificationCode);
    } else {
      sessionStorage.removeItem("pendingVerificationCode");
      localStorage.removeItem("pendingVerificationCode");
    }
    const backup = JSON.stringify({ phoneNumber, restaurantId, order });
    sessionStorage.setItem("pendingOrderForFirestore", backup);
    localStorage.setItem("pendingOrderForFirestore", backup);
  } catch {
    /* storage full or blocked: the order is saved on the server anyway */
  }
}
