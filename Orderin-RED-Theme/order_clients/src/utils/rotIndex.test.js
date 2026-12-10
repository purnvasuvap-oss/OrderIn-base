// GENERATED from shared/staff/rotIndex.test.js by scripts/sync-shared.js. Do not edit this copy.

import { computeRotIndex, rotUsageLabel, rotShortLabel, bandForScore } from "./rotIndex";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-10T12:00:00Z");
const arrivedDaysAgo = (days) => new Date(NOW.getTime() - days * DAY);

describe("rotIndex labels", () => {
  it("50% used: shows the percentage", () => {
    const rot = computeRotIndex({ arrivalDate: arrivedDaysAgo(5), shelfLifeDays: 10 }, NOW);
    expect(rot.score).toBe(50);
    expect(rotUsageLabel(rot)).toBe("50% of shelf life used");
    expect(rotShortLabel(rot)).toBe("50%");
    expect(bandForScore(rot.score)).toBe("Amber");
  });

  it("100% used: expired today", () => {
    const rot = computeRotIndex({ arrivalDate: arrivedDaysAgo(10), shelfLifeDays: 10 }, NOW);
    expect(rot.score).toBe(100);
    expect(rotUsageLabel(rot)).toBe("Expired today");
    expect(rotShortLabel(rot)).toBe("Expired");
  });

  it("11924% used: says how long ago it expired, never a huge percentage", () => {
    const rot = computeRotIndex({ arrivalDate: arrivedDaysAgo(119.244), shelfLifeDays: 1 }, NOW);
    expect(rot.score).toBe(11924.4);
    expect(rotUsageLabel(rot)).toBe("Expired 118 days ago");
    expect(rotUsageLabel(rot)).not.toMatch(/%/);
    expect(rotShortLabel(rot)).toBe("Expired");
  });

  it("one day past shelf life uses the singular", () => {
    const rot = computeRotIndex({ arrivalDate: arrivedDaysAgo(6), shelfLifeDays: 5 }, NOW);
    expect(rotUsageLabel(rot)).toBe("Expired 1 day ago");
  });

  it("no data", () => {
    expect(rotUsageLabel(null)).toBe("No shelf-life data");
  });
});
