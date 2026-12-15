// GENERATED from shared/customer/brand/brand.test.js by scripts/sync-shared.js. Do not edit this copy.

import { describe, it, expect, beforeEach } from "vitest";
import {
  THEMES, normalizeBranding, brandCssVars, applyBranding, formatBrandMoney, formatBrandTime,
  restaurantDisplayName, loadBranding, resetBrandingCache,
} from "./brand";

describe("white-label settings (TODO F9)", () => {
  beforeEach(() => resetBrandingCache());

  it("nothing set: today's look, INR, India time", () => {
    const b = normalizeBranding(undefined);
    expect(b).toEqual({ displayName: "", logoUrl: "", theme: null, colors: {}, currency: "INR", locale: "en-IN", timeZone: "Asia/Kolkata" });
    expect(brandCssVars(b)).toEqual({});
  });

  it("a theme is configuration; single colours override it", () => {
    const b = normalizeBranding({ theme: "green", colors: { accent: "#ff0000", text: "red" } });
    expect(b.colors.background).toBe(THEMES.green.background);
    expect(b.colors.accent).toBe("#ff0000");
    expect(b.colors.text).toBe(THEMES.green.text); // "red" is not a hex colour
    expect(brandCssVars(b)["--or-accent"]).toBe("#ff0000");
  });

  it("drops unsafe or unknown values", () => {
    const b = normalizeBranding({ logoUrl: "javascript:alert(1)", currency: "XYZ1", timeZone: "Mars/Base", theme: "nope" });
    expect(b.logoUrl).toBe("");
    expect(b.currency).toBe("INR");
    expect(b.timeZone).toBe("Asia/Kolkata");
    expect(b.theme).toBe(null);
  });

  it("money and time follow the restaurant's currency, locale and time zone", () => {
    expect(formatBrandMoney(1234.5, { currency: "EUR", locale: "de-DE" })).toMatch(/1\.234,50\s?€/);
    expect(formatBrandMoney(99, normalizeBranding(null))).toBe("₹99.00");
    const t = formatBrandTime(Date.UTC(2026, 11, 7, 6, 30), { locale: "en-GB", timeZone: "Europe/Berlin" });
    expect(t).toMatch(/07:30/);
  });

  it("puts colours, title and icon on the page", () => {
    applyBranding(normalizeBranding({ displayName: "Spice Hut", logoUrl: "https://example.com/logo.png", theme: "maroon" }));
    expect(document.title).toBe("Spice Hut");
    expect(document.documentElement.style.getPropertyValue("--or-background")).toBe(THEMES.maroon.background);
    expect(document.querySelector('link[rel="icon"]').href).toBe("https://example.com/logo.png");
  });

  it("the name comes from branding, else the restaurant's own name field", () => {
    expect(restaurantDisplayName({ branding: { displayName: "Brand" }, Restaurant_name: "Old" })).toBe("Brand");
    expect(restaurantDisplayName({ Restaurant_name: "Old" })).toBe("Old");
  });

  it("loads once per page and survives a failed read", async () => {
    let calls = 0;
    const load = () => { calls += 1; return Promise.resolve({ Restaurant_name: "Cafe", branding: { currency: "usd" } }); };
    const [a, b] = await Promise.all([loadBranding(load), loadBranding(load)]);
    expect(calls).toBe(1);
    expect(a).toBe(b);
    expect(a.displayName).toBe("Cafe");
    expect(a.currency).toBe("USD");
    resetBrandingCache();
    expect((await loadBranding(() => Promise.reject(new Error("offline")))).currency).toBe("INR");
  });
});
