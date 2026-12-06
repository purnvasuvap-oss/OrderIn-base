import { describe, it, expect, vi, beforeEach } from "vitest";

// TODO D5: nothing reaches Firestore before a staff login, and the device's
// login accounts (demo users, password hashes) never do.
const fs = vi.hoisted(() => ({ setDoc: vi.fn(async () => {}), getDoc: vi.fn(async () => ({ exists: () => false })), deleteDoc: vi.fn(async () => {}), doc: vi.fn((...p) => p.slice(1).join("/")) }));
vi.mock("firebase/firestore", () => fs);
const store = vi.hoisted(() => ({ syncQueue: new Map() }));
vi.mock("../db", () => ({
  STORES: { syncQueue: "syncQueue", syncConflicts: "syncConflicts", users: "users", orders: "orders" },
  genId: (p) => `${p}_${Math.random().toString(36).slice(2)}`,
  getAll: async (name) => [...(store[name] || new Map()).values()],
  getOne: async (name, id) => store[name]?.get(id),
  putOne: async (name, v) => { (store[name] ||= new Map()).set(v.id, v); },
  removeOne: async (name, id) => { store[name]?.delete(id); },
}));
vi.mock("../firebase", () => ({ firebaseEnabled: true, db: {}, RESTAURANT_ID: "r1" }));

const { enqueueSync, flushSyncQueue } = await import("../sync");
const { setCloudWritesAllowed } = await import("../syncGate");
const { REALTIME_STORES } = await import("../entityEvents");

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("cloud writes wait for a staff login (TODO D5)", () => {
  beforeEach(() => {
    store.syncQueue.clear();
    Object.values(fs).forEach((f) => f.mockClear?.());
    setCloudWritesAllowed(false);
  });

  it("a sale before login is queued locally and sent after login", async () => {
    await enqueueSync("orders", "put", { id: "o1", createdAt: 1 });
    await flushSyncQueue();
    expect(fs.setDoc).not.toHaveBeenCalled();
    expect(store.syncQueue.size).toBe(1);

    setCloudWritesAllowed(true);
    await settle();
    await flushSyncQueue();
    expect(fs.setDoc).toHaveBeenCalledWith("Restaurant/r1/orders/o1", { id: "o1", createdAt: 1 }, { merge: true });
    expect(store.syncQueue.size).toBe(0);
  });

  it("login accounts are never queued or sent, even ones an old version queued", async () => {
    expect(await enqueueSync("users", "put", { id: "usr_admin", passwordHash: "x" })).toBeNull();
    store.syncQueue.set("old", { id: "old", entity: "users", action: "put", payload: { id: "usr_admin" }, status: "pending", attempts: 0, nextAttemptAt: 0 });
    setCloudWritesAllowed(true);
    await flushSyncQueue();
    expect(fs.setDoc).not.toHaveBeenCalled();
    expect(store.syncQueue.size).toBe(0);
    expect(REALTIME_STORES).not.toContain("users");
  });
});
