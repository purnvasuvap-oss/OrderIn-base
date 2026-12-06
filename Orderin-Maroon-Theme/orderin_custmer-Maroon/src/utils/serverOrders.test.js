// GENERATED from shared/customer/serverOrders.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach } from "vitest";

const calls = [];
let reply = null;
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_f, name) => async (data) => { calls.push({ name, data }); return { data: reply }; }),
  httpsCallableFromURL: vi.fn(),
}));

const { serverOrdersEnabled, cartToOrderItems, placeOrderOnServer, rememberServerOrder } = await import("./serverOrders.js");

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

  it("places the order and keeps the counter code", async () => {
    reply = { order: { id: "ORD-0612261", total: 220, verificationCode: "0420" } };
    const order = await placeOrderOnServer({ app: {}, rid: "r1", cartItems: [{ id: "dosa", quantity: 1 }], paymentMethod: "Cash", tableNo: 4 });
    expect(calls[0]).toEqual({ name: "placeOrder", data: { rid: "r1", items: [{ id: "dosa", quantity: 1, instructions: "", selectedOptions: [] }], paymentMethod: "Cash", tableNo: "4" } });
    rememberServerOrder(order, "+91", "r1");
    expect(localStorage.getItem("pendingVerificationCode")).toBe("0420");
    expect(JSON.parse(sessionStorage.getItem("pendingOrderForFirestore")).order.id).toBe("ORD-0612261");
  });

  it("fails loudly when nothing was saved", async () => {
    reply = {};
    await expect(placeOrderOnServer({ app: {}, rid: "r1", cartItems: [], paymentMethod: "Online" })).rejects.toThrow(/not saved/);
  });
});
