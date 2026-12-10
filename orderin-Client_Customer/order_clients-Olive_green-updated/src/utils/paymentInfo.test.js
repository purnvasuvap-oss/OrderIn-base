// GENERATED from shared/staff/paymentInfo.test.js by scripts/sync-shared.js. Do not edit this copy.

import { derivePaymentInfo } from "./paymentInfo";

describe("derivePaymentInfo", () => {
  it("a paid cash server order with no paidAmount shows its total (was Paid ₹0.00)", () => {
    const info = derivePaymentInfo({ id: "o1", paymentMethod: "Cash", paymentStatus: "paid", total: 85 });
    expect(info).toMatchObject({ paymentType: "Cash", paymentStatus: "paid", paidAmount: 85, paidDisplay: "₹85.00" });
  });

  it("uses the total for a paid card order too, and keeps a real paidAmount", () => {
    expect(derivePaymentInfo({ id: "o2", paymentMethod: "Card", paymentStatus: "paid", total: 105 }).paidAmount).toBe(105);
    expect(derivePaymentInfo({ id: "o3", paymentMethod: "Online", paymentStatus: "paid", razorpayAmount: 53, total: 60 }).paidAmount).toBe(53);
  });

  it("an unpaid order with no method says 'Not chosen yet', never 'Card'", () => {
    expect(derivePaymentInfo({ id: "o4", paymentStatus: "unpaid", total: 40 })).toMatchObject({ paymentType: "Not chosen yet", paymentStatus: "unpaid", paidAmount: 0 });
  });

  it("still reads a card from real card fields", () => {
    expect(derivePaymentInfo({ id: "o5", cardLast4: "4242" }).paymentType).toBe("Card");
  });

  it("shows the counter code while unpaid and hides it once paid", () => {
    expect(derivePaymentInfo({ id: "o6", paymentMethod: "Cash", paymentStatus: "unpaid", verificationCode: "1234" }).verificationCode).toBe("1234");
    expect(derivePaymentInfo({ id: "o6", paymentMethod: "Cash", paymentStatus: "paid", verificationCode: "1234", total: 10 }).verificationCode).toBe("");
  });
});
