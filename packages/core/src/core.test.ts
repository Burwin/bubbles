import { describe, expect, it } from "vitest";
import {
  calculateWeight,
  mergeSources,
  NORMAL_IMPORTANCE,
  scoreItems,
  type BubbleItem,
  type BubbleSource,
} from "./index";

describe("packages/core — scoring and reuse rules", () => {
  it("BUB-8: core scoring package works standalone on arbitrary BubbleItem records", () => {
    const item: BubbleItem = {
      id: "ext-1",
      sourceId: "external-app",
      title: "Arbitrary external item",
      repeat: { every: 10, unit: "days" },
      firstDueDate: "2026-12-20",
      lastDoneDate: "2026-12-10",
    };
    const scored = scoreItems([item], "2026-12-20");
    expect(scored).toHaveLength(1);
    expect(scored[0].weight).toBeCloseTo(1, 5);
  });

  it("BUB-26: weight is time passed since last done divided by interval, multiplied by importance", () => {
    const item: BubbleItem = {
      id: "c1",
      sourceId: "home-maintenance",
      title: "Filter",
      repeat: { every: 10, unit: "days" },
      firstDueDate: "2026-12-11",
      lastDoneDate: "2026-12-01",
      importance: 1.5,
    };
    // 5 days elapsed / 10 days = 0.5, * 1.5 = 0.75
    expect(calculateWeight(item, "2026-12-06")).toBeCloseTo(0.75, 5);

    const weekly: BubbleItem = {
      ...item,
      id: "c2",
      repeat: { every: 2, unit: "weeks" },
      lastDoneDate: "2026-12-01",
      importance: 2,
    };
    // 7 days / 14 days = 0.5, * 2 = 1.0
    expect(calculateWeight(weekly, "2026-12-08")).toBeCloseTo(1.0, 5);

    const monthly: BubbleItem = {
      ...item,
      id: "c3",
      repeat: { every: 1, unit: "months" },
      lastDoneDate: "2026-12-01",
      importance: 1,
    };
    // Dec has 31 days; 31 days elapsed on Jan 1 => 1.0
    expect(calculateWeight(monthly, "2027-01-01")).toBeCloseTo(1.0, 5);
  });

  it("BUB-27: a chore of normal importance weighs 100% (1.0) on its due date", () => {
    const item: BubbleItem = {
      id: "due-today",
      sourceId: "home-maintenance",
      title: "Smoke detectors",
      repeat: { every: 1, unit: "months" },
      firstDueDate: "2027-01-01",
      lastDoneDate: "2026-12-01",
    };
    expect(calculateWeight(item, "2027-01-01")).toBeCloseTo(1.0, 5);
  });

  it("BUB-28: a chore of normal importance weighs 200% (2.0) when overdue by one full interval", () => {
    const item: BubbleItem = {
      id: "overdue-full",
      sourceId: "home-maintenance",
      title: "GFCI outlets",
      repeat: { every: 30, unit: "days" },
      firstDueDate: "2026-11-30",
      lastDoneDate: "2026-10-31",
    };
    // Due 2026-11-30; one full interval (30 days) late is 2026-12-30
    expect(calculateWeight(item, "2026-12-30")).toBeCloseTo(2.0, 5);
  });

  it("BUB-30: a chore with no chosen importance has normal importance", () => {
    const withoutImportance: BubbleItem = {
      id: "no-imp",
      sourceId: "home-maintenance",
      title: "Dryer vent",
      repeat: { every: 20, unit: "days" },
      firstDueDate: "2026-12-21",
      lastDoneDate: "2026-12-01",
    };
    const withNormal: BubbleItem = {
      ...withoutImportance,
      importance: NORMAL_IMPORTANCE,
    };
    expect(calculateWeight(withoutImportance, "2026-12-11")).toBeCloseTo(
      calculateWeight(withNormal, "2026-12-11"),
      5
    );
    expect(calculateWeight(withoutImportance, "2026-12-11")).toBeCloseTo(0.5, 5);
  });

  it("BUB-62: until first done, weight is share of time passed in the one full interval ending on first due date, times importance", () => {
    const neverDone: BubbleItem = {
      id: "first-cycle",
      sourceId: "home-maintenance",
      title: "New chore",
      repeat: { every: 30, unit: "days" },
      firstDueDate: "2026-12-31",
      lastDoneDate: null,
      importance: 1,
    };
    // Full interval ending 2026-12-31 starts 2026-12-01.
    // On 2026-12-16 (15 days in): weight = 0.5
    expect(calculateWeight(neverDone, "2026-12-16")).toBeCloseTo(0.5, 5);
    // On 2026-12-31 (due date): weight = 1.0
    expect(calculateWeight(neverDone, "2026-12-31")).toBeCloseTo(1.0, 5);
    // On 2027-01-30 (30 days overdue): weight = 2.0
    expect(calculateWeight(neverDone, "2027-01-30")).toBeCloseTo(2.0, 5);
    // With importance 1.5 at halfway: weight = 0.75
    expect(calculateWeight({ ...neverDone, importance: 1.5 }, "2026-12-16")).toBeCloseTo(0.75, 5);
  });

  it("BUB-10: bubbles can show items from different sources merged and ranked by weight", () => {
    const sourceA: BubbleSource<{ key: string; label: string; due: string }> = {
      id: "source-a",
      name: "Source A",
      toBubbleItems: (recs) =>
        recs.map((r) => ({
          id: r.key,
          sourceId: "source-a",
          title: r.label,
          repeat: { every: 30, unit: "days" },
          firstDueDate: r.due,
        })),
    };
    const sourceB: BubbleSource<{ id: string; name: string; due: string }> = {
      id: "source-b",
      name: "Source B",
      toBubbleItems: (recs) =>
        recs.map((r) => ({
          id: r.id,
          sourceId: "source-b",
          title: r.name,
          repeat: { every: 30, unit: "days" },
          firstDueDate: r.due,
        })),
    };

    const merged = mergeSources(
      [
        { source: sourceA, records: [{ key: "a1", label: "From A", due: "2026-12-30" }] },
        { source: sourceB, records: [{ id: "b1", name: "From B", due: "2026-12-15" }] },
      ],
      "2026-12-30"
    );

    expect(merged).toHaveLength(2);
    expect(merged[0].sourceId).toBe("source-b");
    expect(merged[1].sourceId).toBe("source-a");
    expect(merged[0].weight).toBeGreaterThan(merged[1].weight);
  });
});
