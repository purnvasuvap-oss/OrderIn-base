import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const state = { tabs: [], dining: {}, rounds: [] };
const tabAction = vi.fn(() => Promise.resolve({}));
const saveDiningSettings = vi.fn(() => Promise.resolve());
vi.mock("../../../services/tableService", async () => {
  const real = await vi.importActual("../../../services/tableService");
  return {
    tabBoardState: real.tabBoardState,
    tabApprovals: real.tabApprovals,
    subscribeTableTabs: (cb) => { cb(state.tabs); return () => {}; },
    subscribeDiningSettings: (cb) => { cb(state.dining); return () => {}; },
    subscribeTabRounds: (_ids, cb) => { cb(state.rounds); return () => {}; },
    saveDiningSettings: (...a) => saveDiningSettings(...a),
    tabAction: (...a) => tabAction(...a),
  };
});
vi.mock("../../../utils/orderFunctions", () => ({
  staffServerOrdersEnabled: () => true,
  orderFunctionError: (e) => e.message,
}));

const { default: PayLaterTabs } = await import("../PayLaterTabs");

const TAB = {
  id: "TS-5", tableNo: "5", status: "open", approved: true, ownerName: "Asha", members: ["+91a", "+91b"],
  rounds: 2, openAmount: 1099, orderIds: ["ORD-1", "ORD-2"], heldOrderIds: [], pendingJoins: {},
};

beforeEach(() => {
  tabAction.mockClear();
  saveDiningSettings.mockClear();
  state.tabs = [TAB];
  state.dining = { postpaidAllowed: true, mode: "postpaid" };
  state.rounds = [
    { id: "ORD-1", round: 1, orderedByName: "Asha", status: "Pending", items: [{ name: "Thali", price: 400, quantity: 1 }] },
    { id: "ORD-2", round: 2, orderedByName: "Ravi", status: "Pending", items: [
      { kind: "combo", name: "Party Combo", price: 699, quantity: 1, combo: { items: [{ name: "Margherita", quantity: 1 }] } },
    ] },
  ];
});

describe("pay-later tables (staff)", () => {
  it("the Tables board shows an open tab next to free tables", () => {
    render(<PayLaterTabs tables={[{ num: 4 }, { num: 5 }]} />);
    const board = screen.getByLabelText("Tables board");
    expect(within(board).getByRole("button", { name: "Table 5: Open" }).textContent).toMatch(/Asha · 2 rounds · ₹1099/);
    expect(within(board).getByRole("button", { name: "Table 4: Free" })).toBeTruthy();
  });

  it("bill requested and alerts show on the board", () => {
    state.tabs = [{ ...TAB, status: "bill_requested" }, { ...TAB, id: "TS-6", tableNo: "6", alert: "idle" }];
    render(<PayLaterTabs tables={[]} />);
    expect(screen.getByRole("button", { name: "Table 5: Bill requested" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Table 6: Needs attention" }).textContent).toMatch(/Quiet for a while/);
  });

  it("tab detail: rounds with combo dishes, void a line, settle Cash through the server", async () => {
    render(<PayLaterTabs tables={[{ num: 5 }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Table 5: Open" }));
    const dialog = screen.getByRole("dialog", { name: "Table 5 tab" });
    expect(within(dialog).getByLabelText("Round 2").textContent).toMatch(/Ravi.*Party Combo.*Margherita/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Void Thali" }));
    await waitFor(() => expect(tabAction).toHaveBeenCalledWith("cancelTabRound", { sessionId: "TS-5", orderId: "ORD-1", lineIndex: 0, reason: "voided by staff" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Settle: Cash" }));
    await waitFor(() => expect(tabAction).toHaveBeenCalledWith("markBillPaid", { sessionId: "TS-5", paymentMethod: "Cash" }));
  });

  it("approvals: first order, a join request and an over-limit round", async () => {
    state.tabs = [
      { ...TAB, id: "TS-1", tableNo: "1", approved: false, heldOrderIds: ["ORD-9"] },
      { ...TAB, id: "TS-2", tableNo: "2", pendingJoins: { "+919800000102": { name: "Ravi" } } },
      { ...TAB, id: "TS-3", tableNo: "3", heldOrderIds: ["ORD-7"], alert: "over_limit" },
    ];
    render(<PayLaterTabs tables={[]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Approvals (3)" }));
    const list = screen.getByLabelText("Approvals");
    fireEvent.click(within(list).getByRole("button", { name: "Approve table" }));
    await waitFor(() => expect(tabAction).toHaveBeenCalledWith("approveTab", { sessionId: "TS-1" }));
    fireEvent.click(within(list).getByRole("button", { name: "Let in" }));
    await waitFor(() => expect(tabAction).toHaveBeenCalledWith("answerJoin", { sessionId: "TS-2", phone: "+919800000102", accept: true }));
    fireEvent.click(within(list).getByRole("button", { name: "Approve round" }));
    await waitFor(() => expect(tabAction).toHaveBeenCalledWith("approveRound", { sessionId: "TS-3", orderId: "ORD-7" }));
  });

  it("dining mode saves the restaurant's choices and never postpaidAllowed", async () => {
    state.dining = { mode: "prepaid", postpaidAllowed: false };
    render(<PayLaterTabs tables={[{ num: 5 }]} />);
    fireEvent.click(screen.getByRole("tab", { name: "Dining mode" }));
    expect(screen.getByText(/off until OrderIn turns them on/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Most tables"), { target: { value: "postpaid" } });
    fireEvent.change(screen.getByLabelText("Table 5"), { target: { value: "prepaid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save dining mode" }));
    await waitFor(() => expect(saveDiningSettings).toHaveBeenCalled());
    const saved = saveDiningSettings.mock.calls[0][0];
    expect(saved).toEqual({
      mode: "postpaid",
      postpaid: { firstOrderApproval: "always", maxOpenAmount: 3000, joinApproval: "owner_or_staff" },
      idleAlertMinutes: 45,
      tables: { 5: { mode: "prepaid" } },
    });
    expect("postpaidAllowed" in saved).toBe(false);
  });
});
