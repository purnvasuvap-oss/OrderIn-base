import { calculateBilling } from "./billing";
export const parsePriceValue = (value) =>
  parseFloat(String(value ?? "").replace(/[^0-9.\-]/g, "")) || 0;

// Normalizes one raw customization option (string | {name,price} | legacy {label}) for internal use.
export const normalizeOption = (opt) => {
  if (typeof opt === "string") return { label: opt, price: 0 };
  return { label: opt.name ?? opt.label ?? "", price: parsePriceValue(opt.price) };
};

export const normalizeGroupOptions = (options) =>
  Array.isArray(options) ? options.map(normalizeOption) : [];

// Default customization groups derived dynamically based on item category.
// Purely preferential (no price impact) — folded into the saved instructions.
export const getDefaultsForCategory = (category) => {
  if (!category) return [{ id: "portion", label: "Portion", options: ["Regular", "Large"] }];
  const cat = String(category).toLowerCase();
  // Beverage / Drink items
  if (/drink|beverage|juice|shake|mocktail|smoothie|soda|cola|tea|coffee|water|soft drink|cold drink|milkshake/.test(cat)) {
    return [
      { id: "size", label: "Size", options: ["Regular", "Large", "Extra Large"] },
      { id: "ice", label: "Ice Level", options: ["No Ice", "Less Ice", "Regular Ice", "Extra Ice"] },
      { id: "sweetness", label: "Sweetness", options: ["No Sugar", "Less Sweet", "Regular", "Extra Sweet"] },
    ];
  }
  // Food items
  if (/food|starter|appetizer|main|main course|entree|curry|rice|bread|roti|naan|biryani|fried rice|noodles|pasta|pizza|burger|sandwich|wrap|roll|taco|burrito|dosa|idli|vada|pongal|upma|chowmein/.test(cat)) {
    return [
      { id: "spice", label: "Spice Level", options: ["Mild", "Medium", "Hot"] },
      { id: "portion", label: "Portion", options: ["Regular", "Large"] },
    ];
  }
  // Desserts
  if (/dessert|ice cream|cake|pastry|sweet|halwa|kheer|pudding|mousse|brownie|cookie/.test(cat)) {
    return [
      { id: "portion", label: "Portion", options: ["Regular", "Large"] },
    ];
  }
  // Default fallback
  return [{ id: "portion", label: "Portion", options: ["Regular", "Large"] }];
};

// The item's own customizations, or none. The category defaults above are no
// longer offered automatically: they added options (e.g. a "Large" portion at
// the regular price) that the restaurant never defined.
/**
 * Which option a customization group starts on. Never a paid add-on by
 * accident: the option marked default (default / isDefault), otherwise the
 * first free option, otherwise the cheapest one for a required group, and
 * nothing for an optional group whose options all cost extra.
 * Returns the option label, or null.
 */
export const pickDefaultOptionLabel = (group) => {
  const raw = Array.isArray(group?.options) ? group.options : [];
  if (!raw.length) return null;
  const marked = raw.find((o) => o && typeof o === "object" && (o.default === true || o.isDefault === true));
  if (marked) return normalizeOption(marked).label;
  const opts = raw.map(normalizeOption);
  const free = opts.find((o) => !(o.price > 0));
  if (free) return free.label;
  if (group.required === true) {
    return opts.reduce((min, o) => (o.price < min.price ? o : min), opts[0]).label;
  }
  return null;
};

export const getCustomizationGroups = (item) =>
  item?.customizations && Array.isArray(item.customizations) && item.customizations.length
    ? item.customizations
    : [];

// customSelections: { [groupId]: selectedOptionLabel } -> [{ group, label, price }]
export const buildSelectedOptions = (groups, customSelections) =>
  (groups || [])
    .map((g) => {
      const opt = normalizeGroupOptions(g.options).find(
        (o) => o.label === customSelections[g.id],
      );
      return opt ? { group: g.label, label: opt.label, price: opt.price } : null;
    })
    .filter(Boolean);

export const sumOptionPrices = (selectedOptions = []) =>
  selectedOptions.reduce((sum, o) => sum + (o.price || 0), 0);

// Cart line identity: same name + same selections = same line; different selections = different line.
export const buildCartKey = (name, selectedOptions = []) => {
  const key = selectedOptions.map((o) => `${o.group}:${o.label}`).join("|");
  return key ? `${name}__${key}` : name;
};

// Order totals now come from the shared billing engine (utils/billing.js),
// using the restaurant's own charges and taxes. The old fixed ₹30 packing fee
// and 8% "savings" discount are gone. These two helpers keep the field names
// older code reads:
//   gst       taxes
//   packing   restaurant and per-dish charges (packaging, service, extras)
//   discount  discount (0 unless one is passed in)
export const calculateOrderTotals = (itemsOrSubtotal) => {
  const billing = calculateBilling(itemsOrSubtotal, null);
  return {
    subtotal: billing.subtotal,
    gst: billing.bill.taxes,
    packing: billing.bill.charges,
    discount: billing.bill.discount,
    platformFee: billing.platformFee,
    total: billing.total,
    billing,
  };
};

/** Totals once the payment method is known (cash in INR is rounded to the rupee). */
export const calculateFinalBilling = (itemsOrSubtotal, paymentMethod) => {
  const billing = calculateBilling(itemsOrSubtotal, paymentMethod);
  return {
    ...billing,
    packing: billing.bill.charges,
    discount: billing.bill.discount,
  };
};
