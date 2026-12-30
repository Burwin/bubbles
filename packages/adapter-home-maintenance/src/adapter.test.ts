import { describe, expect, it } from "vitest";
import { homeMaintenanceAdapter, SEED_CHORES } from "./index";

describe("packages/adapter-home-maintenance — seed data and schema rules", () => {
  it("BUB-14: each chore has a non-empty title without the Asana prefix", () => {
    expect(SEED_CHORES).toHaveLength(15);
    for (const chore of SEED_CHORES) {
      expect(typeof chore.title).toBe("string");
      expect(chore.title.trim().length).toBeGreaterThan(0);
      expect(chore.title.startsWith("Home Maintenance:")).toBe(false);
    }
    const items = homeMaintenanceAdapter.toBubbleItems(SEED_CHORES);
    expect(items).toHaveLength(15);
    for (const item of items) {
      expect(item.title.trim().length).toBeGreaterThan(0);
      expect(item.sourceId).toBe("home-maintenance");
    }
  });

  it("BUB-32: chores have no promise flag", () => {
    expect(SEED_CHORES.length).toBeGreaterThan(0);
    for (const chore of SEED_CHORES) {
      expect("promise" in chore).toBe(false);
      expect("isPromise" in chore).toBe(false);
    }
    const items = homeMaintenanceAdapter.toBubbleItems(SEED_CHORES);
    for (const item of items) {
      expect("promise" in item).toBe(false);
      expect("isPromise" in item).toBe(false);
    }
  });

  it("BUB-33: chores have no priority flag", () => {
    expect(SEED_CHORES.length).toBeGreaterThan(0);
    for (const chore of SEED_CHORES) {
      expect("priority" in chore).toBe(false);
    }
    const items = homeMaintenanceAdapter.toBubbleItems(SEED_CHORES);
    for (const item of items) {
      expect("priority" in item).toBe(false);
    }
  });

  it("seed decisions: furnace filter repeats every 3 months, gutters every 6 months, seasonal chores yearly", () => {
    const filter = SEED_CHORES.find((c) => /furnace filter/i.test(c.title));
    expect(filter?.repeat).toEqual({ every: 3, unit: "months" });
    expect(filter?.firstDueDate).toBe("2026-12-15");

    const gutters = SEED_CHORES.find((c) => /gutters/i.test(c.title));
    expect(gutters?.repeat).toEqual({ every: 6, unit: "months" });
    expect(gutters?.firstDueDate).toBe("2027-04-15");

    const smoke = SEED_CHORES.find((c) => /smoke/i.test(c.title));
    expect(smoke?.repeat).toEqual({ every: 1, unit: "months" });
    expect(smoke?.notes).toMatch(/batteries/i);

    const hose = SEED_CHORES.find((c) => /Reopen outdoor hose bibs/i.test(c.title));
    expect(hose?.repeat).toEqual({ every: 12, unit: "months" });
    expect(hose?.firstDueDate).toBe("2027-04-01");
  });
});
