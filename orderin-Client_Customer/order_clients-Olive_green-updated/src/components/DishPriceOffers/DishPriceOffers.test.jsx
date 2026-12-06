// GENERATED from shared/staff/DishPriceOffers.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../../services/expiryOfferService", () => ({
  applyExpiryOffer: vi.fn(), endExpiryOffer: vi.fn(), priceString: (n) => String(n),
}));
vi.mock("../../utils/notify", () => ({ default: vi.fn() }));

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
    rerender(<ShownDiscountField item={{ price: "200", promotions: true, promotionShownOff: 50 }} onChange={() => {}} />);
    expect(screen.getByText(/Customers pay ₹200/).textContent).toMatch(/₹400/);
  });

  it("asks to save a new dish before a real offer", () => {
    render(<RealOfferField item={{ price: "200" }} onChange={() => {}} />);
    expect(screen.getByText(/Save the dish first/)).toBeTruthy();
  });
});
