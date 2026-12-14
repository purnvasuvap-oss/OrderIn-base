/**
 * Settlement month key, e.g. "Dec 2026", always in English: the browser's
 * language must not change it, or a stored month can't be found.
 */
export const settlementMonthKey = (d: Date = new Date()): string => d.toLocaleString('en-US', { month: 'short', year: 'numeric' });
