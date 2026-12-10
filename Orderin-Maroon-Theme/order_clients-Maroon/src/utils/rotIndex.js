// GENERATED from shared/staff/rotIndex.js by scripts/sync-shared.js. Do not edit this copy.

// Shared by every staff app (source: shared/staff/rotIndex.js; run scripts/sync-shared.js).
// Rot Index: Score = (Days Since Arrival / Total Expected Shelf Life) * 100
// < 50 => Green (Fresh) | 50-75 => Amber (Warning) | > 75 => Red (Critical)

export const ROT_BANDS = {
  GREEN: "Green",
  AMBER: "Amber",
  RED: "Red",
  UNKNOWN: "Unknown",
};

/**
 * Normalize any Firestore/Date/ISO/ms value into a JS Date, or null.
 */
export const toDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value.toDate === "function") return value.toDate();
  if (typeof value === "object" && typeof value.seconds === "number") {
    return new Date(value.seconds * 1000);
  }
  if (typeof value === "number") return new Date(value);
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

/**
 * Days elapsed between a date and now (fractional days truncated to whole days, min 0).
 */
export const daysSince = (date, now = new Date()) => {
  if (!date) return null;
  const diffMs = now.getTime() - date.getTime();
  return Math.max(0, diffMs / (1000 * 60 * 60 * 24));
};

/**
 * Compute the Rot Index score (0-100+) for an inventory item.
 * Requires item.arrivalDate and item.shelfLifeDays (> 0). Returns null if data is missing.
 */
export const computeRotIndex = (item, now = new Date()) => {
  if (!item) return null;
  const arrival = toDate(item.arrivalDate);
  const shelfLife = Number(item.shelfLifeDays);
  if (!arrival || !shelfLife || shelfLife <= 0) return null;

  const elapsed = daysSince(arrival, now);
  const score = (elapsed / shelfLife) * 100;
  return {
    score: Math.round(score * 10) / 10,
    daysElapsed: Math.round(elapsed * 10) / 10,
    shelfLifeDays: shelfLife,
    daysRemaining: Math.round((shelfLife - elapsed) * 10) / 10,
  };
};

/**
 * Compute the Rot Index score from a single batch (arrivalDate/expiryDate/shelfLifeDays),
 * rather than the item's flat fields. If shelfLifeDays wasn't recorded on the batch but an
 * expiryDate was, derive an effective shelf life from arrival -> expiry.
 */
export const computeRotIndexFromBatch = (batch, now = new Date()) => {
  if (!batch) return null;
  const arrival = toDate(batch.arrivalDate);
  if (!arrival) return null;

  let shelfLife = Number(batch.shelfLifeDays);
  if (!shelfLife || shelfLife <= 0) {
    const expiry = toDate(batch.expiryDate);
    if (expiry) shelfLife = daysSince(arrival, expiry);
  }
  if (!shelfLife || shelfLife <= 0) return null;

  const elapsed = daysSince(arrival, now);
  const score = (elapsed / shelfLife) * 100;
  return {
    score: Math.round(score * 10) / 10,
    daysElapsed: Math.round(elapsed * 10) / 10,
    shelfLifeDays: shelfLife,
    daysRemaining: Math.round((shelfLife - elapsed) * 10) / 10,
  };
};

/**
 * Pick the batch that should drive the Rot Index: soonest expiry first,
 * falling back to oldest arrival (FIFO) for batches without an expiry date.
 */
const pickNearestExpiryBatch = (batches) => {
  if (!batches || batches.length === 0) return null;
  return [...batches].sort((a, b) => {
    const aExpiry = toDate(a.expiryDate);
    const bExpiry = toDate(b.expiryDate);
    if (aExpiry && bExpiry) return aExpiry.getTime() - bExpiry.getTime();
    if (aExpiry) return -1;
    if (bExpiry) return 1;
    const aArrival = toDate(a.arrivalDate);
    const bArrival = toDate(b.arrivalDate);
    if (aArrival && bArrival) return aArrival.getTime() - bArrival.getTime();
    return 0;
  })[0];
};

/**
 * What an owner reads for an item's shelf life. Over 100% means the stock is
 * past its shelf life, so it says how long ago it expired instead of showing
 * a percentage like "11924%". Percentages are capped at 100.
 */
export const rotUsageLabel = (rot) => {
  if (!rot || rot.score === null || rot.score === undefined || Number.isNaN(Number(rot.score))) {
    return "No shelf-life data";
  }
  if (rot.score >= 100) {
    const overdue = Math.floor(Number(rot.daysElapsed) - Number(rot.shelfLifeDays));
    if (!(overdue >= 1)) return "Expired today";
    return `Expired ${overdue} day${overdue === 1 ? "" : "s"} ago`;
  }
  return `${Math.min(100, rot.score)}% of shelf life used`;
};

/** Short form for badges: "Expired" past shelf life, otherwise the % (capped at 100). */
export const rotShortLabel = (rot) => (rot && rot.score >= 100 ? "Expired" : `${Math.min(100, rot?.score ?? 0)}%`);

export const bandForScore = (score) => {
  if (score === null || score === undefined || Number.isNaN(score)) return ROT_BANDS.UNKNOWN;
  if (score > 75) return ROT_BANDS.RED;
  if (score >= 50) return ROT_BANDS.AMBER;
  return ROT_BANDS.GREEN;
};

export const bandMeta = (band) => {
  switch (band) {
    case ROT_BANDS.RED:
      return { label: "Critical", color: "#dc2626", bg: "#fee2e2" };
    case ROT_BANDS.AMBER:
      return { label: "Warning", color: "#b45309", bg: "#fef3c7" };
    case ROT_BANDS.GREEN:
      return { label: "Fresh", color: "#15803d", bg: "#dcfce7" };
    default:
      return { label: "No shelf-life data", color: "#6b7280", bg: "#f1f5f9" };
  }
};

/**
 * Attach rotIndex + rotBand to every item in a list.
 *
 * When batchesByItem[item.name] has active batches, the score is computed from
 * whichever active batch is nearest to expiry (more accurate than the item's flat
 * arrivalDate/shelfLifeDays, which only ever reflects the most recently added stock).
 * Items with no tracked batches yet (legacy items) fall back to the flat-field calc.
 */
export const withRotIndex = (items, batchesByItem = {}, now = new Date()) => {
  return (items || []).map((item) => {
    const activeBatches = (batchesByItem[item.name] || []).filter(
      (b) => b.status === "active" && b.remainingQty > 0
    );
    const nearestBatch = pickNearestExpiryBatch(activeBatches);
    const rot = nearestBatch ? computeRotIndexFromBatch(nearestBatch, now) : computeRotIndex(item, now);
    return {
      ...item,
      rotIndex: rot,
      rotBand: rot ? bandForScore(rot.score) : ROT_BANDS.UNKNOWN,
    };
  });
};
