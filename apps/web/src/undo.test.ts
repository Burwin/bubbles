// @vitest-environment jsdom
// H-352: Undo a chore I marked done by mistake.
// Pins BUB-77 (Undo at the bottom of the main view), BUB-78 (Undo for 6 seconds or until a chore
// is marked done again), BUB-79 (Undo restores when the chore was last done), and BUB-80 (Undo keeps
// other changes made after the chore was marked done).
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import request from "supertest";
import { scoreItems } from "@bubbles/core";
import { packBubbles } from "@bubbles/view";
import { homeMaintenanceAdapter, SEED_CHORES, type HomeMaintenanceChore } from "@bubbles/adapter-home-maintenance";
import { createApp, MemoryChoreStore } from "../../api/src/app";
import App from "./App.vue";

// 15:00 UTC is still December 30 in New York, so "today" is 2026-12-30 in both zones.
const NOW = new Date("2026-12-30T15:00:00Z");
const TODAY = "2026-12-30";
const PRIMARY = { pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10 };

let store: MemoryChoreStore;
let api: ReturnType<typeof createApp>;
let cookie: string[];
let wrapper: VueWrapper | undefined;
let fetchMock: ReturnType<typeof vi.fn>;
let failUndo = false;
let holdUndo = false;
let pendingUndo: (() => void) | null = null;
let undoCalls: { id: string; body: Record<string, unknown> }[] = [];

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
  failUndo = false;
  holdUndo = false;
  pendingUndo = null;
  undoCalls = [];
  store = new MemoryChoreStore(clone(SEED_CHORES));
  api = createApp({ ownerEmail: "owner@example.com", sessionSecret: "test-secret", store,
    verifier: { verifyIdToken: async (token: string) => ({ email: token === "other" ? "other@example.com" : "owner@example.com", email_verified: true }) },
  });
  const login = await request(api).post("/api/auth/google").send({ idToken: "owner" });
  cookie = ((login.headers["set-cookie"] as unknown as string[]) ?? []).map((c) => c.split(";")[0]);
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toLowerCase() as "get" | "put" | "patch" | "post" | "delete";
    const undo = /\/api\/chores\/([^/?]+)\/undo$/.exec(url);
    if (undo) {
      undoCalls.push({ id: decodeURIComponent(undo[1]), body: JSON.parse(String(init?.body ?? "{}")) });
      if (failUndo) return new Response(JSON.stringify({ error: "failed" }), { status: 500 });
      if (holdUndo) await new Promise<void>((resolve) => { pendingUndo = resolve; });
    }
    if (url.endsWith("/api/auth/me")) {
      return new Response(JSON.stringify({ authenticated: true, email: "owner@example.com", googleClientId: "", allowDevAuth: false }), { status: 200 });
    }
    const req = request(api)[method](url).set("Cookie", cookie);
    if (init?.body) req.set("Content-Type", "application/json").send(String(init.body));
    const res = await req;
    return new Response(res.status === 204 ? null : JSON.stringify(res.body), { status: res.status });
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  pendingUndo?.();
  pendingUndo = null;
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

describe("H-352 — undo a chore marked done by mistake", () => {
  it("BUB-77: after a bubble is popped, Undo shows at the bottom of the main view", async () => {
    const w = await openApp();
    expect(undoShown(w)).toBe(false);
    await holdDone(w, centerChore());
    expect(undoShown(w)).toBe(true);
    const main = w.get('[data-testid="main-screen"]').element;
    const undo = undoButton(w)!.element;
    expect(main.contains(undo) || w.get("main").element.contains(undo)).toBe(true);
    const toast = undo.closest("[data-undo-toast]") as HTMLElement | null;
    expect(toast, "Undo sits in a bar").toBeTruthy();
    const style = getComputedStyle(toast!);
    expect(style.position).toBe("fixed");
    expect(style.bottom).not.toBe("");
    expect(style.bottom).not.toBe("auto");
  });

  it("BUB-77, BUB-70: after a chore in the list is held to mark it done, Undo shows at the bottom of the main view", async () => {
    const w = await openApp();
    const id = firstListChore();
    await holdDone(w, id);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expect(undoShown(w)).toBe(true);
  });

  it("BUB-77: Undo shows only on the main view, and the 6 seconds keep running while the viewer is elsewhere", async () => {
    const w = await openApp();
    const done = centerChore();
    await holdDone(w, done);
    const other = bubbleIds(w)[0];
    await tap(w, other);
    expect(w.find('[data-testid="chore-details"]').exists()).toBe(true);
    expect(undoShown(w)).toBe(false);
    await clickText(w, "Edit notes");
    expect(w.find('[data-testid="edit-notes-form"]').exists()).toBe(true);
    expect(undoShown(w)).toBe(false);
    await clickText(w, "Cancel");
    await clickText(w, "All bubbles");
    expect(undoShown(w)).toBe(true);

    await tap(w, other);
    await wait(6000);
    await clickText(w, "All bubbles");
    expect(undoShown(w)).toBe(false);
    expect((await stored(done)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-78: Undo shows for 6 seconds after a chore is marked done, then goes away", async () => {
    const w = await openApp();
    const id = centerChore();
    await holdDone(w, id);
    await wait(5900);
    expect(undoShown(w)).toBe(true);
    await wait(100);
    expect(undoShown(w)).toBe(false);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-78: when another chore is marked done, Undo applies to that most recent completion and its 6 seconds start again", async () => {
    const w = await openApp();
    const a = centerChore();
    await holdDone(w, a);
    await wait(4000);
    const b = bubbleIds(w).find((x) => x !== a)!;
    await holdDone(w, b);
    await wait(3000);
    // 7 seconds after A, 3 seconds after B: Undo is still offered, for B.
    expect(undoShown(w)).toBe(true);
    await tapUndo(w);
    expect((await stored(b)).lastDoneDate).toBeNull();
    expect((await stored(a)).lastDoneDate).toBe(TODAY);
    expect(undoShown(w)).toBe(false);
  });

  it("BUB-78: when the same chore is marked done again, Undo restores it to just before that latest completion", async () => {
    const w = await openApp();
    const id = centerChore();
    await holdDone(w, id);
    expect(listIds(w)).toContain(id);
    vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
    await holdDone(w, id);
    expect((await stored(id)).lastDoneDate).toBe("2026-12-31");
    await tapUndo(w);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
  });

  it("BUB-79: tapping Undo restores a chore that had never been done to never done, and brings its bubble back", async () => {
    const w = await openApp();
    const id = centerChore();
    await holdDone(w, id);
    expect(bubbleIds(w)).not.toContain(id);
    expect(listIds(w)).toContain(id);
    await tapUndo(w);
    expect((await stored(id)).lastDoneDate).toBeNull();
    expect(bubbleIds(w)).toContain(id);
    expect(undoShown(w)).toBe(false);

    // BUB-4: the restored chore is still restored when the app is opened again.
    w.unmount();
    const again = await openApp();
    expect(bubbleIds(again)).toContain(id);
  });

  it("BUB-79: tapping Undo restores when a previously done chore was last done", async () => {
    const id = centerChore();
    await store.markDone(id, "2026-10-01");
    const w = await openApp();
    await holdDone(w, id);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    await tapUndo(w);
    expect((await stored(id)).lastDoneDate).toBe("2026-10-01");
  });

  it("BUB-79, BUB-70: tapping Undo restores a chore in the list that was held to mark it done", async () => {
    const w = await openApp();
    const id = firstListChore();
    await holdDone(w, id);
    await tapUndo(w);
    expect((await stored(id)).lastDoneDate).toBeNull();
    expect(listIds(w)).toContain(id);
  });

  it("BUB-80: Undo keeps notes edited after the chore was marked done", async () => {
    const w = await openApp();
    const id = centerChore();
    await holdDone(w, id);
    await editNotesOf(w, id, "Changed after it was done");
    expect((await stored(id)).notes).toBe("Changed after it was done");
    expect(undoShown(w)).toBe(true);
    await tapUndo(w);
    const after = await stored(id);
    expect(after.lastDoneDate).toBeNull();
    expect(after.notes).toBe("Changed after it was done");
    await tap(w, id);
    expect(w.get('[data-testid="chore-details"]').text()).toContain("Changed after it was done");
  });

  it("BUB-80: Undo keeps changes to the title, repeat, and importance made after the chore was marked done", async () => {
    const w = await openApp();
    const id = centerChore();
    const before = await stored(id);
    await holdDone(w, id);
    // Another change to the chore saved on the server after it was marked done.
    await store.save({ ...before, title: "Renamed chore", repeat: { every: 2, unit: "weeks" }, importance: 3, lastDoneDate: TODAY });
    await tapUndo(w);
    const after = await stored(id);
    expect(after.lastDoneDate).toBeNull();
    expect(after.title).toBe("Renamed chore");
    expect(after.repeat).toEqual({ every: 2, unit: "weeks" });
    expect(after.importance).toBe(3);
  });

  it("BUB-3, BUB-79, BUB-80: only the owner can undo, and undo changes only when the chore was last done", async () => {
    const id = "h-300";
    const original = await stored(id);
    await store.markDone(id, TODAY);
    const url = `/api/chores/${id}/undo`;
    expect((await request(api).patch(url).send({ lastDoneDate: null })).status).toBe(401);
    for (const body of [{}, { lastDoneDate: "nope" }, { lastDoneDate: "2026-02-30" }, { lastDoneDate: 5 }]) {
      expect((await request(api).patch(url).set("Cookie", cookie).send(body)).status).toBe(400);
    }
    expect((await request(api).patch("/api/chores/missing/undo").set("Cookie", cookie).send({ lastDoneDate: null })).status).toBe(404);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    const res = await request(api).patch(url).set("Cookie", cookie).send({ lastDoneDate: null, notes: "ignored", title: "ignored" });
    expect(res.status).toBe(200);
    expect(await stored(id)).toEqual({ ...original, lastDoneDate: null });
    const dated = await request(api).patch(url).set("Cookie", cookie).send({ lastDoneDate: "2026-10-01" });
    expect(dated.status).toBe(200);
    expect(await stored(id)).toEqual({ ...original, lastDoneDate: "2026-10-01" });
  });

  it("BUB-79: if Undo cannot be saved, the chore stays done and a message says so", async () => {
    const w = await openApp();
    const id = centerChore();
    await holdDone(w, id);
    failUndo = true;
    await tapUndo(w);
    expect((await stored(id)).lastDoneDate).toBe(TODAY);
    expect(listIds(w)).toContain(id);
    expect(w.text()).toContain("could not be undone");
  });
});
