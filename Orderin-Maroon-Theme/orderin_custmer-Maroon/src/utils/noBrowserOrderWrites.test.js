// GENERATED from shared/customer/noBrowserOrderWrites.test.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * TODO A5: with VITE_ORDER_API=server the browser must never write the
 * diner's past orders (customers/{phone}.pastOrders / lastOrderAt): the
 * server does, and the Firestore rules refuse those writes.
 *
 * Every such write in this app must sit in a file that branches on
 * serverOrdersEnabled() (the old flow stays for builds without the flag),
 * and the unguarded clean-up helpers may only be reached through
 * safeDeleteUnpaidOrders, which calls the server in server mode.
 * The Cart/Payments tests check the server-mode flow itself.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "__tests__" && e.name !== "test") walk(p); }
    else if (/\.(jsx?|tsx?)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(p);
  }
};
walk(SRC);
const read = (p) => fs.readFileSync(p, "utf8");
const ORDER_WRITE = /(setDoc|updateDoc|\.set|\.update)\(\s*customerRef\s*,\s*\{[^}]*\b(pastOrders|lastOrderAt)\b[^}]*\}/g;
// A new diner's record starts with an empty list (login); the rules allow that.
const writesOrders = (text) => (text.match(ORDER_WRITE) || [])
  .some((w) => /\blastOrderAt\b/.test(w) || !/\bpastOrders\s*:\s*\[\s*\]/.test(w));

describe("no browser writes of past orders in server mode", () => {
  it("every past-order write is in a file that branches on serverOrdersEnabled()", () => {
    const unguarded = files
      .filter((p) => writesOrders(read(p)))
      .filter((p) => !/serverOrdersEnabled\(\)/.test(read(p)))
      .map((p) => path.relative(SRC, p));
    expect(unguarded).toEqual([]);
  });

  it("knows what an order write looks like", () => {
    expect(writesOrders("await setDoc(customerRef, { pastOrders, lastOrderAt: serverTimestamp() }, { merge: true });")).toBe(true);
    expect(writesOrders("await setDoc(customerRef, { pastOrders: updatedOrders }, { merge: true });")).toBe(true);
    expect(writesOrders("await setDoc(customerRef, { phone, names: [n], likedItems: [], pastOrders: [], feedback: [] });")).toBe(false);
    expect(writesOrders("await setDoc(customerRef, { likedItems: newArr }, { merge: true });")).toBe(false);
  });

  it("the unguarded clean-up helpers are only used through safeDeleteUnpaidOrders", () => {
    const direct = files
      .filter((p) => !p.endsWith(path.join("utils", "orderCleanupUtils.js")))
      .filter((p) => /\b(deleteUnpaidOrders|deleteUnpaidOrderById)\b/.test(read(p)))
      .map((p) => path.relative(SRC, p));
    expect(direct).toEqual([]);
  });
});
