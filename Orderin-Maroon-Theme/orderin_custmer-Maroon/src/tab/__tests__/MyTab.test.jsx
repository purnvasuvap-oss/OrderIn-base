import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const docs = {};
vi.mock("firebase/firestore", () => ({
  doc: (_db, ...parts) => ({ path: parts.join("/") }),
  onSnapshot: (ref, next) => {
    const data = docs[ref.path];
    next({ exists: () => Boolean(data), data: () => data });
    return () => {};
  },
}));
vi.mock("../../firebaseConfig", () => ({ app: {}, db: {} }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
vi.mock("../../utils/serverOrders", () => ({ serverOrdersEnabled: () => true, callOrderFunction: vi.fn() }));
vi.mock("../../utils/serviceRequests", () => ({ sendServiceRequest: vi.fn() }));

const { default: MyTab } = await import("../MyTab");
const { estimatedTotal } = await import("../tabView");

const order = (id, round, by, items, extra = {}) => ({ id, round, orderedByName: by, items, paymentStatus: "on_tab", status: "Pending", ...extra });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.setItem("user", JSON.stringify({ phone: "+919800000101", username: "Asha" }));
  sessionStorage.setItem("orderin_tab", JSON.stringify({ rid: "r1", mode: "postpaid", status: "member", sessionId: "TS-5", tableNo: "5" }));
  docs["Restaurant/r1/tableSessions/TS-5"] = {
    tableNo: "5", status: "open", approved: true, ownerPhone: "+919800000101", orderIds: ["ORD-1", "ORD-2", "ORD-3"],
    pendingJoins: { "+919800000102": { name: "Ravi" } },
  };
  docs["Restaurant/r1/orders/ORD-1"] = order("ORD-1", 1, "Asha", [{ name: "Thali", price: 400, quantity: 1 }]);
  docs["Restaurant/r1/orders/ORD-2"] = order("ORD-2", 2, "Ravi", [
    { kind: "combo", name: "Party Combo", price: 699, quantity: 1, combo: { items: [{ name: "Margherita", quantity: 1 }, { name: "Coke", quantity: 2 }] } },
    { name: "Biryani", price: 250, quantity: 1, voided: true },
  ]);
  docs["Restaurant/r1/orders/ORD-3"] = order("ORD-3", 3, "Asha", [{ name: "Feast", price: 2900, quantity: 1 }], { tabHold: "over_limit" });
});

describe("My tab", () => {
  it("lists the rounds, who ordered, combos with their dishes, and the estimate label", () => {
    render(<MemoryRouter><MyTab /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "My tab · Table 5" })).toBeTruthy();
    const r1 = screen.getByLabelText("Round 1");
    expect(within(r1).getByText(/Ordered by Asha/)).toBeTruthy();
    const r2 = screen.getByLabelText("Round 2");
    expect(within(r2).getByText(/Ordered by Ravi/)).toBeTruthy();
    expect(within(r2).getByLabelText("In Party Combo").textContent).toMatch(/Margherita.*2 × Coke/);
    expect(within(r2).getByText(/Biryani/).closest("li").className).toMatch(/is-void/);
    expect(within(screen.getByLabelText("Round 3")).getByText("Waiting for staff approval")).toBeTruthy();
    // Estimated total: 400 + 699 + 2900 (the voided Biryani is left out).
    expect(screen.getByText("Estimated total")).toBeTruthy();
    expect(screen.getByTestId("tab-estimate").textContent).toBe("₹3999");
    expect(screen.getByText(/added once, on the final bill/)).toBeTruthy();
    for (const name of ["Add more", "Call waiter", "Ask for the bill", "Pay now"]) expect(screen.getByRole("button", { name })).toBeTruthy();
    // The owner sees who is asking to join.
    expect(within(screen.getByLabelText("Asking to join")).getByText("Ravi")).toBeTruthy();
  });

  it("without a pay-later tab it says so", () => {
    sessionStorage.clear();
    render(<MemoryRouter><MyTab /></MemoryRouter>);
    expect(screen.getByText(/not on a pay-later table/)).toBeTruthy();
  });

  it("the estimate leaves out cancelled rounds", () => {
    expect(estimatedTotal([
      order("a", 1, "A", [{ price: 100, quantity: 2 }]),
      order("b", 2, "A", [{ price: 50, quantity: 1 }], { status: "Cancelled" }),
    ])).toBe(200);
  });
});
