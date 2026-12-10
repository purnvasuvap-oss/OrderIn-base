// GENERATED from shared/staff/OrderPaymentBadge.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { render, screen } from "@testing-library/react";
import OrderPaymentBadge from "./OrderPaymentBadge";

describe("OrderPaymentBadge", () => {
  it("shows Unpaid with the method and the counter code", () => {
    render(<OrderPaymentBadge order={{ paymentStatus: "unpaid", paymentType: "Cash", verificationCode: "1234" }} />);
    expect(screen.getByText("Unpaid")).toBeInTheDocument();
    expect(screen.getByText("Cash")).toBeInTheDocument();
    expect(screen.getByText("#1234")).toBeInTheDocument();
  });

  it("hides the code once paid and shows the amount", () => {
    render(<OrderPaymentBadge order={{ paymentStatus: "paid", paymentType: "Cash", verificationCode: "1234", paidAmount: 85 }} />);
    expect(screen.getByText("Paid ₹85.00")).toBeInTheDocument();
    expect(screen.queryByText("#1234")).not.toBeInTheDocument();
  });

  it("shows nothing for delivery-app orders", () => {
    const { container } = render(<OrderPaymentBadge order={{ isAggregator: true, paymentStatus: "paid" }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
