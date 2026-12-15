import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const callOrderFunction = vi.fn();
vi.mock("../../firebaseConfig", () => ({ app: {}, db: {} }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
vi.mock("../../utils/serverOrders", () => ({ serverOrdersEnabled: () => true, callOrderFunction: (...a) => callOrderFunction(...a) }));

const { readScan, readTab, openOrJoinTable, onPostpaidTab } = await import("../tabSession");
const { useTableNumber } = await import("../../hooks/useTableNumber");
const { tabPayUrl } = await import("../TabBill");

function Probe() {
  const { tableNumber } = useTableNumber();
  return <span data-testid="t">{tableNumber}</span>;
}

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); callOrderFunction.mockReset(); });

describe("pay-later table session", () => {
  it("keeps the QR key from ?table=5&k=... for the server", () => {
    render(<MemoryRouter initialEntries={["/menu?table=5&k=KEY123"]}><Probe /></MemoryRouter>);
    expect(readScan()).toEqual({ table: "5", key: "KEY123" });
  });

  it("on a pay-later tab, the table is the server's, not the old saved one", () => {
    localStorage.setItem("tableNumber", "9");
    sessionStorage.setItem("orderin_tab", JSON.stringify({ rid: "r1", mode: "postpaid", status: "member", sessionId: "TS-5", tableNo: "5" }));
    const { getByTestId } = render(<MemoryRouter initialEntries={["/menu"]}><Probe /></MemoryRouter>);
    expect(getByTestId("t").textContent).toBe("5");
  });

  it("saves what the server says: member, waiting (with the scan to ask again) or prepaid", async () => {
    callOrderFunction.mockResolvedValueOnce({ mode: "postpaid", tableNo: "5", sessionId: "TS-5", status: "member", tab: { isOwner: true } });
    await openOrJoinTable({ table: "5", key: "K", name: "Asha" });
    expect(callOrderFunction.mock.calls[0][1]).toBe("openOrJoinTable");
    expect(callOrderFunction.mock.calls[0][2]).toEqual({ rid: "r1", tableNo: "5", key: "K", name: "Asha" });
    expect(onPostpaidTab(readTab())).toBe(true);

    callOrderFunction.mockResolvedValueOnce({ mode: "postpaid", tableNo: "5", sessionId: "TS-5", status: "waiting", ownerName: "Asha" });
    await openOrJoinTable({ table: "5", key: "K", name: "Ravi" });
    expect(readTab()).toMatchObject({ status: "waiting", ownerName: "Asha", retry: { table: "5", key: "K" } });
    expect(onPostpaidTab(readTab())).toBe(false);

    callOrderFunction.mockResolvedValueOnce({ mode: "prepaid", tableNo: "7" });
    await openOrJoinTable({ table: "7", key: "K", name: "A" });
    expect(readTab()).toMatchObject({ mode: "prepaid", tableNo: "7" });
    expect(localStorage.getItem("tableNumber")).toBe("7");
  });

  it("the pay link carries only the restaurant, tab and bill IDs (and the lines to show)", () => {
    const url = new URL(tabPayUrl("TS-5", { billId: "TS-5-B1", total: 1079, bill: { lines: [{ code: "total", label: "Total", amount: 1079 }] } }));
    expect(url.searchParams.get("rid")).toBe("r1");
    expect(url.searchParams.get("sessionId")).toBe("TS-5");
    expect(url.searchParams.get("billId")).toBe("TS-5-B1");
    expect(JSON.parse(url.searchParams.get("bill"))).toEqual([{ code: "total", label: "Total", amount: 1079 }]);
    expect(url.searchParams.get("orderId")).toBeNull();
  });
});
