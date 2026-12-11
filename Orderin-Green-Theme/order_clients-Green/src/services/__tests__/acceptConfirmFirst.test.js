import { describe, it, expect, vi } from "vitest";

vi.mock("../../firebase", () => ({ db: {} }));

import { isOrderAccepted, acceptedFields, isOrderActive, isOrderQueued, confirmFlag } from "../orderService";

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

  // PR #9 rectification, item 3: the lists keep the flag, and "Confirmed" alone means accepted.
  it("a paid confirm-first order from the lists is accepted and active", () => {
    const raw = { id: "ORD-3", status: "Confirmed", awaitingConfirmation: false, paymentStatus: "paid" };
    const mapped = { id: raw.id, status: raw.status, paymentStatus: raw.paymentStatus, ...confirmFlag(raw) };
    expect(mapped.awaitingConfirmation).toBe(false);
    expect(isOrderAccepted(mapped)).toBe(true);
    expect(isOrderActive(mapped)).toBe(true);
    expect(isOrderQueued(mapped)).toBe(false);
    // Even if a list dropped the flag.
    expect(isOrderAccepted({ id: "ORD-3", status: "Confirmed", paymentStatus: "paid" })).toBe(true);
  });

  it("the flag is copied only when the order has it", () => {
    expect(confirmFlag({ status: "Pending", awaitingConfirmation: true })).toEqual({ awaitingConfirmation: true });
    expect(confirmFlag({ status: "Pending" })).toEqual({});
    expect(isOrderAccepted({ status: "Pending", ...confirmFlag({ awaitingConfirmation: true }) })).toBe(false);
    expect(isOrderAccepted({ status: "Pending" })).toBe(false);
    expect(isOrderAccepted({ status: "Preparing" })).toBe(true);
  });
});
