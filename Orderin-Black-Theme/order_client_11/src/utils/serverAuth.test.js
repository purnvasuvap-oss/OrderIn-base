// GENERATED from shared/auth/serverAuth.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach } from "vitest";

const calls = [];
let reply = null;
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_f, name) => async (data) => {
    calls.push({ name, data });
    if (reply instanceof Error) throw reply;
    return { data: reply };
  }),
  httpsCallableFromURL: vi.fn((_f, url) => async (data) => {
    calls.push({ url, data });
    return { data: reply };
  }),
}));
const signInWithCustomToken = vi.fn(async () => ({}));
vi.mock("firebase/auth", () => ({ getAuth: () => "APP_AUTH", signInWithCustomToken: (...a) => signInWithCustomToken(...a) }));

const { serverStaffSignIn, serverUnlockSection, staffServerAuthEnabled } = await import("./serverAuth.js");

const refusal = (code) => Object.assign(new Error("no"), { code: `functions/${code}` });

describe("serverAuth", () => {
  beforeEach(() => {
    calls.length = 0;
    signInWithCustomToken.mockClear();
  });

  it("is off unless VITE_STAFF_AUTH=server", () => {
    expect(staffServerAuthEnabled()).toBe(false);
  });

  it("signs in with the returned token and never returns it", async () => {
    reply = { token: "t123", role: "mainLogin", docId: "owner", username: "owner" };
    const res = await serverStaffSignIn({ app: {}, auth: "AUTH", rid: "r1", username: "owner", password: "pw" });
    expect(calls[0]).toEqual({ name: "staffSignIn", data: { rid: "r1", username: "owner", password: "pw", roles: undefined } });
    expect(signInWithCustomToken).toHaveBeenCalledWith("AUTH", "t123");
    expect(res).toEqual({ ok: true, role: "mainLogin", docId: "owner", username: "owner" });
  });

  it("turns a refusal into ok:false and rethrows real faults", async () => {
    reply = refusal("unauthenticated");
    await expect(serverStaffSignIn({ app: {}, auth: {}, rid: "r", username: "u", password: "p" })).resolves.toMatchObject({ ok: false, code: "unauthenticated" });
    expect(signInWithCustomToken).not.toHaveBeenCalled();
    reply = refusal("internal");
    await expect(serverStaffSignIn({ app: {}, auth: {}, rid: "r", username: "u", password: "p" })).rejects.toThrow();
  });

  it("section unlock sends a device ID and switches to the token with the section claim (TODO D4)", async () => {
    reply = { ok: true, token: "t-sections", until: 123 };
    expect(await serverUnlockSection({ app: {}, rid: "r", section: "FinanceAccess", passcode: "1" })).toBe(true);
    expect(calls[0].data.deviceId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(signInWithCustomToken).toHaveBeenCalledWith("APP_AUTH", "t-sections");
    calls.length = 0;
    await serverUnlockSection({ app: {}, rid: "r", section: "FinanceAccess", passcode: "1" });
    expect(calls[0].data.deviceId).toBe(localStorage.getItem("orderin_device_id"));
  });

  it("unlocks sections", async () => {
    reply = { ok: true };
    expect(await serverUnlockSection({ app: {}, rid: "r", section: "FinanceAccess", passcode: "1" })).toBe(true);
    reply = { ok: false };
    expect(await serverUnlockSection({ app: {}, rid: "r", section: "FinanceAccess", passcode: "2" })).toBe(false);
    reply = refusal("resource-exhausted");
    expect(await serverUnlockSection({ app: {}, rid: "r", section: "FinanceAccess", passcode: "3" })).toBe(false);
  });
});
