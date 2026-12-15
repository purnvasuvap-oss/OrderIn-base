import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../firebase", () => ({ db: {}, firebaseEnabled: false, RESTAURANT_ID: "r1" }));
import { platformFeeFor, normalizePlatformFee, savePlatformFeeConfig, getPlatformFeeConfig } from "../platformFee";

beforeEach(() => localStorage.clear());

describe("POS platform charge (TODO B4)", () => {
  it("default before any setting is seen: 5% of the food", () => {
    expect(platformFeeFor(200)).toMatchObject({ amount: 10, fee: 10, feeTax: 0, label: "Platform charge" });
  });

  it("GST added on top: ₹100 food -> 5.90 on the bill", () => {
    savePlatformFeeConfig({ value: 5, tax: { label: "GST", rate: 18, included: false } });
    expect(platformFeeFor(100)).toMatchObject({ amount: 5.9, fee: 5, feeTax: 0.9, taxLabel: "GST" });
  });

  it("off for staff/POS orders when the admin says so, and never named a tax", () => {
    savePlatformFeeConfig({ staffOrders: false });
    expect(platformFeeFor(100).amount).toBe(0);
    expect(normalizePlatformFee({ label: "GST" }).label).toBe("Platform charge");
    expect(getPlatformFeeConfig().staffOrders).toBe(false);
  });
});
