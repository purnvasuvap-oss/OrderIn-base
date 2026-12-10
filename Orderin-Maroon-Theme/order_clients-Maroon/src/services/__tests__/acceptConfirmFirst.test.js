import { describe, it, expect, vi } from "vitest";

vi.mock("../../firebase", () => ({ db: {} }));

import { isOrderAccepted, acceptedFields, isOrderActive, isOrderQueued } from "../orderService";

// A confirm-first order: the diner asked the restaurant to accept before
// choosing how to pay. The server stores awaitingConfirmation: true.
const confirmFirst = { id: "ORD-1", status: "Pending", awaitingConfirmation: true, paymentStatus: "unpaid" };

describe("accepting a confirm-first order", () => {
  it("is not accepted while the flag is set", () => {
    expect(isOrderAccepted(confirmFirst)).toBe(false);
    expect(isOrderQueued(confirmFirst)).toBe(true);
  });

  it("Accept clears the flag and writes the status the diner waits for", () => {
    expect(acceptedFields(confirmFirst)).toEqual({ awaitingConfirmation: false, status: "Confirmed" });
  });

  it("once accepted it counts as accepted, but stays queued until it is paid", () => {
    const accepted = { ...confirmFirst, ...acceptedFields(confirmFirst) };
    expect(isOrderAccepted(accepted)).toBe(true);
    expect(isOrderActive(accepted)).toBe(false);
    expect(isOrderQueued(accepted)).toBe(true);
    const paid = { ...accepted, paymentStatus: "paid", status: "Preparing" };
    expect(isOrderActive(paid)).toBe(true);
  });

  it("ordinary orders still go straight to Preparing", () => {
    const order = { id: "ORD-2", status: "Pending", paymentStatus: "paid" };
    expect(isOrderAccepted(order)).toBe(false);
    expect(acceptedFields(order)).toEqual({ status: "Preparing" });
    expect(isOrderAccepted({ ...order, ...acceptedFields(order) })).toBe(true);
  });

  it("manual orders count as accepted", () => {
    expect(isOrderAccepted({ id: "M-1", status: "Pending", isManualOrder: true, awaitingConfirmation: true })).toBe(true);
  });
});
