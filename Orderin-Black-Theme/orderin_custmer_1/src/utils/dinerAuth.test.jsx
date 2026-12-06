// GENERATED from shared/customer/dinerAuth.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const fb = vi.hoisted(() => ({
  signInWithEmailAndPassword: vi.fn(),
  signInWithPhoneNumber: vi.fn(),
  linkWithCredential: vi.fn(async () => ({})),
  updatePassword: vi.fn(async () => ({})),
}));
vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credential: (email, password) => ({ email, password }) },
  RecaptchaVerifier: vi.fn(function RecaptchaVerifier() { this.clear = () => {}; }),
  linkWithCredential: (...a) => fb.linkWithCredential(...a),
  signInWithEmailAndPassword: (...a) => fb.signInWithEmailAndPassword(...a),
  signInWithPhoneNumber: (...a) => fb.signInWithPhoneNumber(...a),
  updatePassword: (...a) => fb.updatePassword(...a),
  onAuthStateChanged: () => () => {},
}));
const fns = vi.hoisted(() => ({ dinerSetPassword: vi.fn(async () => ({ data: { ok: true } })) }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: (_f, name) => fns[name],
  httpsCallableFromURL: (_f, url) => fns[url.split("/").pop()],
}));

import { DinerAuthDialog, normalizePhone, passwordLoginEmail, hasPassword, requireDinerSession, authMessage, firstLoginStep } from "./dinerAuth";

const PHONE = "+919876543210";

describe("diner sign-in", () => {
  beforeEach(() => [...Object.values(fb), ...Object.values(fns)].forEach((f) => f.mockClear()));
  afterEach(cleanup);

  it("shows a readable message when the server's sign-in check refuses (TODO C5)", () => {
    const blocked = { code: "auth/internal-error", message: 'Firebase: {"error":{"message":"BLOCKING_FUNCTION_ERROR_RESPONSE : ((HTTP Cloud Function returned an error: {\\"error\\":{\\"status\\":\\"RESOURCE_EXHAUSTED\\"}}))"}} (auth/internal-error).' };
    expect(authMessage(blocked)).toBe("Too many sign-ins for this number. Please try again later.");
    expect(authMessage({ code: "auth/internal-error", message: "other" })).toBe("Something went wrong. Please try again.");
  });

  it("normalises phone numbers and derives the password login name", () => {
    expect(normalizePhone(" +91 98765-43210 ")).toBe(PHONE);
    expect(passwordLoginEmail("+91 98765 43210")).toBe("p919876543210@diners.orderin.invalid");
    expect(hasPassword({ providerData: [{ providerId: "phone" }] })).toBe(false);
    expect(hasPassword({ providerData: [{ providerId: "phone" }, { providerId: "password" }] })).toBe(true);
  });

  it("logs in with a password", async () => {
    const user = { phoneNumber: PHONE };
    fb.signInWithEmailAndPassword.mockResolvedValueOnce({ user });
    const onDone = vi.fn();
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={onDone} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret12" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(user));
    expect(fb.signInWithEmailAndPassword).toHaveBeenCalledWith({}, "p919876543210@diners.orderin.invalid", "secret12");
  });

  it("shows a clear message for a wrong password", async () => {
    fb.signInWithEmailAndPassword.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/invalid-credential" }));
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={() => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "nope12" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Wrong password/);
  });

  it("first login: OTP, then sets a password", async () => {
    const user = { phoneNumber: PHONE, providerData: [{ providerId: "phone" }] };
    const confirm = vi.fn(async () => ({ user }));
    fb.signInWithPhoneNumber.mockResolvedValueOnce({ confirm });
    const onDone = vi.fn();
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={onDone} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Log in with an OTP" }));
    fireEvent.click(screen.getByRole("button", { name: "Send OTP" }));
    fireEvent.change(await screen.findByLabelText("Code from the SMS"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(confirm).toHaveBeenCalledWith("123456");
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "mypass1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(user));
    // Set by the server right after the OTP (TODO D1), never linked from the browser.
    expect(fns.dinerSetPassword).toHaveBeenCalledWith({ password: "mypass1" });
    expect(fb.linkWithCredential).not.toHaveBeenCalled();
  });

  it("\"Forgot password?\" sends an OTP, logs in, then asks for a new password (TODO D3)", async () => {
    const user = { phoneNumber: PHONE, providerData: [{ providerId: "phone" }, { providerId: "password" }] };
    fb.signInWithPhoneNumber.mockResolvedValueOnce({ confirm: async () => ({ user }) });
    const onDone = vi.fn();
    render(<DinerAuthDialog auth={{ currentUser: user }} phone={PHONE} onDone={onDone} onCancel={() => {}} startWith="password" />);
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByText(/To reset your password/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send OTP" }));
    fireEvent.change(await screen.findByLabelText("Code from the SMS"), { target: { value: "111222" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("heading", { name: "Set a new password" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "fresh12" } });
    fireEvent.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fns.dinerSetPassword).toHaveBeenCalledWith({ password: "fresh12" });
  });

  it("forgot password: OTP, then changes it", async () => {
    const user = { phoneNumber: PHONE, providerData: [{ providerId: "phone" }, { providerId: "password" }] };
    fb.signInWithPhoneNumber.mockResolvedValueOnce({ confirm: async () => ({ user }) });
    const onDone = vi.fn();
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={onDone} onCancel={() => {}} startWith="otp-send" />);
    fireEvent.click(screen.getByRole("button", { name: "Send OTP" }));
    fireEvent.change(await screen.findByLabelText("Code from the SMS"), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    fireEvent.change(await screen.findByLabelText("New password"), { target: { value: "newpass" } });
    fireEvent.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(fns.dinerSetPassword).toHaveBeenCalledWith({ password: "newpass" }));
    expect(fb.updatePassword).not.toHaveBeenCalled();
  });

  it("a password account without this phone number is not accepted (TODO D1)", async () => {
    fb.signInWithEmailAndPassword.mockResolvedValueOnce({ user: { phoneNumber: null } });
    const onDone = vi.fn();
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={onDone} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret12" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Wrong password/);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("explains when the server wants a fresh OTP", () => {
    expect(authMessage({ code: "functions/failed-precondition" })).toBe("For your safety, confirm your number with an OTP first.");
  });

  it("skips the dialog when this phone is already signed in", async () => {
    const user = { phoneNumber: PHONE };
    await expect(requireDinerSession({ auth: { currentUser: user }, phone: "+91 98765 43210" })).resolves.toBe(user);
  });

  it("a first-time diner starts on the OTP step; after a password login, on the password box (TODO D2)", async () => {
    localStorage.clear();
    expect(firstLoginStep(PHONE)).toBe("otp-send");
    const p = requireDinerSession({ auth: { currentUser: null }, phone: PHONE });
    expect(await screen.findByRole("button", { name: "Send OTP" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await p;

    fb.signInWithEmailAndPassword.mockResolvedValueOnce({ user: { phoneNumber: PHONE } });
    render(<DinerAuthDialog auth={{}} phone={PHONE} onDone={() => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret12" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(firstLoginStep("+91 98765 43210")).toBe("password"));
    expect(localStorage.getItem("orderin_diner_password_numbers")).not.toContain("secret12");
    localStorage.clear();
  });

  it("resolves null when the diner cancels", async () => {
    const p = requireDinerSession({ auth: { currentUser: null }, phone: PHONE });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await expect(p).resolves.toBeNull();
  });
});
