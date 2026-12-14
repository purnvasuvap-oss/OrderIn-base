import { describe, it, expect, vi, beforeEach } from "vitest";

// Seed data goes to Firestore only where the document is missing, and the
// Sync panel's "Last synchronized" is the last write that really landed.
const remote = vi.hoisted(() => new Map());
const fs = vi.hoisted(() => ({
  setDoc: vi.fn(async (ref, data) => { remote.set(ref, data); }),
  getDoc: vi.fn(async (ref) => ({ exists: () => remote.has(ref), data: () => remote.get(ref) })),
  deleteDoc: vi.fn(async () => {}),
  doc: vi.fn((...p) => p.slice(1).join("/")),
}));
vi.mock("firebase/firestore", () => fs);
const store = vi.hoisted(() => ({ syncQueue: new Map(), products: new Map() }));
vi.mock("../db", () => ({
  STORES: { syncQueue: "syncQueue", syncConflicts: "syncConflicts", users: "users", orders: "orders", products: "products" },
  genId: (p) => `${p}_${Math.random().toString(36).slice(2)}`,
  getAll: async (name) => [...(store[name] || new Map()).values()],
  getOne: async (name, id) => store[name]?.get(id),
  putOne: async (name, v) => { (store[name] ||= new Map()).set(v.id, v); },
  removeOne: async (name, id) => { store[name]?.delete(id); },
}));
vi.mock("../firebase", () => ({ firebaseEnabled: true, db: {}, RESTAURANT_ID: "r1" }));

const { queueSeedPush, pendingSeedPushes, flushSyncQueue, enqueueSync, countPending, getLastSyncAt } = await import("../sync");
const { setCloudWritesAllowed, setCloudAuthState } = await import("../syncGate");

describe("seed data and last sync time", () => {
  beforeEach(() => {
    localStorage.clear();
    remote.clear();
    store.syncQueue.clear();
    store.products.clear();
    Object.values(fs).forEach((f) => f.mockClear?.());
    setCloudAuthState({ ready: true, ok: true });
    setCloudWritesAllowed(true);
  });

  it("does not put seed records in the sync queue", async () => {
    store.products.set("p1", { id: "p1", name: "Demo" });
    queueSeedPush("products", [{ id: "p1" }]);
    expect(await countPending()).toBe(0);
    expect(pendingSeedPushes()).toEqual([{ entity: "products", id: "p1" }]);
  });

  it("never overwrites a document Firestore already has, and writes the missing ones once", async () => {
    remote.set("Restaurant/r1/products/p1", { id: "p1", name: "Real menu item", price: 99 });
    store.products.set("p1", { id: "p1", name: "Demo", price: 1 });
    store.products.set("p2", { id: "p2", name: "Demo 2", price: 2 });
    queueSeedPush("products", [{ id: "p1" }, { id: "p2" }]);
    await flushSyncQueue();
    expect(remote.get("Restaurant/r1/products/p1")).toEqual({ id: "p1", name: "Real menu item", price: 99 });
    expect(remote.get("Restaurant/r1/products/p2")).toEqual({ id: "p2", name: "Demo 2", price: 2 });
    expect(pendingSeedPushes()).toEqual([]);
    fs.setDoc.mockClear();
    await flushSyncQueue();
    expect(fs.setDoc).not.toHaveBeenCalled();
  });

  it("records the time of each write that lands and keeps it for the next session", async () => {
    const before = Date.now();
    await enqueueSync("orders", "put", { id: "o1", createdAt: 1 });
    await flushSyncQueue();
    await vi.waitFor(() => expect(store.syncQueue.size).toBe(0));
    const t = getLastSyncAt();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(Number(localStorage.getItem("orderin.pos.lastSyncAt"))).toBe(t);
  });
});
