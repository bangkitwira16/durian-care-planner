/**
 * Calendar dates as "YYYY-MM-DD" strings, computed in UTC so results never
 * depend on the machine's time zone.
 */
export type ISODate = string;

const DAY_MS = 86_400_000;

export function parseDate(s: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`invalid date "${s}", expected YYYY-MM-DD`);
  const [y, m, d] = s.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d);
  if (formatDate(t) !== s) throw new Error(`invalid date "${s}"`);
  return t;
}

export function formatDate(t: number): ISODate {
  return new Date(t).toISOString().slice(0, 10);
}

export function addDays(date: ISODate, days: number): ISODate {
  return formatDate(parseDate(date) + days * DAY_MS);
}

export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((parseDate(to) - parseDate(from)) / DAY_MS);
}

/** Age in whole days of something started on `start`, at `date`. */
export function ageDays(start: ISODate, date: ISODate): number {
  return daysBetween(start, date);
}
