import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const state = { docs: [] };
const setDoc = vi.fn(() => Promise.resolve());
const deleteDoc = vi.fn(() => Promise.resolve());
vi.mock("firebase/firestore", () => ({
  collection: (...parts) => ({ path: parts.slice(1).join("/") }),
  doc: (col, id) => ({ path: `${col.path}/${id}` }),
  onSnapshot: (_ref, next) => { next({ docs: state.docs.map((d) => ({ id: d.id, data: () => d })) }); return () => {}; },
  setDoc: (...a) => setDoc(...a),
  deleteDoc: (...a) => deleteDoc(...a),
  serverTimestamp: () => "now",
}));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r4" }));

import ComboEditor, { ComboForm, comboForSave } from "./ComboEditor";

const menuItems = [
  { id: "pizza", name: "Margherita", price: "399" },
  { id: "garlic", name: "Garlic bread", price: 149 },
  { id: "coke", name: "Coke", price: 129 },
  { id: "mojito", name: "Mojito", price: 159 },
];
const party = (discount) => ({
  name: "Party Combo",
  description: "",
  photoUrl: "",
  sortOrder: 0,
  active: true,
  slots: [
    { id: "main", type: "fixed", itemId: "pizza", quantity: 1 },
    { id: "side", type: "fixed", itemId: "garlic", quantity: 1 },
    { id: "drinks", type: "choice", label: "Drinks", pick: 2, allowRepeat: false, options: [{ itemId: "coke", upcharge: 0 }, { itemId: "mojito", upcharge: 0 }] },
  ],
  discount,
});

beforeEach(() => { state.docs = []; setDoc.mockClear(); deleteDoc.mockClear(); });

describe("combo editor", () => {
  it("previews the example: ₹836 crossed out, ₹699, You save ₹137", () => {
    render(<ComboForm initial={party({ type: "flat", value: 137 })} menuItems={menuItems} onSave={vi.fn()} onCancel={vi.fn()} />);
    const preview = screen.getByLabelText("Price preview");
    expect(preview.querySelector("s").textContent).toBe("₹836");
    expect(within(preview).getByText("₹699")).toBeTruthy();
    expect(preview.textContent).toMatch(/You save ₹137/);
  });

  it("blocks a save at 0% and at 95%", async () => {
    const onSave = vi.fn();
    for (const value of [0, 95]) {
      const { unmount } = render(<ComboForm initial={party({ type: "percent", value })} menuItems={menuItems} onSave={onSave} onCancel={vi.fn()} />);
      fireEvent.click(screen.getByText("Save combo"));
      expect(screen.getByRole("alert").textContent).toMatch(/1 to 90/);
      unmount();
    }
    expect(onSave).not.toHaveBeenCalled();
  });

  it("saves a valid combo with numbers as numbers", async () => {
    const onSave = vi.fn(() => Promise.resolve());
    const c = party({ type: "percent", value: "15" });
    c.slots[0].quantity = "1";
    render(<ComboForm initial={c} menuItems={menuItems} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByText("Save combo"));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved.discount).toEqual({ type: "percent", value: 15 });
    expect(saved.slots[0]).toEqual({ id: "main", type: "fixed", itemId: "pizza", quantity: 1 });
    expect(comboForSave(c).slots[2].options).toEqual([{ itemId: "coke", upcharge: 0 }, { itemId: "mojito", upcharge: 0 }]);
  });

  it("lists combos, writes new ones to Restaurant/{rid}/combos and asks before deleting", async () => {
    state.docs = [{ id: "party", ...party({ type: "flat", value: 137 }) }];
    render(<ComboEditor menuItems={menuItems} />);
    expect(screen.getByText("Party Combo")).toBeTruthy();
    expect(screen.getByText(/₹137 off/)).toBeTruthy();

    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByText("Delete"));
    expect(deleteDoc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Delete"));
    await waitFor(() => expect(deleteDoc).toHaveBeenCalledWith({ path: "Restaurant/r4/combos/party" }));
    confirm.mockRestore();

    fireEvent.click(screen.getByText("Edit"));
    fireEvent.click(screen.getByText("Save combo"));
    await waitFor(() => expect(setDoc).toHaveBeenCalled());
    expect(setDoc.mock.calls[0][0]).toEqual({ path: "Restaurant/r4/combos/party" });
    expect(setDoc.mock.calls[0][1]).toMatchObject({ name: "Party Combo", discount: { type: "flat", value: 137 } });
  });
});
