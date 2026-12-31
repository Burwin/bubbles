// @vitest-environment jsdom
// H-351: Hold a bubble to mark a chore done.
// Pins BUB-49 to BUB-55 (holding and popping bubbles) and BUB-70 to BUB-73 (holding list chores),
// plus the approved implementation defaults for this card. Undo (BUB-57, BUB-58) is H-352.
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { formatIsoDate, parseIsoDate, scoreItems } from "@bubbles/core";
import { packBubbles } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import App from "./App.vue";

// 15:00 UTC is still December 30 in New York, so "today" is 2026-12-30 in both zones.
const NOW = new Date("2026-12-30T15:00:00Z");
const TODAY = "2026-12-30";

const PRIMARY = { pointerId: 1, button: 0, isPrimary: true };

let server: HomeMaintenanceChore[] = [];
let putMode: "ok" | "fail" | "hold" = "ok";
let releasePut: (() => void) | null = null;
let fetchMock: ReturnType<typeof vi.fn>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function reply(body: unknown, status = 200) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response);
}

beforeEach(() => {
  server = clone(SEED_CHORES);
  putMode = "ok";
  releasePut = null;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal("scrollTo", vi.fn());
  fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.endsWith("/api/auth/me")) {
      return reply({ authenticated: true, email: "owner@example.com", googleClientId: "", allowDevAuth: false });
    }
    if (url.endsWith("/api/chores") && method === "GET") {
      return reply({ chores: clone(server) });
    }
    const done = /\/api\/chores\/([^/?]+)\/done$/.exec(url);
    if (done && method === "PATCH") {
      const id = decodeURIComponent(done[1]);
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (putMode === "fail") return reply({ error: "Could not save." }, 500);
      const commit = () => {
        server = server.map((c) => (c.id === id ? { ...c, lastDoneDate: body.lastDoneDate } : c));
        return { ok: true, status: 200, json: () => Promise.resolve({ chore: clone(server.find((c) => c.id === id)) }) } as Response;
      };
      if (putMode === "hold") {
        return new Promise<Response>((resolve) => {
          releasePut = () => resolve(commit());
        });
      }
      return Promise.resolve(commit());
    }
    return reply({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function openApp(): Promise<VueWrapper> {
  const wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return wrapper;
}

async function settle() {
  await flushPromises();
  await nextTick();
  await flushPromises();
}

function puts() {
  return fetchMock.mock.calls
    .filter(([, init]) => String((init as RequestInit | undefined)?.method ?? "GET").toUpperCase() === "PATCH")
    .map(([input, init]) => ({
      id: decodeURIComponent(/\/api\/chores\/([^/?]+)\/done$/.exec(String(input))![1]),
      body: JSON.parse(String((init as RequestInit).body ?? "{}")),
    }));
}

function layout(chores: HomeMaintenanceChore[] = server, now: Date = NOW) {
  const scored = scoreItems(homeMaintenanceAdapter.toBubbleItems(chores), now);
  return packBubbles(scored, { width: 375, height: 540 });
}

function bubbleIds(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-testid="bubble"]').map((b) => b.attributes("data-id")!);
}

function listIds(wrapper: VueWrapper): string[] {
  return wrapper.findAll('[data-testid="list-item"]').map((b) => b.attributes("data-id")!);
}

function centerId(wrapper: VueWrapper): string | undefined {
  return wrapper.findAll('[data-testid="bubble"]').find((b) => b.attributes("data-center") === "true")?.attributes("data-id");
}

function bubble(wrapper: VueWrapper, id: string) {
  return wrapper.get(`[data-testid="bubble"][data-id="${id}"]`);
}

function row(wrapper: VueWrapper, id: string) {
  return wrapper.get(`[data-testid="list-item"][data-id="${id}"]`);
}

function detailsOpen(wrapper: VueWrapper): boolean {
  return wrapper.find('[data-testid="chore-details"]').exists();
}

function ringProgress(wrapper: VueWrapper, id: string): number | null {
  const ring = wrapper.find(`[data-testid="hold-ring"][data-id="${id}"]`);
  if (!ring.exists()) return null;
  return Number(ring.attributes("data-progress"));
}

async function press(el: ReturnType<VueWrapper["get"]>) {
  await el.trigger("pointerdown", { ...PRIMARY, clientX: 10, clientY: 10 });
}

async function release(el: ReturnType<VueWrapper["get"]>) {
  await el.trigger("pointerup", { ...PRIMARY, clientX: 10, clientY: 10 });
  await el.trigger("click", { detail: 1 });
  await settle();
}

async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

async function holdFor(el: ReturnType<VueWrapper["get"]>, ms: number) {
  await press(el);
  await wait(ms);
}

async function quickTap(el: ReturnType<VueWrapper["get"]>) {
  await press(el);
  await wait(120);
  await release(el);
}

const centerChore = () => layout().bubbles.find((b) => b.isCenter)!.item.id;
const otherBubble = () => layout().bubbles.find((b) => !b.isCenter)!.item.id;
const firstListChore = () => layout().listItems[0].id;

describe("H-351 — hold a bubble to mark a chore done", () => {
  it("BUB-49: holding a bubble fills a progress ring around it over 1 second", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    expect(ringProgress(wrapper, id)).toBeNull();
    await holdFor(bubble(wrapper, id), 250);
    const quarter = ringProgress(wrapper, id);
    expect(quarter).not.toBeNull();
    expect(quarter!).toBeGreaterThan(0.1);
    expect(quarter!).toBeLessThan(0.4);
    const ring = wrapper.get(`[data-testid="hold-ring"][data-id="${id}"]`);
    // The ring sits around the bubble, not inside it.
    expect(bubble(wrapper, id).element.contains(ring.element)).toBe(false);
    await wait(250);
    const half = ringProgress(wrapper, id);
    expect(half!).toBeGreaterThan(quarter!);
    expect(half!).toBeGreaterThan(0.35);
    expect(half!).toBeLessThan(0.65);
    await wait(500);
    expect(puts()).toHaveLength(1);
    wrapper.unmount();
  });

  it("BUB-49: while a bubble is being held, the main view shows 'Keep holding to pop · Release to cancel'", async () => {
    const wrapper = await openApp();
    await holdFor(bubble(wrapper, centerChore()), 300);
    const hint = wrapper.get('[data-testid="hold-hint"]');
    expect(hint.text().replace(/\s+/g, " ")).toBe("Keep holding to pop · Release to cancel");
    wrapper.unmount();
  });

  it("BUB-50, BUB-51: when the progress ring is full, the bubble pops and its chore is marked done", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 999);
    expect(puts()).toHaveLength(0);
    expect(bubbleIds(wrapper)).toContain(id);
    await wait(1);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].id).toBe(id);
    expect(puts()[0].body.lastDoneDate).toBe(TODAY);
    expect(bubbleIds(wrapper)).not.toContain(id);
    wrapper.unmount();
  });

  it("BUB-51: popping records the day the chore was done in the viewer's own time zone", async () => {
    // 02:30 UTC on December 31 is still December 30 in New York.
    vi.setSystemTime(new Date("2026-12-31T02:30:00Z"));
    const expected = formatIsoDate(parseIsoDate(new Date()));
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 1000);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body.lastDoneDate).toBe(expected);
    wrapper.unmount();
  });

  it("BUB-51: popping keeps the chore's other saved details", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    const before = server.find((c) => c.id === id)!;
    await holdFor(bubble(wrapper, id), 1000);
    const body = server.find((c) => c.id === id)!;
    expect(body.lastDoneDate).toBe(TODAY);
    expect(body.title).toBe(before.title);
    expect(body.repeat).toEqual(before.repeat);
    expect(body.firstDueDate).toBe(before.firstDueDate);
    expect(body.notes).toBe(before.notes);
    wrapper.unmount();
  });

  it("BUB-52: letting go before the progress ring is full cancels the hold without marking the chore done", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 700);
    expect(ringProgress(wrapper, id)).not.toBeNull();
    await release(bubble(wrapper, id));
    await wait(1000);
    expect(puts()).toHaveLength(0);
    expect(bubbleIds(wrapper)).toContain(id);
    expect(ringProgress(wrapper, id)).toBeNull();
    expect(wrapper.find('[data-testid="hold-hint"]').exists()).toBe(false);
    expect(server.find((c) => c.id === id)!.lastDoneDate).toBeNull();
    wrapper.unmount();
  });

  it("BUB-52: a hold interrupted by the phone (pointer cancelled) does not mark the chore done", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 600);
    expect(ringProgress(wrapper, id)).not.toBeNull();
    await bubble(wrapper, id).trigger("pointercancel", { ...PRIMARY });
    await wait(1000);
    expect(puts()).toHaveLength(0);
    expect(bubbleIds(wrapper)).toContain(id);
    expect(ringProgress(wrapper, id)).toBeNull();
    wrapper.unmount();
  });

  it("BUB-52: moving off the bubble cancels the hold", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 300);
    expect(ringProgress(wrapper, id)).not.toBeNull();
    await bubble(wrapper, id).trigger("pointermove", { ...PRIMARY, clientX: 60, clientY: 10 });
    await wait(1200);
    expect(puts()).toHaveLength(0);
    expect(ringProgress(wrapper, id)).toBeNull();
    expect(bubbleIds(wrapper)).toContain(id);
    wrapper.unmount();
  });

  it("BUB-53: when a chore is marked done, it leaves the bubbles and appears in the list", async () => {
    const wrapper = await openApp();
    const id = otherBubble();
    expect(listIds(wrapper)).not.toContain(id);
    await holdFor(bubble(wrapper, id), 1000);
    expect(bubbleIds(wrapper)).not.toContain(id);
    expect(listIds(wrapper)).toContain(id);
    wrapper.unmount();
  });

  it("BUB-53: on the day a chore is marked done, the list shows 'Done today' beside it", async () => {
    const wrapper = await openApp();
    const id = otherBubble();
    await holdFor(bubble(wrapper, id), 1000);
    const item = row(wrapper, id);
    expect(item.get(".bv-list-when").text()).toBe("Done today");
    wrapper.unmount();
  });

  it("BUB-54: after a bubble pops, the heaviest bubble moves to the center", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 1000);
    const expected = layout().bubbles.find((b) => b.isCenter)!.item.id;
    expect(expected).not.toBe(id);
    expect(centerId(wrapper)).toBe(expected);
    wrapper.unmount();
  });

  it("BUB-55: a chore that was marked done leaves the list and appears as a bubble again once its weight grows enough", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 1000);
    expect(listIds(wrapper)).toContain(id);
    expect(bubbleIds(wrapper)).not.toContain(id);
    wrapper.unmount();

    // Reopen the app later, once the chore's next cycle has brought it back among the heaviest.
    const later = new Date("2027-06-01T15:00:00Z");
    vi.setSystemTime(later);
    // Meanwhile the other chores were done, so they no longer crowd this chore out.
    server = server.map((c) => (c.id === id ? c : { ...c, lastDoneDate: "2027-05-31" }));
    const expected = layout(server, later);
    expect(expected.bubbles.map((b) => b.item.id)).toContain(id);
    const reopened = await openApp();
    expect(bubbleIds(reopened)).toContain(id);
    expect(listIds(reopened)).not.toContain(id);
    reopened.unmount();
  });

  it("BUB-4: a chore marked done is still marked done when bubbles is closed and reopened", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 1000);
    expect(server.find((c) => c.id === id)!.lastDoneDate).toBe(TODAY);
    wrapper.unmount();
    const reopened = await openApp();
    expect(bubbleIds(reopened)).not.toContain(id);
    expect(listIds(reopened)).toContain(id);
    reopened.unmount();
  });
});

describe("H-351 — hold a list chore to mark it done", () => {
  it("BUB-70: holding a chore in the list of chores that aren't shown as bubbles for 1 second marks that chore done", async () => {
    const wrapper = await openApp();
    const id = firstListChore();
    await holdFor(row(wrapper, id), 999);
    expect(puts()).toHaveLength(0);
    await wait(1);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].id).toBe(id);
    expect(puts()[0].body.lastDoneDate).toBe(TODAY);
    expect(listIds(wrapper)).toContain(id);
    expect(bubbleIds(wrapper)).not.toContain(id);
    wrapper.unmount();
  });

  it("BUB-71: holding a chore in the list fills a progress ring beside it over 1 second", async () => {
    const wrapper = await openApp();
    const id = firstListChore();
    await holdFor(row(wrapper, id), 250);
    const quarter = ringProgress(wrapper, id);
    expect(quarter).not.toBeNull();
    expect(quarter!).toBeGreaterThan(0.1);
    expect(quarter!).toBeLessThan(0.4);
    const ring = wrapper.get(`[data-testid="hold-ring"][data-id="${id}"]`);
    expect(row(wrapper, id).element.contains(ring.element)).toBe(true);
    await wait(250);
    const half = ringProgress(wrapper, id)!;
    expect(half).toBeGreaterThan(quarter!);
    expect(half).toBeLessThan(0.65);
    wrapper.unmount();
  });

  it("BUB-71: while a list chore is being held, the main view shows 'Keep holding to mark done · Release to cancel'", async () => {
    const wrapper = await openApp();
    await holdFor(row(wrapper, firstListChore()), 300);
    const hint = wrapper.get('[data-testid="hold-hint"]');
    expect(hint.text().replace(/\s+/g, " ")).toBe("Keep holding to mark done · Release to cancel");
    wrapper.unmount();
  });

  it("BUB-72: letting go of a list chore before 1 second leaves that chore unchanged", async () => {
    const wrapper = await openApp();
    const id = firstListChore();
    const before = clone(server);
    await holdFor(row(wrapper, id), 700);
    expect(ringProgress(wrapper, id)).not.toBeNull();
    await release(row(wrapper, id));
    await wait(1000);
    expect(puts()).toHaveLength(0);
    expect(server).toEqual(before);
    expect(listIds(wrapper)).toEqual(layout(before).listItems.map((i) => i.id));
    expect(ringProgress(wrapper, id)).toBeNull();
    expect(detailsOpen(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it("BUB-73: letting go after holding a bubble does not open the chore's details", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 1000);
    expect(puts()).toHaveLength(1);
    // The finger lifts after the bubble has popped.
    const target = wrapper.find(`[data-testid="bubble"][data-id="${id}"]`);
    if (target.exists()) await release(target);
    else {
      document.body.dispatchEvent(new Event("pointerup"));
      await settle();
    }
    expect(detailsOpen(wrapper)).toBe(false);
    expect(wrapper.find('[data-testid="main-screen"]').exists()).toBe(true);
    wrapper.unmount();
  });

  it("BUB-73: letting go after holding a list chore does not open the chore's details", async () => {
    const wrapper = await openApp();
    const id = firstListChore();
    await holdFor(row(wrapper, id), 1100);
    expect(puts()).toHaveLength(1);
    await release(row(wrapper, id));
    expect(detailsOpen(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it("BUB-73: letting go after a hold that was cancelled between half a second and 1 second does not open details", async () => {
    const wrapper = await openApp();
    const id = otherBubble();
    await holdFor(bubble(wrapper, id), 800);
    expect(ringProgress(wrapper, id)).not.toBeNull();
    await release(bubble(wrapper, id));
    expect(detailsOpen(wrapper)).toBe(false);
    const listId = firstListChore();
    await holdFor(row(wrapper, listId), 800);
    await release(row(wrapper, listId));
    expect(detailsOpen(wrapper)).toBe(false);
    expect(puts()).toHaveLength(0);
    wrapper.unmount();
  });

  it("BUB-42, BUB-63: a quick tap still opens details on a bubble and on a list chore", async () => {
    const wrapper = await openApp();
    await quickTap(bubble(wrapper, centerChore()));
    expect(detailsOpen(wrapper)).toBe(true);
    await wrapper.get('[data-testid="details-back"]').trigger("click");
    await settle();
    await quickTap(row(wrapper, firstListChore()));
    expect(detailsOpen(wrapper)).toBe(true);
    expect(puts()).toHaveLength(0);
    wrapper.unmount();
  });
});

describe("H-351 — approved defaults", () => {
  it("a press between half a second and 1 second does nothing", async () => {
    const wrapper = await openApp();
    const id = centerChore();
    await holdFor(bubble(wrapper, id), 600);
    await release(bubble(wrapper, id));
    expect(detailsOpen(wrapper)).toBe(false);
    expect(puts()).toHaveLength(0);
    expect(bubbleIds(wrapper)).toContain(id);
    wrapper.unmount();
  });

  it("continuing the same hold after 1 second marks the chore done only once", async () => {
    const wrapper = await openApp();
    const id = firstListChore();
    await holdFor(row(wrapper, id), 3000);
    expect(puts()).toHaveLength(1);
    await release(row(wrapper, id));
    expect(puts()).toHaveLength(1);
    expect(detailsOpen(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it("holding a list chore that was already marked done marks it done again", async () => {
    server = server.map((c) => (c.id === "h-310" ? { ...c, lastDoneDate: "2026-12-20" } : c));
    const wrapper = await openApp();
    expect(listIds(wrapper)).toContain("h-310");
    await holdFor(row(wrapper, "h-310"), 1000);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body.lastDoneDate).toBe(TODAY);
    expect(server.find((c) => c.id === "h-310")!.lastDoneDate).toBe(TODAY);
    wrapper.unmount();
  });

  it("if saving the done state fails, a short message shows and the chore goes back as it was", async () => {
    putMode = "fail";
    const wrapper = await openApp();
    const id = centerChore();
    const beforeBubbles = bubbleIds(wrapper);
    await holdFor(bubble(wrapper, id), 1000);
    await settle();
    expect(puts()).toHaveLength(1);
    const alert = wrapper.get('[role="alert"]');
    expect(alert.text().toLowerCase()).toContain("could not be saved");
    expect(bubbleIds(wrapper)).toEqual(beforeBubbles);
    expect(centerId(wrapper)).toBe(id);
    expect(server.find((c) => c.id === id)!.lastDoneDate).toBeNull();
    wrapper.unmount();
  });

  it("if saving a list chore as done fails, the list chore goes back as it was", async () => {
    putMode = "fail";
    const wrapper = await openApp();
    const id = firstListChore();
    const label = row(wrapper, id).get(".bv-list-when").text();
    await holdFor(row(wrapper, id), 1000);
    await settle();
    expect(wrapper.get('[role="alert"]').text().toLowerCase()).toContain("could not be saved");
    expect(row(wrapper, id).get(".bv-list-when").text()).toBe(label);
    wrapper.unmount();
  });
});
