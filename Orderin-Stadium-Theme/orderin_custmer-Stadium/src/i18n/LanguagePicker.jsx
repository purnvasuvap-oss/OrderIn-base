// GENERATED from shared/customer/i18n/LanguagePicker.jsx by scripts/sync-shared.js. Do not edit this copy.

// Language picker for diners (TODO F5). Source: shared/customer/i18n/LanguagePicker.jsx.
import React, { useId } from "react";
import { LANGUAGES, useT } from "./i18n";

export default function LanguagePicker({ style }) {
  const { t, lang, setLanguage } = useT();
  const id = useId();
  return (
    <div className="language-picker" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "12px 0", fontSize: 14, ...style }}>
      <label htmlFor={id}>{t("lang.label")}</label>
      <select id={id} value={lang} onChange={(e) => setLanguage(e.target.value)} style={{ minHeight: 36, padding: "4px 8px", borderRadius: 8 }}>
        {LANGUAGES.map((l) => <option key={l.code} value={l.code} lang={l.code}>{l.name}</option>)}
      </select>
    </div>
  );
}
