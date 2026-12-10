import { describe, it, expect } from "vitest";
import { roundCashTotal, applyCashRounding, isAllCash } from "../cashRounding";

describe("POS cash rounding", () => {
  it("Cash ₹47.16 gives ₹47.00 with round off -₹0.16", () => {
    expect(roundCashTotal(47.16)).toEqual({ total: 47, roundOff: -0.16 });
    expect(applyCashRounding({ subtotal: 40, total: 47.16 }, "Cash")).toEqual({ subtotal: 40, total: 47, roundOff: -0.16 });
  });

  it("rounds half up, like the diner billing engine", () => {
    expect(roundCashTotal(84.72)).toEqual({ total: 85, roundOff: 0.28 });
    expect(roundCashTotal(10.5)).toEqual({ total: 11, roundOff: 0.5 });
    expect(roundCashTotal(37.07)).toEqual({ total: 37, roundOff: -0.07 });
  });

  it("card and UPI stay exact", () => {
    expect(applyCashRounding({ total: 47.16 }, "Card")).toEqual({ total: 47.16, roundOff: 0 });
    expect(applyCashRounding({ total: 47.16 }, null)).toEqual({ total: 47.16, roundOff: 0 });
  });

  it("only an all-cash payment counts as cash", () => {
    expect(isAllCash([{ method: "Cash", amount: 47 }])).toBe(true);
    expect(isAllCash([{ method: "Cash", amount: 20 }, { method: "UPI", amount: 27.16 }])).toBe(false);
    expect(isAllCash([])).toBe(false);
  });
});
