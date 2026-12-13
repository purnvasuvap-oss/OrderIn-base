// GENERATED from shared/staff/tableCount.test.js by scripts/sync-shared.js. Do not edit this copy.

import { getOccupiedTablesCount, countOccupiedStoredTables, isOpenOrder } from "./tableCount";

const NOW = new Date(2026, 11, 10, 15, 0, 0);
const today = (h) => new Date(2026, 11, 10, h, 0, 0);
const yesterday = new Date(2026, 11, 9, 20, 0, 0);

describe("getOccupiedTablesCount", () => {
  it("does not count tables whose orders are delivered, rejected or cancelled", () => {
    const orders = [
      { timestamp: today(9), tableNumber: "1", status: "Delivered" },
      { timestamp: today(10), tableNumber: "2", status: "Rejected" },
      { timestamp: today(11), tableNo: "3", status: "cancelled" },
    ];
    expect(getOccupiedTablesCount(orders, NOW)).toBe(0);
  });

  it("counts a table with an open order once, however many orders it has", () => {
    const orders = [
      { timestamp: today(9), tableNumber: "4", status: "Pending" },
      { timestamp: today(10), tableNumber: 4, status: "Preparing" },
      { timestamp: today(11), tableNumber: "4", status: "Delivered" },
      { timestamp: today(12), table: "5", status: "Served" },
    ];
    expect(getOccupiedTablesCount(orders, NOW)).toBe(2);
  });

  it("ignores orders from other days and orders with no table", () => {
    const orders = [
      { timestamp: yesterday, tableNumber: "6", status: "Pending" },
      { timestamp: today(9), tableNumber: "N/A", status: "Pending" },
      { timestamp: today(9), status: "Pending" },
      { tableNumber: "7", status: "Pending" },
    ];
    expect(getOccupiedTablesCount(orders, NOW)).toBe(0);
  });

  it("reads Firestore-style timestamps", () => {
    const ts = { toDate: () => today(13), seconds: Math.floor(today(13).getTime() / 1000) };
    expect(getOccupiedTablesCount([{ timestamp: ts, tableNumber: "8", status: "Pending" }], NOW)).toBe(1);
  });

  it("treats a missing status as open", () => {
    expect(isOpenOrder({})).toBe(true);
    expect(isOpenOrder({ status: " DELIVERED " })).toBe(false);
  });
});

describe("countOccupiedStoredTables", () => {
  const tables = [
    { num: 1, status: "occupied" }, // open order: counts
    { num: 2, status: "occupied" }, // all orders delivered: does not count
    { num: 3, status: "occupied", updatedAt: today(8) }, // marked by hand today, no orders today: counts
    { num: 4, status: "available" }, // open order but not stored occupied: no
    { num: 5, status: "cleaning" },
    { num: 6, status: "occupied", updatedAt: yesterday }, // marked days ago, nothing open: no
    { num: 7, status: "occupied" }, // no date at all, nothing open: no
  ];
  const orders = [
    { timestamp: today(9), tableNumber: "1", status: "Preparing" },
    { timestamp: today(9), tableNumber: "2", status: "Delivered" },
    { timestamp: today(10), tableNumber: "2", status: "Rejected" },
    { timestamp: today(11), tableNumber: "4", status: "Pending" },
    { timestamp: yesterday, tableNumber: "3", status: "Delivered" },
  ];

  it("counts stored-occupied tables with an open order or no orders today", () => {
    expect(countOccupiedStoredTables(tables, orders, NOW)).toBe(2);
  });

  it("reads Firestore timestamps on the table", () => {
    const ts = { toDate: () => today(7) };
    expect(countOccupiedStoredTables([{ num: 9, status: "occupied", updatedAt: ts }], [], NOW)).toBe(1);
  });

  it("drops to 0 once every order on the occupied tables is delivered", () => {
    const done = [
      { timestamp: today(9), tableNumber: "1", status: "Delivered" },
      { timestamp: today(9), tableNumber: "3", status: "Delivered" },
    ];
    expect(countOccupiedStoredTables(tables.slice(0, 3), [...done, orders[1]], NOW)).toBe(0);
  });
});
