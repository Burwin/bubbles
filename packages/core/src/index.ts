export type RepeatUnit = "days" | "weeks" | "months";

export interface RepeatInterval {
  every: number;
  unit: RepeatUnit;
}

export interface BubbleItem {
  id: string;
  sourceId: string;
  title: string;
  repeat: RepeatInterval;
  firstDueDate: string;
  lastDoneDate?: string | null;
  importance?: number;
  notes?: string;
}

export interface WeightedItem extends BubbleItem {
  weight: number;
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

export function parseIsoDate(input: Date | string): Date {
  if (input instanceof Date) {
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim());
  if (!match) {
    const parsed = new Date(input);
    return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addMonthsUtc(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const day = date.getUTCDate();
  const target = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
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

function cycleBounds(item: BubbleItem): { start: Date; due: Date } {
  if (item.lastDoneDate) {
    const start = parseIsoDate(item.lastDoneDate);
    const due = addInterval(start, item.repeat);
    return { start, due };
  }
  // BUB-62: before first done, first cycle is one full interval ending on firstDueDate
  const due = parseIsoDate(item.firstDueDate);
  const start = subtractInterval(due, item.repeat);
  return { start, due };
}

/**
 * BUB-26, BUB-27, BUB-28, BUB-30, BUB-62:
 * Share of interval passed multiplied by importance (default normal = 1).
 */
export function calculateWeight(item: BubbleItem, now: Date | string): number {
  const nowDate = parseIsoDate(now);
  const { start, due } = cycleBounds(item);
  const intervalMs = due.getTime() - start.getTime();
  if (intervalMs <= 0) {
    return 0;
  }
  const elapsedMs = nowDate.getTime() - start.getTime();
  const share = Math.max(0, elapsedMs / intervalMs);
  const importance = item.importance ?? NORMAL_IMPORTANCE;
  return share * importance;
}

export function scoreItems(items: BubbleItem[], now: Date | string): WeightedItem[] {
  const nowDate = parseIsoDate(now);
  const scored: WeightedItem[] = items.map((item) => {
    const { due } = cycleBounds(item);
    const weight = calculateWeight(item, nowDate);
    const daysUntilDue = Math.round((due.getTime() - nowDate.getTime()) / DAY_MS);
    return {
      ...item,
      weight,
      dueDate: formatIsoDate(due),
      daysUntilDue,
    };
  });

  return scored.sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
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
