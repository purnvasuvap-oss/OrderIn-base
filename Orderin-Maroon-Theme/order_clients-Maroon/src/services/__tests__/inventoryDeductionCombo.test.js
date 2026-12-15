import { describe, it, expect, vi } from "vitest";

vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: vi.fn(), doc: vi.fn(), getDocs: vi.fn(), runTransaction: vi.fn(), arrayUnion: vi.fn(), Timestamp: { now: vi.fn() },
}));
vi.mock("../inventoryBatchService", () => ({ RESTAURANT_PATH: "Restaurant/r4", consumeFromBatches: vi.fn(), recordInventoryAction: vi.fn() }));

import { expandComboLines } from "../inventoryDeductionService";
import { computeIngredientUsage } from "../../utils/expiryOffers";

const menu = [
  { id: "pizza", name: "Margherita", ingredients: [{ name: "Cheese", qty: 100, unit: "g" }, { name: "Dough", qty: 1, unit: "pc" }] },
  { id: "coke", name: "Coke", ingredients: [{ name: "Coke can", qty: 1, unit: "pc" }] },
  // A dish whose ID matches the combo's: must not be deducted for the combo.
  { id: "party", name: "Party platter", ingredients: [{ name: "Cheese", qty: 999, unit: "g" }] },
];

describe("stock deduction for combos", () => {
  it("a combo uses exactly the sum of its dishes", () => {
    const combo = {
      id: "party", kind: "combo", name: "Party Combo", quantity: 2,
      combo: { items: [{ itemId: "pizza", name: "Margherita", quantity: 1 }, { itemId: "coke", name: "Coke", quantity: 1 }, { itemId: "coke", name: "Coke", quantity: 1 }] },
    };
    const fromCombo = computeIngredientUsage(expandComboLines([combo]), menu).usage;
    const fromDishes = computeIngredientUsage([{ id: "pizza", name: "Margherita", quantity: 2 }, { id: "coke", name: "Coke", quantity: 4 }], menu).usage;
    const sort = (u) => [...u].sort((a, b) => a.name.localeCompare(b.name));
    expect(sort(fromCombo)).toEqual(sort(fromDishes));
    expect(sort(fromCombo)).toEqual([
      { name: "Cheese", qty: 200, unit: "g" }, { name: "Coke can", qty: 4, unit: "pc" }, { name: "Dough", qty: 2, unit: "pc" },
    ]);
  });

  it("leaves normal dishes alone", () => {
    const dish = { id: "pizza", name: "Margherita", quantity: 1 };
    expect(expandComboLines([dish])).toEqual([dish]);
  });
});
