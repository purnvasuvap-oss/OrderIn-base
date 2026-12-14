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

const { enqueueSync, flushSyncQueue, requeueAuthFailures, countPending, countFailed, CLOUD_CALL_TIMEOUT_MS } = await import("../sync");
const { setCloudWritesAllowed, setCloudAuthState, cloudGateOpen, needsCloudSignIn, staffClaimsOk, isAuthError } = await import("../syncGate");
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

// PR #9 rectification, item 1: a saved local session is not a cloud sign-in.
describe("the cloud opens only with a staff Firebase sign-in (server mode)", () => {
  it("stays closed with a local session but no Firebase staff user, and opens when both exist", () => {
    expect(cloudGateOpen({ localUser: { id: "u1" }, serverAuth: true, staffOk: false })).toBe(false);
    expect(cloudGateOpen({ localUser: { id: "u1" }, serverAuth: true, staffOk: true })).toBe(true);
    expect(cloudGateOpen({ localUser: null, serverAuth: true, staffOk: true })).toBe(false);
    // Without server sign-in (local demo builds) the local login is enough, as before.
    expect(cloudGateOpen({ localUser: { id: "u1" }, serverAuth: false, staffOk: false })).toBe(true);
  });

  it("asks to sign in again only once Firebase Auth has answered", () => {
    expect(needsCloudSignIn({ localUser: { id: "u1" }, serverAuth: true, authReady: false, staffOk: false })).toBe(false);
    expect(needsCloudSignIn({ localUser: { id: "u1" }, serverAuth: true, authReady: true, staffOk: false })).toBe(true);
    expect(needsCloudSignIn({ localUser: { id: "u1" }, serverAuth: true, authReady: true, staffOk: true })).toBe(false);
  });

  it("checks the token is staff of this restaurant", () => {
    expect(staffClaimsOk({ staff: true, rid: "r1" }, "r1")).toBe(true);
    expect(staffClaimsOk({ staff: true, rid: "r2" }, "r1")).toBe(false);
    expect(staffClaimsOk({ admin: true }, "r1")).toBe(true);
    expect(staffClaimsOk({}, "r1")).toBe(false);
    expect(isAuthError({ code: "permission-denied", message: "Missing or insufficient permissions." })).toBe(true);
    expect(isAuthError("Missing or insufficient permissions.")).toBe(true);
    expect(isAuthError({ code: "unavailable", message: "offline" })).toBe(false);
  });
});

describe("refused writes and the sync queue", () => {
  const denied = () => Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
  const item = (over) => ({ id: "q1", entity: "orders", action: "put", payload: { id: "o1", createdAt: 1 }, baseUpdatedAt: 1,
    createdAt: 1, status: "pending", attempts: 3, nextAttemptAt: 0, lastError: null, ...over });

  beforeEach(() => {
    store.syncQueue.clear();
    Object.values(fs).forEach((f) => f.mockClear?.());
    fs.getDoc.mockImplementation(async () => ({ exists: () => false }));
    fs.setDoc.mockImplementation(async () => {});
    setCloudWritesAllowed(true);
  });

  it("a permission error with no staff sign-in keeps the item pending with the same attempts", async () => {
    setCloudAuthState({ ready: true, ok: false });
    fs.setDoc.mockImplementation(() => Promise.reject(denied()));
    store.syncQueue.set("q1", item());
    await flushSyncQueue();
    const after = store.syncQueue.get("q1");
    expect(after.status).toBe("pending");
    expect(after.attempts).toBe(3);
    expect(after.lastError).toBe("permission-denied: Missing or insufficient permissions.");
  });

  it("with a staff sign-in, the same error counts as an attempt", async () => {
    setCloudAuthState({ ready: true, ok: true });
    fs.setDoc.mockImplementation(() => Promise.reject(denied()));
    store.syncQueue.set("q1", item());
    await flushSyncQueue();
    expect(store.syncQueue.get("q1").attempts).toBe(4);
  });

  it("after a staff sign-in, items that failed on permissions go back and are written", async () => {
    setCloudAuthState({ ready: true, ok: true });
    store.syncQueue.set("q1", item({ status: "failed", attempts: 8, lastError: "Missing or insufficient permissions." }));
    store.syncQueue.set("q2", item({ id: "q2", payload: { id: "o2" }, status: "failed", attempts: 8, lastError: "Bad data" }));
    expect(await countFailed()).toBe(2);
    expect(await requeueAuthFailures()).toBe(1);
    expect(await countPending()).toBe(1);
    await flushSyncQueue();
    expect(fs.setDoc).toHaveBeenCalledWith("Restaurant/r1/orders/o1", { id: "o1", createdAt: 1 }, { merge: true });
    expect(store.syncQueue.has("q1")).toBe(false);
    // A failure for another reason stays for a person to look at.
    expect(store.syncQueue.get("q2").status).toBe("failed");
  });

  it("a cloud call that never answers no longer freezes the queue", async () => {
    vi.useFakeTimers();
    try {
      setCloudAuthState({ ready: true, ok: true });
      fs.getDoc.mockImplementationOnce(() => new Promise(() => {}));
      store.syncQueue.set("q1", item({ attempts: 0 }));
      const run = flushSyncQueue();
      await vi.advanceTimersByTimeAsync(CLOUD_CALL_TIMEOUT_MS + 10);
      await run;
      const after = store.syncQueue.get("q1");
      expect(after.attempts).toBe(1);
      expect(after.lastError).toMatch(/^deadline-exceeded: Reading got no answer/);
      // The next flush is not blocked by the stuck one.
      store.syncQueue.set("q1", { ...after, nextAttemptAt: 0 });
      await flushSyncQueue();
      expect(store.syncQueue.has("q1")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
