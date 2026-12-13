// GENERATED from shared/staff/features/utils/salesReport.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect } from "vitest";
import { summarizeSales, rangeStart } from "./salesReport";

const now = new Date(2026, 11, 14, 20, 0);
const at = (d, h = 12) => new Date(2026, 11, d, h).getTime();

describe("Reports sales summary", () => {
  const orders = [
    { createdAt: at(14), paymentStatus: "paid", paymentMethod: "Online", total: 200, items: [{ name: "Dosa", quantity: 2 }] },
    { createdAt: at(14), paymentStatus: "paid", paymentMethod: "Cash", total: 100, items: [{ name: "Tea", quantity: 3 }, { name: "Dosa", quantity: 1 }] },
    { createdAt: at(14), paymentStatus: "unpaid", total: 999 },
    { createdAt: at(14), status: "Cancelled", paymentStatus: "paid", total: 50 },
    { createdAt: at(10), paymentStatus: "paid", paymentMethod: "Card", total: 300 },
    { createdAt: at(1), paymentStatus: "paid", total: 1000 },
  ];

  it("today counts only today's sales", () => {
    const s = summarizeSales(orders, rangeStart("today", now), now);
    expect(s).toMatchObject({ count: 2, revenue: 300, average: 150, cancelled: 1 });
    expect(s.topItems).toEqual([{ name: "Dosa", qty: 3 }, { name: "Tea", qty: 3 }]);
    expect(s.byPayment).toEqual([{ method: "Online", amount: 200 }, { method: "Cash", amount: 100 }]);
  });

  it("7 and 30 days reach further back", () => {
    expect(summarizeSales(orders, rangeStart("7d", now), now).count).toBe(3);
    expect(summarizeSales(orders, rangeStart("30d", now), now).revenue).toBe(1600);
  });
});
