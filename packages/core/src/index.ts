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

export function calculateWeight(_item: BubbleItem, _now: Date | string): number {
  throw new Error("Not implemented");
}

export function scoreItems(_items: BubbleItem[], _now: Date | string): WeightedItem[] {
  throw new Error("Not implemented");
}

export function mergeSources(
  _entries: { source: BubbleSource<any>; records: any[] }[],
  _now: Date | string
): WeightedItem[] {
  throw new Error("Not implemented");
}
