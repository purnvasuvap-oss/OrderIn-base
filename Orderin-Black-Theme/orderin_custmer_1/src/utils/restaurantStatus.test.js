// GENERATED from shared/customer/restaurantStatus.test.js by scripts/sync-shared.js. Do not edit this copy.

import { renderHook, waitFor, act } from "@testing-library/react";
import { getDoc } from "firebase/firestore";
import { loginBlockReason, readRestaurantStatus, useRestaurantStatus } from "./restaurantStatus";

const snap = (data) => ({ exists: () => data !== undefined, data: () => data });
const DAY = 24 * 60 * 60 * 1000;
const db = {};

describe("loginBlockReason", () => {
  it("is open when Active or unknown", () => {
    expect(loginBlockReason({ status: "Active" })).toBe("");
    expect(loginBlockReason({})).toBe("");
  });
  it("is closed when Off", () => {
    expect(loginBlockReason({ status: "Off" })).toMatch(/Restaurant is Off/);
  });
  it("allows 5 days after Inactive", () => {
    const now = 100 * DAY;
    expect(loginBlockReason({ status: "Inactive", inactiveTimestamp: now - 2 * DAY }, now)).toBe("");
    expect(loginBlockReason({ status: "Inactive", inactiveTimestamp: now - 6 * DAY }, now)).toMatch(/5 days/);
    expect(loginBlockReason({ status: "Inactive" }, now)).toMatch(/5 days/);
  });
});

describe("readRestaurantStatus", () => {
  it("treats a missing status field as Active", async () => {
    getDoc.mockResolvedValueOnce(snap({ acceptingOrders: true }));
    await expect(readRestaurantStatus({}, "r1")).resolves.toEqual({ status: "Active", inactiveTimestamp: null });
  });
  it("fails when the restaurant document is missing", async () => {
    getDoc.mockResolvedValueOnce(snap(undefined));
    await expect(readRestaurantStatus({}, "r1")).rejects.toThrow("not-found");
  });
  it("gives up after the timeout", async () => {
    getDoc.mockReturnValueOnce(new Promise(() => {}));
    await expect(readRestaurantStatus({}, "r1", 20)).rejects.toThrow("timeout");
  });
});

describe("useRestaurantStatus", () => {
  it("lets a tap wait for a read that is still on its way", async () => {
    let resolve;
    getDoc.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    const { result } = renderHook(() => useRestaurantStatus(db, "r1"));
    expect(result.current.status).toBeNull();
    const waiting = result.current.ensure();
    resolve(snap({ status: "Off" }));
    await expect(waiting).resolves.toEqual({ status: "Off", inactiveTimestamp: null });
    await waitFor(() => expect(result.current.status).toBe("Off"));
  });

  it("shows an error and recovers on retry", async () => {
    getDoc.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useRestaurantStatus(db, "r1"));
    await waitFor(() => expect(result.current.error).toBe(true));
    getDoc.mockResolvedValueOnce(snap({ status: "Active" }));
    await act(async () => { await result.current.retry(); });
    expect(result.current).toMatchObject({ status: "Active", error: false });
  });
});
