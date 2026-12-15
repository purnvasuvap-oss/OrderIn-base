// GENERATED from shared/billing/combo.mjs by scripts/sync-shared.js. Do not edit this copy.

/**
 * OrderIn combos: check a combo, work out its price, say if it can be ordered.
 *
 * Source of truth: shared/billing/combo.mjs. `node scripts/sync-shared.js`
 * copies it into order-functions (src/combo.mjs) and the Maroon apps
 * (src/utils/combo.js). Edit only this file. No Firebase imports.
 *
 * The server prices every combo with priceCombo; the apps use the same code
 * only to show a preview. A combo ends up as ONE order line whose price is
 * the combo price, so the billing engine (computeBill) and the platform fee
 * work on it as on any dish.
 *
 * Combo document (Restaurant/{rid}/combos/{id}):
 *   { name, description, photoUrl, sortOrder, active,
 *     slots: [
 *       { id, type: 'fixed',  itemId, quantity },
 *       { id, type: 'choice', label, pick, allowRepeat,
 *         options: [{ itemId, upcharge, lockedOptions: [{ group, label }] }] },
 *     ],
 *     discount: { type: 'flat', value } | { type: 'percent', value } }
 * Money in the document is in rupees; every sum here is in paise.
 */

export const MAX_SLOTS = 10;
export const MAX_SLOT_QTY = 10;
export const MAX_PICK = 10;
export const MAX_OPTIONS = 20;
export const MIN_PRICE_MINOR = 100;

const money = (v) => {
  const n = parseFloat(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const toMinor = (rupees) => Math.round(money(rupees) * 100);

const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v.seconds === 'number') return v.seconds * 1000;
  if (typeof v._seconds === 'number') return v._seconds * 1000;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

// Same statuses as order-functions/src/pricing.js isUnavailable (a test checks they agree).
export const UNAVAILABLE_STATUSES = ['no', 'low', 'soldout', 'unavailable', 'outofstock', 'false', '0', 'sold'];
const UNAVAILABLE = new Set(UNAVAILABLE_STATUSES);
export const isUnavailable = (menuItem) => {
  if (!menuItem) return true;
  const status = menuItem.availability || menuItem.status || menuItem.availabilty; // cspell:disable-line
  if (status == null) return false;
  return UNAVAILABLE.has(String(status).toLowerCase().trim().replace(/[^a-z0-9]/g, ''));
};

/**
 * A dish's REGULAR price: a running (or leftover) expiry offer is ignored,
 * because the combo discount replaces dish offers.
 */
export const regularPriceMinor = (menuItem) => {
  const price = money(menuItem?.price);
  const offer = menuItem?.offer;
  if (offer && typeof offer === 'object') {
    const original = money(offer.originalPrice);
    if (original > 0 && (original > price || price === money(offer.offerPrice))) return toMinor(original);
  }
  return toMinor(price);
};

const dishName = (menuItem, itemId) => String(menuItem?.name || menuItem?.itemName || itemId);

export class ComboError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'ComboError';
    this.code = code; // 'combo-picks' | 'combo-unavailable' | 'combo-options'
    Object.assign(this, extra);
  }
}

const optionOf = (opt) =>
  typeof opt === 'string' ? { label: opt, price: 0 } : { label: String(opt?.name ?? opt?.label ?? ''), price: money(opt?.price) };

/**
 * The chosen options of one sub-dish, checked against the dish's own option
 * groups (as order-functions/src/pricing.js resolveOptions). Returns null for
 * an option the dish does not have.
 */
export function resolveOptions(menuItem, selected) {
  const chosen = Array.isArray(selected) ? selected : [];
  const groups = Array.isArray(menuItem?.customizations) ? menuItem.customizations : [];
  const out = [];
  for (const sel of chosen) {
    const groupLabel = String(sel?.group ?? '');
    const label = String(sel?.label ?? '');
    const group = groups.find((g) => String(g?.label ?? '') === groupLabel || String(g?.id ?? '') === groupLabel);
    if (!group) {
      out.push({ group: groupLabel.slice(0, 40), label: label.slice(0, 40), price: 0 });
      continue;
    }
    const opt = (Array.isArray(group.options) ? group.options : []).map(optionOf).find((o) => o.label === label);
    if (!opt) return null;
    out.push({ group: String(group.label ?? groupLabel), label: opt.label, price: opt.price });
  }
  return out;
}

const optionKey = (list) => (Array.isArray(list) ? list : [])
  .map((o) => `${String(o?.group ?? '')}=${String(o?.label ?? '')}`)
  .sort()
  .join('|');

const slotsOf = (combo) => (Array.isArray(combo?.slots) ? combo.slots : []);
const optionsOf = (slot) => (Array.isArray(slot?.options) ? slot.options : []);

/** How many dishes a slot puts in the combo. */
const slotCount = (slot) => (slot?.type === 'fixed' ? Number(slot.quantity) || 0 : Number(slot?.pick) || 0);

/** Returns null when the combo is fine, otherwise the message to show. */
export function validateCombo(combo, menuById = {}) {
  if (!combo || typeof combo !== 'object') return 'The combo is empty.';
  const name = String(combo.name ?? '').trim();
  if (!name) return 'Give the combo a name.';
  if (name.length > 80) return 'The combo name is too long (80 characters at most).';
  const slots = slotsOf(combo);
  if (slots.length < 1 || slots.length > MAX_SLOTS) return `A combo has 1 to ${MAX_SLOTS} parts.`;
  const ids = new Set();
  const known = (itemId) => Object.prototype.hasOwnProperty.call(menuById, String(itemId ?? ''));
  for (const [i, slot] of slots.entries()) {
    const n = i + 1;
    const id = String(slot?.id ?? '');
    if (!id) return `Part ${n} has no ID.`;
    if (ids.has(id)) return `Two parts share the ID "${id}".`;
    ids.add(id);
    if (slot.type === 'fixed') {
      const q = Number(slot.quantity);
      if (!slot.itemId) return `Part ${n}: choose a dish.`;
      if (!Number.isInteger(q) || q < 1 || q > MAX_SLOT_QTY) return `Part ${n}: the quantity must be 1 to ${MAX_SLOT_QTY}.`;
      if (!known(slot.itemId)) return `Part ${n}: the dish is not on the menu.`;
    } else if (slot.type === 'choice') {
      const pick = Number(slot.pick);
      const opts = optionsOf(slot);
      if (!Number.isInteger(pick) || pick < 1 || pick > MAX_PICK) return `Part ${n}: the number to pick must be 1 to ${MAX_PICK}.`;
      if (opts.length < 1 || opts.length > MAX_OPTIONS) return `Part ${n}: give 1 to ${MAX_OPTIONS} dishes to choose from.`;
      if (pick > opts.length && slot.allowRepeat !== true) {
        return `Part ${n}: there are fewer dishes than the number to pick. Add dishes or allow repeats.`;
      }
      const seen = new Set();
      for (const opt of opts) {
        if (!opt?.itemId) return `Part ${n}: a choice has no dish.`;
        if (!known(opt.itemId)) return `Part ${n}: a choice is not on the menu.`;
        if (seen.has(String(opt.itemId))) return `Part ${n}: a dish is listed twice.`;
        seen.add(String(opt.itemId));
        if (money(opt.upcharge) < 0) return `Part ${n}: an extra charge cannot be negative.`;
      }
    } else {
      return `Part ${n}: choose "fixed" or "choice".`;
    }
  }
  if (slots.reduce((s, slot) => s + slotCount(slot), 0) < 2) return 'A combo needs at least 2 dishes in total.';
  const d = combo.discount;
  if (!d || typeof d !== 'object') return 'Set the combo discount.';
  const value = Number(d.value);
  if (d.type === 'flat') {
    if (!(value > 0)) return 'A flat discount must be more than 0.';
  } else if (d.type === 'percent') {
    if (!Number.isFinite(value) || value < 1 || value > 90) return 'A percent discount must be 1 to 90.';
  } else {
    return 'The discount must be flat or percent.';
  }
  return null;
}

/** Discount in paise for a combo worth `originalMinor`. */
export function comboDiscountMinor(discount, originalMinor) {
  const value = Number(discount?.value);
  let off = 0;
  if (discount?.type === 'flat' && value > 0) off = Math.min(Math.round(value * 100), originalMinor - MIN_PRICE_MINOR);
  else if (discount?.type === 'percent' && value > 0) off = Math.round((originalMinor * Math.min(value, 90)) / 100);
  off = Math.max(0, off);
  if (originalMinor - off < MIN_PRICE_MINOR) off = Math.max(0, originalMinor - MIN_PRICE_MINOR);
  return off;
}

/** "₹137 off" / "15% off": the label shown with the saving. */
export const discountLabel = (discount) => {
  const value = Number(discount?.value);
  if (discount?.type === 'percent') return `${value}% off`;
  if (discount?.type === 'flat') return `₹${Number.isInteger(value) ? value : value.toFixed(2)} off`;
  return '';
};

function priceSubItem(menuById, itemId, selectedOptions, comboName) {
  const item = menuById[itemId];
  if (!item || isUnavailable(item)) {
    const name = dishName(item, itemId);
    throw new ComboError('combo-unavailable', `${name} in ${comboName} is out of stock.`, { dish: name });
  }
  const options = resolveOptions(item, selectedOptions);
  if (!options) {
    throw new ComboError('combo-options', `An option chosen for ${dishName(item, itemId)} in ${comboName} is not offered.`, { dish: dishName(item, itemId) });
  }
  const unitMinor = regularPriceMinor(item) + options.reduce((s, o) => s + toMinor(o.price), 0);
  return { item, options, unitMinor };
}

/**
 * Price of one combo with the diner's picks.
 * picks: [{ slotId, itemId, selectedOptions }] for the choice parts. Fixed parts
 * are added automatically (a pick for a fixed part only sets its options).
 * Returns { originalMinor, discountMinor, priceMinor, items } or throws ComboError.
 */
export function priceCombo(combo, picks, menuById = {}, { realOffersEnabled = true } = {}) {
  const comboName = String(combo?.name || 'this combo');
  const list = Array.isArray(picks) ? picks : [];
  const slots = slotsOf(combo);
  const slotIds = new Set(slots.map((s) => String(s?.id ?? '')));
  for (const p of list) {
    if (!slotIds.has(String(p?.slotId ?? ''))) throw new ComboError('combo-picks', `A choice does not belong to ${comboName}. Please pick again.`);
  }
  const items = [];
  let originalMinor = 0;
  for (const slot of slots) {
    const slotId = String(slot.id);
    const mine = list.filter((p) => String(p?.slotId) === slotId);
    if (slot.type === 'fixed') {
      const quantity = Number(slot.quantity) || 1;
      const chosen = mine[0]?.selectedOptions;
      const { item, options, unitMinor } = priceSubItem(menuById, String(slot.itemId), chosen, comboName);
      originalMinor += unitMinor * quantity;
      items.push({ slotId, itemId: String(slot.itemId), name: dishName(item, slot.itemId), quantity, selectedOptions: options, unitPrice: unitMinor / 100 });
      continue;
    }
    const pick = Number(slot.pick) || 1;
    const label = String(slot.label || 'your choice');
    if (mine.length !== pick) {
      throw new ComboError('combo-picks', `Pick ${pick} for "${label}" in ${comboName}.`);
    }
    const seen = new Set();
    for (const p of mine) {
      const itemId = String(p?.itemId ?? '');
      const opt = optionsOf(slot).find((o) => String(o?.itemId) === itemId);
      if (!opt) throw new ComboError('combo-picks', `That dish is not a choice for "${label}" in ${comboName}.`);
      if (seen.has(itemId) && slot.allowRepeat !== true) {
        throw new ComboError('combo-picks', `Pick different dishes for "${label}" in ${comboName}.`);
      }
      seen.add(itemId);
      let chosen = p?.selectedOptions;
      const locked = Array.isArray(opt.lockedOptions) ? opt.lockedOptions : [];
      if (locked.length) {
        const given = Array.isArray(chosen) ? chosen : [];
        if (given.length === 0) chosen = locked;
        else if (optionKey(given) !== optionKey(locked)) {
          throw new ComboError('combo-options', `The options for ${dishName(menuById[itemId], itemId)} are set by the combo and cannot be changed.`, { dish: dishName(menuById[itemId], itemId) });
        }
      }
      const { item, options, unitMinor } = priceSubItem(menuById, itemId, chosen, comboName);
      const withUpcharge = unitMinor + toMinor(opt.upcharge);
      originalMinor += withUpcharge;
      items.push({ slotId, itemId, name: dishName(item, itemId), quantity: 1, selectedOptions: options, unitPrice: withUpcharge / 100 });
    }
  }
  const discountMinor = realOffersEnabled === false ? 0 : comboDiscountMinor(combo?.discount, originalMinor);
  const priceMinor = Math.max(originalMinor - discountMinor, Math.min(originalMinor, MIN_PRICE_MINOR));
  return { originalMinor, discountMinor: originalMinor - priceMinor, priceMinor, items };
}

/** Can the combo be ordered right now? */
export function comboAvailability(combo, menuById = {}) {
  if (!combo || combo.active === false) return { available: false, reason: 'This combo is off right now.' };
  for (const slot of slotsOf(combo)) {
    if (slot?.type === 'fixed') {
      const item = menuById[String(slot.itemId)];
      if (!item || isUnavailable(item)) return { available: false, reason: `${dishName(item, slot.itemId)} is out of stock.` };
    } else {
      const open = optionsOf(slot).filter((o) => {
        const item = menuById[String(o?.itemId)];
        return item && !isUnavailable(item);
      });
      const need = slot?.allowRepeat === true ? 1 : Number(slot?.pick) || 1;
      if (open.length < need) return { available: false, reason: `Not enough choices for "${slot?.label || 'a choice'}" right now.` };
    }
  }
  return { available: true };
}

/**
 * What the card shows before the diner picks: the highest-priced choices,
 * so "You save" is never more than the real saving.
 */
export function previewCombo(combo, menuById = {}, opts = {}) {
  const picks = [];
  for (const slot of slotsOf(combo)) {
    if (slot?.type !== 'choice') continue;
    const ranked = optionsOf(slot)
      .map((o) => ({ o, minor: menuById[String(o.itemId)] ? regularPriceMinor(menuById[String(o.itemId)]) + toMinor(o.upcharge) : -1 }))
      .filter((x) => x.minor >= 0)
      .sort((a, b) => b.minor - a.minor);
    const pick = Number(slot.pick) || 1;
    for (let i = 0; i < pick && ranked.length; i += 1) {
      const { o } = slot.allowRepeat === true ? ranked[0] : ranked[i] || ranked[0];
      picks.push({ slotId: String(slot.id), itemId: String(o.itemId), selectedOptions: o.lockedOptions || [] });
    }
  }
  try {
    return priceCombo({ ...combo, slots: slotsOf(combo) }, picks, Object.fromEntries(
      Object.entries(menuById).map(([k, v]) => [k, { ...v, availability: undefined, status: undefined, availabilty: undefined }]), // cspell:disable-line
    ), opts);
  } catch {
    return null;
  }
}

/** Sorted, stable key for a set of picks (cart lines with different picks stay apart). */
export const picksKey = (picks) => (Array.isArray(picks) ? picks : [])
  .map((p) => `${p.slotId}:${p.itemId}${p.selectedOptions && p.selectedOptions.length ? `(${optionKey(p.selectedOptions)})` : ''}`)
  .sort()
  .join(',');
