import type { BubbleItem, BubbleSource, RepeatInterval } from "@bubbles/core";

export interface HomeMaintenanceChore {
  id: string;
  title: string;
  repeat: RepeatInterval;
  firstDueDate: string;
  lastDoneDate: string | null;
  importance?: number;
  notes: string;
}

export const homeMaintenanceAdapter: BubbleSource<HomeMaintenanceChore> = {
  id: "home-maintenance",
  name: "Home maintenance",
  toBubbleItems(_records: HomeMaintenanceChore[]): BubbleItem[] {
    throw new Error("Not implemented");
  },
};

export const SEED_CHORES: HomeMaintenanceChore[] = [];
