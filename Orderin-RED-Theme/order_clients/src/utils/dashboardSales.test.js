// GENERATED from shared/staff/dashboardSales.test.js by scripts/sync-shared.js. Do not edit this copy.

import { summarizeTodaysSales, countsAsDashboardSale, shouldSuggestFreeing, isVoidOrder } from "./dashboardSales";

const NOW = new Date(2026, 11, 10, 15, 0, 0);
const today = (h) => new Date(2026, 11, 10, h, 0, 0);

describe("summarizeTodaysSales", () => {
  it("counts and sums the same orders: paid, manual and tab, never rejected or unpaid", () => {
    const orders = [
      { timestamp: today(9), paymentStatus: "paid", status: "Delivered", totalCost: 200 },
      { timestamp: today(10), paymentStatus: "manual", status: "Served", total: 150 },
      { timestamp: today(11), paymentStatus: "on_tab", status: "Confirmed", bill: { total: 99.5 } },
      { timestamp: today(12), paymentStatus: "paid", status: "Rejected", totalCost: 500 },
      { timestamp: today(13), paymentStatus: "unpaid", status: "Pending", totalCost: 129 },
      { timestamp: new Date(2026, 11, 9, 20), paymentStatus: "paid", totalCost: 1000 },
    ];
    expect(summarizeTodaysSales(orders, NOW)).toEqual({ revenue: 449.5, count: 3, waitingAmount: 129, waitingCount: 1 });
  });

  it("the Green case: one rejected and one unpaid order give ₹0 and 0 orders", () => {
    const orders = [
      { timestamp: today(9), paymentStatus: "paid", status: "Rejected", totalCost: 569 },
      { timestamp: today(10), paymentStatus: "unpaid", status: "Pending", subtotal: 129 },
    ];
    const s = summarizeTodaysSales(orders, NOW);
    expect([s.revenue, s.count]).toEqual([0, 0]);
    expect(s.waitingAmount).toBe(129);
  });

  it("falls back to subtotal + tax", () => {
    expect(summarizeTodaysSales([{ timestamp: today(9), paymentStatus: "Paid", subtotal: 100, tax: 5 }], NOW).revenue).toBe(105);
  });

  it("predicate", () => {
    expect(countsAsDashboardSale({ paymentStatus: "paid", status: "Cancelled" })).toBe(false);
    expect(countsAsDashboardSale({ paymentStatus: "failed" })).toBe(false);
  });
});

describe("shouldSuggestFreeing", () => {
  it("only for a delivered/served order older than 3 hours", () => {
    expect(shouldSuggestFreeing({ status: "Delivered", timestamp: today(11) }, NOW)).toBe(true);
    expect(shouldSuggestFreeing({ status: "Served", timestamp: today(13) }, NOW)).toBe(false);
    expect(shouldSuggestFreeing({ status: "Preparing", timestamp: today(8) }, NOW)).toBe(false);
    expect(shouldSuggestFreeing(null, NOW)).toBe(false);
  });
});

describe("isVoidOrder", () => {
  it("treats declined, rejected, cancelled, void and refunded orders as void", () => {
    for (const status of ["Declined", "decline", "Rejected", "cancelled", "Canceled", "void", "Refunded"]) {
      expect(isVoidOrder({ status })).toBe(true);
    }
  });
  it("does not treat live or finished orders as void", () => {
    for (const status of ["Pending", "Preparing", "Ready", "Delivered", undefined]) {
      expect(isVoidOrder({ status })).toBe(false);
    }
  });
});
