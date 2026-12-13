// GENERATED from shared/staff/features/services/__tests__/payrollAuthService.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach } from "vitest";

const signOut = vi.fn(() => Promise.resolve());
const serverAuth = { on: true };

vi.mock("firebase/auth", () => ({ signOut: (...a) => signOut(...a) }));
vi.mock("../../firebase", () => ({ auth: { name: "test-auth" } }));
vi.mock("../../utils/serverAuth", () => ({ staffServerAuthEnabled: () => serverAuth.on }));

import { signOutPayrollUser } from "../payrollAuthService";

describe("signOutPayrollUser", () => {
  beforeEach(() => signOut.mockClear());

  it("keeps the staff sign-in when staff sign in on the server", async () => {
    serverAuth.on = true;
    await signOutPayrollUser();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("still signs out in the old browser-only mode", async () => {
    serverAuth.on = false;
    await signOutPayrollUser();
    expect(signOut).toHaveBeenCalledWith({ name: "test-auth" });
  });
});
