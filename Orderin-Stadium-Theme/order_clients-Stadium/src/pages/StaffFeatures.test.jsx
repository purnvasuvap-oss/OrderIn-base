// GENERATED from shared/staff/features/pages/StaffFeatures.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";

vi.mock("../hooks/useRestaurantName", () => ({ default: () => "Test Kitchen" }));
vi.mock("../firebase", () => ({ db: {} }));
const { orders } = vi.hoisted(() => ({ orders: [] }));
vi.mock("firebase/firestore", () => ({
  collection: () => "orders",
  getDocs: async () => ({ docs: orders.map((o, i) => ({ id: `o${i}`, data: () => o })) }),
}));

import StaffSettings from "./StaffSettings";
import StaffReports from "./StaffReports";
import StaffNotFound from "./StaffNotFound";
import StaffMoreTools from "../components/StaffMoreTools";
import routes from "../routes";

const Where = () => <p>at {useLocation().pathname}</p>;
const renderAt = (el, url = "/x") => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/x" element={el} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>
);

describe("staff Settings, Reports, More tools and page not found", () => {
  beforeEach(() => { sessionStorage.clear(); localStorage.clear(); orders.length = 0; });

  it("Settings opens the real settings screens", async () => {
    renderAt(<StaffSettings />);
    expect(screen.getByText("Test Kitchen")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Online orders/ }));
    expect(screen.getByText(`at ${routes.onlineOrdersSettings}`)).toBeInTheDocument();
  });

  it("Reports asks for the Finance PIN first", () => {
    renderAt(<StaffReports />);
    expect(screen.getByText("Finance PIN needed")).toBeInTheDocument();
  });

  it("Reports shows today's sales once unlocked", async () => {
    sessionStorage.setItem("financeAuth", "true");
    orders.push({ createdAt: Date.now(), paymentStatus: "paid", total: 250, items: [{ name: "Dosa", quantity: 2 }] });
    renderAt(<StaffReports />);
    expect(await screen.findByTestId("report-stats")).toHaveTextContent("₹250.00");
    expect(screen.getByText("Dosa")).toBeInTheDocument();
  });

  it("an unknown address says so instead of bouncing", async () => {
    localStorage.setItem("auth", "true");
    renderAt(<StaffNotFound />);
    expect(screen.getByRole("alert")).toHaveTextContent("Page not found");
    await userEvent.click(screen.getByRole("button", { name: "Go to the dashboard" }));
    expect(screen.getByText(`at ${routes.dashboard}`)).toBeInTheDocument();
  });

  it("More tools shows only the cards asked for", () => {
    renderAt(<StaffMoreTools only={["settings", "reports"]} />);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});
