import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";

const h = vi.hoisted(() => ({ status: { online: true, pending: 2, failed: 3 }, cloud: { needsSignIn: false }, logout: vi.fn(), navigate: vi.fn() }));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig()), useNavigate: () => h.navigate }));
vi.mock("../../context/AuthContext", () => ({ useAuth: () => ({ user: { name: "Cashier", role: "cashier" }, logout: h.logout }) }));
vi.mock("../../hooks/useOnlineStatus", () => ({ useOnlineStatus: () => h.status }));
vi.mock("../../hooks/useCloudSignIn", () => ({ useCloudSignIn: () => h.cloud }));
vi.mock("../../hooks/usePrinterStatus", () => ({ usePrinterStatus: () => null }));
vi.mock("../../lib/notifications", () => ({ permission: () => "default", unreadCount: () => 0 }));

const Topbar = (await import("../Topbar")).default;
const CloudSignInBanner = (await import("../CloudSignInBanner")).default;
const renderIt = (el) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("cloud sync in the header (PR #9 rectification, item 1)", () => {
  beforeEach(() => { h.navigate.mockClear(); h.status = { online: true, pending: 2, failed: 3 }; h.cloud = { needsSignIn: false }; });

  it("counts waiting and failed items, in red when some failed, and opens the sync panel", async () => {
    renderIt(<Topbar title="POS" />);
    const pill = screen.getByRole("button", { name: /Cloud sync: 2 waiting, 3 failed/ });
    expect(pill).toHaveTextContent("5");
    expect(pill).toHaveClass("status-sync-bad");
    await userEvent.click(pill);
    expect(h.navigate).toHaveBeenCalledWith("/settings", { state: { tab: "Sync" } });
  });

  it("shows nothing when everything is in the cloud", () => {
    h.status = { online: true, pending: 0, failed: 0 };
    renderIt(<Topbar title="POS" />);
    expect(screen.queryByRole("button", { name: /Cloud sync/ })).not.toBeInTheDocument();
  });

  it("asks to sign in again when the till has no cloud sign-in, and keeps the sales", async () => {
    h.status = { online: true, pending: 4, failed: 0 };
    h.cloud = { needsSignIn: true };
    renderIt(<><Topbar title="POS" /><CloudSignInBanner /></>);
    expect(screen.getByRole("button", { name: /Cloud sync: 4 waiting/ })).toHaveClass("status-sync-bad");
    expect(screen.getByRole("alert")).toHaveTextContent("Sign in again to sync with the cloud.");
    await userEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    expect(h.logout).toHaveBeenCalled();
  });
});
