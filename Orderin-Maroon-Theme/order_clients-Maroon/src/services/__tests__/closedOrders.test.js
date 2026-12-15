import { isOrderQueued, isOrderActive, isOrderClosed } from "../orderService";

describe("closed orders are never queued or active", () => {
  it.each(["Rejected", "Cancelled", "cancelled", "canceled", "Declined"])("%s", (status) => {
    const unpaid = { status, paymentStatus: "unpaid" };
    const paid = { status, paymentStatus: "paid" };
    expect(isOrderClosed(unpaid)).toBe(true);
    expect(isOrderQueued(unpaid)).toBe(false);
    expect(isOrderActive(paid)).toBe(false);
  });

  it("an open unpaid order is still queued", () => {
    expect(isOrderClosed({ status: "Pending" })).toBe(false);
    expect(isOrderQueued({ status: "Pending", paymentStatus: "unpaid" })).toBe(true);
  });
});
