// GENERATED from shared/customer/i18n/i18n.test.jsx by scripts/sync-shared.js. Do not edit this copy.

import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { t, setLanguage, getLanguage, LANGUAGES } from "./i18n";
import LanguagePicker from "./LanguagePicker";
import en from "./locales/en.js";
import te from "./locales/te.js";
import hi from "./locales/hi.js";
import ta from "./locales/ta.js";
import ml from "./locales/ml.js";
import de from "./locales/de.js";
import ar from "./locales/ar.js";

afterEach(() => act(() => setLanguage("en")));

describe("diner languages (TODO F5)", () => {
  it("offers English, Telugu, Hindi, Tamil, Malayalam, German and Arabic", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(["en", "te", "hi", "ta", "ml", "de", "ar"]);
  });

  it("every translation has exactly the English keys and the same placeholders", () => {
    const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const [code, dict] of Object.entries({ te, hi, ta, ml, de, ar })) {
      expect(Object.keys(dict).sort(), code).toEqual(Object.keys(en).sort());
      for (const k of Object.keys(en)) expect(holes(dict[k]), `${code} ${k}`).toBe(holes(en[k]));
    }
  });

  it("translates, fills placeholders, remembers the choice and falls back to English", () => {
    act(() => setLanguage("hi"));
    expect(getLanguage()).toBe("hi");
    expect(localStorage.getItem("orderin_lang")).toBe("hi");
    expect(document.documentElement.lang).toBe("hi");
    expect(t("auth.sendOtp")).toBe("OTP भेजें");
    expect(t("authErr.short", { min: 6 })).toBe("कम से कम 6 अक्षर रखें।");
    expect(t("no.such.key")).toBe("no.such.key");
    act(() => setLanguage("xx"));
    expect(getLanguage()).toBe("en");
  });

  it("Arabic turns the page right to left, and back", () => {
    act(() => setLanguage("ar"));
    expect(document.documentElement.dir).toBe("rtl");
    expect(t("help.open")).toBe("تحتاج مساعدة؟");
    act(() => setLanguage("de"));
    expect(document.documentElement.dir).toBe("ltr");
    expect(t("help.waiter")).toBe("Kellner rufen");
  });

  it("the picker switches the language and re-renders", () => {
    render(<LanguagePicker />);
    fireEvent.change(screen.getByLabelText("Language"), { target: { value: "te" } });
    expect(screen.getByLabelText("భాష")).toBeTruthy();
  });
});
