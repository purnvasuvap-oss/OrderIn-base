// GENERATED from shared/customer/serverOrders.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach } from "vitest";

const calls = [];
let reply = null;
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_f, name) => async (data) => { calls.push({ name, data }); return { data: reply }; }),
  httpsCallableFromURL: vi.fn(),
}));

const { serverOrdersEnabled, cartToOrderItems, placeOrderOnServer, choosePaymentOnServer, confirmCounterCodeOnServer, cancelUnpaidOrdersOnServer, currentPendingOrderId, rememberServerOrder, callOrderFunction } = await import("./serverOrders.js");

describe("server orders", () => {
  beforeEach(() => { calls.length = 0; sessionStorage.clear(); localStorage.clear(); });

  it("is off unless VITE_ORDER_API=server", () => {
    expect(serverOrdersEnabled()).toBe(false);
  });

  it("sends no prices", () => {
    const items = cartToOrderItems([{ id: "dosa", name: "Dosa", price: "80", effectivePrice: 1, quantity: 2, instructions: "crispy",
      selectedOptions: [{ group: "Size", label: "Large", price: 20 }] }]);
    expect(items).toEqual([{ id: "dosa", quantity: 2, instructions: "crispy", selectedOptions: [{ group: "Size", label: "Large" }] }]);
    expect(JSON.stringify(items)).not.toMatch(/price/i);
  });

  it("a combo line sends the combo and the picks, never a price", () => {
    const items = cartToOrderItems([{
      kind: "combo", id: "party", comboId: "party", cartKey: "combo:party:x", name: "Party Combo", price: 699, effectivePrice: 699,
      quantity: 2, instructions: "", combo: { originalUnit: 836, discountUnit: 137 },
      picks: [{ slotId: "drinks", itemId: "coke", selectedOptions: [{ group: "Ice", label: "No ice", price: 5 }] }],
    }]);
    expect(items).toEqual([{
      kind: "combo", id: "party", quantity: 2, instructions: "",
      picks: [{ slotId: "drinks", itemId: "coke", selectedOptions: [{ group: "Ice", label: "No ice" }] }],
    }]);
    expect(JSON.stringify(items)).not.toMatch(/price|836|137|699/i);
  });

  it("sends clientCaps only when the app gives them", async () => {
    reply = { order: { id: "ORD-1" } };
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [], paymentMethod: "Online", clientCaps: ["combos"] });
    expect(calls[0].data.clientCaps).toEqual(["combos"]);
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [], paymentMethod: "Online" });
    expect("clientCaps" in calls[1].data).toBe(false);
  });

  it("a round on a table tab sends the tab and no payment method", async () => {
    reply = { order: { id: "ORD-1", paymentStatus: "on_tab" } };
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 1 }], tableNo: "5", sessionId: "TS-5", clientCaps: ["combos", "tabs"] });
    expect(calls[0].data).toMatchObject({ rid: "r1", sessionId: "TS-5", paymentMethod: "", clientCaps: ["combos", "tabs"] });
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 1 }], paymentMethod: "Cash" });
    expect("sessionId" in calls[1].data).toBe(false);
    reply = { status: "bill_requested" };
    expect(await callOrderFunction({}, "requestBill", { rid: "r1", sessionId: "TS-5" })).toEqual({ status: "bill_requested" });
    expect(calls[2]).toEqual({ name: "requestBill", data: { rid: "r1", sessionId: "TS-5" } });
  });

  it("places the order and keeps the counter code", async () => {
    reply = { order: { id: "ORD-0612261", total: 220, verificationCode: "0420" } };
    const order = await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 1 }], paymentMethod: "Cash", tableNo: 4 });
    expect(calls[0]).toEqual({ name: "placeOrder", data: { rid: "r1", clientRequestId: expect.any(String), items: [{ id: "dosa", quantity: 1, instructions: "", selectedOptions: [] }], paymentMethod: "Cash", tableNo: "4" } });
    rememberServerOrder(order, "+91", "r1");
    expect(localStorage.getItem("pendingVerificationCode")).toBe("0420");
    expect(JSON.parse(sessionStorage.getItem("pendingOrderForFirestore")).order.id).toBe("ORD-0612261");
  });

  it("Olive: order first, then the payment method", async () => {
    reply = { order: { id: "ORD-0612262", awaitingConfirmation: true } };
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 1 }], tableNo: "2", confirmFirst: true });
    expect(calls[0].data).toMatchObject({ paymentMethod: "", confirmFirst: true });
    reply = { order: { id: "ORD-0612262", paymentMethod: "Card", verificationCode: "1111" } };
    const paid = await choosePaymentOnServer({ app: {}, rid: "r1", orderId: "ORD-0612262", paymentMethod: "Card" });
    expect(calls[1]).toEqual({ name: "choosePayment", data: { rid: "r1", orderId: "ORD-0612262", paymentMethod: "Card" } });
    expect(paid.verificationCode).toBe("1111");
  });

  it("asks the server to check the counter code", async () => {
    reply = { order: { id: "ORD-0612263", paymentStatus: "paid" } };
    const order = await confirmCounterCodeOnServer({ app: {}, rid: "r1", orderId: "ORD-0612263", code: 1234 });
    expect(calls[0]).toEqual({ name: "confirmCounterCode", data: { rid: "r1", orderId: "ORD-0612263", code: "1234" } });
    expect(order.paymentStatus).toBe("paid");
  });

  it("asks the server to cancel one unpaid order, and never all of them", async () => {
    reply = { cancelled: ["ORD-1"] };
    expect(await cancelUnpaidOrdersOnServer({ app: {}, rid: "r1", orderId: "ORD-1" })).toEqual(["ORD-1"]);
    expect(await cancelUnpaidOrdersOnServer({ app: {}, rid: "r1" })).toEqual([]);
    expect(await cancelUnpaidOrdersOnServer({ app: {}, rid: "r1", orderId: "" })).toEqual([]);
    expect(calls).toEqual([{ name: "cancelUnpaidOrders", data: { rid: "r1", orderId: "ORD-1" } }]);
  });

  it("finds the order being paid for", () => {
    expect(currentPendingOrderId()).toBe(null);
    localStorage.setItem("orderin_awaiting_orderId", "ORD-3");
    expect(currentPendingOrderId()).toBe("ORD-3");
    localStorage.setItem("orderin_countercode_orderId", "ORD-2");
    expect(currentPendingOrderId()).toBe("ORD-2");
    sessionStorage.setItem("pendingOrderId", "ORD-1");
    expect(currentPendingOrderId()).toBe("ORD-1");
  });

  it("sends the same request id when a Checkout is retried, and a new one after it succeeds", async () => {
    const cart = [{ id: "dosa", quantity: 1 }];
    reply = {}; // the first try fails (for example a time-out)
    await expect(placeOrderOnServer({ app: {}, rid: "r1", cartItems: cart, paymentMethod: "Cash", tableNo: "3" })).rejects.toThrow();
    reply = { order: { id: "ORD-9" } };
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: cart, paymentMethod: "Cash", tableNo: "3" });
    expect(calls[1].data.clientRequestId).toBe(calls[0].data.clientRequestId);
    expect(calls[0].data.clientRequestId).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: cart, paymentMethod: "Cash", tableNo: "3" });
    expect(calls[2].data.clientRequestId).not.toBe(calls[1].data.clientRequestId);
    // A different cart is a different attempt.
    reply = {};
    await expect(placeOrderOnServer({ app: {}, rid: "r1", cartItems: cart, paymentMethod: "Cash", tableNo: "3" })).rejects.toThrow();
    reply = { order: { id: "ORD-10" } };
    await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 2 }], paymentMethod: "Cash", tableNo: "3" });
    expect(calls[4].data.clientRequestId).not.toBe(calls[3].data.clientRequestId);
  });

  it("fails loudly when nothing was saved", async () => {
    reply = {};
    await expect(placeOrderOnServer({ app: {}, rid: "r1", cartItems: [], paymentMethod: "Online" })).rejects.toThrow(/not saved/);
  });
});
