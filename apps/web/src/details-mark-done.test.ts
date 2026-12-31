// @vitest-environment jsdom
// H-353: Mark a chore done from its details (BUB-56, BUB-81).
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import request from "supertest";
import { addInterval, formatIsoDate, parseIsoDate, scoreItems, type RepeatInterval } from "@bubbles/core";
import { packBubbles } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import { createApp, MemoryChoreStore } from "../../api/src/app";
import App from "./App.vue";

const NOW = new Date("2026-12-30T15:00:00Z");
const TODAY = "2026-12-30";
const PRIMARY = { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 };
const FAILURE = "The chore could not be saved as done. It is back as it was.";

let store: MemoryChoreStore;
let wrapper: VueWrapper | undefined;
let doneMode: "ok" | "fail" | "network" | "hold" = "ok";
let pendingDone: ((outcome: "ok" | "fail") => void) | null = null;
let doneCalls: { id: string; body: Record<string, unknown> }[] = [];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

async function settle() {
  for (let i = 0; i < 4; i++) {
    await flushPromises();
    await nextTick();
  }
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubGlobal("scrollTo", vi.fn());
  doneMode = "ok";
  pendingDone = null;
  doneCalls = [];
  store = new MemoryChoreStore(clone(SEED_CHORES));
  const api = createApp({ ownerEmail: "owner@example.com", sessionSecret: "test-secret", store,
    verifier: { verifyIdToken: async () => ({ email: "owner@example.com", email_verified: true }) },
  });
  const login = await request(api).post("/api/auth/google").send({ idToken: "owner" });
  const cookie = ((login.headers["set-cookie"] as unknown as string[]) ?? []).map((c) => c.split(";")[0]);
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toLowerCase() as "get" | "put" | "patch" | "post" | "delete";
    if (url.endsWith("/api/auth/me")) {
      return new Response(JSON.stringify({ authenticated: true, email: "owner@example.com", googleClientId: "", allowDevAuth: false }), { status: 200 });
    }
    const done = /\/api\/chores\/([^/?]+)\/done$/.exec(url);
    if (done) {
      doneCalls.push({ id: decodeURIComponent(done[1]), body: JSON.parse(String(init?.body ?? "{}")) });
      if (doneMode === "fail") return new Response(JSON.stringify({ error: "failed" }), { status: 500 });
      if (doneMode === "network") throw new Error("offline");
      if (doneMode === "hold") {
        const outcome = await new Promise<"ok" | "fail">((resolve) => { pendingDone = resolve; });
        pendingDone = null;
        if (outcome === "fail") return new Response(JSON.stringify({ error: "failed" }), { status: 500 });
      }
    }
    const req = request(api)[method](url).set("Cookie", cookie);
    if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
    const res = await req;
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), { status: res.status });
  }));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function openApp(): Promise<VueWrapper> {
  wrapper = mount(App, { attachTo: document.body });
  await settle();
  return wrapper;
}
async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}
async function stored(id: string): Promise<HomeMaintenanceChore> {
  return (await store.list()).find((c) => c.id === id)!;
}
function layout() {
  const scored = scoreItems(homeMaintenanceAdapter.toBubbleItems(SEED_CHORES), NOW);
  return packBubbles(scored, { width: 375, height: 540 });
}
const centerChore = () => layout().bubbles.find((b) => b.isCenter)!.item.id;
const otherBubble = () => layout().bubbles.find((b) => !b.isCenter)!.item.id;
const firstListChore = () => layout().listItems[0].id;

function bubbleIds(w: VueWrapper) {
  return w.findAll('[data-testid="bubble"]').map((b) => b.attributes("data-id")!);
}
function listIds(w: VueWrapper) {
  return w.findAll('[data-testid="list-item"]').map((b) => b.attributes("data-id")!);
}
function choreEl(w: VueWrapper, id: string) {
  return w.findAll('[data-testid="bubble"], [data-testid="list-item"]').find((e) => e.attributes("data-id") === id)!;
}

async function holdDone(w: VueWrapper, id: string) {
  const el = choreEl(w, id);
  await el.trigger("pointerdown", PRIMARY);
  await wait(1000);
  await el.trigger("pointerup", PRIMARY);
  await settle();
}

async function tap(w: VueWrapper, id: string) {
  const el = choreEl(w, id);
  await el.trigger("pointerdown", PRIMARY);
  await wait(120);
  await el.trigger("pointerup", PRIMARY);
  await el.trigger("click", { detail: 1 });
  await settle();
}

function undoButton(w: VueWrapper) {
  return w.findAll("button").find((b) => b.text().trim() === "Undo");
}
function undoShown(w: VueWrapper) {
  const b = undoButton(w);
  return Boolean(b && b.isVisible());
}
async function tapUndo(w: VueWrapper) {
  const b = undoButton(w);
  expect(b, "Undo button").toBeTruthy();
  await b!.trigger("click");
  await settle();
}
async function clickText(w: VueWrapper, text: string) {
  const b = w.findAll("button").find((x) => x.text().includes(text));
  expect(b, text).toBeTruthy();
  await b!.trigger("click");
  await settle();
}

async function editNotesOf(w: VueWrapper, id: string, notes: string) {
  await tap(w, id);
  expect(w.find('[data-testid="chore-details"]').exists()).toBe(true);
  await clickText(w, "Edit notes");
  await w.get("textarea").setValue(notes);
  await clickText(w, "Save");
  await clickText(w, "All bubbles");
  expect(w.find('[data-testid="main-screen"]').exists()).toBe(true);
}

function markDoneButton(w: VueWrapper) {
  const details = w.find('[data-testid="chore-details"]');
  return details.exists() ? details.findAll("button").find((b) => b.text().trim() === "Mark done") : undefined;
}
function requireMarkDone(w: VueWrapper) {
  const b = markDoneButton(w);
  expect(b, "Mark done button in the chore's details").toBeTruthy();
  return b!;
}
async function tapMarkDone(w: VueWrapper) {
  await requireMarkDone(w).trigger("click");
  await settle();
}
function expectMain(w: VueWrapper) {
  expect(w.find('[data-testid="chore-details"]').exists()).toBe(false);
  expect(w.find('[data-testid="main-screen"]').exists()).toBe(true);
}
function expectDetails(w: VueWrapper, id: string) {
  expect(w.find('[data-testid="chore-details"]').exists()).toBe(true);
  expect(w.get('[data-testid="chore-details"]').attributes("data-id")).toBe(id);
  expect(w.find('[data-testid="main-screen"]').exists()).toBe(false);
}
function formatted(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[m - 1]} ${d}, ${y}`;
}

describe("H-353 — mark a chore done from its details", () => {
  it.each([
    ["a bubble", centerChore],
    ["the list", firstListChore],
  ] as const)("BUB-56, BUB-81, BUB-53, BUB-4: a single tap on Mark done in details opened from %s marks that chore done and goes back to the main view", async (_name, pick) => {
    const w = await openApp();
    const id = pick();
    const before = await store.list();
    await tap(w, id);
    expectDetails(w, id);
    const button = requireMarkDone(w);
    expect(button.isVisible()).toBe(true);
    expect(button.element.disabled).toBe(false);
    await button.trigger("click");
    await settle();

    expect(doneCalls).toEqual([{ id, body: { lastDoneDate: TODAY } }]);
    expect(await store.list()).toEqual(before.map((c) => c.id === id ? { ...c, lastDoneDate: TODAY } : c));
    expectMain(w);
    expect(bubbleIds(w)).not.toContain(id);
    expect(listIds(w)).toContain(id);
    const next = packBubbles(scoreItems(homeMaintenanceAdapter.toBubbleItems(await store.list()), NOW), { width: 375, height: 540 });
    // BUB-39: the heaviest bubble sits in the center.
    expect(w.get(".bv-center").attributes("data-id")).toBe(next.bubbles.find((b) => b.isCenter)?.item.id);

    w.unmount();
    const again = await openApp();
    expect(listIds(again)).toContain(id);
    await tap(again, id);
    expect(again.get('[data-testid="details-last-done"] .cd-val').text()).toBe("Dec 30, 2026");
  });

  it("BUB-56, BUB-18: marking a previously done chore done from its details sets the next due date from today", async () => {
    const id = centerChore();
    await store.markDone(id, "2026-10-01");
    const w = await openApp();
    const before = await stored(id);
    await tap(w, id);
    await tapMarkDone(w);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expectMain(w);
    await wait(500);
    await tap(w, id);
    const due = formatIsoDate(addInterval(parseIsoDate(TODAY), before.repeat as RepeatInterval));
    expect(w.get('[data-testid="details-next-due"] .cd-val').text()).toBe(formatted(due));
  });

  it("BUB-56: the details of a chore already done today still show Mark done", async () => {
    const w = await openApp();
    const id = centerChore();
    await tap(w, id);
    await tapMarkDone(w);
    expectMain(w);
    expect(choreEl(w, id).text()).toContain("Done today");
    await wait(500);
    await tap(w, id);
    expectDetails(w, id);
    const button = requireMarkDone(w);
    expect(button.isVisible()).toBe(true);
    expect(button.element.disabled).toBe(false);
  });

  it("BUB-56, BUB-81: opening details and going back without tapping Mark done changes nothing", async () => {
    const w = await openApp();
    const before = await store.list();
    await tap(w, centerChore());
    requireMarkDone(w);
    await clickText(w, "All bubbles");
    expectMain(w);
    expect(doneCalls).toEqual([]);
    expect(await store.list()).toEqual(before);
  });

  it("BUB-81: details stay open while saving and go back to the main view only after the save succeeds", async () => {
    const w = await openApp();
    const id = centerChore();
    await tap(w, id);
    const lastDone = w.get('[data-testid="details-last-done"]').text();
    doneMode = "hold";
    await tapMarkDone(w);
    await wait(2000);
    expectDetails(w, id);
    expect(w.get('[data-testid="details-last-done"]').text()).toBe(lastDone);
    expect(w.find('[data-testid="undo-toast"]').exists()).toBe(false);
    expect((await stored(id)).lastDoneDate).toBeNull();

    // Another tap while saving sends no second completion.
    w.get('[data-testid="details-mark-done"]').element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle();
    expect(doneCalls).toHaveLength(1);

    expect(pendingDone).toBeTruthy();
    pendingDone!("ok");
    await settle();
    expectMain(w);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expect(undoShown(w)).toBe(true);
  });

  it.each(["fail", "network"] as const)("BUB-81, BUB-56: when saving fails (%s), details stay open with the failure message and Mark done can be tried again", async (mode) => {
    const id = centerChore();
    await store.markDone(id, "2026-10-01");
    const w = await openApp();
    const before = await stored(id);
    await tap(w, id);
    const lastDone = w.get('[data-testid="details-last-done"]').text();
    const nextDue = w.get('[data-testid="details-next-due"]').text();
    doneMode = mode;
    await tapMarkDone(w);
    expectDetails(w, id);
    expect(w.get('[role="alert"]').text()).toBe(FAILURE);
    expect(w.get('[role="alert"]').isVisible()).toBe(true);
    expect(await stored(id)).toEqual(before);
    expect(w.get('[data-testid="details-last-done"]').text()).toBe(lastDone);
    expect(w.get('[data-testid="details-next-due"]').text()).toBe(nextDue);
    expect(w.text()).not.toContain("Done today");
    expect(w.find('[data-testid="undo-toast"]').exists()).toBe(false);

    doneMode = "hold";
    await tapMarkDone(w);
    expectDetails(w, id);
    expect(w.text()).not.toContain(FAILURE);
    pendingDone!("fail");
    await settle();
    expectDetails(w, id);
    expect(w.get('[role="alert"]').text()).toBe(FAILURE);

    doneMode = "ok";
    await tapMarkDone(w);
    expectMain(w);
    expect(w.text()).not.toContain(FAILURE);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expect(undoShown(w)).toBe(true);
  });

  it("BUB-81: a failed save leaves an earlier chore's Undo as it was", async () => {
    const w = await openApp();
    const a = centerChore();
    await holdDone(w, a);
    const b = bubbleIds(w)[0];
    await tap(w, b);
    doneMode = "fail";
    await tapMarkDone(w);
    expectDetails(w, b);
    await clickText(w, "All bubbles");
    expectMain(w);
    expect(undoShown(w)).toBe(true);
    await tapUndo(w);
    expect((await stored(a)).lastDoneDate).toBeNull();
    expect((await stored(b)).lastDoneDate).toBeNull();
  });

  it.each([null, "2026-10-01"])("BUB-77, BUB-78, BUB-79, BUB-80: marking done from details offers Undo for 6 seconds, restoring previous date %s and keeping later edits", async (previous) => {
    const id = centerChore();
    const earlier = otherBubble();
    await store.save({ ...(await stored(id)), lastDoneDate: previous });
    const w = await openApp();
    await holdDone(w, earlier);
    await wait(1000);
    await tap(w, id);
    await tapMarkDone(w);
    expectMain(w);
    expect(undoShown(w)).toBe(true);
    expect(w.get('[data-testid="undo-toast"]').attributes("style")).toContain("bottom");

    await wait(500);
    await editNotesOf(w, id, "Changed after marking done");
    expect(undoShown(w)).toBe(true);
    await tapUndo(w);
    const after = await stored(id);
    expect(after.lastDoneDate).toBe(previous);
    expect(after.notes).toBe("Changed after marking done");
    expect((await stored(earlier)).lastDoneDate).toBe(TODAY);
    expect(bubbleIds(w)).toContain(id);

    await tap(w, id);
    await tapMarkDone(w);
    await wait(5900);
    expect(undoShown(w)).toBe(true);
    await wait(100);
    expect(undoShown(w)).toBe(false);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-81: a save finishing after the viewer opened another chore's details does not close those details", async () => {
    const w = await openApp();
    const id = centerChore();
    const other = otherBubble();
    await tap(w, id);
    doneMode = "hold";
    await tapMarkDone(w);
    await clickText(w, "All bubbles");
    expectMain(w);
    await tap(w, other);
    expectDetails(w, other);
    pendingDone!("ok");
    await settle();
    expectDetails(w, other);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-81: a save finishing while the viewer is editing notes does not close the notes editor", async () => {
    const w = await openApp();
    const id = centerChore();
    await tap(w, id);
    doneMode = "hold";
    await tapMarkDone(w);
    await clickText(w, "Edit notes");
    expect(w.find('[data-testid="edit-notes-form"]').exists()).toBe(true);
    pendingDone!("ok");
    await settle();
    expect(w.find('[data-testid="edit-notes-form"]').exists()).toBe(true);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-55, BUB-56: a chore marked done from its details appears as a bubble again once its weight grows enough", async () => {
    const w = await openApp();
    const id = centerChore();
    await tap(w, id);
    await tapMarkDone(w);
    expectMain(w);
    expect(listIds(w)).toContain(id);
    w.unmount();
    vi.setSystemTime(new Date("2027-06-01T15:00:00Z"));
    // Meanwhile the other chores were done, so they no longer crowd this chore out.
    for (const c of await store.list()) {
      if (c.id !== id) await store.save({ ...c, lastDoneDate: "2027-05-31" });
    }
    const again = await openApp();
    expect(bubbleIds(again)).toContain(id);
    expect(listIds(again)).not.toContain(id);
  });
  it("BUB-81, BUB-79: a quick second tap after Mark done does not open another chore or undo the completion", async () => {
    const w = await openApp();
    const id = centerChore();
    await tap(w, id);
    await tapMarkDone(w);
    expectMain(w);

    await tap(w, bubbleIds(w)[0]);
    expectMain(w);
    const undo = undoButton(w)!;
    await undo.trigger("pointerdown", PRIMARY);
    await undo.trigger("pointerup", PRIMARY);
    await undo.trigger("click", { detail: 2 });
    await settle();
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expect(undoShown(w)).toBe(true);

    await wait(500);
    await undo.trigger("pointerdown", PRIMARY);
    await undo.trigger("pointerup", PRIMARY);
    await undo.trigger("click", { detail: 1 });
    await settle();
    expect((await stored(id)).lastDoneDate).toBeNull();
  });

});
