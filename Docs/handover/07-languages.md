# 7. Diner languages (TODO F5)

The diner apps offer English, Telugu (తెలుగు), Hindi (हिन्दी), Tamil (தமிழ்),
Malayalam (മലയാളം), German (Deutsch) and Arabic (العربية).

- A picker sits on the login page and on the Profile page. The choice is
  kept on the phone (`localStorage` `orderin_lang`). On a first visit the app
  follows the phone's language, else English.
- Arabic switches the page to right to left (`<html dir="rtl">`).
- Translated today: the login form, the OTP/password sign-in steps and their
  error messages, Profile → Password and Delete my data, "Need help?"
  (call waiter / bill / water), Split the bill, the review page, and the
  legal page links. Each restaurant's own menu text (dish names) stays as
  the restaurant wrote it.
- The legal pages themselves stay in English (lawyer-reviewed text); other
  languages show a one-line note saying so.

## Files

`shared/customer/i18n/` (copied into each diner app's `src/i18n/` by
`node scripts/sync-shared.js`):

- `i18n.js`: `t(key, vars)`, `useT()`, `setLanguage()`. No extra library.
- `LanguagePicker.jsx`: the picker.
- `locales/en.js`: the English source text, one key per string.
- `locales/{te,hi,ta,ml,de,ar}.js`: translations. A missing key falls back
  to English.

## Before launch

The translations were machine-assisted. Have a native speaker read each
file in `locales/` and correct it (edit `shared/`, then run the sync).
The test `i18n.test.jsx` checks every language has the same keys and the
same `{placeholders}` as English.

## Adding text or a language

- New text on a screen: add a key to `en.js` (and the other files), then
  use `const { t } = useT();` and `{t("my.key")}` in the component.
- New language: add `locales/xx.js`, import it in `i18n.js`, add it to
  `LANGUAGES` (with `dir: "rtl"` for right-to-left scripts), and add it to
  the list in `scripts/sync-shared.js`.
- The remaining app pages (menu, cart, payments) are written differently in
  each of the 7 apps; translate them screen by screen the same way, or after
  the apps are merged into one codebase (TODO F9).
