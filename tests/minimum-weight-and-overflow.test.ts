// @vitest-environment jsdom
// H-358: only chores weighing at least 50% show as bubbles; very overdue chores stay finite.
import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import {
  calculateWeight,
  formatIsoDate,
  intervalSharePassed,
  scoreItems,
  type BubbleItem,
} from "../packages/core/src/index";
import type { HomeMaintenanceChore } from "../packages/adapter-home-maintenance/src/index";
import { getBubbleTone, packBubbles } from "../packages/view/src/index";
import App from "../apps/web/src/App.vue";

const TODAY = "2026-12-30";

function ago(days: number): string {
  return formatIsoDate(new Date(Date.UTC(2026, 11, 30 - days)));
}

function item(id: string, every: number, elapsed: number, importance = 1): BubbleItem {
  return {
    id,
    sourceId: "home-maintenance",
    title: id,
    repeat: { every, unit: "days" },
    firstDueDate: ago(elapsed - every),
    lastDoneDate: ago(elapsed),
    importance,
  };
}

let wrapper: VueWrapper | undefined;

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = "";
});

async function openApp(initial: HomeMaintenanceChore[]) {
  const now = vi.isFakeTimers() ? new Date() : new Date("2026-12-30T15:00:00Z");
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal("scrollTo", vi.fn());
  let chores = initial.map((c) => ({ ...c }));
  const reply = (body: unknown) =>
    Promise.resolve({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(body)) } as Response);
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/auth/me")) {
        return reply({ authenticated: true, email: "owner@example.com", googleClientId: "", allowDevAuth: false });
      }
      if (url.endsWith("/api/chores")) return reply({ chores });
      const done = /\/api\/chores\/([^/?]+)\/done$/.exec(url);
      if (done && init?.method === "PATCH") {
        const id = decodeURIComponent(done[1]);
        const body = JSON.parse(String(init.body));
        chores = chores.map((c) => (c.id === id ? { ...c, lastDoneDate: body.lastDoneDate } : c));
        return reply({ chore: chores.find((c) => c.id === id) });
      }
      return reply({});
    })
  );
  wrapper?.unmount();
  wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

function saved(i: BubbleItem): HomeMaintenanceChore {
  return {
    id: i.id,
    title: i.title,
    repeat: i.repeat as HomeMaintenanceChore["repeat"],
    firstDueDate: i.firstDueDate,
    lastDoneDate: i.lastDoneDate ?? null,
    importance: i.importance as HomeMaintenanceChore["importance"],
    notes: "",
  };
}

function ids(w: VueWrapper, kind: "bubble" | "list-item"): string[] {
  return w.findAll('[data-testid="' + kind + '"]').map((e) => e.attributes("data-id")!);
}

async function markOnlyDoneFromDetails(w: VueWrapper) {
  await w.get('[data-testid="bubble"]').trigger("click", { detail: 0 });
  await flushPromises();
  const button = w.findAll("button").find((b) => b.text() === "Mark done");
  expect(button).toBeTruthy();
  await button!.trigger("click");
  await flushPromises();
  await nextTick();
  await flushPromises();
}

describe("H-358 — minimum weight for a bubble", () => {
  it("BUB-105: a chore weighing exactly 50% shows as a bubble; one below 50% goes to the list", () => {
    // A Low-importance chore is exactly 50% on its due date.
    const items = [
      item("below", 20, 19, 0.5),
      item("exact", 20, 20, 0.5),
      item("due", 20, 20),
    ];
    const scored = scoreItems(items, TODAY);
    const byId = Object.fromEntries(scored.map((s) => [s.id, s]));
    expect(byId.below.weight).toBeLessThan(0.5);
    expect(byId.exact.weight).toBe(0.5);

    const packed = packBubbles(scored, { width: 375, height: 540 });
    expect(packed.bubbles.map((b) => b.item.id)).toEqual(["due", "exact"]);
    expect(packed.listItems.map((i) => i.id)).toEqual(["below"]);

    const alone = packBubbles([byId.exact], { width: 375, height: 540 });
    expect(alone.bubbles.map((b) => b.item.id)).toEqual(["exact"]);
    const none = packBubbles([byId.below], { width: 375, height: 540 });
    expect(none.bubbles).toEqual([]);
    expect(none.listItems.map((i) => i.id)).toEqual(["below"]);
  });

  it("BUB-105, BUB-103: the 50% threshold uses the weight after multiplying by importance", () => {
    // 75% of 20 days: normal weight is about 42%; High doubles it to about 84%.
    // Due today: Low is exactly 50%.
    const items = [
      item("high", 20, 15, 2),
      item("normal", 20, 15, 1),
      item("low-due", 20, 20, 0.5),
      item("low-before", 20, 19, 0.5),
    ];
    const packed = packBubbles(scoreItems(items, TODAY), { width: 375, height: 540 });
    expect(packed.bubbles.map((b) => b.item.id).sort()).toEqual(["high", "low-due"]);
    expect(packed.listItems.map((i) => i.id).sort()).toEqual(["low-before", "normal"]);

    // The heaviest remaining chore becomes the center, even though another chore is below 50%.
    const lowOnly = packBubbles(scoreItems([item("low", 20, 15, 0.5), item("normal", 20, 14, 1)], TODAY));
    expect(lowOnly.bubbles).toEqual([]);
    expect(lowOnly.listItems).toHaveLength(2);
  });

  it("BUB-105: first cycles and fixed-time-of-year chores use the same threshold", () => {
    const first: BubbleItem = { ...item("first", 20, 0), lastDoneDate: null, firstDueDate: "2027-01-10" };
    const yearly: BubbleItem = {
      ...item("yearly", 365, 0),
      repeat: { unit: "year", month: 4, day: 1 },
      firstDueDate: "2027-04-01",
      scheduledDueDate: "2027-04-01",
      lastDoneDate: null,
    };
    expect(intervalSharePassed(first, TODAY)).toBeLessThan(0.8);
    expect(intervalSharePassed(yearly, "2027-01-01")).toBeLessThan(0.8);
    expect(packBubbles(scoreItems([first], TODAY)).bubbles).toEqual([]);
    expect(packBubbles(scoreItems([yearly], "2027-01-01")).bubbles).toEqual([]);
    expect(packBubbles(scoreItems([yearly], "2027-03-15")).bubbles.map((b) => b.item.id)).toEqual(["yearly"]);
  });

  it("BUB-105, BUB-53, BUB-55: the only chore goes to the list when marked done and returns once it weighs 50%", async () => {
    const only = saved(item("only", 10, 10, 0.5));
    let w = await openApp([only]);
    expect(ids(w, "bubble")).toEqual(["only"]);

    await markOnlyDoneFromDetails(w);
    expect(ids(w, "bubble")).toEqual([]);
    expect(ids(w, "list-item")).toEqual(["only"]);

    // Reopening the app on the same day keeps it in the list.
    w = await openApp([{ ...only, lastDoneDate: TODAY }]);
    expect(ids(w, "bubble")).toEqual([]);
    expect(ids(w, "list-item")).toEqual(["only"]);

    vi.setSystemTime(new Date("2027-01-08T15:00:00Z")); // 9 days later: below 50%
    w = await openApp([{ ...only, lastDoneDate: TODAY }]);
    expect(ids(w, "bubble")).toEqual([]);
    expect(ids(w, "list-item")).toEqual(["only"]);

    vi.setSystemTime(new Date("2027-01-09T15:00:00Z")); // 10 days later: exactly 50%
    w = await openApp([{ ...only, lastDoneDate: TODAY }]);
    expect(ids(w, "bubble")).toEqual(["only"]);
    expect(ids(w, "list-item")).toEqual([]);
  });
});

describe("H-358 — chores overdue by years", () => {
  const cases: BubbleItem[] = [
    item("A three years", 1, 3 * 365),
    item("B two years", 1, 2 * 365),
    item("C three years high", 1, 3 * 365, 2),
    item("D three years low", 1, 3 * 365, 0.5),
    item("E two years and a day", 1, 2 * 365 + 1),
    item("F three years also", 1, 3 * 365),
    { ...item("G year zero", 1, 0), firstDueDate: "0001-01-01", lastDoneDate: null },
  ];

  it("BUB-99, BUB-103: weights, ordering, and colors remain valid for chores overdue by years", () => {
    const scored = scoreItems(cases, TODAY);
    expect(scored.map((s) => s.id)).toEqual([
      "G year zero",
      "C three years high",
      "A three years",
      "F three years also",
      "D three years low",
      "E two years and a day",
      "B two years",
    ]);
    for (const s of scored) {
      expect(Number.isFinite(s.weight)).toBe(true);
      expect(Number.isFinite(calculateWeight(s, TODAY))).toBe(true);
      expect(s.weight).toBeGreaterThan(32);
      expect(getBubbleTone(s.weight)).toEqual(getBubbleTone(1.5));
    }
    expect(JSON.parse(JSON.stringify(scored)).every((s: { weight: unknown }) => typeof s.weight === "number")).toBe(true);
  });

  it.each([
    [390, 844],
    [320, 568],
  ])("BUB-99, BUB-104: bubble widths keep their weight ratios with astronomical weights on %i×%i", (width, height) => {
    // All three years overdue. High is twice Normal; Low is half of Normal.
    const sameAge = [
      item("normal", 1, 3 * 365, 1),
      item("high", 1, 3 * 365, 2),
      item("low", 1, 3 * 365, 0.5),
      item("one day less", 1, 3 * 365 - 1, 2),
      item("two years", 1, 2 * 365, 1),
      item("due", 10, 10, 1),
      item("few months", 1, 100, 1),
    ];
    for (const items of [sameAge, [...cases, item("due", 10, 10)]]) {
      const scored = scoreItems(items, TODAY);
      const { bubbles, listItems } = packBubbles(scored, { width, height });
      expect(bubbles.length).toBeGreaterThan(0);
      expect(bubbles[0].item.id).toBe(scored[0].id);
      expect(bubbles[0].cx).toBe(width / 2);
      expect(bubbles[0].cy).toBe(height / 2);
      expect(bubbles.length + listItems.length).toBe(items.length);
      for (const b of bubbles) {
        expect([b.cx, b.cy, b.diameter].every(Number.isFinite)).toBe(true);
        const r = b.diameter / 2;
        expect(b.cx - r).toBeGreaterThanOrEqual(0);
        expect(b.cx + r).toBeLessThanOrEqual(width);
        expect(b.cy - r).toBeGreaterThanOrEqual(0);
        expect(b.cy + r).toBeLessThanOrEqual(height);
      }
    }

    const { bubbles, listItems } = packBubbles(scoreItems(sameAge, TODAY), { width, height });
    expect(bubbles[0].item.id).toBe("high");
    const normal = bubbles.find((b) => b.item.id === "normal");
    expect(normal).toBeTruthy();
    expect(normal!.diameter / bubbles[0].diameter).toBeCloseTo(0.5, 8);
    for (const id of ["one day less", "two years", "due", "few months"]) {
      expect(listItems.map((i) => i.id)).toContain(id);
    }
  });

  it("BUB-99: crossing the largest representable weight keeps finite weights and the correct order", () => {
    const items = [
      item("finite", 1, 205, 1),
      item("overflow", 1, 206, 1),
      item("boundary low", 1, 206, 0.5),
      item("another overflow", 1, 207, 0.5),
    ];
    const scored = scoreItems(items, TODAY);
    expect(scored.every((s) => Number.isFinite(s.weight) && s.weight > 0)).toBe(true);
    // Daily chores: each day multiplies weight by 32.
    for (let i = 1; i < scored.length; i++) {
      const a = scored[i - 1];
      const b = scored[i];
      const la = Math.log2(a.importance ?? 1) + 5 * (intervalSharePassed(a, TODAY) - 1);
      const lb = Math.log2(b.importance ?? 1) + 5 * (intervalSharePassed(b, TODAY) - 1);
      expect(la).toBeGreaterThanOrEqual(lb);
    }
    const packed = packBubbles(scored, { width: 375, height: 540 });
    expect(packed.bubbles.map((b) => b.item.id)).toEqual(["another overflow"]);
  });

  it("BUB-99: the app renders chores overdue by years with finite bubble styles", async () => {
    const w = await openApp(cases.map(saved));
    const bubbles = w.findAll('[data-testid="bubble"]');
    expect(bubbles.length).toBeGreaterThan(0);
    expect(bubbles[0].attributes("data-id")).toBe("G year zero");
    for (const b of bubbles) {
      expect(b.attributes("style")).not.toMatch(/NaN|Infinity/);
      expect(b.attributes("data-weight")).not.toMatch(/NaN|Infinity/);
    }
    expect(ids(w, "bubble").length + ids(w, "list-item").length).toBe(cases.length);
  });
});
