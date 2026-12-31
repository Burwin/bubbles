export type RepeatUnit = "days" | "weeks" | "months";

export interface RepeatInterval {
  every: number;
  unit: RepeatUnit;
}

// BUB-19: a fixed time of year, as a month (1-12) and day.
export interface FixedYearRepeat {
  unit: "year";
  month: number;
  day: number;
}

export type ChoreRepeat = RepeatInterval | FixedYearRepeat;

export function isFixedYearRepeat(repeat: unknown): repeat is FixedYearRepeat {
  return !!repeat && typeof repeat === "object" && (repeat as { unit?: unknown }).unit === "year";
}

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// BUB-95: February 29 is a valid choice; it falls on February 28 in years without it.
export function isValidFixedYearRepeat(repeat: unknown): repeat is FixedYearRepeat {
  if (!isFixedYearRepeat(repeat)) return false;
  const { month, day } = repeat;
  if (!Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= DAYS_IN_MONTH[month - 1];
}

export function daysInMonthChoice(month: number): number {
  return DAYS_IN_MONTH[month - 1] ?? 31;
}

export interface BubbleItem {
  id: string;
  sourceId: string;
  title: string;
  repeat: ChoreRepeat;
  firstDueDate: string;
  // The current next due date of a fixed-time-of-year chore (BUB-92, BUB-93, BUB-94).
  scheduledDueDate?: string | null;
  lastDoneDate?: string | null;
  importance?: number;
  notes?: string;
}

export interface WeightedItem extends BubbleItem {
  // Always finite. Weights larger than Number.MAX_VALUE are stored as Number.MAX_VALUE,
  // and overflowLog2Weight keeps the actual weight in log space.
  weight: number;
  overflowLog2Weight?: number;
  dueDate: string;
  daysUntilDue: number;
}

export interface BubbleSource<T> {
  id: string;
  name: string;
  toBubbleItems(records: T[]): BubbleItem[];
}

export const NORMAL_IMPORTANCE = 1;

const DAY_MS = 24 * 60 * 60 * 1000;

// Date.UTC maps years 0–99 to 1900–1999; setUTCFullYear keeps the actual year.
function utcDate(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = utcDate(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isValidRepeatCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

// BUB-65: 10 years is 3,650 days, 521 full weeks (3,647 days), or 120 months.
export function isRepeatWithinLimit(repeat: RepeatInterval): boolean {
  if (repeat.unit === "months") return repeat.every <= 120;
  if (repeat.unit === "weeks") return repeat.every * 7 <= 3650;
  return repeat.every <= 3650;
}

// BUB-66: count the saved title, treating each Unicode character as one.
export function isTitleWithinLimit(title: string): boolean {
  return Array.from(title.trim()).length <= 100;
}

export function parseIsoDate(input: Date | string): Date {
  // A Date represents an instant: use the viewer's local calendar day.
  if (input instanceof Date) {
    return utcDate(input.getFullYear(), input.getMonth(), input.getDate());
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
  if (!match) {
    const parsed = new Date(input);
    return utcDate(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }
  return utcDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function formatIsoDate(date: Date): string {
  const year = date.getUTCFullYear();
  const y = year >= 0 ? String(year).padStart(4, "0") : String(year);
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const target = utcDate(year, month, 1);
  const lastDay = utcDate(target.getUTCFullYear(), target.getUTCMonth() + 1, 0).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target;
}

export function addInterval(date: Date, repeat: RepeatInterval): Date {
  if (repeat.unit === "days") {
    return new Date(date.getTime() + repeat.every * DAY_MS);
  }
  if (repeat.unit === "weeks") {
    return new Date(date.getTime() + repeat.every * 7 * DAY_MS);
  }
  return addMonthsUtc(date, repeat.every);
}

export function subtractInterval(date: Date, repeat: RepeatInterval): Date {
  if (repeat.unit === "days") {
    return new Date(date.getTime() - repeat.every * DAY_MS);
  }
  if (repeat.unit === "weeks") {
    return new Date(date.getTime() - repeat.every * 7 * DAY_MS);
  }
  return addMonthsUtc(date, -repeat.every);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// BUB-95: the day a fixed time of year falls on in a given year.
export function fixedOccurrenceInYear(fixed: { month: number; day: number }, year: number): Date {
  const day = fixed.month === 2 && fixed.day === 29 && !isLeapYear(year) ? 28 : fixed.day;
  return utcDate(year, fixed.month - 1, day);
}

// BUB-92, BUB-93: the first time the month and day comes on or after the given day.
export function firstFixedDueOnOrAfter(fixed: { month: number; day: number }, day: Date | string): string {
  const from = parseIsoDate(day);
  const year = from.getUTCFullYear();
  const thisYear = fixedOccurrenceInYear(fixed, year);
  return formatIsoDate(thisYear.getTime() >= from.getTime() ? thisYear : fixedOccurrenceInYear(fixed, year + 1));
}

function firstFixedDueAfter(fixed: { month: number; day: number }, day: Date): Date {
  const year = day.getUTCFullYear();
  const thisYear = fixedOccurrenceInYear(fixed, year);
  return thisYear.getTime() > day.getTime() ? thisYear : fixedOccurrenceInYear(fixed, year + 1);
}

// BUB-94: the first time the month and day comes after both the day done and the day due.
export function nextFixedDueAfterDone(
  fixed: { month: number; day: number },
  doneDay: string,
  dueDay: string
): string {
  const done = parseIsoDate(doneDay);
  const due = parseIsoDate(dueDay);
  return formatIsoDate(firstFixedDueAfter(fixed, done.getTime() >= due.getTime() ? done : due));
}

// The next due date a fixed-time-of-year chore currently has.
export function fixedScheduledDue(item: Pick<BubbleItem, "firstDueDate" | "scheduledDueDate">): string {
  return item.scheduledDueDate || item.firstDueDate;
}

function cycleBounds(item: BubbleItem): { start: Date; due: Date } {
  if (isFixedYearRepeat(item.repeat)) {
    // BUB-96, BUB-102: one year ending on the next due date, whether or not it has been done.
    const due = parseIsoDate(fixedScheduledDue(item));
    // BUB-95: a year before February 29 is February 28 when that year has no February 29.
    const start = fixedOccurrenceInYear(item.repeat, due.getUTCFullYear() - 1);
    return { start, due };
  }
  if (item.lastDoneDate) {
    const start = parseIsoDate(item.lastDoneDate);
    const due = addInterval(start, item.repeat);
    return { start, due };
  }
  // BUB-101, BUB-100: before first done, first cycle is one full interval ending on firstDueDate
  const due = parseIsoDate(item.firstDueDate);
  const start = subtractInterval(due, item.repeat);
  return { start, due };
}

/**
 * The share of the chore's interval that has passed, p. Computed in one place so the
 * way p turns into a weight can change without changing how p is found.
 */
export function intervalSharePassed(item: BubbleItem, now: Date | string): number {
  const nowDate = parseIsoDate(now);
  const { start, due } = cycleBounds(item);
  const intervalMs = due.getTime() - start.getTime();
  if (intervalMs <= 0) {
    return 0;
  }
  const elapsedMs = nowDate.getTime() - start.getTime();
  return Math.max(0, elapsedMs / intervalMs);
}

/**
 * BUB-27, BUB-30, BUB-99, BUB-100, BUB-101, BUB-102, BUB-103, BUB-104:
 * 100% on the due date for normal importance (default normal = 1), doubling with
 * each fifth of the interval, then multiplied by importance.
 */
function log2Weight(item: BubbleItem, now: Date | string): number {
  const share = intervalSharePassed(item, now);
  const importance = item.importance ?? NORMAL_IMPORTANCE;
  return Math.log2(importance) + 5 * (share - 1);
}

export function calculateWeight(item: BubbleItem, now: Date | string): number {
  const share = intervalSharePassed(item, now);
  const importance = item.importance ?? NORMAL_IMPORTANCE;
  const weight = importance * 2 ** (5 * (share - 1));
  if (Number.isFinite(weight)) return weight;
  if (importance > 0) {
    // Low importance can still give a finite weight when the exponential factor itself overflows.
    return Math.min(Number.MAX_VALUE, 2 ** log2Weight(item, now));
  }
  if (importance < 0) return -Number.MAX_VALUE;
  return 0;
}

// Positive weights in log space, including those too large to store as a number.
function weightedLog2(item: WeightedItem): number {
  return item.overflowLog2Weight ?? Math.log2(item.weight);
}

// Negative when a is heavier than b, positive when b is heavier, zero when equal.
export function compareHeaviestFirst(a: WeightedItem, b: WeightedItem): number {
  const overflow = a.overflowLog2Weight !== undefined || b.overflowLog2Weight !== undefined;
  const aw = overflow ? weightedLog2(a) : a.weight;
  const bw = overflow ? weightedLog2(b) : b.weight;
  if (aw === bw) return 0;
  return bw > aw ? 1 : -1;
}

// The weight of item divided by the weight of other (other must be positive).
export function weightRatio(item: WeightedItem, other: WeightedItem): number {
  if (item.overflowLog2Weight !== undefined || other.overflowLog2Weight !== undefined) {
    if (item.weight <= 0) return 0;
    return 2 ** (weightedLog2(item) - weightedLog2(other));
  }
  return item.weight / other.weight;
}

export function scoreItems(items: BubbleItem[], now: Date | string): WeightedItem[] {
  const nowDate = parseIsoDate(now);
  const scored: WeightedItem[] = items.map((item) => {
    const { due } = cycleBounds(item);
    // Drop any value carried over if an already scored item is scored again.
    const { overflowLog2Weight: _previous, ...base } = item as WeightedItem;
    const weight = calculateWeight(item, now);
    const daysUntilDue = Math.round((due.getTime() - nowDate.getTime()) / DAY_MS);
    const result: WeightedItem = {
      ...base,
      weight,
      dueDate: formatIsoDate(due),
      daysUntilDue,
    };
    if (weight === Number.MAX_VALUE) {
      result.overflowLog2Weight = log2Weight(item, now);
    }
    return result;
  });

  return scored.sort((a, b) => {
    const order = compareHeaviestFirst(a, b);
    if (order !== 0) return order;
    if (a.daysUntilDue !== b.daysUntilDue) return a.daysUntilDue - b.daysUntilDue;
    return a.title.localeCompare(b.title);
  });
}

/**
 * BUB-10: combine items from multiple sources and rank them together by weight.
 */
export function mergeSources(
  entries: { source: BubbleSource<any>; records: any[] }[],
  now: Date | string
): WeightedItem[] {
  const allItems = entries.flatMap(({ source, records }) => source.toBubbleItems(records));
  return scoreItems(allItems, now);
}
