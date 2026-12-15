// GENERATED from shared/customer/legal/LegalPage.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * /privacy, /terms and /refunds (TODO F7). Public: no login needed.
 * Text: legalText.js (templates for the buyer's lawyer).
 */
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../../firebaseConfig";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";
import { LEGAL_KINDS, LEGAL_TITLES, legalInfo, legalSections } from "./legalText";
import { useT } from "../../i18n/i18n";

const PLATFORM = String(import.meta.env?.VITE_PLATFORM_NAME || "OrderIn");

const page = { maxWidth: 760, margin: "0 auto", padding: "24px 18px 48px", lineHeight: 1.6, color: "inherit", fontFamily: "inherit" };
const note = { background: "#fef3c7", color: "#78350f", border: "1px solid #f59e0b", borderRadius: 10, padding: "10px 14px", fontSize: 14, margin: "0 0 18px" };

export default function LegalPage({ kind, restaurant: given = null, children = null }) {
  const { t, lang } = useT();
  const [restaurant, setRestaurant] = useState(given);

  useEffect(() => {
    if (given) return undefined;
    let live = true;
    getDoc(doc(db, "Restaurant", APP_RESTAURANT_ID))
      .then((snap) => live && setRestaurant(snap.exists() ? snap.data() : {}))
      .catch(() => live && setRestaurant({}));
    return () => { live = false; };
  }, [given]);

  const safeKind = LEGAL_KINDS.includes(kind) ? kind : "privacy";
  const info = legalInfo(restaurant || {}, PLATFORM);
  return (
    <main style={page} className="legal-page" lang="en" dir="ltr">
      <h1 style={{ fontSize: 26, margin: "0 0 4px" }}>{LEGAL_TITLES[safeKind]}</h1>
      <p style={{ margin: "0 0 16px", opacity: 0.75 }}>{info.businessName}</p>
      {lang !== "en" && <p style={{ margin: "0 0 12px", fontSize: 14 }} lang={lang} dir="auto">{t("legal.englishOnly")}</p>}
      {!info.reviewed && (
        <p style={note} role="note">
          Template wording, still to be reviewed by the restaurant&apos;s lawyer.
        </p>
      )}
      {legalSections(safeKind, info).map((s) => (
        <section key={s.heading} style={{ margin: "0 0 18px" }}>
          <h2 style={{ fontSize: 18, margin: "0 0 6px" }}>{s.heading}</h2>
          {s.paragraphs.map((p) => <p key={p} style={{ margin: "0 0 8px" }}>{p}</p>)}
        </section>
      ))}
      {children}
      <nav aria-label="Legal pages" style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 24, fontSize: 14 }}>
        {LEGAL_KINDS.filter((k) => k !== safeKind).map((k) => <a key={k} href={`/${k}`}>{t(`legal.${k}`)}</a>)}
        <a href="/">{t("legal.back")}</a>
      </nav>
    </main>
  );
}

/** Small footer links, for the login page. */
export function LegalLinks({ style }) {
  const { t } = useT();
  return (
    <nav aria-label="Legal pages" style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap", fontSize: 12, opacity: 0.8, margin: "16px 0", ...style }}>
      {LEGAL_KINDS.map((k) => <a key={k} href={`/${k}`} style={{ color: "inherit" }}>{t(`legal.${k}`)}</a>)}
    </nav>
  );
}
