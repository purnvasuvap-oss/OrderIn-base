// GENERATED from shared/customer/SignedInRedirect.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import SignedInRedirect from "./SignedInRedirect";

const Where = () => { const l = useLocation(); return <p>at {l.pathname}{l.search}</p>; };
const renderAt = (url) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/login" element={<SignedInRedirect><p>login form</p></SignedInRedirect>} />
      <Route path="/menu" element={<Where />} />
    </Routes>
  </MemoryRouter>
);

describe("/login for a diner who is already signed in", () => {
  beforeEach(() => localStorage.clear());

  it("shows the login form when nobody is signed in", () => {
    renderAt("/login?table=3");
    expect(screen.getByText("login form")).toBeInTheDocument();
  });

  it("sends a signed-in diner back to the menu for the table in the link", () => {
    localStorage.setItem("user", JSON.stringify({ username: "A" }));
    localStorage.setItem("tableNumber", "2");
    renderAt("/login?table=7");
    expect(screen.getByText("at /menu?table=7")).toBeInTheDocument();
    expect(localStorage.getItem("tableNumber")).toBe("7");
  });

  it("uses the saved table when the link has none", () => {
    localStorage.setItem("user", JSON.stringify({ username: "A" }));
    localStorage.setItem("tableNumber", "4");
    renderAt("/login");
    expect(screen.getByText("at /menu?table=4")).toBeInTheDocument();
  });

  it("ignores a broken saved session", () => {
    localStorage.setItem("user", "{not json");
    renderAt("/login");
    expect(screen.getByText("login form")).toBeInTheDocument();
  });
});
