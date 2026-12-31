// H-358: Bubbles stay small until a chore is nearly due, then grow fast.
import { describe, expect, it } from "vitest";
import {
  calculateWeight,
  formatIsoDate,
  intervalSharePassed,
  parseIsoDate,
  scoreItems,
  type BubbleItem,
} from "../packages/core/src/index";
import { packBubbles } from "../packages/view/src/index";

function chore(overrides: Partial<BubbleItem> = {}): BubbleItem {
  return {
    id: "chore",
    sourceId: "home-maintenance",
    title: "Replace furnace filter",
    repeat: { every: 20, unit: "days" },
    firstDueDate: "2027-01-21",
    lastDoneDate: "2027-01-01",
    ...overrides,
  };
}

function day(offset: number, from = "2027-01-01"): string {
  return formatIsoDate(new Date(parseIsoDate(from).getTime() + offset * 24 * 60 * 60 * 1000));
}

const schedules: { name: string; item: BubbleItem; start: string; length: number }[] = [
  { name: "every 20 days", item: chore(), start: "2027-01-01", length: 20 },
  { name: "every 2 weeks", item: chore({ repeat: { every: 2, unit: "weeks" } }), start: "2027-01-01", length: 14 },
  {
    name: "every month",
    item: chore({ repeat: { every: 1, unit: "months" }, lastDoneDate: "2026-12-01" }),
    start: "2026-12-01",
    length: 31,
  },
  {
    name: "never done",
    item: chore({ lastDoneDate: null }),
    start: "2027-01-01",
    length: 20,
  },
  {
    name: "fixed time of year",
    item: chore({ repeat: { unit: "year", month: 1, day: 1 }, firstDueDate: "2028-01-01", scheduledDueDate: "2028-01-01", lastDoneDate: null }),
    start: "2027-01-01",
    length: 365,
  },
  {
    name: "fixed time of year, done before",
    item: chore({ repeat: { unit: "year", month: 4, day: 1 }, firstDueDate: "2027-04-01", scheduledDueDate: "2028-04-01", lastDoneDate: "2027-03-20" }),
    start: "2027-04-01",
    length: 366,
  },
];

describe("H-358 — steep growth curve", () => {
  it.each([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40])(
    "BUB-99, BUB-100: every 20 days, weight doubles between day %i and four days later",
    (offset) => {
      const item = chore();
      const before = calculateWeight(item, day(offset));
      const after = calculateWeight(item, day(offset + 4));
      expect(before).toBeGreaterThan(0);
      expect(after).toBeCloseTo(before * 2, 10);
    }
  );

  it.each(schedules)("BUB-99: $name doubles for each fifth of its interval, growing continuously", ({ item, start, length }) => {
    // A constant daily growth factor raised to a fifth of the interval is 2.
    for (const offset of [0, 1, Math.floor(length / 2), length - 1, length, length + 1]) {
      const a = calculateWeight(item, day(offset, start));
      const b = calculateWeight(item, day(offset + 1, start));
      expect(a).toBeGreaterThan(0);
      expect((b / a) ** (length / 5)).toBeCloseTo(2, 8);
    }
    expect(calculateWeight(item, start)).toBeCloseTo(1 / 32, 10);
  });

  it("BUB-99: stays small until nearly due and grows fast afterward", () => {
    const weightAfter = (days: number) => calculateWeight(chore(), day(days));
    expect(weightAfter(10)).toBeCloseTo(0.1767766953, 8); // halfway: about 18%
    expect(weightAfter(16)).toBeCloseTo(0.5, 10);
    expect(weightAfter(18)).toBeCloseTo(0.7071067812, 8); // 90%: about 71%
    expect(weightAfter(19)).toBeCloseTo(0.8408964153, 8); // 95%: between whole fifths
    expect(weightAfter(20)).toBeCloseTo(1, 10);
    expect(weightAfter(24)).toBeCloseTo(2, 10);
    expect(weightAfter(40)).toBeCloseTo(32, 10);
    expect(weightAfter(44)).toBeCloseTo(64, 10);
  });

  it("BUB-101: until first done, weight follows the one full interval ending on the first due date", () => {
    const weekly = chore({ repeat: { every: 1, unit: "weeks" }, firstDueDate: "2027-02-08", lastDoneDate: null });
    // Added well before the cycle starts: still the starting weight.
    expect(intervalSharePassed(weekly, "2027-01-20")).toBe(0);
    expect(calculateWeight(weekly, "2027-01-20")).toBeCloseTo(0.03125, 10);
    expect(intervalSharePassed(weekly, "2027-02-01")).toBe(0);
    expect(intervalSharePassed(weekly, "2027-02-08")).toBe(1);
    expect(calculateWeight(weekly, "2027-02-08")).toBeCloseTo(1, 10);
    expect(calculateWeight(weekly, "2027-02-15")).toBeCloseTo(32, 10);

    const monthly = chore({ repeat: { every: 1, unit: "months" }, firstDueDate: "2027-03-31", lastDoneDate: null });
    // One month before March 31 is February 28; February 28 to March 31 is 31 days.
    expect(intervalSharePassed(monthly, "2027-02-28")).toBe(0);
    expect(intervalSharePassed(monthly, "2027-03-16")).toBeCloseTo(16 / 31, 10);
    expect(calculateWeight(monthly, "2027-03-16")).toBeCloseTo(2 ** (5 * (16 / 31 - 1)), 10);
  });

  it.each([0.5, 1, 2])("BUB-103: multiplies the weight of every kind of chore by importance %s", (importance) => {
    for (const { item, start, length } of schedules) {
      for (const offset of [0, Math.floor(length / 2), length, length * 2]) {
        const when = day(offset, start);
        const normal = calculateWeight({ ...item, importance: 1 }, when);
        expect(calculateWeight({ ...item, importance }, when)).toBeCloseTo(importance * normal, 8);
      }
      // Starts at 1/32 and reaches 32 one full interval after the due date, times importance.
      expect(calculateWeight({ ...item, importance }, start)).toBeCloseTo(importance / 32, 10);
      expect(calculateWeight({ ...item, importance }, day(length * 2, start))).toBeCloseTo(importance * 32, 8);
    }
  });

  it("BUB-103: on the due date, Low weighs 50%, Normal 100%, and High 200%", () => {
    expect(calculateWeight(chore({ importance: 0.5 }), "2027-01-21")).toBeCloseTo(0.5, 10);
    expect(calculateWeight(chore({ importance: 1 }), "2027-01-21")).toBeCloseTo(1, 10);
    expect(calculateWeight(chore({ importance: 2 }), "2027-01-21")).toBeCloseTo(2, 10);
    expect(calculateWeight(chore(), "2027-01-21")).toBeCloseTo(1, 10);
  });

  it.each(schedules)("BUB-27, BUB-104: $name weighs 100% on its due date and 3,200% one full interval later", ({ item, start, length }) => {
    expect(calculateWeight(item, day(length, start))).toBeCloseTo(1, 10);
    expect(calculateWeight(item, day(length * 2, start))).toBeCloseTo(32, 8);
  });

  it.each([
    [390, 844],
    [320, 568],
  ])("BUB-99, BUB-104: heavily overdue chores are ordered by weight and fit within %i×%i", (width, height) => {
    const today = "2027-03-01";
    const make = (n: number, elapsed: number, importance = 1): BubbleItem =>
      chore({ id: "c" + String(n).padStart(2, "0"), title: "Chore " + n, repeat: { every: 10, unit: "days" }, lastDoneDate: day(-elapsed, today), importance });
    const items = [
      make(1, 20),
      make(2, 20, 2),
      make(3, 20, 2),
      make(4, 18, 2),
      make(5, 10),
      make(6, 5),
      make(7, 0),
      ...Array.from({ length: 8 }, (_, i) => make(8 + i, 20, 1)),
    ];
    const scored = scoreItems(items, today);
    expect(scored.slice(0, 2).map((s) => s.title).sort()).toEqual(["Chore 2", "Chore 3"]);
    expect(scored[0].weight).toBeCloseTo(64, 8);
    for (let i = 1; i < scored.length; i++) expect(scored[i - 1].weight).toBeGreaterThanOrEqual(scored[i].weight);

    const { bubbles, listItems } = packBubbles(scored, { width, height });
    expect(bubbles.length).toBeGreaterThan(1);
    expect(bubbles.length).toBeLessThanOrEqual(10);
    expect(bubbles[0].isCenter).toBe(true);
    expect(bubbles[0].cx).toBe(width / 2);
    expect(bubbles[0].cy).toBe(height / 2);
    expect([...bubbles.map((b) => b.item.id), ...listItems.map((i) => i.id)].sort()).toEqual(items.map((i) => i.id).sort());
    for (const [i, b] of bubbles.entries()) {
      const r = b.diameter / 2;
      expect(Number.isFinite(b.diameter)).toBe(true);
      expect(b.cx - r).toBeGreaterThanOrEqual(0);
      expect(b.cx + r).toBeLessThanOrEqual(width);
      expect(b.cy - r).toBeGreaterThanOrEqual(0);
      expect(b.cy + r).toBeLessThanOrEqual(height);
      expect(b.diameter / bubbles[0].diameter).toBeCloseTo(b.item.weight / bubbles[0].item.weight, 8);
      for (const other of bubbles.slice(0, i)) {
        expect(Math.hypot(b.cx - other.cx, b.cy - other.cy)).toBeGreaterThanOrEqual(r + other.diameter / 2 - 0.01);
      }
    }
    // The newly done chore is too small to show beside the overdue ones and stays reachable in the list.
    expect(listItems.map((i) => i.title)).toContain("Chore 7");
  });
});
