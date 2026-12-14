// GENERATED from shared/customer/trackStatus.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from "vitest";
import { trackStatus } from "./trackStatus";

describe("Order Track status", () => {
  it("a paid order the kitchen has not started says so", () => {
    expect(trackStatus({ status: "Pending", paymentStatus: "paid" })).toEqual({ status: "Paid", label: "Paid · Waiting for kitchen to start" });
    expect(trackStatus({ status: "Pending", paymentStatus: "unpaid", paidAt: 123 }).status).toBe("Paid");
  });
  it("kitchen steps win over payment", () => {
    expect(trackStatus({ status: "Preparing", paymentStatus: "paid" }).status).toBe("Preparing");
    expect(trackStatus({ status: "Ready", paymentStatus: "paid" }).status).toBe("Ready");
    expect(trackStatus({ status: "Delivered", paymentStatus: "paid" }).status).toBe("Delivered");
  });
  it("an unpaid or pay-later order waits for the restaurant", () => {
    expect(trackStatus({ status: "Pending", paymentStatus: "unpaid" })).toEqual({ status: "Pending", label: "Order placed · Waiting for the restaurant" });
    expect(trackStatus({ status: "Pending", paymentStatus: "manual" }).status).toBe("Pending");
    expect(trackStatus({}).status).toBe("Pending");
  });
});
