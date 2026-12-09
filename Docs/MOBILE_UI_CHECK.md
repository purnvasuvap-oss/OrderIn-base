# Phone layout check (B9), 8 December 2026

How it was checked: each of the 7 staff apps and the POS was opened in
headless Chrome with phone emulation. "Before" is the live site.
"After" is a local build of this branch, signed in to the same live project.

- The staff apps were checked at 360 px, 390 px and 1366 px.
- The POS was checked as admin.
- On each screen the check counted taps smaller than 44 × 44 px, and listed
  anything wider than the screen.

All new rules are inside `@media (max-width: 600px)`. Tablets and desktops do
not change; nothing at 1366 px was affected.

## What changed

| Where | File | Change |
|---|---|---|
| All 7 staff apps | `shared/staff/mobile-fixes.css` (synced to each `src/mobile-fixes.css`) | Buttons, selects and text fields at least 44 px tall. Bell, log-out, close and row-action icons 44 × 44. Toggle switches keep their own size. |
| All 7 staff apps | same, plus `shared/staff/tableLabels.js` | Menu and inventory tables become one card per row on phones, with each value next to its column name, so nothing runs past the screen and Edit and Delete are always visible. (Added 9 Dec; the script copies the column names onto the cells.) Finance ledgers and the staff roster still scroll inside their box and show "Swipe sideways to see every column →". |
| All 7 staff apps | same | Long dish names wrap. Filter rows and toolbars wrap. Pop-ups fit the screen and scroll inside. |
| Black | same | The inventory toolbar was 10 px wider than the screen (width 100% plus margins); it now fits. |
| Maroon | `TableTabs/TableTabs.css` | Tables board: tiles two per row and 44 px. Tab detail opens as a bottom sheet with two buttons per row. |
| POS | `pos-system/src/mobile-fixes.css`, `pages/Expenses.jsx` | Expenses: the two charts stack instead of running 64 px past the screen. Top bar: the online pill shows only its icon and the avatar is hidden, so the page title is no longer cut to "Po…". Buttons and fields at least 44 px. |

## Before and after (390 px)

Taps are counted as "smaller than 44 px / all taps on the screen".

| App | Screen | Before | After |
|---|---|---|---|
| Maroon | Table Management | 37 / 53 small taps | 0 small |
| Maroon | Staff Management | 15 / 19 small taps | 0 small |
| Maroon | Orders | 7 / 12 small taps | 0 small |
| Maroon | Inventory | 11 / 11 small; table 711 px with no hint | 1 small ("View all" link); table scrolls in its card with the hint |
| Maroon | Menu | 13 / 13 small; table 828 px with no hint | 3 small; table scrolls with the hint |
| Green | Menu | 9 / 9 small | 3 small; table scrolls with the hint |
| Red | Menu | 129 / 129 small | about half (the small in-row inputs) |
| Olive | Finance | 44 / 44 small; table 842 px with no hint | table scrolls with the hint; the ledger's small nav and print buttons remain |
| Black | Inventory | toolbar 400 px on a 390 px screen | fits |
| All 7 | Header | bell and log out 32–36 px | 44 × 44 |
| POS | Expenses | chart card 454 px wide | fits |
| POS | Orders | 54 / 54 small | 0 small |
| POS | Notifications | 43 / 59 small | 3 small |
| POS | Top bar | title cut to "Po…" | full title |

## Left as it is

- The POS category chips run past the screen on purpose: they sit in a row
  that scrolls sideways.
- The finance ledgers and the staff roster still scroll sideways inside their
  box, with the hint. They are account books with many columns; cards would
  make them harder to compare row by row.
- Olive's finance nav buttons and Red's in-row menu inputs are still under
  44 px.

## Screenshots

The screenshots are not committed (tens of MB). The check can be run again
the same way. Files are named `<screen>_<width>.png` per app.
