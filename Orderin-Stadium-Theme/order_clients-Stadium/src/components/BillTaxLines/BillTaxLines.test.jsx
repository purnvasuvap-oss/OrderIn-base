// GENERATED from shared/staff/BillTaxLines.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { render, screen } from "@testing-library/react";
import BillTaxLines from "./BillTaxLines";

describe("BillTaxLines", () => {
  it("shows the platform charge, its GST and the round-off as their own lines", () => {
    const bill = { lines: [
      { code: "items", label: "Items subtotal", minor: 8000 },
      { code: "platform_fee", label: "Platform charge", minor: 400 },
      { code: "platform_fee_tax", label: "GST 18% on Platform charge", minor: 72 },
      { code: "round_off", label: "Round off", minor: -72 },
      { code: "total", label: "Total", minor: 8400 },
    ] };
    render(<BillTaxLines order={{ tax: 4, bill }} />);
    expect(screen.getByText(/^Platform charge:/)).toHaveTextContent("Platform charge: ₹4.00");
    expect(screen.getByText(/GST 18% on Platform charge:/)).toHaveTextContent("₹0.72");
    expect(screen.getByText(/Round off:/)).toHaveTextContent("-₹0.72");
    expect(screen.queryByText(/Items subtotal/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Tax:/)).not.toBeInTheDocument();
  });

  it("keeps the single Tax line for older orders", () => {
    render(<BillTaxLines order={{ tax: 5 }} />);
    expect(screen.getByText(/Tax:/)).toHaveTextContent("Tax: ₹5.00");
  });

  // PR #9 rectification, item 7: the shape the server really saves.
  it("reads the saved bill lines (amount in rupees)", () => {
    const bill = { lines: [
      { code: "items", label: "Items subtotal", amount: 80 },
      { code: "platform_fee", label: "Platform charge", amount: 4 },
      { code: "platform_fee_tax", label: "GST 18% on Platform charge", amount: 0.72 },
      { code: "round_off", label: "Round off", amount: -0.72 },
      { code: "packing", label: "Packing", amount: 0 },
      { code: "total", label: "Total", amount: 84 },
    ] };
    render(<BillTaxLines order={{ tax: 4, bill }} />);
    expect(screen.getByText(/^Platform charge:/)).toHaveTextContent("Platform charge: ₹4.00");
    expect(screen.getByText(/GST 18% on Platform charge:/)).toHaveTextContent("₹0.72");
    expect(screen.getByText(/Round off:/)).toHaveTextContent("-₹0.72");
    expect(screen.queryByText(/Packing/)).not.toBeInTheDocument();
    // The lines add up: 80 + 4 + 0.72 - 0.72 = 84.
  });
});
