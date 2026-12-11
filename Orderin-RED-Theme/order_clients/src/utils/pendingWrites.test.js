// GENERATED from shared/staff/pendingWrites.test.js by scripts/sync-shared.js. Do not edit this copy.

import { trackPendingWrite, hasPendingWrites } from "./pendingWrites";

describe("trackPendingWrite", () => {
  it("warns before leaving only while a write is running", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    let finish;
    const write = trackPendingWrite("reject ORD-1", () => new Promise((resolve) => { finish = resolve; }));
    expect(hasPendingWrites()).toBe(true);

    const during = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);

    finish("done");
    await expect(write).resolves.toBe("done");
    expect(hasPendingWrites()).toBe(false);

    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("clears the warning when the write fails", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(trackPendingWrite("accept", async () => { throw new Error("offline"); })).rejects.toThrow("offline");
    expect(hasPendingWrites()).toBe(false);
  });
});
