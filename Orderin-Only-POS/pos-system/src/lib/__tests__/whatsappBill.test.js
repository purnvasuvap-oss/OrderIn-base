import { describe, it, expect } from "vitest";
import { splitPhone, joinPhone } from "../whatsappBill";

// Made-up numbers only.
describe("splitPhone", () => {
  it("splits the stored form", () => {
    expect(splitPhone("+919800000001")).toEqual({ countryCode: "+91", local: "9800000001" });
    expect(splitPhone("+91 98000 00001")).toEqual({ countryCode: "+91", local: "9800000001" });
    expect(splitPhone("09800000001")).toEqual({ countryCode: "+91", local: "9800000001" });
  });

  it("never shows the country code twice", () => {
    expect(splitPhone("+91 +91 98000 00001").local).toBe("9800000001");
    expect(splitPhone("+91919800000001").local).toBe("9800000001");
    expect(joinPhone("+91", splitPhone("+91 +91 9800000001").local)).toBe("+919800000001");
  });
});
