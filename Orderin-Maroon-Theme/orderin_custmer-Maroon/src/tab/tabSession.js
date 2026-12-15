// Maroon pay-later tables: the table tab this diner is on, kept for the
// browser tab (sessionStorage), and the order-functions calls for tabs.
//
// The QR code on a table carries ?table=5&k=<key>. The key is sent to the
// server (openOrJoinTable), which decides whether the table is pay-later
// and which tab the diner is on. The old localStorage table number is never
// used for a pay-later tab: the table comes from the server's reply.
import { app } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { callOrderFunction, serverOrdersEnabled } from "../utils/serverOrders";

const SCAN_KEY = "orderin_tab_scan";
const TAB_KEY = "orderin_tab";
const EVENT = "orderin-tab-change";

const read = (key) => {
  try { return JSON.parse(sessionStorage.getItem(key) || "null"); } catch { return null; }
};
const write = (key, value) => {
  try {
    if (value == null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage blocked: the tab still works for this page */ }
  window.dispatchEvent(new Event(EVENT));
};

/** The table and key from the last QR scan that has not been sent yet. */
export const readScan = () => read(SCAN_KEY);
export const saveScan = (table, key) => {
  if (!table || !key) return;
  const prev = readScan();
  if (prev?.table === String(table) && prev?.key === String(key)) return;
  write(SCAN_KEY, { table: String(table), key: String(key) });
  // A new table: forget the tab from the old one.
  const tab = readTab();
  if (tab && tab.tableNo !== String(table)) write(TAB_KEY, null);
};
export const clearScan = () => write(SCAN_KEY, null);

/** { rid, mode, tableNo, sessionId?, status: 'member' | 'waiting' | 'refused', ownerName? } */
export const readTab = () => {
  const t = read(TAB_KEY);
  return t && t.rid === APP_RESTAURANT_ID ? t : null;
};
export const saveTab = (tab) => write(TAB_KEY, tab ? { ...tab, rid: APP_RESTAURANT_ID } : null);
export const clearTab = () => { write(TAB_KEY, null); write(SCAN_KEY, null); };
export const onTabChange = (fn) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};

/** True when the diner is on a pay-later tab: orders go on it, paid at the end. */
export const onPostpaidTab = (tab = readTab()) => Boolean(tab && tab.mode === "postpaid" && tab.status === "member" && tab.sessionId);

const call = (name, data) => callOrderFunction(app, name, { rid: APP_RESTAURANT_ID, ...data });

/** Sends the scanned table + key; saves what the server says. */
export async function openOrJoinTable({ table, key, name }) {
  if (!serverOrdersEnabled()) return null;
  const reply = await call("openOrJoinTable", { tableNo: String(table), key: String(key), name: String(name || "") });
  const tab = {
    mode: reply?.mode === "postpaid" ? "postpaid" : "prepaid",
    tableNo: String(reply?.tableNo || table),
    ...(reply?.sessionId ? { sessionId: String(reply.sessionId) } : {}),
    status: reply?.status || (reply?.mode === "postpaid" ? "member" : "prepaid"),
    ...(reply?.ownerName ? { ownerName: String(reply.ownerName) } : {}),
    isOwner: reply?.tab?.isOwner === true,
    // Waiting to be let in: the join screen asks again with the same scan.
    ...(reply?.status === "waiting" ? { retry: { table: String(table), key: String(key) } } : {}),
  };
  saveTab(tab);
  if (tab.mode === "prepaid") {
    // A prepaid table: the usual table number, from the QR.
    try { localStorage.setItem("tableNumber", tab.tableNo); } catch { /* ignore */ }
  }
  return tab;
}

export const requestBill = (sessionId) => call("requestBill", { sessionId });
export const createBill = (sessionId, paymentMethod = "Online") => call("createBill", { sessionId, paymentMethod });
export const answerJoin = (sessionId, phone, accept) => call("answerJoin", { sessionId, phone, accept: accept === true });
export const cancelMyRound = (sessionId, orderId) => call("cancelTabRound", { sessionId, orderId });
