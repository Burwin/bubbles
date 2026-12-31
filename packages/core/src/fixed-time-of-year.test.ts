// H-357: Schedule chores for a fixed time of year.
// Pins BUB-92, BUB-94, BUB-95, BUB-96, and BUB-102 in the reusable scoring.
import { describe, expect, it } from "vitest";
import {
  firstFixedDueOnOrAfter,
  intervalSharePassed,
  nextFixedDueAfterDone,
  scoreItems,
  type BubbleItem,
} from "./index";

function yearly(overrides: Partial<BubbleItem> & { month: number; day: number; due: string }): BubbleItem {
  const { month, day, due, ...rest } = overrides;
  return {
    id: "yearly",
    sourceId: "home-maintenance",
    title: "Yearly chore",
    repeat: { unit: "year", month, day },
    firstDueDate: due,
    scheduledDueDate: due,
    ...rest,
  } as BubbleItem;
}

describe("H-357 — fixed time of year in scoring", () => {
  it("BUB-92: a new fixed-time-of-year chore is first due the first time its month and day comes on or after the day it is added", () => {
    expect(firstFixedDueOnOrAfter({ month: 4, day: 1 }, "2026-12-30")).toBe("2027-04-01");
    expect(firstFixedDueOnOrAfter({ month: 4, day: 1 }, "2027-04-01")).toBe("2027-04-01");
    expect(firstFixedDueOnOrAfter({ month: 4, day: 1 }, "2027-03-31")).toBe("2027-04-01");
    expect(firstFixedDueOnOrAfter({ month: 12, day: 31 }, "2026-12-31")).toBe("2026-12-31");
    expect(firstFixedDueOnOrAfter({ month: 1, day: 1 }, "2026-12-31")).toBe("2027-01-01");
  });

  it("BUB-94: after a fixed-time-of-year chore is marked done, it is next due the first time its month and day comes after both the day done and the day due", () => {
    const april = { month: 4, day: 1 };
    // Done early: the coming April 1 is skipped.
    expect(nextFixedDueAfterDone(april, "2027-02-10", "2027-04-01")).toBe("2028-04-01");
    // Done on the due day.
    expect(nextFixedDueAfterDone(april, "2027-04-01", "2027-04-01")).toBe("2028-04-01");
    // Done late, before the next April 1.
    expect(nextFixedDueAfterDone(april, "2027-06-15", "2027-04-01")).toBe("2028-04-01");
    // Done more than a year late.
    expect(nextFixedDueAfterDone(april, "2028-05-01", "2027-04-01")).toBe("2029-04-01");
    // Done late in December for a January date: due again a few days later, not the following calendar year.
    expect(nextFixedDueAfterDone({ month: 1, day: 3 }, "2026-12-30", "2026-01-03")).toBe("2027-01-03");
    // Done early in December for a January date.
    expect(nextFixedDueAfterDone({ month: 1, day: 3 }, "2026-12-30", "2027-01-03")).toBe("2028-01-03");
  });

  it("BUB-95: in years without February 29, a chore set for February 29 is due on February 28", () => {
    expect(firstFixedDueOnOrAfter({ month: 2, day: 29 }, "2026-06-01")).toBe("2027-02-28");
    expect(firstFixedDueOnOrAfter({ month: 2, day: 29 }, "2027-02-28")).toBe("2027-02-28");
    expect(firstFixedDueOnOrAfter({ month: 2, day: 29 }, "2027-03-01")).toBe("2028-02-29");
    expect(firstFixedDueOnOrAfter({ month: 2, day: 29 }, "2028-02-29")).toBe("2028-02-29");
    expect(firstFixedDueOnOrAfter({ month: 2, day: 29 }, "2099-03-01")).toBe("2100-02-28");
    // Done on February 28 of a non-leap year: next due February 29 of the next leap year.
    expect(nextFixedDueAfterDone({ month: 2, day: 29 }, "2027-02-28", "2027-02-28")).toBe("2028-02-29");
    // Done on February 29 of a leap year: next due February 28 of the next year.
    expect(nextFixedDueAfterDone({ month: 2, day: 29 }, "2028-02-29", "2028-02-29")).toBe("2029-02-28");
  });

  it("BUB-96, BUB-102: a fixed-time-of-year chore's share passed is the share of the one year ending on its next due date", () => {
    // Next due April 1, 2027: the year runs from April 1, 2026 (365 days).
    const chore = yearly({ month: 4, day: 1, due: "2027-04-01" });
    const weightOn = (day: string, item = chore) => scoreItems([item], day)[0].weight;
    const half = 2 ** (5 * (183 / 365 - 1));
    expect(intervalSharePassed(chore, "2026-04-01")).toBeCloseTo(0, 6);
    expect(intervalSharePassed(chore, "2026-10-01")).toBeCloseTo(183 / 365, 6);
    expect(intervalSharePassed(chore, "2027-04-01")).toBeCloseTo(1, 6);
    expect(intervalSharePassed(chore, "2028-03-31")).toBeCloseTo(730 / 365, 6);
    expect(weightOn("2026-04-01")).toBeCloseTo(0.03125, 6);
    expect(weightOn("2026-10-01")).toBeCloseTo(half, 6);
    expect(weightOn("2027-04-01")).toBeCloseTo(1, 6);
    expect(weightOn("2028-03-31")).toBeCloseTo(32, 6);
    expect(weightOn("2026-10-01", { ...chore, importance: 2 })).toBeCloseTo(half * 2, 6);
    expect(weightOn("2026-10-01", { ...chore, importance: 0.5 })).toBeCloseTo(half * 0.5, 6);
    // After it was done early, the next due date is April 1, 2028, and the year ends on that date.
    const doneEarly = yearly({ month: 4, day: 1, due: "2028-04-01", lastDoneDate: "2027-02-10" });
    expect(intervalSharePassed(doneEarly, "2027-04-01")).toBeCloseTo(0, 6);
    expect(intervalSharePassed(doneEarly, "2027-10-01")).toBeCloseTo(183 / 366, 6);
    expect(weightOn("2027-04-01", doneEarly)).toBeCloseTo(0.03125, 6);
    expect(weightOn("2027-10-01", doneEarly)).toBeCloseTo(2 ** (5 * (183 / 366 - 1)), 6);
    expect(weightOn("2028-04-01", doneEarly)).toBeCloseTo(1, 6);
  });

  it("BUB-96, BUB-102: the year ending on a February 28 due date starts on the February 28 a year before", () => {
    const chore = yearly({ month: 2, day: 29, due: "2027-02-28" });
    const [scored] = scoreItems([chore], "2026-08-30");
    expect(scored.dueDate).toBe("2027-02-28");
    // February 28, 2026 to February 28, 2027 is 365 days; August 30, 2026 is 183 days in.
    expect(intervalSharePassed(chore, "2026-08-30")).toBeCloseTo(183 / 365, 6);
    expect(scored.weight).toBeCloseTo(2 ** (5 * (183 / 365 - 1)), 6);
  });

  it("BUB-102: a fixed-time-of-year chore's next due date is its scheduled due date, not one year after it was last done", () => {
    const chore = yearly({ month: 10, day: 15, due: "2027-10-15", lastDoneDate: "2026-11-20" });
    const [scored] = scoreItems([chore], "2027-01-01");
    expect(scored.dueDate).toBe("2027-10-15");
    expect(scored.daysUntilDue).toBe(287);
  });
});

describe("H-357 — the year leading up to February 29", () => {
  it("BUB-95, BUB-102: the year ending on February 29 starts on February 28 of the year before", () => {
    const chore = yearly({ month: 2, day: 29, due: "2028-02-29" });
    // February 28, 2027 to February 29, 2028 is 366 days; halfway is 183 days in.
    expect(scoreItems([chore], "2027-02-28")[0].weight).toBeCloseTo(0.03125, 6);
    expect(intervalSharePassed(chore, "2027-08-30")).toBeCloseTo(183 / 366, 6);
    expect(scoreItems([chore], "2027-08-30")[0].weight).toBeCloseTo(2 ** (5 * (183 / 366 - 1)), 6);
    expect(scoreItems([chore], "2028-02-29")[0].weight).toBeCloseTo(1, 6);
  });
});
