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
});
