import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { STORES, genId, getAll, getOne, putOne, removeOne } from "./db";
import { firebaseEnabled, db as firestore, RESTAURANT_ID } from "./firebase";
import { emit, EVENTS } from "./bus";
import { ENTITY_EVENT } from "./entityEvents";
import { cloudWritesAllowed, onCloudWritesChange, LOCAL_ONLY_STORES, cloudAuthState, isAuthError } from "./syncGate";

let syncing = false;

// Last time a change actually reached Firestore. Kept on the device so the
// Sync panel shows it in a fresh session too, not "Never" until a whole
// flush has finished.
const LAST_SYNC_KEY = "orderin.pos.lastSyncAt";
const SEED_PUSH_KEY = "orderin.pos.seedPush";
const store = () => (typeof localStorage === "undefined" ? null : localStorage);
function readNumber(key) {
  try { const n = Number(store()?.getItem(key)); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
}
let lastSyncAt = readNumber(LAST_SYNC_KEY);
function markSynced() {
  lastSyncAt = Date.now();
  try { store()?.setItem(LAST_SYNC_KEY, String(lastSyncAt)); } catch { /* private mode */ }
  emit(EVENTS.SYNC_STATUS_CHANGED, { lastSyncAt });
}

/**
 * Demo/seed records (seed.js) are not queued like real edits: a fresh POS
 * session used to queue all of them again and overwrite the restaurant's
 * real menu and settings in Firestore. They are listed here and each one is
 * written only if Firestore does not have that document yet.
 */
export function queueSeedPush(entity, records) {
  if (LOCAL_ONLY_STORES.includes(entity)) return;
  let list = [];
  try { list = JSON.parse(store()?.getItem(SEED_PUSH_KEY) || "[]"); } catch { list = []; }
  const have = new Set(list.map((e) => `${e.entity}/${e.id}`));
  for (const r of records) if (r?.id && !have.has(`${entity}/${r.id}`)) list.push({ entity, id: r.id });
  try { store()?.setItem(SEED_PUSH_KEY, JSON.stringify(list)); } catch { /* private mode */ }
}

export function pendingSeedPushes() {
  try { return JSON.parse(store()?.getItem(SEED_PUSH_KEY) || "[]"); } catch { return []; }
}

async function pushSeedIfMissing() {
  const list = pendingSeedPushes();
  if (!list.length) return;
  const left = [...list];
  for (const entry of list) {
    const ref = doc(firestore, "Restaurant", RESTAURANT_ID, entry.entity, entry.id);
    const remote = await withTimeout(getDoc(ref), "Reading");
    if (!remote.exists()) {
      const local = await getOne(entry.entity, entry.id);
      if (local) { await withTimeout(setDoc(ref, local, { merge: true }), "Saving"); markSynced(); }
    }
    left.shift();
    try { store()?.setItem(SEED_PUSH_KEY, JSON.stringify(left)); } catch { /* private mode */ }
  }
}

const MAX_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 15000;
const MAX_BACKOFF_MS = 5 * 60 * 1000;
// One cloud call may not hold the whole queue: a call that never settles used
// to leave `syncing` on, so the queue froze with no error anywhere.
export const CLOUD_CALL_TIMEOUT_MS = 20000;

function withTimeout(promise, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} got no answer from the cloud in ${CLOUD_CALL_TIMEOUT_MS / 1000} s`);
      err.code = "deadline-exceeded";
      reject(err);
    }, CLOUD_CALL_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** "permission-denied: Missing or insufficient permissions." — the code too, for the sync panel. */
export const errorText = (err) => {
  const code = String(err?.code || "").replace(/^firestore\//, "");
  const msg = String(err?.message || err);
  return code && !msg.startsWith(code) ? `${code}: ${msg}` : msg;
};

async function emitCounts(extra = {}) {
  emit(EVENTS.SYNC_STATUS_CHANGED, { pending: await countPending(), failed: await countFailed(), ...extra });
}

// Kitchen workflow is monotonic; a status further along should never be
// clobbered by an older/stale write racing in from another device. Terminal
// states always win over an in-progress status from a stale write.
const STATUS_RANK = { new: 1, confirmed: 2, preparing: 3, ready: 4, completed: 5, cancelled: 9, refunded: 9 };

export function isOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

export async function enqueueSync(entity, action, payload) {
  // Device-local stores (login accounts) never go to Firestore (TODO D5).
  if (LOCAL_ONLY_STORES.includes(entity)) return null;
  const item = {
    id: genId("sync"),
    entity,
    action, // "put" | "delete"
    payload,
    baseUpdatedAt: payload?.updatedAt || payload?.createdAt || Date.now(),
    createdAt: Date.now(),
    attempts: 0,
    status: "pending",
    nextAttemptAt: 0,
    lastError: null,
  };
  await putOne(STORES.syncQueue, item);
  await emitCounts();
  if (isOnline()) flushSyncQueue();
  return item;
}

export async function countPending() {
  const all = await getAll(STORES.syncQueue);
  return all.filter((i) => i.status === "pending").length;
}

export async function countFailed() {
  const all = await getAll(STORES.syncQueue);
  return all.filter((i) => i.status === "failed").length;
}

export async function listSyncQueue() {
  return (await getAll(STORES.syncQueue)).sort((a, b) => b.createdAt - a.createdAt);
}

export async function listSyncConflicts() {
  return (await getAll(STORES.syncConflicts)).sort((a, b) => b.timestamp - a.timestamp);
}

export async function retryQueueItem(id) {
  const item = await getOne(STORES.syncQueue, id);
  if (!item) return;
  await putOne(STORES.syncQueue, { ...item, status: "pending", attempts: 0, nextAttemptAt: 0, lastError: null });
  await emitCounts();
  if (isOnline()) flushSyncQueue();
}

export async function retryAllFailed() {
  const all = await getAll(STORES.syncQueue);
  await Promise.all(
    all.filter((i) => i.status === "failed")
      .map((i) => putOne(STORES.syncQueue, { ...i, status: "pending", attempts: 0, nextAttemptAt: 0, lastError: null }))
  );
  await emitCounts();
  if (isOnline()) flushSyncQueue();
}

/**
 * After a staff sign-in: items that failed only because the till had no
 * Firebase sign-in go back to the queue (the sales that never reached the
 * cloud). Returns how many.
 */
export async function requeueAuthFailures() {
  const all = await getAll(STORES.syncQueue);
  const back = all.filter((i) => i.status === "failed" && isAuthError(i.lastError || ""));
  await Promise.all(back.map((i) => putOne(STORES.syncQueue, { ...i, status: "pending", attempts: 0, nextAttemptAt: 0 })));
  if (back.length) await emitCounts();
  return back.length;
}

export async function discardQueueItem(id) {
  await removeOne(STORES.syncQueue, id);
  await emitCounts();
}

export function getLastSyncAt() {
  return lastSyncAt;
}

function statusRank(status) {
  return STATUS_RANK[status] ?? 0;
}

function backoffFor(attempts) {
  return Math.min(BASE_BACKOFF_MS * 2 ** attempts, MAX_BACKOFF_MS);
}

async function resolveConflict(item, remote) {
  const local = item.payload;
  let resolvedValue = local;
  let resolution = "local-wins";

  if (item.entity === STORES.orders && local.status && remote.status) {
    const localRank = statusRank(local.status);
    const remoteRank = statusRank(remote.status);
    if (remoteRank > localRank) {
      resolvedValue = { ...local, status: remote.status, kitchenStatus: remote.kitchenStatus, readyAt: remote.readyAt, completedAt: remote.completedAt, cancelReason: remote.cancelReason ?? local.cancelReason, refund: remote.refund ?? local.refund };
      resolution = "remote-status-ahead";
    } else if (remoteRank < localRank) {
      resolution = "local-status-ahead";
    } else {
      resolution = "status-equal-local-kept";
    }
  } else {
    const remoteUpdatedAt = remote.updatedAt || remote.createdAt || 0;
    const localUpdatedAt = local.updatedAt || local.createdAt || 0;
    if (remoteUpdatedAt > localUpdatedAt) {
      resolvedValue = remote;
      resolution = "remote-newer";
    } else {
      resolution = "local-newer";
    }
  }

  await putOne(STORES.syncConflicts, {
    id: genId("cfl"), entity: item.entity, entityId: local.id,
    localSnapshot: local, remoteSnapshot: remote, resolution, resolvedValue,
    timestamp: Date.now(),
  });

  // Keep the local cache consistent with whatever value wins the conflict.
  await putOne(item.entity, resolvedValue);
  const evt = ENTITY_EVENT[item.entity];
  if (evt) emit(evt);

  return resolvedValue;
}

export async function flushSyncQueue() {
  // Nothing is written before a staff login on this device (TODO D5).
  if (!firebaseEnabled || !cloudWritesAllowed() || !isOnline() || syncing) return;
  syncing = true;
  try {
    if (pendingSeedPushes().length) try { await pushSeedIfMissing(); } catch (err) { console.warn("Seed check:", errorText(err)); }
    const now = Date.now();
    const queue = (await getAll(STORES.syncQueue)).filter((i) => i.status === "pending" && now >= (i.nextAttemptAt || 0));

    for (const item of queue) {
      // Queued by an older version: login accounts stay on this device.
      if (LOCAL_ONLY_STORES.includes(item.entity)) {
        await removeOne(STORES.syncQueue, item.id);
        continue;
      }
      try {
        const ref = doc(firestore, "Restaurant", RESTAURANT_ID, item.entity, item.payload.id);

        if (item.action === "delete") {
          await withTimeout(deleteDoc(ref), "Deleting");
          await removeOne(STORES.syncQueue, item.id);
          markSynced();
          continue;
        }

        const remoteSnap = await withTimeout(getDoc(ref), "Reading");
        let payloadToWrite = item.payload;
        if (remoteSnap.exists()) {
          const remote = remoteSnap.data();
          const remoteUpdatedAt = remote.updatedAt || remote.createdAt || 0;
          if (remoteUpdatedAt > item.baseUpdatedAt) {
            payloadToWrite = await resolveConflict(item, remote);
          }
        }

        await withTimeout(setDoc(ref, payloadToWrite, { merge: true }), "Saving");
        await removeOne(STORES.syncQueue, item.id);
        markSynced();
      } catch (err) {
        // Refused because this till has no staff sign-in: not the item's
        // fault, so it keeps its attempts and waits for the sign-in.
        if (isAuthError(err) && !cloudAuthState().ok) {
          await putOne(STORES.syncQueue, { ...item, nextAttemptAt: Date.now() + BASE_BACKOFF_MS, lastError: errorText(err) });
          continue;
        }
        const attempts = item.attempts + 1;
        const failed = attempts >= MAX_ATTEMPTS;
        await putOne(STORES.syncQueue, {
          ...item,
          attempts,
          status: failed ? "failed" : "pending",
          nextAttemptAt: failed ? 0 : Date.now() + backoffFor(attempts),
          lastError: errorText(err),
        });
      }
    }
  } finally {
    syncing = false;
    emit(EVENTS.SYNC_STATUS_CHANGED, { pending: await countPending(), failed: await countFailed(), lastSyncAt });
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    emit(EVENTS.SYNC_STATUS_CHANGED, { online: true });
    flushSyncQueue();
  });
  window.addEventListener("offline", () => {
    emit(EVENTS.SYNC_STATUS_CHANGED, { online: false });
  });
  if (firebaseEnabled) {
    setInterval(flushSyncQueue, 15000);
  }
  // Send what was queued before login as soon as someone logs in.
  onCloudWritesChange((on) => { if (on) flushSyncQueue(); });
}
