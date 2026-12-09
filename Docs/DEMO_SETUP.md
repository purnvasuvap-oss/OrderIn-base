# Demo setup

## Done on 8 December 2026 (with the owner's OK)

- Red (`orderin_restaurant_1`) set to **Active**, managed manually, so the settlement check no longer turns it off.
- Names set: Sugar Rush Desserts (5), Green Bowl (6), Stadium Snacks (7). The other names were left as they were.
- Menus imported from `demo-seed/`: Maroon +15 (17 in all), Green 14, Dessert 15, Stadium 15.
- Maroon **Party Combo** saved, and "Combos on the menu" switched on. Preview: ₹836 crossed out, ₹699.
- Green Staff Management passcode changed to one that no employee PIN matches.

## Done on 9 December 2026 (with the owner's OK)

- Demo data made to look real (backup `~/orderin-backups/demo-cleanup-20261209.json`):
  - Maroon's "Test dishes" are now Plain Dosa, Penne Arrabbiata and Veg Thali in Mains, at the same prices;
  - "Starters & sides" merged into Starters;
  - POS "ntg" is now Tandoori Platter, and "Gobi" is Gobi Manchurian;
  - POS customers "Prefix Test" and "pooja" are now Rahul Verma and Pooja, and their orders match.
  - The POS staff "VAP" and "ABCD" were left alone: they are real people with their own logins.
- Every dish now has a picture (backup `~/orderin-backups/demo-photos-20261209.json`):
  - Dishes with a close match use a photo already in the database, from restaurants 1 to 3. Only `image` and `image_url` were set, never `image_path`, so deleting one of these dishes never deletes the shared file.
  - The others use a demo card in Storage under `demo-images/`. Each card is a pastel background, a food drawing and the dish name.
  - The drawings are Twemoji (https://github.com/jdecked/twemoji), licensed CC-BY 4.0: credit "Twemoji, CC-BY 4.0".
  - Replace any card with a real photo from the staff Menu page.
- Names changed: Black Pepper Bar & Kitchen (2), Olive Café (3), Maroon Kitchen (4). Red (1) is still "OrderIn".
- Restaurants 5, 6 and 7 moved to the correctly spelled IDs `orderin_restaurant_5/6/7`, and the old misspelled ones deleted. See `Docs/ROLLOUT_RENAME.md`.

The sections below describe how this was done, for doing it again.

How to make the demo restaurants look complete. Every step here changes live data, so the owner does it (or OKs it) in the admin panel or the staff app. Nothing here runs by itself.

## Restaurant status

Demo restaurants must be **Active**.

- `Inactive` lets staff log in for 5 days from when it was set, and the staff login page shows "Limited access: N day(s) left".
- `Off` blocks staff login.

Set it in **Admin → Restaurants** (the status control on the restaurant).

On 2026-12-08 Red (`orderin_restaurant_1`) was `Inactive`, set on 7 Dec 2026 at 21:55 IST, so its staff login stops on 12 Dec 2026 at 21:55 IST. The others were `Active`.

## Menus

On 2026-12-08 these restaurants had no dishes at all: Green (`orderin_restuarant_6`), Dessert (`orderin_restuarant_5`) and Stadium (`orderin_restuarant_7`). Their customer flip-books showed only the cover. Maroon (`orderin_restaurant_4`) had 2 dishes. This is missing data, not a code problem.

The files in [`demo-seed/`](../demo-seed) have 14 to 15 dishes each, in 4 or 5 categories, with no alcohol:

| File | Restaurant |
| --- | --- |
| `maroon-menu.csv` | Maroon, `orderin_restaurant_4` |
| `green-menu.csv` | Green, `orderin_restuarant_6` |
| `dessert-menu.csv` | Dessert, `orderin_restuarant_5` |
| `stadium-menu.csv` | Stadium, `orderin_restuarant_7` |

To import one:

1. Open **Admin → Restaurants → the restaurant → Settings → "Import menu from CSV"**.
2. Choose the file and read the preview.
3. Confirm.

The importer skips any dish already on the menu, so running it twice adds nothing. It has no photo column, so dishes come in without photos; add photos later from the staff Menu page, using only images you own or that are free to use.

The Maroon file also has round-price dishes that make bill checks easy: Plain Dosa ₹100, Penne Arrabbiata ₹250, Veg Thali ₹400 (all in Mains), and the Party Combo dishes: Margherita ₹399, Garlic bread ₹149, Coke ₹129, Mojito ₹159 (no alcohol) and Lassi ₹129.

`orderin_admin/src/lib/__tests__/demoSeedMenus.test.ts` checks that every file passes the importer.

## Maroon Party Combo

Do this after the Maroon menu import. In the **Maroon staff app → Menu → Combos**, add a combo:

- Name: **Party Combo**
- Fixed: Margherita ×1
- Fixed: Garlic bread ×1
- Diner chooses: label **Pick 2 drinks**, pick 2, from Coke, Mojito and Lassi
- Discount: flat ₹137

Also switch on **"Combos on the menu"**. Combos need `VITE_ORDER_API=server` in the diner app.

The diner's card should then read ₹836 crossed out, then **₹699**, and "You save ₹137". If "real offers" is switched off, it shows one price, ₹836.

## Names

On 2026-12-08:

| Restaurant ID | Name |
| --- | --- |
| `orderin_restuarant_5` | none |
| `orderin_restuarant_6` | none |
| `orderin_restuarant_7` | none |
| `orderin_restaurant_1` | "OrderIn" |
| `orderin_restaurant_2` | "OrderIn_1" |
| `orderin_restaurant_3` | "Orderin_Olive" |
| `orderin_restaurant_4` | "4th one" |

The three restaurants with no name are the blank rows on the admin Settlements page. That page now shows "Unnamed restaurant (id)" instead of an empty cell.

Suggested names: Red Chilli Kitchen (1), Black Pepper Bar & Kitchen (2), Olive Café (3), Maroon Kitchen (4), Sugar Rush Desserts (5), Green Bowl (6), Stadium Snacks (7). Set them in **Admin → Restaurants → the restaurant**.

The misspelled IDs (`orderin_restuarant_5/6/7`) were renamed on 8 December 2026; see `Docs/ROLLOUT_RENAME.md`. The tables above show the IDs as they were that morning.

## Notes for marketing

- The Black restaurant's menu has alcohol categories (whiskey, brandy, rum, scotch, vodka). That is fine for that restaurant, but do not use it in marketing screens.
- Suggested: one clean demo restaurant for marketing, **OrderIn Demo Café**. It would use:
  - the Maroon theme;
  - no alcohol;
  - about 20 dishes with photos;
  - the Party Combo;
  - Active status, with a name and a logo;
  - pay-later switched on for tables 5 to 9.

  Creating it is a live change. The CSV and a setup list can be prepared in `demo-seed/` so the owner only presses import.
