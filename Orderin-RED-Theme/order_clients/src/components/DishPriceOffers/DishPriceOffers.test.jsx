// GENERATED from shared/staff/DishPriceOffers.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../../services/expiryOfferService", () => ({
  applyExpiryOffer: vi.fn(), endExpiryOffer: vi.fn(), priceString: (n) => String(n),
}));
vi.mock("../../utils/notify", () => ({ default: vi.fn() }));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
let switchDoc = null;
vi.mock("firebase/firestore", () => ({
  doc: (...path) => path.slice(1).join("/"),
  onSnapshot: (_ref, next) => { next({ exists: () => switchDoc !== null, data: () => switchDoc }); return () => {}; },
}));

const { shownOriginal, ShownDiscountField, RealOfferField } = await import("./DishPriceOffers.jsx");

describe("dish price offers", () => {
  it("works out the struck-through price from the % off shown", () => {
    expect(shownOriginal("200", 20)).toBe(250);
    expect(shownOriginal("200", 50)).toBe(400);
    expect(shownOriginal("200", 0)).toBe(0); // off by default
    expect(shownOriginal("200", "")).toBe(0);
    expect(shownOriginal("200", undefined)).toBe(0);
  });

  it("shows the % box only for promotion dishes", () => {
    const { container, rerender } = render(<ShownDiscountField item={{ price: "200" }} onChange={() => {}} />);
    expect(container.textContent).toBe("");
    rerender(<ShownDiscountField item={{ price: "200", promotions: true }} onChange={() => {}} />);
    expect(screen.getByText(/Off: no discount is shown/)).toBeTruthy();
    rerender(<ShownDiscountField item={{ price: "200", promotions: true, promotionShownOff: 50 }} onChange={() => {}} shownEnabled />);
    expect(screen.getByText(/Customers pay ₹200/).textContent).toMatch(/₹400/);
  });

  it("says customers cannot see it while the restaurant switch is off", () => {
    const item = { price: "349", promotions: true, promotionShownOff: 60 };
    switchDoc = null; // no settings saved yet = off
    const { unmount } = render(<ShownDiscountField item={item} onChange={() => {}} />);
    expect(screen.getByText(/Customers do not see this yet/)).toBeTruthy();
    expect(screen.getByText(/Shown discount on promoted dishes/)).toBeTruthy();
    unmount();
    switchDoc = { shownDiscountEnabled: true };
    render(<ShownDiscountField item={item} onChange={() => {}} />);
    expect(screen.queryByText(/Customers do not see this yet/)).toBeNull();
    expect(screen.getByText(/Customers pay ₹349/).textContent).toMatch(/₹873/);
    switchDoc = null;
  });

  it("asks to save a new dish before a real offer", () => {
    render(<RealOfferField item={{ price: "200" }} onChange={() => {}} />);
    expect(screen.getByText(/Save the dish first/)).toBeTruthy();
  });
});
