/** The company is in Columbus, Ohio. Times are stored in UTC and shown there. */
export const ZONE = "America/New_York";
export const DAY = 86_400_000;

const day = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "long", day: "numeric", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, weekday: "short", month: "short", day: "numeric" });
const moment = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const exact = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
const iso = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
// Some versions of Intl put a narrow space before AM and PM. A PDF font doesn't have it.
const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");

export const showDay = (at: string | Date) => plain(day.format(new Date(at)));
export const showShortDay = (at: string | Date) => plain(shortDay.format(new Date(at)));
export const showMoment = (at: string | Date) => plain(moment.format(new Date(at)));
export const showExact = (at: string | Date) => plain(exact.format(new Date(at)));
/** 2026-12-25, as the calendar in the office shows it. */
export const dateOf = (at: string | Date) => iso.format(new Date(at));

/** The last millisecond of a calendar day in the office. Days with a clock change are 23 or 25 hours long. */
export function endOfDay(date: string): Date {
  const [year, month, dayOfMonth] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, dayOfMonth + 1)).toISOString().slice(0, 10);
  // Midnight there is 4 or 5 hours after midnight in UTC.
  for (const hours of [4, 5]) {
    const at = new Date(Date.parse(`${next}T00:00:00Z`) + hours * 3_600_000);
    if (dateOf(at) === next && dateOf(new Date(at.getTime() - 1)) === date) return new Date(at.getTime() - 1);
  }
  throw new Error(`No such day: ${date}`);
}

export const addDays = (at: Date, days: number) => new Date(at.getTime() + days * DAY);

/** "today", "yesterday", "3 days ago", counted in calendar days of the office. */
export function daysBetween(from: string | Date, to: string | Date): number {
  return Math.round((Date.parse(dateOf(to)) - Date.parse(dateOf(from))) / DAY);
}
export function ago(at: string | Date, now: Date): string {
  const days = daysBetween(at, now);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}
