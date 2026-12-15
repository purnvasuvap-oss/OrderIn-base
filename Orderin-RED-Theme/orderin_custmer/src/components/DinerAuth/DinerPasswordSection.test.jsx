// GENERATED from shared/customer/DinerPasswordSection.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const dlg = vi.hoisted(() => ({ openDinerDialog: vi.fn() }));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: () => () => {} }));
vi.mock("../../utils/dinerAuth", async (importOriginal) => ({
  ...(await importOriginal()),
  dinerOtpEnabled: () => true,
  openDinerDialog: dlg.openDinerDialog,
}));

import DinerPasswordSection from "./DinerPasswordSection";

const PHONE = "+919876543210";

describe("Profile password section (TODO D1)", () => {
  afterEach(cleanup);

  it("setting a password starts with an OTP to the diner's own number", async () => {
    const after = { phoneNumber: PHONE, providerData: [{ providerId: "phone" }, { providerId: "password" }] };
    const auth = { currentUser: { phoneNumber: PHONE, providerData: [{ providerId: "phone" }] } };
    dlg.openDinerDialog.mockImplementationOnce(async () => { auth.currentUser = after; return after; });
    render(<DinerPasswordSection auth={auth} />);
    fireEvent.click(screen.getByRole("button", { name: "Set a password" }));
    expect(dlg.openDinerDialog).toHaveBeenCalledWith({ auth, phone: PHONE, startWith: "otp-send", reset: true });
    expect(await screen.findByRole("status")).toHaveTextContent("Password set.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Change password" })).toBeInTheDocument());
  });

  it("cancelling changes nothing", async () => {
    const auth = { currentUser: { phoneNumber: PHONE, providerData: [{ providerId: "phone" }] } };
    dlg.openDinerDialog.mockResolvedValueOnce(null);
    render(<DinerPasswordSection auth={auth} />);
    fireEvent.click(screen.getByRole("button", { name: "Set a password" }));
    await waitFor(() => expect(dlg.openDinerDialog).toHaveBeenCalled());
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
