// GENERATED from shared/customer/awaitingOrder.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from "vitest";
import { awaitingOrderState } from "./awaitingOrder";

describe("awaitingOrderState", () => {
  it("waits while the restaurant hasn't answered", () => {
    expect(awaitingOrderState(null)).toBe("waiting");
    expect(awaitingOrderState({ status: "Pending", awaitingConfirmation: true, paymentStatus: "unpaid" })).toBe("waiting");
  });

  it("moves on when staff Accept (status Confirmed)", () => {
    expect(awaitingOrderState({ status: "Confirmed", awaitingConfirmation: false, paymentStatus: "unpaid" })).toBe("accepted");
  });

  it("safety net: the flag cleared on an unpaid order counts as accepted, whatever the status", () => {
    expect(awaitingOrderState({ status: "Preparing", awaitingConfirmation: false, paymentStatus: "unpaid" })).toBe("accepted");
    expect(awaitingOrderState({ status: "Pending", awaitingConfirmation: false })).toBe("accepted");
  });

  it("a rejected or cancelled order is never accepted", () => {
    expect(awaitingOrderState({ status: "Rejected", awaitingConfirmation: false, paymentStatus: "unpaid" })).toBe("rejected");
    expect(awaitingOrderState({ status: "Cancelled", awaitingConfirmation: true })).toBe("rejected");
  });

  it("an order with no flag (not confirm-first) keeps waiting until Confirmed", () => {
    expect(awaitingOrderState({ status: "Pending", paymentStatus: "unpaid" })).toBe("waiting");
  });
});
