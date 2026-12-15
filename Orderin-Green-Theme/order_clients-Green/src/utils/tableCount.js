// GENERATED from shared/staff/tableCount.js by scripts/sync-shared.js. Do not edit this copy.

// "Tables Occupied" on the staff dashboards. One rule in every app: a table
// is occupied only while it has an order today that is not Delivered,
// Rejected or Cancelled. Edit this file under shared/staff/, never the copies.
import { parseOrderTimestamp } from "./orderDateTime";

const CLOSED_STATUSES = new Set(["delivered", "rejected", "cancelled", "canceled"]);

export const isOpenOrder = (order) =>
  !CLOSED_STATUSES.has(String((order && order.status) || "").trim().toLowerCase());

// Same tableNumber / tableNo / table fallback the dashboards always used.
export const getOrderTableKey = (order) => {
  if (!order) return null;
  for (const raw of [order.tableNumber, order.tableNo, order.table]) {
    if (raw === undefined || raw === null) continue;
    const key = String(raw).trim();
    if (key && key !== "N/A") return key;
  }
  return null;
};

const sameDay = (a, b) =>
  a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();

/** Tables with any order today (`withOrders`) and with an open one (`open`). */
export const getTodaysTableKeys = (orders = [], now = new Date()) => {
  const withOrders = new Set();
  const open = new Set();
  (orders || []).forEach((order) => {
    const when = parseOrderTimestamp(order);
    if (!when || !sameDay(when, now)) return;
    const key = getOrderTableKey(order);
    if (!key) return;
    withOrders.add(key);
    if (isOpenOrder(order)) open.add(key);
  });
  return { withOrders, open };
};

/** Red, Black, Dessert, Stadium, Olive: tables with an open order today. */
export const getOccupiedTablesCount = (orders = [], now = new Date()) =>
  getTodaysTableKeys(orders, now).open.size;

/**
 * Green and Maroon keep a stored status per table. Count a table stored as
 * occupied only if it still has an open order today, or it was marked
 * occupied today (by staff, by hand) and has had no orders today. A table
 * marked on an earlier day with nothing open no longer counts (it kept
 * Tables Occupied above 0 for days). Nothing is written back.
 */
export const countOccupiedStoredTables = (tables = [], orders = [], now = new Date()) => {
  const { withOrders, open } = getTodaysTableKeys(orders, now);
  return (tables || []).filter((t) => {
    if (!t || t.status !== "occupied") return false;
    const key = String(t.num);
    if (open.has(key)) return true;
    const markedAt = parseOrderTimestamp({ timestamp: t.occupiedAt || t.updatedAt });
    return !withOrders.has(key) && Boolean(markedAt) && sameDay(markedAt, now);
  }).length;
};
