import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ComboBuilder, { comboCartLine } from "./ComboBuilder";
import { ComboCard } from "../../menu/ComboSection";
import { CartProvider, useCart } from "../../context/CartContext";
import { priceCombo } from "../../utils/combo";

const menuById = {
  pizza: { name: "Margherita", price: 399 },
  garlic: { name: "Garlic bread", price: 149 },
  coke: { name: "Coke", price: 129 },
  mojito: { name: "Mojito", price: 159 },
  lassi: { name: "Lassi", price: 129, availability: "Sold out" },
};
const combo = {
  name: "Party Combo",
  active: true,
  slots: [
    { id: "main", type: "fixed", itemId: "pizza", quantity: 1 },
    { id: "side", type: "fixed", itemId: "garlic", quantity: 1 },
    { id: "drinks", type: "choice", label: "Drinks", pick: 2, options: [{ itemId: "coke" }, { itemId: "mojito" }, { itemId: "lassi" }] },
  ],
  discount: { type: "flat", value: 137 },
};

describe("combo card", () => {
  it("shows the crossed-out total, the price and the saving", () => {
    render(<ComboCard combo={combo} menuById={{ ...menuById, lassi: { name: "Lassi", price: 129 } }} onOpen={vi.fn()} />);
    expect(screen.getByTestId("combo-original").textContent).toBe("₹836");
    expect(screen.getByTestId("combo-price").textContent).toBe("₹699");
    expect(screen.getByText("You save ₹137")).toBeInTheDocument();
    expect(screen.getByText(/Margherita \+ Garlic bread \+ 2 Drinks/)).toBeInTheDocument();
  });

  it("is greyed out with 'Not available now' when it cannot be ordered", () => {
    const onOpen = vi.fn();
    render(<ComboCard combo={combo} menuById={{ ...menuById, garlic: { name: "Garlic bread", price: 149, availability: "no" } }} onOpen={onOpen} />);
    expect(screen.getByText("Not available now")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /not available now/ }));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("combo builder", () => {
  it("enables Add only when every part is complete, then hands over the picks", () => {
    const onAdd = vi.fn();
    render(<ComboBuilder combo={combo} comboId="party" menuById={menuById} onAdd={onAdd} onClose={vi.fn()} />);
    expect(screen.getByText(/Margherita/).textContent).toMatch(/✓/);
    const add = screen.getByRole("button", { name: "Add combo" });
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Coke/));
    expect(screen.getByLabelText("1 of 2 chosen")).toBeInTheDocument();
    expect(add).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Mojito/));
    expect(screen.getByLabelText("2 of 2 chosen")).toBeInTheDocument();
    expect(add).not.toBeDisabled();
    expect(screen.getByText("₹699")).toBeInTheDocument();
    fireEvent.click(add);
    expect(onAdd.mock.calls[0][0]).toEqual([
      { slotId: "drinks", itemId: "coke", selectedOptions: [] },
      { slotId: "drinks", itemId: "mojito", selectedOptions: [] },
    ]);
    expect(onAdd.mock.calls[0][1].priceMinor).toBe(69900);
  });

  it("an out-of-stock choice cannot be ticked", () => {
    render(<ComboBuilder combo={combo} comboId="party" menuById={menuById} onAdd={vi.fn()} onClose={vi.fn()} />);
    const lassi = screen.getByLabelText(/Lassi/);
    expect(lassi).toBeDisabled();
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    fireEvent.click(lassi);
    expect(screen.getByLabelText("0 of 2 chosen")).toBeInTheDocument();
  });
});

describe("offers switched off (realOffersEnabled: false)", () => {
  const allIn = { ...menuById, lassi: { name: "Lassi", price: 129 } };

  it("the card shows one price, with no crossed-out total and no saving", () => {
    render(<ComboCard combo={combo} menuById={allIn} realOffersEnabled={false} onOpen={vi.fn()} />);
    expect(screen.getByTestId("combo-price").textContent).toBe("₹836");
    expect(screen.queryByTestId("combo-original")).toBeNull();
    expect(screen.queryByText(/You save/)).toBeNull();
  });

  it("the builder shows one price, with no crossed-out total and no saving", () => {
    const onAdd = vi.fn();
    const { container } = render(<ComboBuilder combo={combo} comboId="party" menuById={menuById} realOffersEnabled={false} onAdd={onAdd} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText(/Coke/));
    fireEvent.click(screen.getByLabelText(/Mojito/));
    expect(screen.getByText("₹836")).toBeInTheDocument();
    expect(container.querySelector(".combo-builder__total s")).toBeNull();
    expect(screen.queryByText(/You save/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add combo" }));
    expect(onAdd.mock.calls[0][1].priceMinor).toBe(83600);
    expect(onAdd.mock.calls[0][1].discountMinor).toBe(0);
  });
});

function Harness() {
  const { cartItems, addCombo } = useCart();
  const line = (picks) => comboCartLine(combo, "party", picks, priceCombo(combo, picks, menuById));
  const a = [{ slotId: "drinks", itemId: "coke" }, { slotId: "drinks", itemId: "mojito" }];
  const b = [{ slotId: "drinks", itemId: "mojito" }, { slotId: "drinks", itemId: "coke" }];
  const c = [{ slotId: "drinks", itemId: "coke" }, { slotId: "drinks", itemId: "garlic" }];
  return (
    <div>
      <span data-testid="lines">{cartItems.map((i) => `${i.cartKey}x${i.quantity}`).join(" | ")}</span>
      <button onClick={() => addCombo(line(a))}>add-a</button>
      <button onClick={() => addCombo(line(b))}>add-b</button>
      <button onClick={() => addCombo({ ...line(a), picks: c })}>add-c</button>
    </div>
  );
}

describe("combo cart lines", () => {
  beforeEach(() => localStorage.clear());
  it("the same picks add up on one line; different picks make two lines", () => {
    render(<MemoryRouter><CartProvider><Harness /></CartProvider></MemoryRouter>);
    fireEvent.click(screen.getByText("add-a"));
    fireEvent.click(screen.getByText("add-b")); // same picks, other order
    expect(screen.getByTestId("lines").textContent).toBe("combo:party:drinks:coke,drinks:mojitox2");
    fireEvent.click(screen.getByText("add-c"));
    expect(screen.getByTestId("lines").textContent.split(" | ")).toHaveLength(2);
  });
});
