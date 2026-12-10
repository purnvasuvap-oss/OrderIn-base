// GENERATED from shared/ui/transactionId.test.js by scripts/sync-shared.js. Do not edit this copy.

import { transactionIdFor } from "./transactionId";

describe("transactionIdFor", () => {
  it("uses the Razorpay payment id for online payments", () => {
    expect(transactionIdFor({ id: "ORD-1", razorpayPaymentId: "pay_ABC", invoice: { no: "INV/25-26/7" } }, "Online")).toBe("pay_ABC");
  });

  it("then the invoice number", () => {
    expect(transactionIdFor({ id: "ORD-1", invoice: { no: "INV/25-26/7" } }, "Cash")).toBe("INV/25-26/7");
  });

  it("then METHOD-<order id>, the same on every view and device", () => {
    const order = { id: "ORD-1012" };
    expect(transactionIdFor(order, "Cash")).toBe("CASH-ORD-1012");
    expect(transactionIdFor(order, "Cash")).toBe(transactionIdFor({ ...order }, "Cash"));
    expect(transactionIdFor({ id: 7, paymentType: "Card" })).toBe("CARD-7");
  });

  it("never shows the counter code", () => {
    expect(transactionIdFor({ id: "ORD-2", verificationCode: "4821" }, "Cash")).not.toContain("4821");
  });
});
