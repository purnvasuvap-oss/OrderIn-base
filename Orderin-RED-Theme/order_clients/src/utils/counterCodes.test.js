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
const authWatchers = [];
vi.mock("firebase/auth", () => ({
  getAuth: vi.fn((app) => { if (!app) throw new Error("no app"); return { app }; }),
  onAuthStateChanged: vi.fn((auth, fn) => { authWatchers.push(fn); return () => {}; }),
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
  beforeEach(() => { listeners.length = 0; authWatchers.length = 0; });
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

  it("waits for a signed-in user, and tries again after a refusal when the sign-in changes", () => {
    vi.stubEnv("VITE_ORDER_API", "server");
    const signedRef = { path: "Restaurant/r1/customers", parent: { path: "Restaurant/r1", firestore: { app: {} } } };
    onSnapshotWithCounterCodes(signedRef, () => {}, () => {});
    expect(listeners.map((l) => l.path)).toEqual(["Restaurant/r1/orders"]); // nobody signed in yet
    authWatchers[0]({ uid: "guest" });
    expect(listeners.map((l) => l.path)).toEqual(["Restaurant/r1/orders", "Restaurant/r1/counterCodes"]);
    authWatchers[0]({ uid: "staff_r1_mainLogin_admin" });
    expect(listeners.filter((l) => l.path.endsWith("counterCodes"))).toHaveLength(2); // restarted for the staff sign-in
  });
});
