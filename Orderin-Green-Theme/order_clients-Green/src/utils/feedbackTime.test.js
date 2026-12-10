// GENERATED from shared/staff/feedbackTime.test.js by scripts/sync-shared.js. Do not edit this copy.

import { feedbackDate, toFeedbackDate, newestFeedbackFirst } from "./feedbackTime";

describe("feedbackDate", () => {
  it("reads createdAt when there is no time (what the diner apps save)", () => {
    expect(feedbackDate({ stars: 4, createdAt: "2026-12-01T10:30:00.000Z" }).toISOString()).toBe("2026-12-01T10:30:00.000Z");
  });

  it("prefers time, then createdAt, then timestamp", () => {
    const d = feedbackDate({ time: { seconds: 1_700_000_000 }, createdAt: "2026-12-01T10:30:00.000Z" });
    expect(d.getTime()).toBe(1_700_000_000_000);
    expect(feedbackDate({ timestamp: 1_700_000_000_000 }).getTime()).toBe(1_700_000_000_000);
  });

  it("accepts a Firestore Timestamp", () => {
    const when = new Date("2026-11-30T08:00:00Z");
    expect(feedbackDate({ time: { toDate: () => when } })).toBe(when);
  });

  it("returns null, never 'now', when no date is recorded or it is invalid", () => {
    expect(feedbackDate({ stars: 5 })).toBeNull();
    expect(feedbackDate({ createdAt: "not a date" })).toBeNull();
    expect(toFeedbackDate("")).toBeNull();
  });
});

describe("newestFeedbackFirst", () => {
  it("sorts newest first with undated reviews last", () => {
    const list = [
      { id: "none", time: null },
      { id: "old", time: new Date("2026-01-01") },
      { id: "new", time: new Date("2026-12-01") },
    ];
    expect(list.sort(newestFeedbackFirst).map((f) => f.id)).toEqual(["new", "old", "none"]);
  });
});
