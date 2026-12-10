// GENERATED from shared/customer/cartRefresh.js by scripts/sync-shared.js. Do not edit this copy.

// Refreshes cart lines from the loaded menu without losing what makes a line
// a line. (Synced into each diner app's src/utils by scripts/sync-shared.js;
// edit it here.)
//
// The Menu page fires "menu:loaded" on every visit. Before this helper the
// cart rebuilt each line from the menu dish ({ ...menuDish, quantity }),
// which dropped cartKey, selectedOptions and effectivePrice: + and − then
// matched no line and did nothing (found in Gayatri's test, 9 Dec). The
// name match was also fuzzy, so a line could turn into another dish.
//
// Now a line keeps everything it had. Only display fields come from the menu
// dish with exactly the same name: its picture, its current price and its
// availability. Lines that lost their key in an older version get it back, and
// lines that end up with the same key are merged.

const IMAGE_FIELDS = ['image', 'imageUrl', 'imageURL', 'image_url', 'img'];
const AVAILABILITY_FIELDS = ['availability', 'status', 'availabilty'];

const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const lineName = (ci) => ci?.name || ci?.productName || ci?.itemName || '';

export const menuImage = (dish) => {
  for (const f of IMAGE_FIELDS) {
    const v = dish?.[f];
    if (v && String(v).trim() !== '') return v;
  }
  return '';
};

/**
 * @param {Array} cartItems  the cart lines
 * @param {Array|null} products  the loaded menu (null: only repair keys)
 * @param {object} opts
 *   placeholder  image to use when a line has none
 *   keyOf(line)  builds a line's cartKey (cartKey apps); omit for name-keyed apps
 *   priceOf(line)  the line's unit price with its options (cartKey apps)
 */
export function refreshCartWithMenu(cartItems, products, { placeholder = '', keyOf = null, priceOf = null } = {}) {
  if (!Array.isArray(cartItems)) return cartItems;
  const byName = new Map();
  if (Array.isArray(products)) {
    for (const p of products) {
      const n = normName(p?.name);
      if (n && !byName.has(n)) byName.set(n, p);
    }
  }

  const out = [];
  const seen = new Map();
  for (const ci of cartItems) {
    if (!ci || typeof ci !== 'object') continue;
    // A combo is not a menu dish: keep it exactly as it is.
    if (ci.kind === 'combo') { out.push(ci); continue; }

    const line = { ...ci, quantity: Math.max(1, Math.floor(Number(ci.quantity)) || 1) };
    const dish = byName.get(normName(lineName(ci)));
    if (dish) {
      line.image = menuImage(dish) || ci.image || placeholder;
      if (dish.price !== undefined && dish.price !== null && dish.price !== '') line.price = dish.price;
      for (const f of AVAILABILITY_FIELDS) if (f in dish) line[f] = dish[f];
    } else {
      line.image = ci.image || placeholder;
    }

    if (keyOf) {
      line.selectedOptions = Array.isArray(ci.selectedOptions) ? ci.selectedOptions : [];
      line.cartKey = ci.cartKey || keyOf(line);
      if (priceOf) line.effectivePrice = priceOf(line);
      const at = seen.get(line.cartKey);
      if (at !== undefined) {
        out[at] = { ...out[at], quantity: out[at].quantity + line.quantity };
        continue;
      }
      seen.set(line.cartKey, out.length);
    }
    out.push(line);
  }
  return out;
}

/** True for a key that can safely pick out one cart line. */
export const isUsableKey = (key) => key !== undefined && key !== null && String(key) !== '';
