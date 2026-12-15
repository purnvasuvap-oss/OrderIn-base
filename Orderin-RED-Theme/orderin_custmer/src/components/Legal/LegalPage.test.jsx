// GENERATED from shared/customer/legal/LegalPage.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

vi.mock("../../firebaseConfig", () => ({ db: {} }));
vi.mock("../../config/appRestaurant", () => ({ APP_RESTAURANT_ID: "r1" }));
vi.mock("firebase/firestore", () => ({ doc: () => ({}), getDoc: async () => ({ exists: () => false }) }));

import LegalPage, { LegalLinks } from "./LegalPage";
import { legalInfo, legalSections, LEGAL_KINDS } from "./legalText";

afterEach(cleanup);

const restaurant = { Restaurant_name: "Spice Hub", address: "12 MG Road", city: "Hyderabad", phone: "+91 90000 00000", email: "hi@spice.example" };

describe("legal pages (TODO F7)", () => {
  it("fills in the restaurant's own details and marks the text as a template", () => {
    render(<LegalPage kind="privacy" restaurant={restaurant} />);
    expect(screen.getByRole("heading", { name: "Privacy policy" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(/Template/);
    expect(screen.getAllByText(/Spice Hub/).length).toBeGreaterThan(0);
    expect(screen.getByText(/12 MG Road, Hyderabad/)).toBeInTheDocument();
    expect(screen.getByText(/hi@spice.example/)).toBeInTheDocument();
  });

  it("drops the template notice once the lawyer has reviewed it", () => {
    render(<LegalPage kind="terms" restaurant={{ ...restaurant, legal: { reviewed: true, jurisdiction: "Telangana, India" } }} />);
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.getByText(/law of Telangana, India/)).toBeInTheDocument();
  });

  it("refunds: duplicate payments are refunded automatically; days are configurable", () => {
    const text = JSON.stringify(legalSections("refunds", legalInfo({ ...restaurant, legal: { refundDays: 10 } })));
    expect(text).toMatch(/charged twice/);
    expect(text).toMatch(/within 10 working days/);
  });

  it("every page has content and never leaves a placeholder when the profile is complete", () => {
    for (const k of LEGAL_KINDS) {
      const text = JSON.stringify(legalSections(k, legalInfo(restaurant)));
      expect(text.length).toBeGreaterThan(500);
      expect(text).not.toMatch(/\[restaurant address\]|\[contact email\]|\[contact phone\]/);
    }
    // Without a profile, missing details are left out, never shown as "[...]" (Fix 9).
    for (const kind of LEGAL_KINDS) {
      const bare = JSON.stringify(legalSections(kind, legalInfo({})));
      expect(bare).not.toMatch(/\[[a-z ]+\]|undefined|null|, ,|\(\)/);
    }
    expect(JSON.stringify(legalSections("privacy", legalInfo({})))).toMatch(/in person at the restaurant/);
  });

  it("footer links point to all three pages", () => {
    render(<LegalLinks />);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/privacy", "/terms", "/refunds"]);
  });
});
