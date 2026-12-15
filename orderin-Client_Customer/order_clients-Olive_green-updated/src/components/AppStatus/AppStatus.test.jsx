// GENERATED from shared/ui/AppStatus.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, cleanup } from "@testing-library/react";
import { AppErrorBoundary, OfflineBanner, ConfigGate } from "./AppStatus";

afterEach(cleanup);

describe("app status", () => {
  it("shows a reload screen instead of a blank page when the app crashes", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => { throw new Error("boom"); };
    render(<AppErrorBoundary><Boom /></AppErrorBoundary>);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    spy.mockRestore();
  });

  it("renders the app normally when nothing fails", () => {
    render(<AppErrorBoundary><p>menu</p></AppErrorBoundary>);
    expect(screen.getByText("menu")).toBeInTheDocument();
  });

  it("tells people when they are offline, and clears when back", () => {
    render(<OfflineBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("");
    act(() => { window.dispatchEvent(new Event("offline")); });
    expect(screen.getByRole("status")).toHaveTextContent(/offline/);
    act(() => { window.dispatchEvent(new Event("online")); });
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("shows the not-set-up screen, not the app, when settings are missing", () => {
    render(<ConfigGate missing={["VITE_FIREBASE_PROJECT_ID", "VITE_RESTAURANT_ID"]}><p>menu</p></ConfigGate>);
    expect(screen.getByRole("alert")).toHaveTextContent("not set up");
    expect(screen.getByText("VITE_RESTAURANT_ID")).toBeInTheDocument();
    expect(screen.queryByText("menu")).toBeNull();
  });

  it("shows the app when nothing is missing", () => {
    render(<ConfigGate missing={[]}><p>menu</p></ConfigGate>);
    expect(screen.getByText("menu")).toBeInTheDocument();
  });
});
