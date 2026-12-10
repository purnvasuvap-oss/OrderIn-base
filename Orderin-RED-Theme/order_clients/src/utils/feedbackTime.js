// GENERATED from shared/staff/feedbackTime.js by scripts/sync-shared.js. Do not edit this copy.

// When a diner left a review. Shared by every staff app (source:
// shared/staff/feedbackTime.js; run scripts/sync-shared.js).
//
// The diner apps save reviews with `createdAt` (an ISO string); older entries
// may have `time` or `timestamp`, as a Firestore Timestamp, { seconds },
// milliseconds or a string. Returns null when none is there: the page then
// says "Date not recorded" instead of pretending the review is from "now".

export function toFeedbackDate(value) {
  if (value === null || value === undefined || value === "") return null;
  let date = null;
  if (value instanceof Date) date = value;
  else if (typeof value?.toDate === "function") date = value.toDate();
  else if (typeof value === "object" && typeof (value.seconds ?? value._seconds) === "number") {
    date = new Date((value.seconds ?? value._seconds) * 1000);
  } else if (typeof value === "number" || typeof value === "string") date = new Date(value);
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

export function feedbackDate(item) {
  if (!item) return null;
  return toFeedbackDate(item.time) ?? toFeedbackDate(item.createdAt) ?? toFeedbackDate(item.timestamp);
}

/** Sort helper: newest first, reviews with no date last. */
export function newestFeedbackFirst(a, b) {
  const ta = a?.time instanceof Date ? a.time.getTime() : -Infinity;
  const tb = b?.time instanceof Date ? b.time.getTime() : -Infinity;
  if (ta === tb) return 0;
  return tb > ta ? 1 : -1;
}
