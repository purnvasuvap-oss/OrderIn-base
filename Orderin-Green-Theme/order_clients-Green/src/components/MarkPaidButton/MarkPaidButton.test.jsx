// GENERATED from shared/staff/MarkPaidButton.test.jsx by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/staff/MarkPaidButton.test.jsx (synced into each staff app).
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const call = vi.fn();
let serverMode = true;
vi.mock("../../firebase", () => ({ app: { name: "test" } }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
vi.mock("../../utils/orderFunctions", async () => ({
  staffServerOrdersEnabled: () => serverMode,
  markOrderPaidOnServer: (...a) => call(...a),
  orderFunctionError: (e) => e.message,
}));

import MarkPaidButton, { canMarkPaid } from "./MarkPaidButton";

beforeEach(() => { serverMode = true; call.mockReset(); });
afterEach(cleanup);

const unpaid = { id: "ORD-1", paymentStatus: "unpaid", status: "Pending", placedBy: "server" };

describe("Mark paid", () => {
  it("only for unpaid, live orders", () => {
    expect(canMarkPaid(unpaid)).toBe(true);
    expect(canMarkPaid({ ...unpaid, paymentStatus: "paid" })).toBe(false);
    expect(canMarkPaid({ ...unpaid, status: "Cancelled" })).toBe(false);
    // Orders placed by older builds in the browser: the server refuses them, so no button.
    expect(canMarkPaid({ ...unpaid, placedBy: undefined })).toBe(false);
  });

  it("is hidden without the server order flow", () => {
    serverMode = false;
    render(<MarkPaidButton order={unpaid} />);
    expect(screen.queryByText("Mark paid")).toBeNull();
  });

  it("asks Cash or Card and calls the server, never writes itself", async () => {
    call.mockResolvedValue({ order: { paymentStatus: "paid" } });
    render(<MarkPaidButton order={unpaid} />);
    fireEvent.click(screen.getByText("Mark paid"));
    fireEvent.click(screen.getByText("Cash"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Marked paid/));
    expect(call).toHaveBeenCalledWith({ app: { name: "test" }, rid: "r1", orderId: "ORD-1", paymentMethod: "Cash" });
  });

  it("shows the server's refusal", async () => {
    call.mockRejectedValue(new Error("This order was cancelled."));
    render(<MarkPaidButton order={unpaid} />);
    fireEvent.click(screen.getByText("Mark paid"));
    fireEvent.click(screen.getByText("Card"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("This order was cancelled."));
  });
});
