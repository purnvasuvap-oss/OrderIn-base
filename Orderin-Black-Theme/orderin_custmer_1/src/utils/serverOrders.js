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
export async function placeOrderOnServer({ app, rid, cartItems, paymentMethod, tableNo, confirmFirst = false, clientCaps = null, sessionId = null }) {
  const fn = orderFunction(app, "placeOrder");
  return savedOrder(await fn({
    rid,
    items: cartToOrderItems(cartItems),
    paymentMethod: paymentMethod || "",
    tableNo: String(tableNo || "1"),
    ...(confirmFirst ? { confirmFirst: true } : {}),
    // A round on a pay-later table tab (Maroon): no payment method; the tab is paid at the end.
    ...(sessionId ? { sessionId: String(sessionId) } : {}),
    // What this app can show (Maroon: ['combos']). Apps that don't send it
    // are refused combo orders by the server, so they never show a wrong price.
    ...(Array.isArray(clientCaps) && clientCaps.length ? { clientCaps: clientCaps.map(String) } : {}),
  }));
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
 * The diner backs out before paying: the server cancels their unpaid
 * order(s) (one order, or all of them when orderId is empty).
 */
export async function cancelUnpaidOrdersOnServer({ app, rid, orderId = null }) {
  const fn = orderFunction(app, "cancelUnpaidOrders");
  const res = await fn({ rid, ...(orderId ? { orderId: String(orderId) } : {}) });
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
