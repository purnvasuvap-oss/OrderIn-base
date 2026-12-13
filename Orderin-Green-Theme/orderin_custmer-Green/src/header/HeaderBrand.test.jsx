// GENERATED from shared/customer/HeaderBrand.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { render, screen } from "@testing-library/react";
import HeaderBrand from "./HeaderBrand";

const mockProfile = vi.hoisted(() => ({ value: { profile: { name: "" }, loading: true } }));
vi.mock("../hooks/useRestaurantProfile", () => ({ default: () => mockProfile.value }));

describe("HeaderBrand", () => {
  it("shows the restaurant's name", () => {
    mockProfile.value = { profile: { name: "Crimson Kitchen" }, loading: false };
    render(<HeaderBrand />);
    expect(screen.getByText("Crimson Kitchen")).toBeInTheDocument();
    expect(screen.queryByAltText("OrderIn")).not.toBeInTheDocument();
  });

  it("shows nothing while loading, and the OrderIn logo when there is no name", () => {
    mockProfile.value = { profile: { name: "" }, loading: true };
    const { unmount } = render(<HeaderBrand />);
    expect(screen.queryByAltText("OrderIn")).not.toBeInTheDocument();
    unmount();
    mockProfile.value = { profile: { name: "" }, loading: false };
    render(<HeaderBrand />);
    expect(screen.getByAltText("OrderIn")).toBeInTheDocument();
  });
});
