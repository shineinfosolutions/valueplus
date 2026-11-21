/**
 * Picking a From - To range on one calendar (owner, 2026-11-21, like Petpooja POS): the first tap is From, the second
 * is To (the two swap when To is before From), tapping the same day twice gives that one day, and a tap after a
 * finished range starts a new one. Days are "YYYY-MM-DD" (India). No imports: used by the calendar and the tests.
 */

export interface RangePick {
  from: string;
  to: string;
  /** True after the first tap, while the second (To) is awaited. */
  picking: boolean;
}

export function tapDay(state: RangePick, day: string): RangePick {
  if (!state.picking) return { from: day, to: day, picking: true };
  return day < state.from ? { from: day, to: state.from, picking: false } : { from: state.from, to: day, picking: false };
}

/** The days of a month's calendar grid (weeks start on Monday): null for the blanks before the 1st. */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const blanks = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: blanks }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  return cells;
}

/** "1 Nov – 15 Nov" (year added when the two are in different years), or "20 Nov" for one day. */
export function rangeLabel(from: string, to: string): string {
  if (!from) return "";
  const fmt = (ymd: string, withYear: boolean) => {
    const [y, m, d] = ymd.split("-").map(Number);
    const mon = new Date(Date.UTC(y, m - 1, d)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
    return `${d} ${mon}${withYear ? ` ${y}` : ""}`;
  };
  const yearsDiffer = from.slice(0, 4) !== (to || from).slice(0, 4);
  if (!to || to === from) return fmt(from, false);
  return `${fmt(from, yearsDiffer)} – ${fmt(to, yearsDiffer)}`;
}
