import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BubbleSource } from "./index";
import { calculateWeight, formatIsoDate, mergeSources, parseIsoDate, scoreItems, type BubbleItem } from "./index";

let originalTZ: string | undefined;

function setTZ(tz: string) {
  process.env.TZ = tz;
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(tz);
}

beforeEach(() => {
  originalTZ = process.env.TZ;
  setTZ("America/New_York");
});

afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

function chore(firstDueDate: string): BubbleItem {
  return {
    id: "today",
    sourceId: "home",
    title: "Furnace filter",
    repeat: { every: 10, unit: "days" },
    firstDueDate,
    lastDoneDate: null,
  };
}

describe("the viewer's local calendar date", () => {
  it.each([
    ["evening after UTC midnight", "2027-01-16T00:30:00Z", 0, 1],
    ["just before local midnight", "2027-01-16T04:59:59Z", 0, 1],
    ["local midnight", "2027-01-16T05:00:00Z", -1, Math.SQRT2],
    ["morning", "2027-01-15T05:00:00Z", 0, 1],
    ["start of the cycle", "2027-01-06T02:00:00Z", 10, 0.03125],
  ])("BUB-27: New York %s", (_name, instant, daysUntilDue, weight) => {
    const item = chore("2027-01-15");
    const now = new Date(instant);
    const [scored] = scoreItems([item], now);
    expect(scored.daysUntilDue).toBe(daysUntilDue);
    expect(scored.weight).toBeCloseTo(weight, 6);
    expect(calculateWeight(item, now)).toBeCloseTo(weight, 6);
    const source: BubbleSource<null> = { id: "home", name: "Home", toBubbleItems: () => [item] };
    const merged = mergeSources(
      [{ source, records: [] }],
      now
    );
    expect(merged[0].daysUntilDue).toBe(daysUntilDue);
  });

  it.each([
    ["2027-03-14T06:30:00Z", "2027-03-14"],
    ["2027-03-15T03:59:00Z", "2027-03-14"],
    ["2027-03-15T04:00:00Z", "2027-03-15"],
    ["2027-11-07T05:30:00Z", "2027-11-07"],
    ["2027-11-08T04:59:00Z", "2027-11-07"],
    ["2027-11-08T05:00:00Z", "2027-11-08"],
    ["2027-07-02T02:00:00Z", "2027-07-01"],
  ])("New York daylight-saving changes keep the local date at %s", (instant, local) => {
    expect(formatIsoDate(parseIsoDate(new Date(instant)))).toBe(local);
    const [scored] = scoreItems([chore(local)], new Date(instant));
    expect(scored.daysUntilDue).toBe(0);
    expect(scored.weight).toBeCloseTo(1, 6);
  });

  it("a viewer ahead of UTC sees the next local day before UTC midnight", () => {
    setTZ("Asia/Tokyo");
    const now = new Date("2027-01-14T15:30:00Z");
    const [scored] = scoreItems([chore("2027-01-15")], now);
    expect(scored.daysUntilDue).toBe(0);
    expect(scored.weight).toBeCloseTo(1, 6);
  });

  it("calendar dates written as text stay the same in every time zone", () => {
    for (const tz of ["America/New_York", "UTC", "Asia/Tokyo"]) {
      setTZ(tz);
      const [scored] = scoreItems([chore("2027-01-15")], "2027-01-15");
      expect(scored.dueDate).toBe("2027-01-15");
      expect(scored.daysUntilDue).toBe(0);
    }
  });

  it.each(["days", "weeks", "months"] as const)("BUB-17: a first due date in an early year is not moved by 1900 years (%s)", (unit) => {
    const item = { ...chore("0005-01-01"), repeat: { every: 1, unit } };
    const [scored] = scoreItems([item], "0005-01-01");
    expect(scored.dueDate).toBe("0005-01-01");
    expect(scored.weight).toBeCloseTo(1, 6);
  });
});
