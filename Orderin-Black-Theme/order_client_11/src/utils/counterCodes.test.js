// GENERATED from shared/staff/counterCodes.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const listeners = [];
vi.mock("firebase/firestore", () => ({
  collection: vi.fn((parent, name) => ({ path: `${parent.path}/${name}` })),
  onSnapshot: vi.fn((ref, next) => {
    listeners.push({ path: ref.path, next });
    return () => {};
  }),
}));
// Orders come from the orders collection (TODO F2).
vi.mock("./orderSource", () => ({
  onOrdersByCustomer: vi.fn((restaurantRef, next) => {
    listeners.push({ path: `${restaurantRef.path}/orders`, next });
    return () => {};
  }),
}));

const { counterCodeFor, onSnapshotWithCounterCodes } = await import("./counterCodes.js");
const customersRef = { path: "Restaurant/r1/customers", parent: { path: "Restaurant/r1" } };

describe("counter codes for staff screens", () => {
  beforeEach(() => { listeners.length = 0; });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("is just the orders listener when the flag is off", () => {
    onSnapshotWithCounterCodes(customersRef, () => {}, () => {});
    expect(listeners.map((l) => l.path)).toEqual(["Restaurant/r1/orders"]);
    expect(counterCodeFor("ORD-1")).toBe("");
  });

  it("shows server codes and refreshes the screen when they change", () => {
    vi.stubEnv("VITE_ORDER_API", "server");
    const next = vi.fn();
    onSnapshotWithCounterCodes(customersRef, next, () => {});
    const [orders, codes] = listeners;
    expect(codes.path).toBe("Restaurant/r1/counterCodes");
    orders.next("customers-snap");
    codes.next({ forEach: (fn) => fn({ id: "ORD-1", data: () => ({ code: "0420" }) }) });
    expect(counterCodeFor("ORD-1")).toBe("0420");
    expect(next).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenLastCalledWith("customers-snap");
    codes.next({ forEach: () => {} }); // code used up
    expect(counterCodeFor("ORD-1")).toBe("");
  });
});
