// GENERATED from shared/customer/DeleteMyDataSection.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const call = vi.hoisted(() => vi.fn(async () => ({ data: { status: "pending" } })));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: () => () => {} }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: () => call,
  httpsCallableFromURL: () => call,
}));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));

import DeleteMyDataSection from "./DeleteMyDataSection";

afterEach(() => { cleanup(); call.mockClear(); vi.restoreAllMocks(); });

describe("Delete my data (TODO F3)", () => {
  it("asks for confirmation, then sends the request to the server", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<DeleteMyDataSection auth={{ app: {}, currentUser: { phoneNumber: "+919800000001" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete my data" }));
    await waitFor(() => expect(call).toHaveBeenCalledWith({ rid: "r1", reason: "" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/within 30 days/);
  });

  it("does nothing if the diner cancels", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<DeleteMyDataSection auth={{ app: {}, currentUser: { phoneNumber: "+919800000001" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete my data" }));
    expect(call).not.toHaveBeenCalled();
  });

  it("without a phone sign-in, points to the privacy page", () => {
    render(<DeleteMyDataSection auth={{ app: {}, currentUser: null }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
  });
});
