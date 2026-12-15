# Demo dish cards

The pictures in Firebase Storage under `demo-images/` are made from these files.
Each one is 800 × 600: a pastel background, a food drawing and the dish name.
Dishes that had a close photo in the database use that photo instead.

- `cards.json` lists each card: its file name (`slug`), drawing, label and colour.
- `make-html.js` writes one HTML page per card:
  `node make-html.js <folder>`.
  Screenshot each page at 800 × 600 and save it as JPEG.

The drawings are Twemoji (https://github.com/jdecked/twemoji), licensed
CC-BY 4.0. Credit: "Twemoji, CC-BY 4.0".

To use a real photo instead of a card, upload it on the staff Menu page.
