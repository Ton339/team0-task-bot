// All "days" are whole days in Asia/Bangkok (UTC+7, no daylight saving).
const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Day number (days since 1970-01-01) of a moment, in Bangkok time. */
export function bkkDay(ms: number): number {
  return Math.floor((ms + BKK_OFFSET_MS) / DAY_MS);
}

/** Day number of a calendar date (year, month 1-12, day). */
export function dayOf(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function dayToParts(d: number): { year: number; month: number; day: number; weekday: number } {
  const dt = new Date(d * DAY_MS);
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate(), weekday: dt.getUTCDay() };
}

/** YYYY-MM-DD */
export function dayToIso(d: number): string {
  return new Date(d * DAY_MS).toISOString().slice(0, 10);
}

/** D/M (Thai style short date) */
export function dayToShort(d: number): string {
  const p = dayToParts(d);
  return `${p.day}/${p.month}`;
}
